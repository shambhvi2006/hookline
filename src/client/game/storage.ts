import type { InputLog } from '../../shared/sim';

// Per-viewer conveniences only (best run, attempt counts). The server becomes the source
// of truth in Phase 6; every access is wrapped because storage can be blocked in webviews.

export type DayRecord = {
  bestTicks: number | null;
  bestLog: InputLog | null;
  bestSplits: number[] | null;
  bestMaxX: number;
  attempts: number;
  deaths: number[]; // x positions
};

const emptyDay = (): DayRecord => ({ bestTicks: null, bestLog: null, bestSplits: null, bestMaxX: 0, attempts: 0, deaths: [] });

const read = (key: string): unknown => {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
};

const write = (key: string, value: unknown): void => {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage unavailable: progress just isn't remembered
  }
};

export const loadDay = (day: string): DayRecord => {
  const v = read(`hookline:day:${day}`);
  if (typeof v !== 'object' || v === null) return emptyDay();
  return { ...emptyDay(), ...(v as Partial<DayRecord>) };
};

export const saveDay = (day: string, rec: DayRecord): void => {
  // keep the death list bounded
  write(`hookline:day:${day}`, { ...rec, deaths: rec.deaths.slice(-300) });
};

export const loadTotalAttempts = (): number => {
  const v = read('hookline:attempts');
  return typeof v === 'number' ? v : 0;
};

export const saveTotalAttempts = (n: number): void => write('hookline:attempts', n);
