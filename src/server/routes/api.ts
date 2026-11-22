import { Hono } from 'hono';
import type { Context as HonoContext } from 'hono';
import { context } from '@devvit/web/server';
import type { ErrorResponse, LeaderboardResponse, LookResponse, RunResponse, TodayResponse } from '../../shared/api';
import { RunRejected, getLeaderboard, getLook, getToday, saveLook, submitRun } from '../../shared/service/service';
import { redisKV } from '../core/redisKV';

export const api = new Hono();

const fail = (c: HonoContext, status: 400 | 401 | 409 | 429 | 500, message: string) =>
  c.json<ErrorResponse>({ type: 'error', message }, status);

/** Logged-out viewers can play, but nothing is saved for them. */
const currentUser = (): string | null => context.username ?? null;

api.get('/today', async (c) => {
  try {
    return c.json<TodayResponse>(await getToday(redisKV, currentUser(), new Date()));
  } catch (e) {
    console.error('today failed', e);
    return fail(c, 500, 'could not load today');
  }
});

api.post('/run', async (c) => {
  const user = currentUser();
  if (!user) return fail(c, 401, 'log in to save runs');
  try {
    const body: unknown = await c.req.json();
    return c.json<RunResponse>(await submitRun(redisKV, user, body, new Date()));
  } catch (e) {
    if (e instanceof RunRejected) return fail(c, e.message === 'stale day' ? 409 : e.message.startsWith('too many') ? 429 : 400, e.message);
    console.error('run failed', e);
    return fail(c, 500, 'could not save run');
  }
});

api.get('/leaderboard', async (c) => {
  try {
    return c.json<LeaderboardResponse>(await getLeaderboard(redisKV, currentUser(), new Date()));
  } catch (e) {
    console.error('leaderboard failed', e);
    return fail(c, 500, 'could not load leaderboard');
  }
});

api.get('/look', async (c) => {
  const user = currentUser();
  return c.json<LookResponse>({ type: 'look', look: user ? await getLook(redisKV, user) : null });
});

api.post('/look', async (c) => {
  const user = currentUser();
  if (!user) return fail(c, 401, 'log in to save your swinger');
  try {
    const body: unknown = await c.req.json();
    return c.json<LookResponse>({ type: 'look', look: await saveLook(redisKV, user, body) });
  } catch (e) {
    if (e instanceof RunRejected) return fail(c, 400, e.message);
    console.error('look failed', e);
    return fail(c, 500, 'could not save look');
  }
});
