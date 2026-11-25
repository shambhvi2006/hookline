// Endless mode on the server: one city per day (endlessSeed(day)), runs re-simulated here,
// best distance per player on a daily board. Same KV interface as the daily service.

import type { BestRun, EndlessResponse, EndlessRunResponse, Ghost, LeaderboardResponse } from '../api.ts';
import { ENDLESS_MAX_TICKS, Endless, endlessSeed, metres, runEndless } from '../sim/endless.ts';
import { isValidLog } from '../sim/replay.ts';
import type { KV } from './kv.ts';
import { parsePower } from '../sim/powers.ts';
import { ownedPower, payFor } from './wallet.ts';
import { RunRejected, WORLD_ID, dayOf, looksFor, markLive, parseJson, readBoard } from './service.ts';

export const MAX_ENDLESS_ATTEMPTS = 3000;
const TOP_GHOSTS = 2;

const K = {
  best: (day: string, user: string) => `ebest:${day}:${user}`,
  /** score = -metres, so the ascending sorted set puts the farthest first */
  board: (day: string) => `elb:${day}`,
  attempts: (day: string) => `eatt:${day}`,
};

// The city only grows; one per day per server instance.
const cityCache = new Map<string, Endless>();
const cityFor = (day: string): Endless => {
  let e = cityCache.get(day);
  if (!e) {
    e = new Endless(endlessSeed(day), WORLD_ID);
    cityCache.set(day, e);
    if (cityCache.size > 3) cityCache.delete(cityCache.keys().next().value ?? '');
  }
  return e;
};

export const parseEndlessBest = (s: string | undefined | null): BestRun | null => {
  const v = parseJson(s);
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.score !== 'number' || typeof o.ticks !== 'number' || !isValidLog(o.log, ENDLESS_MAX_TICKS)) return null;
  return { score: o.score, ticks: o.ticks, stars: 0, log: o.log, power: parsePower(o.power) ?? null };
};

const rankOf = async (kv: KV, day: string, user: string): Promise<number | null> => {
  const r = await kv.zRank(K.board(day), user);
  return r === undefined ? null : r + 1;
};

export const getEndless = async (kv: KV, user: string | null, now: Date): Promise<EndlessResponse> => {
  const day = dayOf(now);
  const raw = await kv.zRange(K.board(day), 0, TOP_GHOSTS - 1);
  const bests = await kv.mGet(raw.map((m) => K.best(day, m.member)));
  const looks = await looksFor(kv, raw.map((m) => m.member));
  const top: Ghost[] = [];
  raw.forEach((m, i) => {
    const b = parseEndlessBest(bests[i]);
    if (b) top.push({ username: m.member, rank: i + 1, score: b.score, stars: 0, log: b.log, look: looks[i] ?? null, power: b.power ?? null });
  });
  let me: EndlessResponse['me'] = { best: null, rank: null };
  if (user) {
    const [best, rank] = await Promise.all([kv.get(K.best(day, user)), rankOf(kv, day, user)]);
    me = { best: parseEndlessBest(best), rank };
  }
  return { type: 'endless', day, seed: endlessSeed(day), username: user, me, top, players: await kv.zCard(K.board(day)) };
};

/** Re-plays the inputs on the server's copy of today's city; only that distance counts. */
export const submitEndlessRun = async (kv: KV, user: string, body: unknown, now: Date): Promise<EndlessRunResponse> => {
  const day = dayOf(now);
  if (typeof body !== 'object' || body === null) throw new RunRejected('bad request');
  const { day: clientDay, log } = body as Record<string, unknown>;
  if (clientDay !== day) throw new RunRejected('stale day');
  if (!isValidLog(log, ENDLESS_MAX_TICKS)) throw new RunRejected('invalid input log');
  const power = await ownedPower(kv, user, body);
  const attempts = await kv.hIncrBy(K.attempts(day), user, 1);
  if (attempts > MAX_ENDLESS_ATTEMPTS) throw new RunRejected('too many attempts today');
  await markLive(kv, user, now);

  const r = runEndless(cityFor(day), log, undefined, power);
  const m = metres(r.maxX);
  const prev = parseEndlessBest(await kv.get(K.best(day, user)));
  const newBest = m > 0 && (!prev || m > prev.score);
  if (newBest) {
    const best: BestRun = { score: m, ticks: r.ticks, stars: 0, log, power };
    await kv.set(K.best(day, user), JSON.stringify(best));
    await kv.zAdd(K.board(day), user, -m);
  }
  const coins = await payFor(kv, user, now, { kind: 'endless', metres: m });
  return {
    type: 'endlessRun',
    coins,
    metres: m,
    newBest,
    best: newBest ? m : (prev?.score ?? null),
    rank: await rankOf(kv, day, user),
    players: await kv.zCard(K.board(day)),
  };
};

export const getEndlessBoard = async (kv: KV, user: string | null, now: Date, limit = 50): Promise<LeaderboardResponse> => {
  const day = dayOf(now);
  const b = await readBoard(kv, user, K.board(day), (u) => K.best(day, u), limit, parseEndlessBest);
  const fix = <T extends { score: number }>(r: T): T => ({ ...r, score: Math.abs(r.score), stars: 0 });
  return { type: 'leaderboard', day, rows: b.rows.map(fix), me: b.me ? fix(b.me) : null, players: b.players, endless: true };
};
