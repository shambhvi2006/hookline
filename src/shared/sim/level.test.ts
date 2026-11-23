import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanName, levelCourse, parseLevel, starterLevel } from './level.ts';
import { replayCourse } from './replay.ts';
import { solve } from './solver.ts';

void test('the starter level is valid and can be cleared', () => {
  const lvl = starterLevel();
  assert.deepEqual(parseLevel(JSON.parse(JSON.stringify(lvl))), lvl);
  const s = solve(levelCourse(lvl));
  assert.equal(s.solved, true);
  assert.equal(replayCourse(levelCourse(lvl), s.log).finished, true);
});

void test('parseLevel rejects tampered or oversized levels', () => {
  const ok = starterLevel();
  assert.equal(parseLevel(null), null);
  assert.equal(parseLevel({ ...ok, v: 2 }), null);
  assert.equal(parseLevel({ ...ok, end: 999999 }), null);
  assert.equal(parseLevel({ ...ok, end: 2010 }), null); // off grid
  assert.equal(parseLevel({ ...ok, hooks: [{ x: 13, y: 100, move: false }] }), null);
  assert.equal(parseLevel({ ...ok, hooks: [{ x: 100, y: 100, move: 'yes' }] }), null);
  assert.equal(parseLevel({ ...ok, things: [{ kind: 'laser', x: 100, y: 100 }] }), null);
  assert.equal(parseLevel({ ...ok, hooks: Array.from({ length: 500 }, () => ({ x: 100, y: 100, move: false })) }), null);
  assert.equal(parseLevel({ ...ok, roofs: [{ x: 100, y: 9999, w: 100 }] }), null);
});

void test('a level course is deterministic and a clear only counts on the same level', () => {
  const lvl = starterLevel();
  const { log } = solve(levelCourse(lvl));
  const a = replayCourse(levelCourse(lvl), log);
  const b = replayCourse(levelCourse(JSON.parse(JSON.stringify(lvl)) as typeof lvl), log);
  assert.deepEqual(a, b);
  // add a wall in the way: the same inputs no longer finish
  const blocked = { ...lvl, spikes: [{ x: 300, y: -300, w: 40, h: 860 }] };
  assert.equal(replayCourse(levelCourse(blocked), log).finished, false);
});

void test('level names are cleaned', () => {
  assert.equal(cleanName('  Tower   of\tDoom '), 'Tower of Doom');
  assert.equal(cleanName('ab'), null);
  assert.equal(cleanName('x'.repeat(41)), null);
  assert.equal(cleanName(42), null);
});
