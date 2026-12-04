import { reddit } from '@devvit/web/server';
import type { RedditOps } from '../../shared/service/daily-post';
import type { PostLevel } from '../../shared/service/levels';
import { RESULTS_THREAD_TEXT } from '../../shared/service/share';
import type { ShareOps } from '../../shared/service/share';

type T3 = `t3_${string}`;
type T1 = `t1_${string}`;
const asT3 = (id: string): T3 => (id.startsWith('t3_') ? (id as T3) : `t3_${id}`);

/** Reddit calls for the daily post (runDailyPost keeps the logic testable). */
export const dailyOps: RedditOps = {
  submit: async ({ title, postData, text }) => {
    const post = await reddit.submitCustomPost({ title, postData, textFallback: { text } });
    return { postId: post.id, url: post.url };
  },
  comment: async (postId, text) => {
    const c = await reddit.submitComment({ id: asT3(postId), text, runAs: 'APP' });
    await stickyComment(c);
    return c.id;
  },
  pin: async (postId, previous) => {
    if (previous) {
      try {
        await (await reddit.getPostById(asT3(previous))).unsticky();
      } catch (e) {
        console.error('unpin previous daily post failed', e);
      }
    }
    await (await reddit.getPostById(asT3(postId))).sticky(1);
  },
};

/** Each community level is its own post: the title is the level name, postData says which level. */
export const postLevel: PostLevel = async ({ id, name, creator }) => {
  const post = await reddit.submitCustomPost({
    title: name,
    postData: { levelId: id, name, creator },
    textFallback: { text: `${name}: a Hookline level by u/${creator}. Open it on new Reddit or the app to play.` },
  });
  return { postId: post.id, url: post.url };
};

/** Pins an app comment to the top of the post (needs the app to be a moderator; best effort). */
const stickyComment = async (c: { distinguish(makeSticky?: boolean): Promise<void> }): Promise<void> => {
  try {
    await c.distinguish(true);
  } catch (e) {
    console.error('sticky comment failed (is the app a moderator?)', e);
  }
};

/** Share: the app's stickied results comment, and the player's own comments (runAs USER, never the app). */
export const shareOps: ShareOps = {
  thread: async (postId) => {
    const c = await reddit.submitComment({ id: asT3(postId), text: RESULTS_THREAD_TEXT, runAs: 'APP' });
    await stickyComment(c);
    return c.id;
  },
  reply: async (parentId, text) => {
    const id: T1 | T3 = parentId.startsWith('t1_') ? (parentId as T1) : asT3(parentId);
    await reddit.submitComment({ id, text, runAs: 'USER' });
  },
  gone: async (commentId) => {
    try {
      const c = await reddit.getCommentById(commentId as T1);
      return c.removed || c.body === '[deleted]' || c.body === '[removed]';
    } catch {
      return true;
    }
  },
};
