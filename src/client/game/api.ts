import type { LeaderboardResponse, LookResponse, RunResponse, TodayResponse } from '../../shared/api';
import type { InputLog } from '../../shared/sim';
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

export const fetchToday = (): Promise<TodayResponse | null> => call<TodayResponse>('/api/today', 'today');

export const postRun = (day: string, log: InputLog): Promise<RunResponse | null> =>
  call<RunResponse>('/api/run', 'run', { method: 'POST', body: JSON.stringify({ day, log }) });

export const fetchLeaderboard = (): Promise<LeaderboardResponse | null> => call<LeaderboardResponse>('/api/leaderboard', 'leaderboard');

export const postLook = (look: Look): Promise<LookResponse | null> =>
  call<LookResponse>('/api/look', 'look', { method: 'POST', body: JSON.stringify({ look }) });

export const fetchLook = (): Promise<LookResponse | null> => call<LookResponse>('/api/look', 'look');
