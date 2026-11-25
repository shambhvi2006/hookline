// Weekly boss on the server: one hard course per week (Monday 00:00 UTC), runs replayed here,
// a weekly board, and coins the first time you beat it. Power-free, like the daily.

import type { BestRun, Ghost, LeaderboardResponse, WeeklyResponse, WeeklyRunResponse } from '../api.ts';
import { replayCourse } from '../sim/replay.ts';
import { isValidLog } from '../sim/replay.ts';
import { bossName, weekEndsIn, weekOf, weeklyCourse } from '../sim/weekly.ts';
import type { DailyCourse } from '../sim/daily.ts';
import type { KV } from './kv.ts';
import { RunRejected, WORLD_ID, dayOf, looksFor, markLive, parseBest, readBoard } from './service.ts';
import { payFor } from './wallet.ts';

export const MAX_WEEKLY_ATTEMPTS = 10000;
const TOP_GHOSTS = 3;

const K = {
  best: (week: string, user: string) => `wbest:${week}:${user}`,
  board: (week: string) => `wlb:${week}`,
  attempts: (week: string) => `watt:${week}`,
  stats: (week: string) => `wstats:${week}`,
};

/** The stored run behind a board row (for watching it). */
export const weeklyBestKey = (now: Date, user: string): string => K.best(weekOf(dayOf(now)), user);

const cache = new Map<string, DailyCourse>();
export const bossFor = (week: string): DailyCourse => {
  let c = cache.get(week);
  if (!c) {
    c = weeklyCourse(week, WORLD_ID);
    cache.set(week, c);
    if (cache.size > 2) cache.delete(cache.keys().next().value ?? '');
  }
  return c;
};

const rankOf = async (kv: KV, week: string, user: string): Promise<number | null> => {
  const r = await kv.zRank(K.board(week), user);
  return r === undefined ? null : r + 1;
};

export const getWeekly = async (kv: KV, user: string | null, now: Date): Promise<WeeklyResponse> => {
  const week = weekOf(dayOf(now));
  const boss = bossFor(week);
  const [raw, statsRaw] = await Promise.all([kv.zRange(K.board(week), 0, TOP_GHOSTS - 1), kv.hGetAll(K.stats(week))]);
  const bests = await kv.mGet(raw.map((m) => K.best(week, m.member)));
  const looks = await looksFor(kv, raw.map((m) => m.member));
  const top: Ghost[] = [];
  raw.forEach((m, i) => {
    const b = parseBest(bests[i]);
    if (b) top.push({ username: m.member, rank: i + 1, score: b.score, stars: b.stars, log: b.log, look: looks[i] ?? null });
  });
  await markLive(kv, user, now);
  let me: WeeklyResponse['me'] = { best: null, rank: null, attempts: 0 };
  if (user) {
    const [best, rank, attempts] = await Promise.all([kv.get(K.best(week, user)), rankOf(kv, week, user), kv.hGet(K.attempts(week), user)]);
    me = { best: parseBest(best), rank, attempts: Number(attempts ?? 0) };
  }
  return {
    type: 'weekly',
    week,
    name: bossName(week),
    twist: boss.course.twist,
    endsInMs: weekEndsIn(now),
    username: user,
    me,
    top,
    stats: { players: Number(statsRaw.players ?? 0), attempts: Number(statsRaw.attempts ?? 0), finishes: Number(statsRaw.finishes ?? 0) },
  };
};

/** Re-plays the inputs on the server's copy of this week's boss; only that result counts. */
export const submitWeeklyRun = async (kv: KV, user: string, body: unknown, now: Date): Promise<WeeklyRunResponse> => {
  const week = weekOf(dayOf(now));
  if (typeof body !== 'object' || body === null) throw new RunRejected('bad request');
  const { week: clientWeek, log } = body as Record<string, unknown>;
  if (clientWeek !== week) throw new RunRejected('stale day');
  if (!isValidLog(log)) throw new RunRejected('invalid input log');
  const attempts = await kv.hIncrBy(K.attempts(week), user, 1);
  if (attempts > MAX_WEEKLY_ATTEMPTS) throw new RunRejected('too many attempts this week');
  await markLive(kv, user, now);

  const r = replayCourse(bossFor(week).course, log);
  const writes: Promise<number>[] = [kv.hIncrBy(K.stats(week), 'attempts', 1)];
  if (attempts === 1) writes.push(kv.hIncrBy(K.stats(week), 'players', 1));
  if (r.finished) writes.push(kv.hIncrBy(K.stats(week), 'finishes', 1));
  await Promise.all(writes);

  const prev = parseBest(await kv.get(K.best(week, user)));
  let newBest = false;
  if (r.finished && r.scoreTicks !== null && (!prev || r.scoreTicks < prev.score)) {
    newBest = true;
    const best: BestRun = { score: r.scoreTicks, ticks: r.ticks, stars: r.stars, log };
    await kv.set(K.best(week, user), JSON.stringify(best));
    await kv.zAdd(K.board(week), user, r.scoreTicks);
  }
  const coins = await payFor(kv, user, now, { kind: 'weekly', firstFinish: r.finished && !prev });
  return {
    type: 'weeklyRun',
    coins,
    finished: r.finished,
    ticks: r.ticks,
    stars: r.stars,
    score: r.scoreTicks,
    newBest,
    best: newBest ? r.scoreTicks : (prev?.score ?? null),
    rank: await rankOf(kv, week, user),
    players: await kv.zCard(K.board(week)),
  };
};

export const getWeeklyBoard = async (kv: KV, user: string | null, now: Date, limit = 50): Promise<LeaderboardResponse> => {
  const week = weekOf(dayOf(now));
  const b = await readBoard(kv, user, K.board(week), (u) => K.best(week, u), limit);
  return { type: 'leaderboard', day: week, ...b, weekly: { week, name: bossName(week) } };
};
