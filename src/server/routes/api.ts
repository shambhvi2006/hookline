import { Hono } from 'hono';
import type { Context as HonoContext } from 'hono';
import { context } from '@devvit/web/server';
import type {
  SplashResponse,
  EndlessResponse,
  EndlessRunResponse,
  ErrorResponse,
  LeaderboardResponse,
  LevelListResponse,
  LevelResponse,
  LevelRunResponse,
  LookResponse,
  PublishResponse,
  RunResponse,
  TodayResponse,
  WalletResponse,
  ModeRunResponse,
  StarsResponse,
  WatchResponse,
  RewardsResponse,
} from '../../shared/api';
import { RunRejected, boardDay, getLeaderboard, getLook, getToday, markTutorial, reportArt, saveLook, submitRun } from '../../shared/service/service';
import { getLevel, getLevelBoard, listLevels, publishLevel, submitLevelRun } from '../../shared/service/levels';
import { getEndless, getEndlessBoard, submitEndlessRun } from '../../shared/service/endless';
import { getSplash } from '../../shared/service/daily-post';
import { postLevel, shareOps } from '../core/post';
import { shareRun } from '../../shared/service/share';
import { redisKV } from '../core/redisKV';
import { buy, equip, getWallet } from '../../shared/service/wallet';
import { getModeBoard, getStars, submitModeRun } from '../../shared/service/modes';
import { getWatch } from '../../shared/service/watch';
import { claimReward, getRewards } from '../../shared/service/rewards';

export const api = new Hono();

const fail = (c: HonoContext, status: 400 | 401 | 404 | 409 | 429 | 500, message: string) =>
  c.json<ErrorResponse>({ type: 'error', message }, status);

/** Logged-out viewers can play, but nothing is saved for them. */
const currentUser = (): string | null => context.username ?? null;

api.post('/tutorial', async (c) => {
  const user = currentUser();
  if (user) await markTutorial(redisKV, user).catch((e: unknown) => console.error('tutorial failed', e));
  return c.json({ type: 'ok' });
});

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
    const now = new Date();
    return c.json<LeaderboardResponse>(await getLeaderboard(redisKV, currentUser(), now, 50, boardDay(c.req.query('day'), now)));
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

api.post('/report-art', async (c) => {
  const user = currentUser();
  if (!user) return fail(c, 401, 'log in to report');
  try {
    const body: unknown = await c.req.json();
    return c.json(await reportArt(redisKV, user, body));
  } catch (e) {
    return rejected(c, e, 'report');
  }
});

// ---------------------------------------------------------------- community levels

const rejected = (c: HonoContext, e: unknown, what: string) => {
  if (e instanceof RunRejected) {
    const m = e.message;
    return fail(c, m === 'level not found' ? 404 : m.startsWith('too many') || m.includes('a day') ? 429 : 400, m);
  }
  console.error(`${what} failed`, e);
  return fail(c, 500, `could not ${what}`);
};

api.get('/levels', async (c) => {
  try {
    return c.json<LevelListResponse>(await listLevels(redisKV, c.req.query('sort')));
  } catch (e) {
    return rejected(c, e, 'list levels');
  }
});

api.post('/levels', async (c) => {
  const user = currentUser();
  if (!user) return fail(c, 401, 'log in to publish levels');
  try {
    const body: unknown = await c.req.json();
    return c.json<PublishResponse>(await publishLevel(redisKV, user, body, new Date(), postLevel));
  } catch (e) {
    return rejected(c, e, 'publish level');
  }
});

api.get('/levels/:id', async (c) => {
  try {
    return c.json<LevelResponse>(await getLevel(redisKV, currentUser(), c.req.param('id')));
  } catch (e) {
    return rejected(c, e, 'load level');
  }
});

api.post('/levels/:id/run', async (c) => {
  const user = currentUser();
  if (!user) return fail(c, 401, 'log in to save runs');
  try {
    const body: unknown = await c.req.json();
    return c.json<LevelRunResponse>(await submitLevelRun(redisKV, user, c.req.param('id'), body));
  } catch (e) {
    return rejected(c, e, 'save level run');
  }
});

api.get('/levels/:id/leaderboard', async (c) => {
  try {
    return c.json<LeaderboardResponse>(await getLevelBoard(redisKV, currentUser(), c.req.param('id'), c.req.query('board') === 'open'));
  } catch (e) {
    return rejected(c, e, 'load level board');
  }
});

// ---------------------------------------------------------------- endless

api.get('/endless', async (c) => {
  try {
    return c.json<EndlessResponse>(await getEndless(redisKV, currentUser(), new Date()));
  } catch (e) {
    return rejected(c, e, 'load endless');
  }
});

