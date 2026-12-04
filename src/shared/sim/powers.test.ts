import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RANGE, START_X, START_Y } from './constants.ts';
import { EMPTY_EXTRAS } from './course.ts';
import { Endless, endlessSeed, runEndless } from './endless.ts';
import { parsePower } from './powers.ts';
import type { Power } from './powers.ts';
import { hookOptions, newPlayer, step } from './step.ts';
import type { Course, Input, InputLog } from './types.ts';

/** A flat course: one long roof under the start, nothing else. */
const flat = (extra: Partial<Course> = {}): Course => ({
  seed: 1,
  worldId: 'test',
  end: 100000,
  hooks: [],
  buildings: [{ x: 0, y: 300, w: 100000, h: 300 }],
  spikes: [],
  splits: [],
  sections: [{ name: 'Test', from: 0 }],
  ...EMPTY_EXTRAS,
  ...extra,
});

/** Land on the roof, then press once and see how high the hop goes. */
const hopApex = (power: Power | null): number => {
  const c = flat();
  const p = newPlayer(c, power);
  const idle: Input = { hold: false, choice: 'auto' };
  while (!p.onRoof) step(c, p, idle);
  step(c, p, { hold: true, choice: 'auto' });
  let top = p.y;
  for (let i = 0; i < 200; i++) {
    step(c, p, idle);
    top = Math.min(top, p.y);
  }
  return 300 - top;
};

void test('super jump hops higher, more with each level', () => {
  const base = hopApex(null);
  const l1 = hopApex({ id: 'jump', level: 1 });
  const l3 = hopApex({ id: 'jump', level: 3 });
  assert.ok(l1 > base * 1.3, `${l1} vs ${base}`);
  assert.ok(l3 > l1 * 1.3, `${l3} vs ${l1}`);
});

void test('air dash pushes forward once per landing', () => {
  const c = flat({ buildings: [] });
  const p = newPlayer(c, { id: 'dash', level: 1 });
  const vx0 = p.vx;
  step(c, p, { hold: true, choice: 'auto' });
  assert.equal(p.dashes, 1);
  assert.ok(p.vx > vx0 + 300);
  // holding, releasing and pressing again: no charge left
  step(c, p, { hold: false, choice: 'auto' });
  step(c, p, { hold: true, choice: 'auto' });
  assert.equal(p.dashes, 1);
  // no dash without the power
  const q = newPlayer(c);
  step(c, q, { hold: true, choice: 'auto' });
  assert.equal(q.dashes, 0);
  assert.ok(q.vx <= vx0);
});

void test('a quick second tap after letting go dashes instead of grabbing', () => {
  const c = flat({ buildings: [], hooks: [{ bx: START_X + 60, y: START_Y - 60, amp: 0, freq: 0, phase: 0 }] });
  const slow = newPlayer(c, { id: 'dash', level: 1 });
  step(c, slow, { hold: true, choice: 'auto' }); // grabs (a hook is in reach)
  assert.equal(slow.dashes, 0);
  assert.equal(slow.hook, 0);
  const p = newPlayer(c, { id: 'dash', level: 1 });
  step(c, p, { hold: true, choice: 'auto' });
  step(c, p, { hold: false, choice: 'auto' });
  step(c, p, { hold: true, choice: 'auto' }); // quick re-tap
  assert.equal(p.dashes, 1);
  assert.equal(p.hook, -1);
  // the dash charge comes back in the air (swing on the hook meanwhile)
  step(c, p, { hold: false, choice: 'auto' });
  for (let i = 0; i < 400; i++) step(c, p, { hold: true, choice: 'auto' });
  assert.equal(p.dead, null);
  assert.equal(p.charges, 1);
});

void test('a tap on a roof always hops, with or without a hook in reach', () => {
  for (const hooks of [[], [{ bx: START_X + 40, y: 200, amp: 0, freq: 0, phase: 0 }]]) {
    const c = flat({ hooks });
    const p = newPlayer(c);
    const idle: Input = { hold: false, choice: 'auto' };
    while (!p.onRoof) step(c, p, idle);
    for (let i = 0; i < 30; i++) step(c, p, idle); // sliding along the roof
    step(c, p, { hold: true, choice: 'auto' });
    assert.ok(p.vy < -100, `hooks: ${hooks.length}`);
  }
});

void test('super jump hops even with a hook in reach', () => {
  const c = flat({ hooks: [{ bx: START_X + 40, y: 200, amp: 0, freq: 0, phase: 0 }] });
  const p = newPlayer(c, { id: 'jump', level: 1 });
  const idle: Input = { hold: false, choice: 'auto' };
  while (!p.onRoof) step(c, p, idle);
  step(c, p, { hold: true, choice: 'auto' });
  assert.ok(p.vy < -100);
});

void test('dash charges refill on a roof', () => {
  const c = flat();
  const p = newPlayer(c, { id: 'dash', level: 2 });
  step(c, p, { hold: true, choice: 'auto' });
  assert.equal(p.charges, 1);
  const idle: Input = { hold: false, choice: 'auto' };
  for (let i = 0; i < 600 && !p.onRoof; i++) step(c, p, idle);
  assert.ok(p.onRoof);
  assert.equal(p.charges, 2);
});

void test('shield saves you from a fall, once per level', () => {
  const c = flat({ buildings: [] });
  const run = (power: Power | null) => {
    const p = newPlayer(c, power);
    const idle: Input = { hold: false, choice: 'auto' };
    while (!p.dead && p.tick < 5000) step(c, p, idle);
    return p;
  };
  const none = run(null);
  const one = run({ id: 'shield', level: 1 });
  const two = run({ id: 'shield', level: 2 });
  assert.equal(none.dead, 'fell');
  assert.equal(one.saves, 1);
  assert.equal(two.saves, 2);
  assert.ok(one.tick > none.tick && two.tick > one.tick);
});

void test('long rope reaches hooks out of normal range', () => {
  const c = flat({ buildings: [], hooks: [{ bx: START_X + RANGE * 1.1, y: START_Y - 20, amp: 0, freq: 0, phase: 0 }] });
  assert.equal(hookOptions(c, newPlayer(c)).auto, -1);
  assert.equal(hookOptions(c, newPlayer(c, { id: 'rope', level: 1 })).auto, 0);
});

void test('runs with a power replay exactly', () => {
  const e = new Endless(endlessSeed('2026-11-25'));
  const log: InputLog = [];
  for (let t = 20, k = 0; t < 3000; t += 37 + (k % 5) * 11, k++) log.push({ t, hold: k % 2 === 0, choice: 'auto' });
  for (const power of [null, { id: 'jump', level: 2 }, { id: 'dash', level: 3 }, { id: 'shield', level: 1 }, { id: 'rope', level: 3 }] as const) {
    const a = runEndless(e, log, undefined, power);
    const b = runEndless(new Endless(endlessSeed('2026-11-25')), log, undefined, power);
    assert.deepEqual(a, b);
  }
});

void test('parsePower accepts only real powers', () => {
  assert.equal(parsePower(null), null);
  assert.deepEqual(parsePower({ id: 'dash', level: 2 }), { id: 'dash', level: 2 });
  assert.equal(parsePower({ id: 'fly', level: 1 }), undefined);
  assert.equal(parsePower({ id: 'dash', level: 4 }), undefined);
  assert.equal(parsePower({ id: 'dash', level: 1.5 }), undefined);
});
