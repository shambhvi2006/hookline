// Server-side game service. Pure logic over a small key-value interface so it can be unit
// tested with MemoryKV; src/server wires it to Devvit Redis. Lives in shared/ only so the
// node test runner can import it; the client never imports this file.

import { medalFor } from '../medals.ts';
import { parsePower } from '../sim/powers.ts';
import { payFor } from './wallet.ts';
import { recordDailyStars } from './modes.ts';
import { DAILY_STARS } from '../sim/modes.ts';
import type { BestRun, Ghost, LeaderboardResponse, LeaderboardRow, RunResponse, TodayResponse } from '../api.ts';
import { dailyCourse } from '../sim/daily.ts';
import { isValidLog, replayCourse } from '../sim/replay.ts';
import type { DailyCourse } from '../sim/daily.ts';
import { parseLook } from '../swinger.ts';
import type { Look } from '../swinger.ts';
import type { KV } from './kv.ts';

export const WORLD_ID = 'neon-night';
export const GRAVE_BUCKET = 100; // px per graveyard bucket
export const MAX_ATTEMPTS_PER_DAY = 3000;
const TOP_GHOSTS = 3;

export const dayOf = (now: Date): string => now.toISOString().slice(0, 10);
/** How many past days a board can be looked at (the boards themselves are kept). */
export const BOARD_DAYS_BACK = 7;
/** The day a board request asks for: a valid UTC day from the last BOARD_DAYS_BACK days, else today. */
export const boardDay = (q: unknown, now: Date): string => {
  const today = dayOf(now);
  if (typeof q !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(q) || Number.isNaN(Date.parse(q))) return today;
  const oldest = dayOf(new Date(now.getTime() - BOARD_DAYS_BACK * 86_400_000));
  return q > today || q < oldest ? today : q;
};
/** A run that started before 00:00 UTC still counts for its own day if it arrives this soon after. */
export const DAY_GRACE_MS = 20 * 60_000;
/** The day a submitted run counts for: today, or yesterday just after midnight. Else 'stale day'. */
export const runDay = (clientDay: unknown, now: Date): string => {
  const today = dayOf(now);
  if (clientDay === today) return today;
  const sinceMidnight = now.getTime() - Date.parse(`${today}T00:00:00Z`);
  if (typeof clientDay === 'string' && sinceMidnight < DAY_GRACE_MS && clientDay === new Date(Date.parse(today) - 86_400_000).toISOString().slice(0, 10)) return clientDay;
  throw new RunRejected('stale day');
};
export const prevDay = (day: string): string => new Date(Date.parse(day) - 86_400_000).toISOString().slice(0, 10);

const K = {
  best: (day: string, user: string) => `best:${day}:${user}`,
  board: (day: string) => `lb:${day}`,
  grave: (day: string) => `grave:${day}`,
  stats: (day: string) => `stats:${day}`,
  attempts: (day: string) => `att:${day}`,
  look: (user: string) => `look:${user}`,
  streak: (user: string) => `streak:${user}`,
  bestRank: (user: string) => `bestrank:${user}`,
  /** finished or skipped the first-visit practice run */
  tutorial: (user: string) => `tutorial:${user}`,
  /** ghost challenges posted today: member = user, score = -time (newest first) */
  challenges: (day: string) => `chal:${day}`,
  artReport: (target: string, reporter: string) => `artrep:${target}:${reporter}`,
  artReports: 'artreports',
  artBlocked: (user: string) => `artblock:${user}`,
};

/** Distinct players who must report a drawing before it is hidden for everyone. */
export const ART_REPORT_LIMIT = 3;

// The daily course is deterministic; cache it per server instance.
const courseCache = new Map<string, DailyCourse>();
export const courseFor = (day: string): DailyCourse => {
  let c = courseCache.get(day);
  if (!c) {
    c = dailyCourse(day, WORLD_ID);
    courseCache.set(day, c);
    if (courseCache.size > 4) courseCache.delete(courseCache.keys().next().value ?? '');
  }
  return c;
};

export const parseJson = (s: string | undefined | null): unknown => {
  if (!s) return null;
  try {
    return JSON.parse(s) as unknown;
  } catch {
    return null;
  }
};

export const parseBest = (s: string | undefined | null): BestRun | null => {
  const v = parseJson(s);
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.score !== 'number' || typeof o.ticks !== 'number' || typeof o.stars !== 'number' || !isValidLog(o.log)) return null;
  const power = parsePower(o.power) ?? null;
  return { score: o.score, ticks: o.ticks, stars: o.stars, log: o.log, power };
};

type Streak = { last: string; count: number };
export const parseStreak = (s: string | undefined): Streak => {
  const v = parseJson(s);
  if (typeof v === 'object' && v !== null) {
    const o = v as Record<string, unknown>;
    if (typeof o.last === 'string' && typeof o.count === 'number') return { last: o.last, count: o.count };
  }
  return { last: '', count: 0 };
};

