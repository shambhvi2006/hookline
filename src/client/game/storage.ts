import type { InputLog, Power } from '../../shared/sim';
import { DEFAULT_LOOK, parseLook } from '../../shared/swinger';
import type { Look, Progress } from '../../shared/swinger';

// Per-viewer conveniences only (best run, attempt counts). The server becomes the source
// of truth in Phase 6; every access is wrapped because storage can be blocked in webviews.

export type DayRecord = {
  bestTicks: number | null;
  bestLog: InputLog | null;
  bestSplits: number[] | null;
  bestMaxX: number;
  attempts: number;
  deaths: number[]; // x positions
  /** star pickups found on any attempt today (indices into course.pickups) */
  starsFound: number[];
  /** best score (finish ticks minus star bonus) */
  bestScore: number | null;
  /** the power used on the best run (Endless and levels) */
  bestPower: Power | null;
};

export const emptyDay = (): DayRecord => ({
  bestTicks: null,
  bestLog: null,
  bestSplits: null,
  bestMaxX: 0,
  attempts: 0,
  deaths: [],
  starsFound: [],
  bestScore: null,
  bestPower: null,
});

export const read = (key: string): unknown => {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
};

export const write = (key: string, value: unknown): void => {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage unavailable: progress just isn't remembered
  }
};

export const loadDay = (day: string): DayRecord => {
  const v = read(`hookline:day:v2:${day}`);
  if (typeof v !== 'object' || v === null) return emptyDay();
  return { ...emptyDay(), ...(v as Partial<DayRecord>) };
};

export const saveDay = (day: string, rec: DayRecord): void => {
  // keep the death list bounded
  write(`hookline:day:v2:${day}`, { ...rec, deaths: rec.deaths.slice(-300) });
};

export const loadTotalAttempts = (): number => {
  const v = read('hookline:attempts');
  return typeof v === 'number' ? v : 0;
};

export const saveTotalAttempts = (n: number): void => write('hookline:attempts', n);

// ---------------------------------------------------------------- swinger + progress

export const loadLook = (): Look => parseLook(read('hookline:look')) ?? DEFAULT_LOOK;
export const saveLook = (look: Look): void => write('hookline:look', look);

type StoredProgress = { finishes: number; totalDeaths: number; days: string[]; goldDays: string[]; starDays: string[]; bestEndless: number };

const loadStored = (): StoredProgress => {
  const v = read('hookline:progress');
  const o = typeof v === 'object' && v !== null ? (v as Partial<StoredProgress>) : {};
  return {
    finishes: typeof o.finishes === 'number' ? o.finishes : 0,
    totalDeaths: typeof o.totalDeaths === 'number' ? o.totalDeaths : 0,
    days: Array.isArray(o.days) ? o.days.filter((d): d is string => typeof d === 'string') : [],
    goldDays: Array.isArray(o.goldDays) ? o.goldDays.filter((d): d is string => typeof d === 'string') : [],
    starDays: Array.isArray(o.starDays) ? o.starDays.filter((d): d is string => typeof d === 'string') : [],
    bestEndless: typeof o.bestEndless === 'number' ? o.bestEndless : 0,
  };
};

/** Consecutive days played, ending today or yesterday. */
const streakOf = (days: string[], today: string): number => {
  const set = new Set(days);
  const dayMs = 86_400_000;
  let t = Date.parse(today);
  if (!set.has(today)) t -= dayMs;
  let n = 0;
  while (set.has(new Date(t).toISOString().slice(0, 10))) {
    n++;
    t -= dayMs;
  }
  return n;
};

export const loadProgress = (today: string): Progress => {
  const s = loadStored();
  const rank = read('hookline:bestRank');
  const streak = read('hookline:serverStreak');
  return {
    finishes: s.finishes,
    totalDeaths: s.totalDeaths,
    streak: Math.max(streakOf(s.days, today), typeof streak === 'number' ? streak : 0),
    bestRank: typeof rank === 'number' ? rank : null,
    golds: s.goldDays.length,
    allStarDays: s.starDays.length,
    bestEndless: s.bestEndless,
  };
};

/** Achievements that unlock skies: a gold medal today, every star today, a new endless best. */
export const recordAchievement = (a: { goldDay?: string | undefined; starDay?: string | undefined; endless?: number | undefined }): void => {
  const s = loadStored();
  if (a.goldDay && !s.goldDays.includes(a.goldDay)) s.goldDays = [...s.goldDays.slice(-60), a.goldDay];
  if (a.starDay && !s.starDays.includes(a.starDay)) s.starDays = [...s.starDays.slice(-60), a.starDay];
  if (a.endless !== undefined && a.endless > s.bestEndless) s.bestEndless = a.endless;
  write('hookline:progress', s);
};

/** Server facts that unlock items (best daily rank ever, current streak). */
export const saveServerProgress = (bestRank: number | null, streak: number): void => {
  const prev = read('hookline:bestRank');
  if (bestRank !== null && (typeof prev !== 'number' || bestRank < prev)) write('hookline:bestRank', bestRank);
  write('hookline:serverStreak', streak);
};

export const loadHideArt = (): boolean => read('hookline:hideArt') === true;
export const saveHideArt = (v: boolean): void => write('hookline:hideArt', v);

/** Players whose drawings you reported: always shown as their plain swinger for you. */
export const loadHiddenArtists = (): string[] => {
  const v = read('hookline:hiddenArtists');
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(-500) : [];
};
export const hideArtist = (user: string): void => {
  const list = loadHiddenArtists();
  if (!list.includes(user)) write('hookline:hiddenArtists', [...list, user]);
};

export const recordRun = (today: string, finished: boolean): void => {
  const s = loadStored();
  if (finished) s.finishes++;
  else s.totalDeaths++;
  if (!s.days.includes(today)) s.days = [...s.days.slice(-60), today];
  write('hookline:progress', s);
};

export const hasSeenHowTo = (): boolean => read('hookline:practice:v1') === true;
export const markHowToSeen = (): void => {
  write('hookline:practice:v1', true);
  // the server remembers it too: Reddit's webview doesn't always keep localStorage
  void fetch('/api/tutorial', { method: 'POST' }).catch(() => undefined);
};
/** The server says this player is past the practice run (keep it locally, no request). */
export const knowHowToSeen = (): void => write('hookline:practice:v1', true);

/** Drops per-day records (daily and endless) older than `keepDays`: they keep each day's best
 *  input log, so without this the storage quota would fill up over months of play. */
export const pruneOldDays = (today: string, keepDays = 10): void => {
  try {
    const cutoff = new Date(Date.parse(today) - keepDays * 86_400_000).toISOString().slice(0, 10);
    const old: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      const m = k ? /^hookline:day:v2:(?:endless-)?(\d{4}-\d{2}-\d{2})$/.exec(k) : null;
      if (k && m && m[1]! < cutoff) old.push(k);
    }
    for (const k of old) window.localStorage.removeItem(k);
  } catch {
    // storage unavailable
  }
};

// ---------------------------------------------------------------- mode demos

const DEMO_KEY = 'hookline:demoSeen';
/** Whether the how-it-works demo for a pack has been shown (it plays once, then from "?"). */
export const demoSeen = (mode: string): boolean => {
  const v = read(DEMO_KEY);
  return Array.isArray(v) && v.includes(mode);
};
export const markDemoSeen = (mode: string): void => {
  const v = read(DEMO_KEY);
  const list = Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  if (!list.includes(mode)) write(DEMO_KEY, [...list, mode]);
};
