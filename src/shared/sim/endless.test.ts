import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Endless, ZONE_W, endlessSeed, metres, runEndless, traceEndless, zoneClearance, zoneName } from './endless.ts';
import { dailyCourse, runNoisyBot } from './daily.ts';
import { hashString } from './math.ts';
import { generateCourse } from './generator.ts';

const snapshot = (e: Endless): string => {
  const c = e.course;
  return JSON.stringify([c.hooks, c.buildings, c.spikes, c.movers, c.pickups]);
};

void test('endless city is the same however it is built (eagerly or while playing)', () => {
  const seed = endlessSeed('2026-11-23');
  const a = new Endless(seed);
  while (a.ready < 10) a.next();
  const b = new Endless(seed);
  for (let x = 0; b.ready < 10; x += 37) b.ensure(x); // small steps, like a player
  while (b.ready > a.ready) a.next();
  assert.equal(snapshot(a), snapshot(b));
});

void test('the par line survives every finished zone (30 cities)', () => {
  for (let s = 0; s < 30; s++) {
    const e = new Endless(endlessSeed(`test-${s}`));
    while (e.ready < 12 && !e.broken) e.next();
    assert.equal(e.broken, false, `seed ${s} stopped at zone ${e.ready}`);
    const par = [...e.par];
    const res = runEndless(new Endless(e.seed), par);
    // the par log stops a little past the last solved zone, so it ends by falling there
    assert.ok(res.maxX >= e.ready * ZONE_W, `seed ${s}: par died at ${res.deathX} (${res.deathCause}), city ready to ${e.ready * ZONE_W}`);
  }
});

void test('a replay is deterministic and gets the same distance as a trace', () => {
  const e = new Endless(endlessSeed('2026-12-01'));
  while (e.ready < 6) e.next();
  const log = e.par.filter((ev) => ev.t < 3000);
  const r1 = runEndless(new Endless(e.seed), log);
  const r2 = runEndless(new Endless(e.seed), log);
  assert.deepEqual(r1, r2);
  const path = traceEndless(new Endless(e.seed), log);
  assert.equal(path.length - 1, r1.ticks);
  assert.ok(r1.deathCause !== null);
});

void test('endless gets harder the further you go', () => {
  assert.ok(zoneClearance(0) > zoneClearance(4));
  assert.ok(zoneClearance(4) > zoneClearance(7));
  assert.ok(zoneClearance(30) >= 50);
  const reached = new Array<number>(12).fill(0);
  for (let s = 0; s < 4; s++) {
    const e = new Endless(endlessSeed(`ramp-${s}`));
    while (e.ready < 12 && !e.broken) e.next();
    assert.equal(e.broken, false);
    for (let b = 0; b < 25; b++) {
      const r = runNoisyBot(e.course, s * 100 + b);
      for (let z = 0; z < 12; z++) if (r.maxX >= z * ZONE_W) reached[z]!++;
    }
  }
  assert.ok(reached[1]! >= 90, `most bots clear the warm-up (${reached[1]})`);
  assert.ok(reached[6]! < reached[3]!, 'fewer bots reach later zones');
  assert.ok(reached[10]! <= 5, `almost nobody gets very far (${reached[10]})`);
});

void test('zone names and metres', () => {
  assert.equal(zoneName(0), 'Rooftops');
  assert.equal(zoneName(1), 'Spike Alley');
  assert.equal(zoneName(4), 'Colour Gates');
  assert.equal(zoneName(7), 'Flood Run');
  for (let k = 8; k < 40; k++) assert.notEqual(zoneName(k), zoneName(k - 1));
  assert.equal(metres(60), 0);
  assert.equal(metres(2060), 200);
});

void test('daily courses are unchanged by the endless work (fingerprints from before it)', () => {
  const d = dailyCourse('2026-11-23', 'neon-night');
  const g = generateCourse(12345, 'neon-night', 'windy');
  assert.ok(g);
  assert.equal(hashString(JSON.stringify([d.course, d.parLog])), 1947153744);
  assert.equal(hashString(JSON.stringify([g.course, g.parLog])), 2342465164);
});
