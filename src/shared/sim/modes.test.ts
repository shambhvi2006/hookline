import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LEVELS_PER_MODE, MODE_IDS, levelUnlocked, modeLevel, modeUnlocked, starsFor } from './modes.ts';
import { replayCourse } from './replay.ts';

void test('every mode level generates, is solvable and three stars are possible', () => {
  for (const mode of MODE_IDS) {
    for (let i = 0; i < LEVELS_PER_MODE; i++) {
      const lv = modeLevel(mode, i);
      const r = replayCourse(lv.course, lv.parLog);
      assert.ok(r.finished, `${mode} ${i}`);
      assert.equal(starsFor(lv, r), 3, `${mode} ${i}`);
      if (mode === 'colour') assert.ok((lv.course.gates?.length ?? 0) >= 2);
      if (mode === 'flood') assert.ok((lv.course.floods?.length ?? 0) >= 1 && lv.total >= 2);
      if (mode === 'skywriter') assert.ok(lv.total > 20 && lv.three >= 6);
    }
  }
});

void test('mode levels are the same everywhere', () => {
  const a = modeLevel('colour', 5, 'other-world');
  const b = modeLevel('colour', 5, 'other-world');
  assert.equal(JSON.stringify(a.course), JSON.stringify(b.course));
});

void test('stars: finish, then the two- and three-star targets', () => {
  const time = { mode: 'crane' as const, two: 2000, three: 1500 };
  assert.equal(starsFor(time, { finished: false, ticks: 1000, paints: 0, cats: 0 }), 0);
  assert.equal(starsFor(time, { finished: true, ticks: 2400, paints: 0, cats: 0 }), 1);
  assert.equal(starsFor(time, { finished: true, ticks: 1900, paints: 0, cats: 0 }), 2);
  assert.equal(starsFor(time, { finished: true, ticks: 1500, paints: 0, cats: 0 }), 3);
  const paint = { mode: 'skywriter' as const, two: 6, three: 10 };
  assert.equal(starsFor(paint, { finished: true, ticks: 0, paints: 7, cats: 0 }), 2);
  assert.equal(starsFor(paint, { finished: true, ticks: 0, paints: 12, cats: 0 }), 3);
  assert.ok(modeUnlocked('skywriter', 0));
  assert.ok(!modeUnlocked('crane', 14) && modeUnlocked('crane', 15));
  assert.ok(levelUnlocked([], 0) && !levelUnlocked([0], 1) && levelUnlocked([2], 1));
});
