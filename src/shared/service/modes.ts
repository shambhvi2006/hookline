// Mode level packs on the server: runs are replayed on the same generated level, stars and
// best times are kept per level, and each level has a fastest board. Daily medals add stars too.

import type { BestRun, LeaderboardResponse, ModeRunResponse, StarsResponse } from '../api.ts';
import { LEVELS_PER_MODE, isModeId, modeLevel, starsFor } from '../sim/modes.ts';
import type { ModeId } from '../sim/modes.ts';
import { isValidLog, replayCourse } from '../sim/replay.ts';
import type { KV } from './kv.ts';
import { RunRejected, WORLD_ID, markLive, rankOn, readBoard, recordBest } from './service.ts';
import { ownedPower, payFor } from './wallet.ts';

export const MAX_MODE_ATTEMPTS = 5000; // per player per level

const K = {
  stars: (user: string) => `stars:${user}`,
  /** open board: any run, powers included */
  best: (mode: string, i: number, user: string) => `mbest:${mode}:${i}:${user}`,
  board: (mode: string, i: number) => `mlb:${mode}:${i}`,
  /** fair board: power-free runs only (the default board) */
  fairBest: (mode: string, i: number, user: string) => `mbestf:${mode}:${i}:${user}`,
  fairBoard: (mode: string, i: number) => `mlbf:${mode}:${i}`,
  attempts: (mode: string, i: number) => `matt:${mode}:${i}`,
};

const levelOf = (body: unknown): { mode: ModeId; index: number } => {
  const o = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  const index = typeof o.index === 'number' ? o.index : Number(o.index);
  if (!isModeId(o.mode) || !Number.isInteger(index) || index < 0 || index >= LEVELS_PER_MODE) throw new RunRejected('unknown level');
  return { mode: o.mode, index };
};

/** Stars hash fields: `m:{mode}:{index}` (mode levels) and `d:{day}` (daily medals). */
const summarize = (h: Record<string, string>): Omit<StarsResponse, 'type' | 'saved'> => {
  const levels: Record<string, number> = {};
  let total = 0;
  let daily = 0;
  for (const [f, v] of Object.entries(h)) {
    const n = Math.max(0, Math.min(3, Number(v) || 0));
    total += n;
    if (f.startsWith('m:')) levels[f.slice(2)] = n;
    else daily += n;
  }
  return { total, levels, daily };
};

export const getStars = async (kv: KV, user: string | null): Promise<StarsResponse> => {
  if (!user) return { type: 'stars', total: 0, levels: {}, daily: 0, saved: false };
  return { type: 'stars', ...summarize(await kv.hGetAll(K.stars(user))), saved: true };
};

/** Records daily-medal stars (best per day). Called from the daily run. */
export const recordDailyStars = async (kv: KV, user: string, day: string, stars: number): Promise<void> => {
  const prev = Number((await kv.hGet(K.stars(user), `d:${day}`)) ?? 0);
  if (stars > prev) await kv.hSet(K.stars(user), `d:${day}`, String(stars));
};

export const submitModeRun = async (kv: KV, user: string, body: unknown, now: Date): Promise<ModeRunResponse> => {
  const { mode, index } = levelOf(body);
  const log = (body as Record<string, unknown>).log;
  if (!isValidLog(log)) throw new RunRejected('invalid input log');
  const power = await ownedPower(kv, user, body);
  const attempts = await kv.hIncrBy(K.attempts(mode, index), user, 1);
  if (attempts > MAX_MODE_ATTEMPTS) throw new RunRejected('too many attempts on this level');
  await markLive(kv, user, now);

  const lv = modeLevel(mode, index, WORLD_ID);
  const r = replayCourse(lv.course, log, power);
  const stars = starsFor(lv, r);
  const field = `m:${mode}:${index}`;
  const prevStars = Number((await kv.hGet(K.stars(user), field)) ?? 0);
  const newStars = Math.max(0, stars - prevStars);
  if (newStars > 0) await kv.hSet(K.stars(user), field, String(stars));

  if (r.finished) {
    const best: BestRun = { score: r.ticks, ticks: r.ticks, stars: 0, log, power };
    await recordBest(kv, user, best, r.ticks, (prev) => r.ticks < prev.score, keysFor(mode, index, user, true), keysFor(mode, index, user, false));
  }
  const coins = await payFor(kv, user, now, { kind: 'mode', newStars });
  const all = summarize(await kv.hGetAll(K.stars(user)));
  return {
    type: 'modeRun',
    coins,
    finished: r.finished,
    ticks: r.ticks,
    paints: r.paints,
    cats: r.cats,
    stars,
    best: Math.max(stars, prevStars),
    newStars,
    total: all.total,
    rank: await rankOn(kv, K.fairBoard(mode, index), user),
    players: await kv.zCard(K.fairBoard(mode, index)),
    ranked: !power,
    openRank: await rankOn(kv, K.board(mode, index), user),
  };
};

const keysFor = (mode: string, i: number, user: string, open: boolean) =>
  open ? { board: K.board(mode, i), best: K.best(mode, i, user) } : { board: K.fairBoard(mode, i), best: K.fairBest(mode, i, user) };

/** The stored run behind a board row (for watching it). */
export const modeBestKey = (body: unknown, user: string, open: boolean): string => {
  const { mode, index } = levelOf(body);
  return keysFor(mode, index, user, open).best;
};

export const getModeBoard = async (kv: KV, user: string | null, body: unknown, open = false): Promise<LeaderboardResponse> => {
  const { mode, index } = levelOf(body);
  const b = await readBoard(kv, user, open ? K.board(mode, index) : K.fairBoard(mode, index), (u) => keysFor(mode, index, u, open).best);
  return { type: 'leaderboard', day: '', ...b, mode: { mode, index }, boards: open ? 'open' : 'fair' };
};
