// Runs the server hasn't confirmed yet. A daily finish or an endless distance that fails to
// reach the server (slow start, no signal, the app was closed) is kept here and sent again on
// the next run or the next visit, so a best score is never lost. One per kind: the best.

import type { InputLog, Power } from '../../shared/sim';
import { postEndlessRun, postRun } from './api';
import { read, write } from './storage';

const KEY = 'hookline:pendingRuns';
const MAX_TRIES = 6;

type Pending = {
  kind: 'daily' | 'endless';
  day: string;
  log: InputLog;
  power: Power | null;
  /** lower is better (daily: score ticks; endless: minus metres) */
  rank: number;
  tries: number;
};

const load = (): Pending[] => {
  const v = read(KEY);
  return Array.isArray(v) ? (v as Pending[]).filter((p) => p && (p.kind === 'daily' || p.kind === 'endless') && Array.isArray(p.log)) : [];
};

/** Keep a run that didn't reach the server (only if it beats the one already waiting). */
export const keepPending = (p: Omit<Pending, 'tries'>): void => {
  const all = load().filter((x) => x.kind !== p.kind || x.day === p.day);
  const old = all.find((x) => x.kind === p.kind);
  if (old && old.rank <= p.rank) return;
  write(KEY, [...all.filter((x) => x.kind !== p.kind), { ...p, tries: 0 }]);
};

let sending = false;

/** Send what is waiting for today; drop older days and runs the server keeps refusing. */
export const flushPending = async (today: string): Promise<void> => {
  if (sending) return;
  sending = true;
  try {
    for (const p of load()) {
      if (p.day !== today) continue;
      const ok = p.kind === 'daily' ? await postRun(p.day, p.log) : await postEndlessRun(p.day, p.log, p.power);
      const rest = load().filter((x) => x.kind !== p.kind);
      if (!ok && p.tries + 1 < MAX_TRIES) rest.push({ ...p, tries: p.tries + 1 });
      write(KEY, rest);
    }
    write(KEY, load().filter((x) => x.day === today));
  } finally {
    sending = false;
  }
};