export const currentStreak = (s: Streak, day: string): number => (s.last === day || s.last === prevDay(day) ? s.count : 0);

const rankOf = async (kv: KV, day: string, user: string): Promise<number | null> => {
  const r = await kv.zRank(K.board(day), user);
  return r === undefined ? null : r + 1;
};

// ---------------------------------------------------------------- live players

const minuteOf = (now: Date): number => Math.floor(now.getTime() / 60_000);

/** Marks a player as active this minute (buckets expire on their own). */
export const markLive = async (kv: KV, user: string | null, now: Date): Promise<void> => {
  if (!user) return;
  const key = `live:${minuteOf(now)}`;
  await kv.hIncrBy(key, user, 1);
  await kv.expire(key, 300);
};

/** Distinct players active this minute or the one before. */
export const liveCount = async (kv: KV, now: Date): Promise<number> => {
  const m = minuteOf(now);
  const [a, b] = await Promise.all([kv.hGetAll(`live:${m}`), kv.hGetAll(`live:${m - 1}`)]);
  return new Set([...Object.keys(a), ...Object.keys(b)]).size;
};

export const looksFor = async (kv: KV, users: string[]): Promise<(Look | null)[]> => {
  if (users.length === 0) return [];
  const [raw, blocked] = await Promise.all([kv.mGet(users.map(K.look)), kv.mGet(users.map(K.artBlocked))]);
  return raw.map((s, i) => {
    const look = parseLook(parseJson(s));
    // a drawing reported by enough players is never sent to anyone again
    return look && blocked[i] ? { ...look, useArt: false } : look;
  });
};

/** Report another player's pixel drawing. One report per reporter; enough reports hide it. */
export const reportArt = async (kv: KV, reporter: string, body: unknown): Promise<{ type: 'report'; hidden: boolean }> => {
  const target = typeof body === 'object' && body !== null ? (body as Record<string, unknown>).username : null;
  if (typeof target !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/.test(target)) throw new RunRejected('bad username');
  if (target === reporter) throw new RunRejected("you can't report yourself");
  if (!(await kv.get(K.artReport(target, reporter)))) {
    await kv.set(K.artReport(target, reporter), '1');
    const n = await kv.hIncrBy(K.artReports, target, 1);
    if (n >= ART_REPORT_LIMIT) await kv.set(K.artBlocked(target), '1');
  }
  return { type: 'report', hidden: !!(await kv.get(K.artBlocked(target))) };
};

// ---------------------------------------------------------------- today

/** The player finished or skipped the practice run: never show it again, on any device. */
export const markTutorial = async (kv: KV, user: string): Promise<void> => {
  await kv.set(K.tutorial(user), '1');
};

export const getToday = async (kv: KV, user: string | null, now: Date): Promise<TodayResponse> => {
  const day = dayOf(now);
  const daily = courseFor(day);
  const [topRaw, graveRaw, statsRaw] = await Promise.all([
    kv.zRange(K.board(day), 0, TOP_GHOSTS - 1),
    kv.hGetAll(K.grave(day)),
    kv.hGetAll(K.stats(day)),
  ]);
  const topBest = await Promise.all(topRaw.map((m) => kv.get(K.best(day, m.member))));
  const topLooks = await looksFor(kv, topRaw.map((m) => m.member));
  const top: Ghost[] = [];
  topRaw.forEach((m, i) => {
    const b = parseBest(topBest[i]);
    if (b) top.push({ username: m.member, rank: i + 1, score: b.score, stars: b.stars, log: b.log, look: topLooks[i] ?? null });
  });

  await markLive(kv, user, now);
  let me: TodayResponse['me'] = { best: null, rank: null, attempts: 0, streak: 0, bestRankEver: null, tutorialDone: false };
  if (user) {
    const [best, rank, attempts, streak, bestRank, tutorial] = await Promise.all([
      kv.get(K.best(day, user)),
      rankOf(kv, day, user),
      kv.hGet(K.attempts(day), user),
      kv.get(K.streak(user)),
      kv.get(K.bestRank(user)),
      kv.get(K.tutorial(user)),
    ]);
    me = {
      best: parseBest(best),
      rank,
      attempts: Number(attempts ?? 0),
      streak: currentStreak(parseStreak(streak), day),
      bestRankEver: bestRank ? Number(bestRank) : null,
      // anyone who has played a daily before has seen enough: no practice run again
      tutorialDone: !!tutorial || !!streak,
    };
  }

  // your rival: the player just above you, or the slowest finisher if you're not on the board yet
  let rival: Ghost | null = null;
  const boardSize = await kv.zCard(K.board(day));
  const rivalRank = me.rank !== null ? me.rank - 1 : boardSize; // 1-based
  if (rivalRank >= 1 && rivalRank > TOP_GHOSTS) {
    const [m] = await kv.zRange(K.board(day), rivalRank - 1, rivalRank - 1);
    if (m && m.member !== user) {
      const [b, [look]] = await Promise.all([kv.get(K.best(day, m.member)), looksFor(kv, [m.member])]);
      const best = parseBest(b);
      if (best) rival = { username: m.member, rank: rivalRank, score: best.score, stars: best.stars, log: best.log, look: look ?? null };
    }
  }

  return {
    type: 'today',
    rival,
    challenges: await readChallenges(kv, day),
    live: await liveCount(kv, now),
    day,
    worldId: WORLD_ID,
    seed: daily.course.seed,
    twist: daily.course.twist,
    username: user,
    me,
    top,
    graveyard: Object.entries(graveRaw)
      .map(([x, n]) => ({ x: Number(x), n: Number(n) }))
      .filter((g) => Number.isFinite(g.x) && g.n > 0),
    stats: {
      players: Number(statsRaw.players ?? 0),
      attempts: Number(statsRaw.attempts ?? 0),
      finishes: Number(statsRaw.finishes ?? 0),
    },
  };
};

