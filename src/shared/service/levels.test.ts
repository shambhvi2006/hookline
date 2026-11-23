import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryKV } from './kv.ts';
import { MIN_ATTEMPTS, getLevel, getLevelBoard, listLevels, publishLevel, submitLevelRun } from './levels.ts';
import type { PostLevel } from './levels.ts';
import { RunRejected } from './service.ts';
import { levelCourse, starterLevel } from '../sim/level.ts';
import type { Level } from '../sim/level.ts';
import { solve } from '../sim/solver.ts';
import type { InputLog } from '../sim/types.ts';

const NOW = new Date('2026-11-25T15:00:00Z');
const posts: string[] = [];
const fakePost: PostLevel = async ({ id, name }) => {
  posts.push(name);
  return { postId: `t3_${id}`, url: `https://reddit.test/${id}` };
};
/** The starter plus a star: different from the starter, still clearable. */
const myLevel = (): Level => ({ ...starterLevel(), things: [...starterLevel().things, { kind: 'star', x: 1700, y: 300 }] });
const clear = (lvl: Level): InputLog => {
  const s = solve(levelCourse(lvl));
  assert.ok(s.solved);
  return s.log;
};
const fall: InputLog = [{ t: 1, hold: false, choice: 'auto' }];

void test('publishing needs your own clear, which the server replays', async () => {
  const kv = new MemoryKV();
  const lvl = myLevel();
  await assert.rejects(publishLevel(kv, 'ann', { name: 'Sky Steps', level: lvl, log: fall }, NOW, fakePost), /clear your level/);
  await assert.rejects(publishLevel(kv, 'ann', { name: 'x', level: lvl, log: clear(lvl) }, NOW, fakePost), RunRejected);
  await assert.rejects(publishLevel(kv, 'ann', { name: 'Starter', level: starterLevel(), log: clear(starterLevel()) }, NOW, fakePost), /starter/);
  const r = await publishLevel(kv, 'ann', { name: '  Sky   Steps ', level: lvl, log: clear(lvl) }, NOW, fakePost);
  assert.equal(r.postId, `t3_${r.id}`);
  assert.equal(posts.at(-1), 'Sky Steps');
  const list = await listLevels(kv, 'new');
  assert.equal(list.levels.length, 1);
  assert.equal(list.levels[0]!.name, 'Sky Steps');
  assert.equal(list.levels[0]!.creator, 'ann');
  const got = await getLevel(kv, 'bo', r.id);
  assert.deepEqual(got.level, lvl);
  assert.equal(got.me.best, null);
});

void test("runs are replayed; the creator's runs don't count toward difficulty", async () => {
  const kv = new MemoryKV();
  const lvl = myLevel();
  const log = clear(lvl);
  const { id } = await publishLevel(kv, 'ann', { name: 'Sky Steps', level: lvl, log }, NOW, fakePost);
  await submitLevelRun(kv, 'ann', id, { log: fall });
  const r1 = await submitLevelRun(kv, 'bo', id, { log: fall });
  assert.equal(r1.finished, false);
  const r2 = await submitLevelRun(kv, 'bo', id, { log });
  assert.equal(r2.finished, true);
  assert.equal(r2.rank, 1);
  assert.deepEqual([r2.stats.attempts, r2.stats.players, r2.stats.clears], [2, 1, 1]);
  assert.equal(r2.stats.clearRate, null); // not enough plays to rate yet
  const board = await getLevelBoard(kv, 'bo', id);
  assert.equal(board.rows[0]?.username, 'bo');
  assert.equal(board.level?.name, 'Sky Steps');
  await assert.rejects(submitLevelRun(kv, 'bo', 'nope', { log }), /not found/);
  await assert.rejects(submitLevelRun(kv, 'bo', '../x', { log }), /bad level id/);
});

void test('the hardest board ranks rated levels by lowest clear rate', async () => {
  const kv = new MemoryKV();
  const a = myLevel();
  const b: Level = { ...myLevel(), things: [{ kind: 'star', x: 600, y: 300 }] };
  const la = clear(a);
  const lb = clear(b);
  const A = await publishLevel(kv, 'ann', { name: 'Easy One', level: a, log: la }, NOW, fakePost);
  const B = await publishLevel(kv, 'cy', { name: 'Hard One', level: b, log: lb }, NOW, fakePost);
  const players = ['p1', 'p2', 'p3', 'p4', 'p5'];
  for (let i = 0; i < MIN_ATTEMPTS; i++) {
    const p = players[i % players.length]!;
    await submitLevelRun(kv, p, A.id, { log: i % 2 ? la : fall }); // 50% clear
    await submitLevelRun(kv, p, B.id, { log: i % 5 ? fall : lb }); // 20% clear
  }
  const hard = await listLevels(kv, 'hard');
  assert.deepEqual(
    hard.levels.map((l) => l.name),
    ['Hard One', 'Easy One'],
  );
  assert.equal(hard.levels[0]!.stats.clearRate, 0.2);
  const played = await listLevels(kv, 'played');
  assert.equal(played.levels.length, 2);
});

void test('publishing is rate limited per day', async () => {
  const kv = new MemoryKV();
  const lvl = myLevel();
  const log = clear(lvl);
  for (let i = 0; i < 10; i++) await publishLevel(kv, 'dee', { name: `Level ${i}`, level: lvl, log }, NOW, fakePost);
  await assert.rejects(publishLevel(kv, 'dee', { name: 'One more', level: lvl, log }, NOW, fakePost), /10 levels/);
});
