import { Hono } from 'hono';
import type { UiResponse } from '@devvit/web/shared';
import { runDailyPost } from '../../shared/service/daily-post';
import { dailyOps } from '../core/post';
import { redisKV } from '../core/redisKV';

export const menu = new Hono();

/** Mods can post today's course by hand (e.g. right after installing); never posts twice a day. */
menu.post('/post-create', async (c) => {
  try {
    const r = await runDailyPost(redisKV, new Date(), dailyOps);
    return c.json<UiResponse>(r.url ? { navigateTo: r.url } : { showToast: r.created ? "Posted today's course" : "Today's post already exists" }, 200);
  } catch (error) {
    console.error(`Error creating post: ${error}`);
    return c.json<UiResponse>({ showToast: "Couldn't create today's post" }, 400);
  }
});