api.post('/endless/run', async (c) => {
  const user = currentUser();
  if (!user) return fail(c, 401, 'log in to save runs');
  try {
    const body: unknown = await c.req.json();
    return c.json<EndlessRunResponse>(await submitEndlessRun(redisKV, user, body, new Date()));
  } catch (e) {
    if (e instanceof RunRejected && e.message === 'stale day') return fail(c, 409, e.message);
    return rejected(c, e, 'save endless run');
  }
});

// ---------------------------------------------------------------- modes and stars

api.get('/stars', async (c) => {
  try {
    return c.json<StarsResponse>(await getStars(redisKV, currentUser()));
  } catch (e) {
    return rejected(c, e, 'load stars');
  }
});

api.post('/modes/run', async (c) => {
  const user = currentUser();
  if (!user) return fail(c, 401, 'log in to save runs');
  try {
    return c.json<ModeRunResponse>(await submitModeRun(redisKV, user, await c.req.json(), new Date()));
  } catch (e) {
    return rejected(c, e, 'save level run');
  }
});

api.get('/modes/leaderboard', async (c) => {
  try {
    return c.json<LeaderboardResponse>(await getModeBoard(redisKV, currentUser(), { mode: c.req.query('mode'), index: Number(c.req.query('index')) }, c.req.query('board') === 'open'));
  } catch (e) {
    return rejected(c, e, 'load the level board');
  }
});

// ---------------------------------------------------------------- coins and powers

api.get('/wallet', async (c) => {
  try {
    return c.json<WalletResponse>(await getWallet(redisKV, currentUser()));
  } catch (e) {
    return rejected(c, e, 'load wallet');
  }
});

api.post('/wallet/buy', async (c) => {
  const user = currentUser();
  if (!user) return fail(c, 401, 'log in to buy powers');
  try {
    return c.json<WalletResponse>(await buy(redisKV, user, await c.req.json()));
  } catch (e) {
    return rejected(c, e, 'buy power');
  }
});

api.post('/wallet/equip', async (c) => {
  const user = currentUser();
  if (!user) return fail(c, 401, 'log in to pick a power');
  try {
    return c.json<WalletResponse>(await equip(redisKV, user, await c.req.json()));
  } catch (e) {
    return rejected(c, e, 'equip power');
  }
});

// ---------------------------------------------------------------- daily rewards

api.get('/rewards', async (c) => {
  try {
    return c.json<RewardsResponse>(await getRewards(redisKV, currentUser(), new Date()));
  } catch (e) {
    return rejected(c, e, 'load rewards');
  }
});

api.post('/rewards/claim', async (c) => {
  const user = currentUser();
  if (!user) return fail(c, 401, 'log in to collect rewards');
  try {
    return c.json<RewardsResponse>(await claimReward(redisKV, user, new Date()));
  } catch (e) {
    return rejected(c, e, 'collect reward');
  }
});

api.get('/endless/leaderboard', async (c) => {
  try {
    const now = new Date();
    return c.json<LeaderboardResponse>(await getEndlessBoard(redisKV, currentUser(), now, c.req.query('board') === 'open', 50, boardDay(c.req.query('day'), now)));
  } catch (e) {
    return rejected(c, e, 'load endless board');
  }
});

// ---------------------------------------------------------------- feed card

api.get('/splash', async (c) => {
  try {
    return c.json<SplashResponse>(await getSplash(redisKV, currentUser(), new Date()));
  } catch (e) {
    return rejected(c, e, 'load splash');
  }
});

// ---------------------------------------------------------------- share

api.post('/share', async (c) => {
  const user = currentUser();
  if (!user) return fail(c, 401, 'log in to share');
  const postId = context.postId;
  if (!postId) return fail(c, 400, 'open a Hookline post to share');
  try {
    const body: unknown = await c.req.json();
    return c.json(await shareRun(redisKV, user, body, new Date(), postId, shareOps));
  } catch (e) {
    if (String(e).includes('Ratelimit')) return fail(c, 429, 'Reddit says wait a few seconds, then try again');
    return rejected(c, e, 'share');
  }
});

/** The stored run behind a board row, to watch it play back. */
api.get('/watch', async (c) => {
  try {
    return c.json<WatchResponse>(await getWatch(redisKV, c.req.query(), new Date()));
  } catch (e) {
    if (e instanceof RunRejected) return fail(c, 404, e.message);
    console.error('watch failed', e);
    return fail(c, 500, 'could not load run');
  }
});
