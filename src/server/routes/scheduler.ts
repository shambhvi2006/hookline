import { Hono } from 'hono';
import { runDailyPost } from '../../shared/service/daily-post';
import { dailyOps } from '../core/post';
import { redisKV } from '../core/redisKV';

export const scheduler = new Hono();

/** Cron (devvit.json): 00:00 UTC every day. Idempotent, so a retry never double-posts. */
scheduler.post('/daily-post', async (c) => {
  try {
    const r = await runDailyPost(redisKV, new Date(), dailyOps);
    console.log(r.created ? `daily post ${r.day} created: ${r.postId}` : `daily post ${r.day} already exists`);
    return c.json({ status: 'ok', ...r }, 200);
  } catch (e) {
    console.error('daily post failed', e);
    return c.json({ status: 'error', message: String(e) }, 500);
  }
});
