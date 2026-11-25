import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BOSS_MAX_RATE, BOSS_MIN_RATE, bossTwist, weekEndsIn, weekOf, weeklyCourse } from './weekly.ts';
import { replayCourse } from './replay.ts';

void test('weeks start on Monday (UTC)', () => {
  assert.equal(weekOf('2026-11-23'), '2026-11-23'); // Monday
  assert.equal(weekOf('2026-11-25'), '2026-11-23');
  assert.equal(weekOf('2026-11-29'), '2026-11-23'); // Sunday
  assert.equal(weekOf('2026-11-30'), '2026-11-30');
  assert.equal(weekOf('2027-01-01'), '2026-12-28');
  assert.equal(weekEndsIn(new Date('2026-11-29T23:00:00Z')), 3_600_000);
});

void test('boss courses are the same everywhere, solvable and hard', () => {
  for (const week of ['2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14']) {
    const a = weeklyCourse(week, 'neon-night');
    const b = weeklyCourse(week, 'neon-night');
    assert.deepEqual(a.course, b.course);
    assert.notEqual(a.course.twist, 'calm');
    assert.equal(a.course.twist, bossTwist(week));
    const r = replayCourse(a.course, a.parLog);
    assert.ok(r.finished && r.ticks === a.parTicks, week);
    assert.ok(a.noisy.finishRate >= BOSS_MIN_RATE && a.noisy.finishRate <= BOSS_MAX_RATE, `${week}: ${a.noisy.finishRate}`);
  }
});
