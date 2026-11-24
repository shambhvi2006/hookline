import { reddit } from '@devvit/web/server';
import type { RedditOps } from '../../shared/service/daily-post';
import type { PostLevel } from '../../shared/service/levels';

type T3 = `t3_${string}`;
const asT3 = (id: string): T3 => (id.startsWith('t3_') ? (id as T3) : `t3_${id}`);

/** Reddit calls for the daily post (runDailyPost keeps the logic testable). */
export const dailyOps: RedditOps = {
  submit: async ({ title, postData, text }) => {
    const post = await reddit.submitCustomPost({ title, postData, textFallback: { text } });
    return { postId: post.id, url: post.url };
  },
  comment: async (postId, text) => {
    await reddit.submitComment({ id: asT3(postId), text, runAs: 'APP' });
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

/** A player's shared result: posted as them (they tapped Share); as the app, with their name, if that isn't allowed. */
export const shareComment = async (postId: string, user: string, text: string): Promise<void> => {
  try {
    await reddit.submitComment({ id: asT3(postId), text, runAs: 'USER' });
  } catch (e) {
    console.error('share as user failed, posting as the app', e);
    await reddit.submitComment({ id: asT3(postId), text: `u/${user} shared their run:\n\n${text}`, runAs: 'APP' });
  }
};
