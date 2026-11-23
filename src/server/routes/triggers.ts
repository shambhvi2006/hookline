import { Hono } from 'hono';
import type { TriggerResponse } from '@devvit/web/shared';
import { runDailyPost } from '../../shared/service/daily-post';
import { dailyOps } from '../core/post';
import { redisKV } from '../core/redisKV';

export const triggers = new Hono();

/** On install, post today's course right away (the cron takes over from the next midnight). */
triggers.post('/on-app-install', async (c) => {
  try {
    const r = await runDailyPost(redisKV, new Date(), dailyOps);
    return c.json<TriggerResponse>({ status: 'success', message: `daily post ${r.day}: ${r.postId}` }, 200);
  } catch (error) {
    console.error(`Error creating post: ${error}`);
    return c.json<TriggerResponse>({ status: 'error', message: 'Failed to create post' }, 400);
  }
});
