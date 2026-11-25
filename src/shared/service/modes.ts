// Mode level packs on the server: runs are replayed on the same generated level, stars and
// best times are kept per level, and each level has a fastest board. Daily medals add stars too.

import type { BestRun, LeaderboardResponse, ModeRunResponse, StarsResponse } from '../api.ts';
import { LEVELS_PER_MODE, isModeId, modeLevel, starsFor } from '../sim/modes.ts';
import type { ModeId } from '../sim/modes.ts';
import { isValidLog, replayCourse } from '../sim/replay.ts';
import type { KV } from './kv.ts';
import { RunRejected, WORLD_ID, markLive, parseBest, readBoard } from './service.ts';
import { ownedPower, payFor } from './wallet.ts';

export const MAX_MODE_ATTEMPTS = 5000; // per player per level

const K = {
  stars: (user: string) => `stars:${user}`,
  best: (mode: string, i: number, user: string) => `mbest:${mode}:${i}:${user}`,
  board: (mode: string, i: number) => `mlb:${mode}:${i}`,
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
    const prev = parseBest(await kv.get(K.best(mode, index, user)));
    if (!prev || r.ticks < prev.score) {
      const best: BestRun = { score: r.ticks, ticks: r.ticks, stars: 0, log, power };
      await kv.set(K.best(mode, index, user), JSON.stringify(best));
      await kv.zAdd(K.board(mode, index), user, r.ticks);
    }
  }
  const rank = await kv.zRank(K.board(mode, index), user);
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
    rank: rank === undefined ? null : rank + 1,
    players: await kv.zCard(K.board(mode, index)),
  };
};

export const getModeBoard = async (kv: KV, user: string | null, body: unknown): Promise<LeaderboardResponse> => {
  const { mode, index } = levelOf(body);
  const b = await readBoard(kv, user, K.board(mode, index), (u) => K.best(mode, index, u));
  return { type: 'leaderboard', day: '', ...b, mode: { mode, index } };
};