// ---------------------------------------------------------------- runs

export class RunRejected extends Error {}

/**
 * Re-simulates the submitted inputs on the server's copy of today's course and records
 * only the server's result. The client's own claims (time, stars) are never trusted.
 */
export const submitRun = async (kv: KV, user: string, body: unknown, now: Date): Promise<RunResponse> => {
  if (typeof body !== 'object' || body === null) throw new RunRejected('bad request');
  const { day: clientDay, log } = body as Record<string, unknown>;
  const day = runDay(clientDay, now);
  if (!isValidLog(log)) throw new RunRejected('invalid input log');

  const attempts = await kv.hIncrBy(K.attempts(day), user, 1);
  if (attempts > MAX_ATTEMPTS_PER_DAY) throw new RunRejected('too many attempts today');
  await markLive(kv, user, now);

  const { course, parTicks } = courseFor(day);
  const r = replayCourse(course, log);

  // stats, streak, graveyard
  const writes: Promise<unknown>[] = [kv.hIncrBy(K.stats(day), 'attempts', 1)];
  if (attempts === 1) writes.push(kv.hIncrBy(K.stats(day), 'players', 1));
  if (r.finished) writes.push(kv.hIncrBy(K.stats(day), 'finishes', 1));
  if (r.deathX !== null) {
    const bucket = Math.max(0, Math.floor(r.deathX / GRAVE_BUCKET) * GRAVE_BUCKET);
    writes.push(kv.hIncrBy(K.grave(day), String(bucket), 1));
  }
  const streak = parseStreak(await kv.get(K.streak(user)));
  let streakCount = currentStreak(streak, day);
  if (streak.last !== day) {
    streakCount = streak.last === prevDay(day) ? streak.count + 1 : 1;
    writes.push(kv.set(K.streak(user), JSON.stringify({ last: day, count: streakCount })));
  }
  await Promise.all(writes);

  // personal best + board
  let newBest = false;
  const prev = parseBest(await kv.get(K.best(day, user)));
  if (r.finished && r.scoreTicks !== null && (!prev || r.scoreTicks < prev.score)) {
    newBest = true;
    const best: BestRun = { score: r.scoreTicks, ticks: r.ticks, stars: r.stars, log };
    await kv.set(K.best(day, user), JSON.stringify(best));
    await kv.zAdd(K.board(day), user, r.scoreTicks);
  }
  const rank = await rankOf(kv, day, user);
  if (rank !== null) {
    const prevRank = await kv.get(K.bestRank(user));
    if (!prevRank || rank < Number(prevRank)) await kv.set(K.bestRank(user), String(rank));
  }
  const medal = r.scoreTicks !== null ? medalFor(r.scoreTicks, parTicks) : null;
  if (medal) await recordDailyStars(kv, user, day, DAILY_STARS[medal]);
  const coins = await payFor(kv, user, now, {
    kind: 'daily',
    finished: r.finished,
    medal: r.scoreTicks !== null ? medalFor(r.scoreTicks, parTicks) : null,
    stars: r.stars,
    streak: streakCount,
  });
  return {
    type: 'run',
    coins,
    finished: r.finished,
    ticks: r.ticks,
    stars: r.stars,
    score: r.scoreTicks,
    deathX: r.deathX,
    newBest,
    best: newBest ? r.scoreTicks : (prev?.score ?? null),
    rank,
    players: await kv.zCard(K.board(day)),
    streak: streakCount,
  };
};

// ---------------------------------------------------------------- leaderboard

