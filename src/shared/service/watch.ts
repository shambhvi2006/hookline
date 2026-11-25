// Watch a run from a board: the stored input log behind a row, so the client can play it back
// on the same course (the sim is deterministic, so it looks exactly like the real run).

import type { BestRun, WatchResponse } from '../api.ts';
import type { KV } from './kv.ts';
import { endlessBestKey, parseEndlessBest } from './endless.ts';
import { levelBestKey } from './levels.ts';
import { modeBestKey } from './modes.ts';
import { RunRejected, dailyBestKey, looksFor, parseBest } from './service.ts';
import { weeklyBestKey } from './weekly.ts';

export type WatchQuery = { kind?: string; user?: string; open?: string; id?: string; mode?: string; index?: string };

export const getWatch = async (kv: KV, q: WatchQuery, now: Date): Promise<WatchResponse> => {
  const user = q.user;
  if (typeof user !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/.test(user)) throw new RunRejected('bad username');
  const open = q.open === '1';
  let key: string;
  let parse: (s: string | null | undefined) => BestRun | null = parseBest;
  switch (q.kind) {
    case 'daily':
      key = dailyBestKey(now, user);
      break;
    case 'weekly':
      key = weeklyBestKey(now, user);
      break;
    case 'endless':
      key = endlessBestKey(now, user, open);
      parse = parseEndlessBest;
      break;
    case 'mode':
      key = modeBestKey({ mode: q.mode, index: Number(q.index) }, user, open);
      break;
    case 'level':
      key = levelBestKey(q.id, user, open);
      break;
    default:
      throw new RunRejected('unknown board');
  }
  const best = parse(await kv.get(key));
  if (!best) throw new RunRejected('run not found');
  const [look] = await looksFor(kv, [user]);
  return { type: 'watch', username: user, score: best.score, ticks: best.ticks, stars: best.stars, log: best.log, power: best.power ?? null, look: look ?? null };
};
