import { reddit } from '@devvit/web/server';
import type { PostLevel } from '../../shared/service/levels';

export const createPost = async () => {
  return await reddit.submitCustomPost({
    title: "Hookline · swing through today's course",
  });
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
