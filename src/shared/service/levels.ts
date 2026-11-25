// Community levels on the server: publish (only after the server replays your own clear),
// list, play, and the two boards: fastest per level and hardest levels (lowest clear rate).

import type {
  BestRun,
  Ghost,
  LeaderboardResponse,
  LevelListResponse,
  LevelResponse,
  LevelRunResponse,
  LevelSort,
  LevelStats,
  LevelSummary,
  PublishResponse,
} from '../api.ts';
import { cleanName, levelCourse, levelKey, parseLevel, starterLevel } from '../sim/level.ts';
import type { Level } from '../sim/level.ts';
import { isValidLog, replayCourse } from '../sim/replay.ts';
import type { InputLog } from '../sim/types.ts';
import type { KV } from './kv.ts';
import { ownedPower, payFor } from './wallet.ts';
import { RunRejected, dayOf, looksFor, parseBest, parseJson, rankOn, readBoard, recordBest } from './service.ts';

/** A level is rated on the "hardest" board once it has this many runs from this many players. */
export const MIN_ATTEMPTS = 20;
export const MIN_PLAYERS = 5;
export const MAX_PUBLISH_PER_DAY = 10;
export const MAX_LEVEL_ATTEMPTS = 5000; // per player per level
const LIST_LIMIT = 30;
const TOP_GHOSTS = 2;

const K = {
  doc: (id: string) => `level:${id}`,
  stats: (id: string) => `lvstats:${id}`,
  attempts: (id: string) => `lvatt:${id}`,
  best: (id: string, user: string) => `lvbest:${id}:${user}`,
  board: (id: string) => `lvlb:${id}`,
  /** fair board: power-free runs only (default board, ghosts come from it) */
  fairBest: (id: string, user: string) => `lvbestf:${id}:${user}`,
  fairBoard: (id: string) => `lvlbf:${id}`,
  seq: 'levels:seq',
  published: (day: string) => `lvpub:${day}`,
  list: (sort: LevelSort) => `levels:${sort}`,
};

export type LevelDoc = {
  id: string;
  name: string;
  creator: string;
  created: number;
  postId: string | null;
  level: Level;
  clearLog: InputLog;
  clearTicks: number;
};

/** Creates the Reddit post for a level; injected so tests can run without Reddit. */
export type PostLevel = (doc: { id: string; name: string; creator: string }) => Promise<{ postId: string | null; url: string | null }>;

const keysFor = (id: string, user: string, open: boolean) =>
  open ? { board: K.board(id), best: K.best(id, user) } : { board: K.fairBoard(id), best: K.fairBest(id, user) };
/** The stored run behind a board row (for watching it). */
export const levelBestKey = (id: unknown, user: string, open: boolean): string => {
  if (typeof id !== 'string' || !/^[a-z0-9]{1,12}$/.test(id)) throw new RunRejected('bad level id');
  return keysFor(id, user, open).best;
};

const parseDoc = (s: string | null | undefined): LevelDoc | null => {
  const o = parseJson(s);
  if (typeof o !== 'object' || o === null) return null;
  const d = o as Record<string, unknown>;
  const level = parseLevel(d.level);
  if (typeof d.id !== 'string' || typeof d.name !== 'string' || typeof d.creator !== 'string' || typeof d.created !== 'number') return null;
  if (!level || !isValidLog(d.clearLog) || typeof d.clearTicks !== 'number') return null;
  return {
    id: d.id,
    name: d.name,
    creator: d.creator,
    created: d.created,
    postId: typeof d.postId === 'string' ? d.postId : null,
    level,
    clearLog: d.clearLog,
    clearTicks: d.clearTicks,
  };
};

const toStats = (raw: Record<string, string>): LevelStats => {
  const attempts = Number(raw.attempts ?? 0);
  const players = Number(raw.players ?? 0);
  const clears = Number(raw.clears ?? 0);
  return { attempts, players, clears, clearRate: attempts >= MIN_ATTEMPTS && players >= MIN_PLAYERS ? clears / attempts : null };
};

const summary = (d: LevelDoc, stats: LevelStats): LevelSummary => ({
  id: d.id,
  name: d.name,
  creator: d.creator,
  created: d.created,
  postId: d.postId,
  stats,
});

const loadDoc = async (kv: KV, id: unknown): Promise<LevelDoc> => {
  if (typeof id !== 'string' || !/^[a-z0-9]{1,12}$/.test(id)) throw new RunRejected('bad level id');
  const d = parseDoc(await kv.get(K.doc(id)));
  if (!d) throw new RunRejected('level not found');
  return d;
};

// ---------------------------------------------------------------- publish

export const publishLevel = async (kv: KV, user: string, body: unknown, now: Date, post: PostLevel): Promise<PublishResponse> => {
  if (typeof body !== 'object' || body === null) throw new RunRejected('bad request');
  const b = body as Record<string, unknown>;
  const name = cleanName(b.name);
  if (!name) throw new RunRejected('name must be 3 to 40 characters');
  const level = parseLevel(b.level);
  if (!level) throw new RunRejected('invalid level');
  if (levelKey(level) === levelKey(starterLevel())) throw new RunRejected('change the starter level first');
  if (!isValidLog(b.log)) throw new RunRejected('invalid input log');
  const r = replayCourse(levelCourse(level, name), b.log);
  if (!r.finished) throw new RunRejected('clear your level yourself before publishing');

  const day = dayOf(now);
  const n = await kv.hIncrBy(K.published(day), user, 1);
  if (n > MAX_PUBLISH_PER_DAY) throw new RunRejected('you can publish 10 levels a day');

  const id = (await kv.hIncrBy(K.seq, 'next', 1)).toString(36);
  const created = now.getTime();
  const { postId, url } = await post({ id, name, creator: user });
  const doc: LevelDoc = { id, name, creator: user, created, postId, level, clearLog: b.log, clearTicks: r.ticks };
  await kv.set(K.doc(id), JSON.stringify(doc));
  await Promise.all([kv.zAdd(K.list('new'), id, -created), kv.zAdd(K.list('played'), id, 0)]);
  return { type: 'published', id, postId, url };
};

