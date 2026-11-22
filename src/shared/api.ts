// Request/response shapes shared by client and server.
import type { InputLog, Twist } from './sim/types.ts';
import type { Look } from './swinger.ts';

export type BestRun = {
  /** finish ticks minus star bonus: what the board ranks (lower is better) */
  score: number;
  ticks: number;
  stars: number;
  log: InputLog;
};

export type Ghost = { username: string; rank: number; score: number; stars: number; log: InputLog; look: Look | null };

export type TodayResponse = {
  type: 'today';
  day: string;
  worldId: string;
  seed: number;
  twist: Twist;
  /** null when not logged in: you can play, but runs aren't saved */
  username: string | null;
  me: { best: BestRun | null; rank: number | null; attempts: number; streak: number; bestRankEver: number | null };
  /** fastest players today (with input logs so their ghosts can be replayed) */
  top: Ghost[];
  /** where people died today: bucket start x → count */
  graveyard: { x: number; n: number }[];
  stats: { players: number; attempts: number; finishes: number };
};

export type RunRequest = { day: string; log: InputLog };

export type RunResponse = {
  type: 'run';
  /** what the server got when it replayed your inputs (this is what counts) */
  finished: boolean;
  ticks: number;
  stars: number;
  score: number | null;
  deathX: number | null;
  newBest: boolean;
  best: number | null;
  rank: number | null;
  players: number;
  streak: number;
};

export type LeaderboardRow = { rank: number; username: string; score: number; stars: number; look: Look | null };

export type LeaderboardResponse = {
  type: 'leaderboard';
  day: string;
  rows: LeaderboardRow[];
  me: LeaderboardRow | null;
  players: number;
};

export type LookResponse = { type: 'look'; look: Look | null };

export type ErrorResponse = { type: 'error'; message: string };
