import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VIEW_H } from './constants.ts';
import { dailyCourse, FALLBACK_SEED_KEY, MAX_FINISH_RATE, MIN_FINISH_RATE, twistFor } from './daily.ts';
import { TWISTS } from './generator.ts';
import { moverDistance } from './movers.ts';
import { generateCourse } from './generator.ts';
import { hashString } from './math.ts';
import { replayCourse, trace } from './replay.ts';
import { solve } from './solver.ts';

const dates = Array.from({ length: 50 }, (_, i) =>
  new Date(Date.UTC(2026, 10, 22) + i * 86_400_000).toISOString().slice(0, 10),
);

void test('50 dates all produce a valid, solvable course with a replayable par ghost', () => {
  let inBand = 0;
  for (const date of dates) {
    const d = dailyCourse(date, 'neon-night');
    const c = d.course;
    assert.ok(c.hooks.length > 20, `${date}: hooks`);
    assert.ok(c.buildings.length > 20, `${date}: skyline`);
    assert.equal(c.splits.length, 3);
    for (const b of c.buildings) assert.ok(b.y + b.h === VIEW_H && b.h >= 30, `${date}: building on the street`);

    const r = replayCourse(c, d.parLog);
    assert.equal(r.finished, true, `${date}: par ghost finishes`);
    assert.equal(r.ticks, d.parTicks, `${date}: par time reproduces`);
    assert.ok(d.parTicks / 120 >= 12 && d.parTicks / 120 <= 32, `${date}: run length ${d.parTicks / 120}s`);
    if (d.noisy.finishRate >= MIN_FINISH_RATE && d.noisy.finishRate <= MAX_FINISH_RATE) inBand++;
  }
  assert.ok(inBand >= 48, `only ${inBand}/50 days are in the difficulty band`);
});

void test('same date and world always give the same course', () => {
  const a = dailyCourse('2026-12-01', 'neon-night');
  const b = dailyCourse('2026-12-01', 'neon-night');
  assert.deepEqual(a, b);
  const other = dailyCourse('2026-12-02', 'neon-night');
  assert.notDeepEqual(other.course.hooks, a.course.hooks);
});

void test('warm-up is gentle: no hazards in the first 15%', () => {
  for (const date of dates.slice(0, 10)) {
    const c = dailyCourse(date, 'neon-night').course;
    for (const s of c.spikes) assert.ok(s.x > c.end * 0.15, `${date}: spike at ${s.x}`);
  }
});

void test('hazards ramp up through the course', () => {
  let early = 0;
  let late = 0;
  for (const date of dates.slice(0, 10)) {
    const c = dailyCourse(date, 'neon-night').course;
    for (const s of c.spikes) {
      if (s.x < c.end * 0.45) early++;
      else late++;
    }
  }
  assert.ok(late > early, `late ${late} vs early ${early}`);
});

void test('par line clears every obstacle', () => {
  const d = dailyCourse('2026-11-22', 'neon-night');
  // a course without obstacles and the real course give the same par result
  const bare = replayCourse({ ...d.course, buildings: [], spikes: [] }, d.parLog);
  assert.equal(bare.ticks, d.parTicks);
});

void test('fallback seed generates', () => {
  const g = generateCourse(hashString(FALLBACK_SEED_KEY), 'neon-night');
  assert.ok(g);
  assert.equal(replayCourse(g.course, g.parLog).finished, true);
});

void test('solver solutions replay exactly', () => {
  for (let k = 0; k < 10; k++) {
    const g = generateCourse(hashString(`solver#${k}`), 'neon-night');
    if (!g) continue;
    const s = solve(g.course);
    assert.equal(s.solved, true);
    assert.equal(replayCourse(g.course, s.log).ticks, s.result.ticks);
  }
});

void test('generation is fast (< 300 ms per day on average)', () => {
  const t0 = performance.now();
  const n = 10;
  for (let i = 0; i < n; i++) dailyCourse(`perf-${i}`, 'neon-night');
  const avg = (performance.now() - t0) / n;
  console.log(`dailyCourse average: ${avg.toFixed(1)} ms`);
  assert.ok(avg < 300, `${avg.toFixed(0)} ms`);
});

void test('the twist rotates by date and every twist shows up', () => {
  const seen = new Set(dates.map((d) => twistFor(d)));
  assert.equal(seen.size, TWISTS.length);
  assert.equal(twistFor('2026-12-01'), twistFor('2026-12-01'));
  const low = dates.find((d) => twistFor(d) === 'low-gravity')!;
  assert.equal(dailyCourse(low, 'neon-night').course.gravity, 0.75);
  const windy = dates.find((d) => twistFor(d) === 'windy')!;
  assert.ok(dailyCourse(windy, 'neon-night').course.winds.length >= 4);
});

void test('extras are fair: par collects no stars, clears movers, survives drops', () => {
  for (const date of dates.slice(0, 12)) {
    const d = dailyCourse(date, 'neon-night');
    const c = d.course;
    const stars = c.pickups.filter((k) => k.kind === 'star').length;
    assert.ok(stars >= 9, `${date}: ${stars} stars`);
    assert.equal(c.pickups.filter((k) => k.kind === 'boost').length, 3);
    const r = replayCourse(c, d.parLog);
    assert.equal(r.finished, true);
    assert.equal(r.stars, 0, `${date}: stars are off the par line`);
    const path = trace(c, d.parLog);
    for (const m of c.movers) {
      let min = Infinity;
      path.forEach((p, t) => (min = Math.min(min, moverDistance(m, t, p.x, p.y))));
      assert.ok(min > 20, `${date}: ${m.kind} passes ${min.toFixed(1)} px from par`);
    }
  }
});

void test('every day has moving hazards and surprises somewhere', () => {
  let movers = 0;
  let drops = 0;
  for (const date of dates.slice(0, 12)) {
    const c = dailyCourse(date, 'neon-night').course;
    movers += c.movers.length;
    drops += c.drops.length;
    assert.ok(c.events.length >= 3);
  }
  assert.ok(movers >= 24, `movers ${movers}`);
  assert.ok(drops >= 8, `drops ${drops}`);
});