/** Top rows of a sorted-set board plus the viewer's own row (shared by daily and level boards). */
export const readBoard = async (
  kv: KV,
  user: string | null,
  boardKey: string,
  bestKey: (user: string) => string,
  limit = 50,
  parse: (s: string | undefined | null) => BestRun | null = parseBest,
): Promise<{ rows: LeaderboardRow[]; me: LeaderboardRow | null; players: number }> => {
  const raw = await kv.zRange(boardKey, 0, limit - 1);
  const bests = await kv.mGet(raw.map((m) => bestKey(m.member)));
  const looks = await looksFor(kv, raw.map((m) => m.member));
  const rows: LeaderboardRow[] = raw.map((m, i) => ({
    rank: i + 1,
    username: m.member,
    score: m.score,
    stars: parse(bests[i])?.stars ?? 0,
    look: looks[i] ?? null,
    power: parse(bests[i])?.power ?? null,
  }));
  let me: LeaderboardRow | null = null;
  if (user) {
    me = rows.find((r) => r.username === user) ?? null;
    if (!me) {
      const [r, best, [look]] = await Promise.all([kv.zRank(boardKey, user), kv.get(bestKey(user)), looksFor(kv, [user])]);
      const b = parse(best);
      if (r !== undefined && b) me = { rank: r + 1, username: user, score: b.score, stars: b.stars, look: look ?? null, power: b.power ?? null };
    }
  }
  return { rows, me, players: await kv.zCard(boardKey) };
};

export const MAX_CHALLENGES = 6;

/** Registers today's best as a ghost challenge (done when you share it). */
export const addChallenge = async (kv: KV, user: string, now: Date): Promise<void> => {
  await kv.zAdd(K.challenges(dayOf(now)), user, -now.getTime());
};

/** The newest challenges today, each with the challenger's current best run. */
export const readChallenges = async (kv: KV, day: string): Promise<Ghost[]> => {
  const raw = await kv.zRange(K.challenges(day), 0, MAX_CHALLENGES - 1);
  const [bests, looks] = await Promise.all([kv.mGet(raw.map((m) => K.best(day, m.member))), looksFor(kv, raw.map((m) => m.member))]);
  const ranks = await Promise.all(raw.map((m) => rankOf(kv, day, m.member)));
  const out: Ghost[] = [];
  raw.forEach((m, i) => {
    const b = parseBest(bests[i]);
    if (b) out.push({ username: m.member, rank: ranks[i] ?? 0, score: b.score, stars: b.stars, log: b.log, look: looks[i] ?? null });
  });
  return out;
};

/** Board keys: the run that holds a place (`best`) and the sorted set (`board`). */
export type BoardKeys = { board: string; best: string };

/**
 * Saves a run as your best where it beats the old one. Every run counts on the open board
 * ("with powers"); only power-free runs count on the fair board, so a bought power can never
 * outrank a better swinger. Returns whether it was a new personal best on the open board.
 */
export const recordBest = async (
  kv: KV,
  user: string,
  run: BestRun,
  sortScore: number,
  better: (prev: BestRun) => boolean,
  open: BoardKeys,
  fair: BoardKeys,
  parse: (s: string | undefined | null) => BestRun | null = parseBest,
): Promise<boolean> => {
  const save = async (k: BoardKeys): Promise<boolean> => {
    const prev = parse(await kv.get(k.best));
    if (prev && !better(prev)) return false;
    await kv.set(k.best, JSON.stringify(run));
    await kv.zAdd(k.board, user, sortScore);
    return true;
  };
  const newBest = await save(open);
  if (!run.power) await save(fair);
  return newBest;
};

/** Rank on a board (1-based) or null. */
export const rankOn = async (kv: KV, board: string, user: string): Promise<number | null> => {
  const r = await kv.zRank(board, user);
  return r === undefined ? null : r + 1;
};

/** The stored run behind a daily board row (for watching it). */
export const dailyBestKey = (now: Date, user: string): string => K.best(dayOf(now), user);

export const getLeaderboard = async (kv: KV, user: string | null, now: Date, limit = 50, day = dayOf(now)): Promise<LeaderboardResponse> => {
  const b = await readBoard(kv, user, K.board(day), (u) => K.best(day, u), limit);
  return { type: 'leaderboard', day, ...b };
};

// ---------------------------------------------------------------- looks

export const saveLook = async (kv: KV, user: string, body: unknown): Promise<Look> => {
  const look = parseLook(typeof body === 'object' && body !== null ? (body as Record<string, unknown>).look : null);
  if (!look) throw new RunRejected('invalid look');
  await kv.set(K.look(user), JSON.stringify(look));
  return look;
};

export const getLook = async (kv: KV, user: string): Promise<Look | null> => parseLook(parseJson(await kv.get(K.look(user))));

