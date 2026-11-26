// Request/response shapes shared by client and server.
import type { Level } from './sim/level.ts';
import type { InputLog, Twist } from './sim/types.ts';
import type { Look } from './swinger.ts';
import type { Power } from './sim/powers.ts';
import type { Wallet } from './wallet.ts';

export type BestRun = {
  /** finish ticks minus star bonus: what the board ranks (lower is better) */
  score: number;
  ticks: number;
  stars: number;
  log: InputLog;
  /** the power used (Endless and levels only) */
  power?: Power | null;
};

export type Ghost = { username: string; rank: number; score: number; stars: number; log: InputLog; look: Look | null; power?: Power | null };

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
  /** the player just above you on the board (or the slowest finisher if you haven't finished) */
  rival: Ghost | null;
  /** ghost challenges shared today (newest first): race one from the game */
  challenges: Ghost[];
  /** logged-in players active in the last couple of minutes */
  live: number;
};

export type RunRequest = { day: string; log: InputLog };

// ---------------------------------------------------------------- modes and stars

/** Your stars: per mode level (`mode:index`) and the total (daily medals included). */
export type StarsResponse = { type: 'stars'; total: number; levels: Record<string, number>; daily: number; saved: boolean };

export type ModeRunResponse = {
  type: 'modeRun';
  coins?: CoinsInfo;
  finished: boolean;
  ticks: number;
  paints: number;
  cats: number;
  /** stars this run earned, and your best on the level */
  stars: number;
  best: number;
  newStars: number;
  total: number;
  rank: number | null;
  players: number;
  /** false when the run used a power: it only counts on the open ("with powers") board; `rank` is the fair board */
  ranked?: boolean;
  openRank?: number | null;
};

// ---------------------------------------------------------------- weekly boss

export type WeeklyResponse = {
  type: 'weekly';
  /** the Monday that starts this boss week (its id) */
  week: string;
  name: string;
  twist: Twist;
  /** ms until the week ends (when the response was made) */
  endsInMs: number;
  username: string | null;
  me: { best: BestRun | null; rank: number | null; attempts: number };
  top: Ghost[];
  stats: { players: number; attempts: number; finishes: number };
};

export type WeeklyRunResponse = {
  type: 'weeklyRun';
  coins?: CoinsInfo;
  finished: boolean;
  ticks: number;
  stars: number;
  score: number | null;
  newBest: boolean;
  best: number | null;
  rank: number | null;
  players: number;
};

export type RunResponse = {
  type: 'run';
  coins?: CoinsInfo;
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

export type LeaderboardRow = { rank: number; username: string; score: number; stars: number; look: Look | null; power?: Power | null };

export type LeaderboardResponse = {
  type: 'leaderboard';
  day: string;
  rows: LeaderboardRow[];
  me: LeaderboardRow | null;
  players: number;
  /** set for a community level's board */
  level?: { id: string; name: string; creator: string };
  /** endless board: `score` is metres (higher is better) */
  endless?: boolean;
  /** weekly boss board */
  weekly?: { week: string; name: string };
  /** a mode level's board */
  mode?: { mode: string; index: number };
  /**
   * Boards where powers are allowed come in two: 'fair' (power-free runs only, the default)
   * and 'open' (any run). Absent on power-free boards (daily, boss).
   */
  boards?: 'fair' | 'open';
};

/** A stored run behind a board row, to watch it play back. */
export type WatchResponse = { type: 'watch'; username: string; score: number; ticks: number; stars: number; log: InputLog; power: Power | null; look: Look | null };

// ---------------------------------------------------------------- endless

/** Endless ghosts and bests use BestRun with `score` = metres. */
export type EndlessResponse = {
  type: 'endless';
  day: string;
  seed: number;
  username: string | null;
  me: { best: BestRun | null; rank: number | null };
  /** farthest today, with logs for ghosts */
  top: Ghost[];
  players: number;
};

/** Coins paid for a verified run. */
export type CoinsInfo = { earned: number; reasons: string[]; total: number };

export type WalletResponse = { type: 'wallet'; wallet: Wallet; saved: boolean };

export type EndlessRunResponse = {
  type: 'endlessRun';
  coins?: CoinsInfo;
  /** what the server got when it replayed your inputs */
  metres: number;
  newBest: boolean;
  best: number | null;
  rank: number | null;
  players: number;
  /** false when the run used a power: it only counts on the open ("with powers") board; `rank` is the fair board */
  ranked?: boolean;
  openRank?: number | null;
};

export type LookResponse = { type: 'look'; look: Look | null };

export type ErrorResponse = { type: 'error'; message: string };

// ---------------------------------------------------------------- community levels

export type LevelSort = 'new' | 'hard' | 'played';

export type LevelStats = {
  /** runs by players other than the creator */
  attempts: number;
  players: number;
  clears: number;
  /** clears / attempts, or null until the level has enough plays to be rated */
  clearRate: number | null;
};

export type LevelSummary = { id: string; name: string; creator: string; created: number; postId: string | null; stats: LevelStats };

export type LevelResponse = LevelSummary & {
  type: 'level';
  level: Level;
  /** the creator's own clear: shown as the "creator" ghost */
  clearLog: InputLog;
  clearTicks: number;
  username: string | null;
  me: { best: BestRun | null; rank: number | null };
  top: Ghost[];
};

export type LevelListResponse = { type: 'levels'; sort: LevelSort; levels: LevelSummary[]; minAttempts: number; minPlayers: number };

export type PublishRequest = { name: string; level: Level; log: InputLog };
export type PublishResponse = { type: 'published'; id: string; postId: string | null; url: string | null };

export type LevelRunResponse = {
  type: 'levelRun';
  coins?: CoinsInfo;
  finished: boolean;
  ticks: number;
  stars: number;
  score: number | null;
  newBest: boolean;
  rank: number | null;
  players: number;
  /** false when the run used a power: it only counts on the open ("with powers") board; `rank` is the fair board */
  ranked?: boolean;
  openRank?: number | null;
  stats: LevelStats;
};

// ---------------------------------------------------------------- feed card + daily post

export type SplashResponse = {
  type: 'splash';
  day: string;
  twist: Twist;
  players: number;
  /** today's fastest (score in ticks) */
  leader: { username: string; score: number } | null;
  /** today's farthest in endless (metres) */
  endlessLeader: { username: string; metres: number } | null;
  /** the level that has killed the most players today */
  deadliest: { level: number; name: string; deaths: number } | null;
  /** null when logged out */
  me: { streak: number; rank: number | null } | null;
  /** logged-in players active in the last couple of minutes */
  live: number;
};

/** postData of a daily post (community level posts carry `levelId` instead). */
export type DailyPostData = { kind: 'daily'; day: string };