// ---------------------------------------------------------------- list / get

export const listLevels = async (kv: KV, sortRaw: unknown): Promise<LevelListResponse> => {
  const sort: LevelSort = sortRaw === 'hard' || sortRaw === 'played' ? sortRaw : 'new';
  const ids = (await kv.zRange(K.list(sort), 0, LIST_LIMIT - 1)).map((m) => m.member);
  const [docs, stats] = await Promise.all([kv.mGet(ids.map(K.doc)), Promise.all(ids.map((id) => kv.hGetAll(K.stats(id))))]);
  const levels: LevelSummary[] = [];
  docs.forEach((s, i) => {
    const d = parseDoc(s);
    if (d) levels.push(summary(d, toStats(stats[i] ?? {})));
  });
  return { type: 'levels', sort, levels, minAttempts: MIN_ATTEMPTS, minPlayers: MIN_PLAYERS };
};

export const getLevel = async (kv: KV, user: string | null, id: unknown): Promise<LevelResponse> => {
  const d = await loadDoc(kv, id);
  const [statsRaw, topRaw] = await Promise.all([kv.hGetAll(K.stats(d.id)), kv.zRange(K.fairBoard(d.id), 0, TOP_GHOSTS)]);
  const [topBest, topLooks] = await Promise.all([kv.mGet(topRaw.map((m) => K.fairBest(d.id, m.member))), looksFor(kv, topRaw.map((m) => m.member))]);
  const top: Ghost[] = [];
  topRaw.forEach((m, i) => {
    const b = parseBest(topBest[i]);
    if (b) top.push({ username: m.member, rank: i + 1, score: b.score, stars: b.stars, log: b.log, look: topLooks[i] ?? null, power: b.power ?? null });
  });
  let me: LevelResponse['me'] = { best: null, rank: null };
  if (user) {
    const [best, rank] = await Promise.all([kv.get(K.best(d.id, user)), rankOn(kv, K.fairBoard(d.id), user)]);
    me = { best: parseBest(best), rank };
  }
  return {
    type: 'level',
    ...summary(d, toStats(statsRaw)),
    level: d.level,
    clearLog: d.clearLog,
    clearTicks: d.clearTicks,
    username: user,
    me,
    top,
  };
};

// ---------------------------------------------------------------- runs

/** Replays a run on the level. Creator runs count for the fastest board but not for difficulty. */
export const submitLevelRun = async (kv: KV, user: string, id: unknown, body: unknown, now: Date = new Date()): Promise<LevelRunResponse> => {
  const d = await loadDoc(kv, id);
  const log = typeof body === 'object' && body !== null ? (body as Record<string, unknown>).log : null;
  if (!isValidLog(log)) throw new RunRejected('invalid input log');
  const power = await ownedPower(kv, user, body);
  const attempts = await kv.hIncrBy(K.attempts(d.id), user, 1);
  if (attempts > MAX_LEVEL_ATTEMPTS) throw new RunRejected('too many attempts on this level');

  const r = replayCourse(levelCourse(d.level, d.name), log, power);

  if (user !== d.creator) {
    const writes: Promise<number>[] = [kv.hIncrBy(K.stats(d.id), 'attempts', 1)];
    if (attempts === 1) writes.push(kv.hIncrBy(K.stats(d.id), 'players', 1));
    if (r.finished) writes.push(kv.hIncrBy(K.stats(d.id), 'clears', 1));
    await Promise.all(writes);
  }
  const stats = toStats(await kv.hGetAll(K.stats(d.id)));
  if (user !== d.creator) {
    await kv.zAdd(K.list('played'), d.id, -stats.players);
    // hardest first = lowest clear rate; more attempts breaks ties
    if (stats.clearRate !== null) await kv.zAdd(K.list('hard'), d.id, Math.round(stats.clearRate * 1e6) * 1e6 - Math.min(stats.attempts, 999_999));
  }

  let newBest = false;
  const score = r.scoreTicks;
  if (r.finished && score !== null) {
    const best: BestRun = { score, ticks: r.ticks, stars: r.stars, log, power };
    newBest = await recordBest(kv, user, best, score, (prev) => score < prev.score, keysFor(d.id, user, true), keysFor(d.id, user, false));
  }
  const coins = await payFor(kv, user, now, { kind: 'level', id: d.id, cleared: r.finished, ownLevel: user === d.creator });
  return {
    type: 'levelRun',
    coins,
    finished: r.finished,
    ticks: r.ticks,
    stars: r.stars,
    score: r.scoreTicks,
    newBest,
    rank: await rankOn(kv, K.fairBoard(d.id), user),
    players: await kv.zCard(K.fairBoard(d.id)),
    ranked: !power,
    openRank: await rankOn(kv, K.board(d.id), user),
    stats,
  };
};

export const getLevelBoard = async (kv: KV, user: string | null, id: unknown, open = false): Promise<LeaderboardResponse> => {
  const d = await loadDoc(kv, id);
  const b = await readBoard(kv, user, open ? K.board(d.id) : K.fairBoard(d.id), (u) => keysFor(d.id, u, open).best);
  return { type: 'leaderboard', day: '', ...b, level: { id: d.id, name: d.name, creator: d.creator }, boards: open ? 'open' : 'fair' };
};
