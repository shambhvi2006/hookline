import type {
  SplashResponse,
  EndlessResponse,
  EndlessRunResponse,
  LeaderboardResponse,
  WatchResponse,
  LevelListResponse,
  LevelResponse,
  LevelRunResponse,
  LevelSort,
  LookResponse,
  PublishRequest,
  PublishResponse,
  RunResponse,
  TodayResponse,
  WeeklyResponse,
  WeeklyRunResponse,
  ModeRunResponse,
} from '../../shared/api';
import type { InputLog, Power } from '../../shared/sim';
import type { Look } from '../../shared/swinger';

// Thin fetch helpers. Every call fails soft (returns null): the game must keep working
// with no server (local preview, flaky network) and must never wait on a request to restart.

const TIMEOUT_MS = 8000;

const call = async <T extends { type: string }>(path: string, type: T['type'], init?: RequestInit): Promise<T | null> => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(path, { ...init, signal: ctrl.signal, headers: { 'content-type': 'application/json' } });
    if (!res.ok) return null;
    const data: unknown = await res.json();
    return typeof data === 'object' && data !== null && (data as { type?: unknown }).type === type ? (data as T) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

export const reportArt = (username: string): Promise<{ type: 'report'; hidden: boolean } | null> =>
  call<{ type: 'report'; hidden: boolean }>('/api/report-art', 'report', { method: 'POST', body: JSON.stringify({ username }) });

/** Shares your verified result as a comment on this post. Reports the server's reason when it says no. */
export const shareResult = async (body: { kind: 'daily' | 'endless'; levels?: string }): Promise<{ ok: true } | { error: string }> => {
  try {
    const res = await fetch('/api/share', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (res.ok) return { ok: true };
    const data = (await res.json().catch(() => null)) as { message?: unknown } | null;
    return { error: typeof data?.message === 'string' ? data.message : `server said ${res.status}` };
  } catch {
    return { error: "can't reach the server (sharing works inside Reddit)" };
  }
};

export const fetchSplash = (): Promise<SplashResponse | null> => call<SplashResponse>('/api/splash', 'splash');

export const fetchToday = (): Promise<TodayResponse | null> => call<TodayResponse>('/api/today', 'today');

export const postRun = (day: string, log: InputLog): Promise<RunResponse | null> =>
  call<RunResponse>('/api/run', 'run', { method: 'POST', body: JSON.stringify({ day, log }) });

export const fetchLeaderboard = (): Promise<LeaderboardResponse | null> => call<LeaderboardResponse>('/api/leaderboard', 'leaderboard');

export const postLook = (look: Look): Promise<LookResponse | null> =>
  call<LookResponse>('/api/look', 'look', { method: 'POST', body: JSON.stringify({ look }) });

export const fetchLook = (): Promise<LookResponse | null> => call<LookResponse>('/api/look', 'look');

// ---------------------------------------------------------------- endless

export const fetchEndless = (): Promise<EndlessResponse | null> => call<EndlessResponse>('/api/endless', 'endless');

export const postEndlessRun = (day: string, log: InputLog, power: Power | null): Promise<EndlessRunResponse | null> =>
  call<EndlessRunResponse>('/api/endless/run', 'endlessRun', { method: 'POST', body: JSON.stringify({ day, log, power }) });

export const fetchEndlessBoard = (open = false): Promise<LeaderboardResponse | null> =>
  call<LeaderboardResponse>(`/api/endless/leaderboard${open ? '?board=open' : ''}`, 'leaderboard');

// ---------------------------------------------------------------- community levels

export const fetchLevels = (sort: LevelSort): Promise<LevelListResponse | null> => call<LevelListResponse>(`/api/levels?sort=${sort}`, 'levels');

export const fetchLevel = (id: string): Promise<LevelResponse | null> => call<LevelResponse>(`/api/levels/${encodeURIComponent(id)}`, 'level');

export const postLevelRun = (id: string, log: InputLog, power: Power | null): Promise<LevelRunResponse | null> =>
  call<LevelRunResponse>(`/api/levels/${encodeURIComponent(id)}/run`, 'levelRun', { method: 'POST', body: JSON.stringify({ log, power }) });

export const fetchLevelBoard = (id: string, open = false): Promise<LeaderboardResponse | null> =>
  call<LeaderboardResponse>(`/api/levels/${encodeURIComponent(id)}/leaderboard${open ? '?board=open' : ''}`, 'leaderboard');

/** Publishing shows the server's reason when it says no, so this one reports errors. */
export const publishLevel = async (req: PublishRequest): Promise<{ ok: PublishResponse } | { error: string }> => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch('/api/levels', { method: 'POST', body: JSON.stringify(req), signal: ctrl.signal, headers: { 'content-type': 'application/json' } });
    const data: unknown = await res.json().catch(() => null);
    const o = typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {};
    if (res.ok && o.type === 'published') return { ok: data as PublishResponse };
    return { error: typeof o.message === 'string' ? o.message : "can't reach the server (publishing works inside Reddit)" };
  } catch {
    return { error: "can't reach the server (publishing works inside Reddit)" };
  } finally {
    clearTimeout(timer);
  }
};

// ---------------------------------------------------------------- weekly boss

export const fetchWeekly = (): Promise<WeeklyResponse | null> => call<WeeklyResponse>('/api/weekly', 'weekly');

export const postWeeklyRun = (week: string, log: InputLog): Promise<WeeklyRunResponse | null> =>
  call<WeeklyRunResponse>('/api/weekly/run', 'weeklyRun', { method: 'POST', body: JSON.stringify({ week, log }) });

export const fetchWeeklyBoard = (): Promise<LeaderboardResponse | null> => call<LeaderboardResponse>('/api/weekly/leaderboard', 'leaderboard');

// ---------------------------------------------------------------- modes

export const postModeRun = (mode: string, index: number, log: InputLog, power: Power | null): Promise<ModeRunResponse | null> =>
  call<ModeRunResponse>('/api/modes/run', 'modeRun', { method: 'POST', body: JSON.stringify({ mode, index, log, power }) });

export const fetchModeBoard = (mode: string, index: number, open = false): Promise<LeaderboardResponse | null> =>
  call<LeaderboardResponse>(`/api/modes/leaderboard?mode=${encodeURIComponent(mode)}&index=${index}${open ? '&board=open' : ''}`, 'leaderboard');

// ---------------------------------------------------------------- watch a run

export type WatchRef =
  | { kind: 'daily' }
  | { kind: 'weekly' }
  | { kind: 'endless'; open: boolean }
  | { kind: 'mode'; mode: string; index: number; open: boolean }
  | { kind: 'level'; id: string; open: boolean };

export const fetchWatch = (ref: WatchRef, user: string): Promise<WatchResponse | null> => {
  const q = new URLSearchParams({ kind: ref.kind, user });
  if ('open' in ref && ref.open) q.set('open', '1');
  if (ref.kind === 'mode') {
    q.set('mode', ref.mode);
    q.set('index', String(ref.index));
  }
  if (ref.kind === 'level') q.set('id', ref.id);
  return call<WatchResponse>(`/api/watch?${q.toString()}`, 'watch');
};
