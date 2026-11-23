import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as C from './constants.ts';
import { dist, dsin, hashString } from './math.ts';
import { moverPos } from './movers.ts';
import { EMPTY_EXTRAS, prototypeCourse } from './course.ts';
import { InputRecorder, isValidLog, replay, replayCourse } from './replay.ts';
import { runBot } from './bot.ts';
import { STAR_BONUS_TICKS, hookOptions, newPlayer, step } from './step.ts';
import type { Course, InputLog } from './types.ts';

type ProtoHook = { bx: number; y: number; A: number; w: number; ph: number };
type ProtoSpike = { x: number; y: number; w: number; h: number };
type Proto = {
  genCourse: (seed: number) => { hooks: ProtoHook[]; spikes: ProtoSpike[] };
  runBot: (c: unknown) => { won: boolean; t: number; maxX: number; dead: string | false };
  src: string;
};

const loadPrototype = (): Proto => {
  const src = readFileSync(new URL('../../../reference/prototype-core.js', import.meta.url), 'utf8');
  const mod: { exports: Record<string, unknown> } = { exports: {} };
  new Function('module', src)(mod);
  return { ...(mod.exports as Omit<Proto, 'src'>), src };
};

/** Seeds whose prototype course the bot can finish (found by the prototype's own dailyCourse). */
const winningSeed = (): { seed: number; course: Course } => {
  for (let k = 0; k < 60; k++) {
    const seed = hashString('2026-11-22#' + k);
    const course = prototypeCourse(seed);
    if (runBot(course).result.finished) return { seed, course };
  }
  throw new Error('no winning seed');
};

void test('physics constants match the prototype', () => {
  const { src } = loadPrototype();
  const header = src.split('\n')[0]!;
  for (const [name, value] of [
    ['W', C.VIEW_W],
    ['H', C.VIEW_H],
    ['END', C.COURSE_END],
    ['G', C.GRAVITY],
    ['RANGE', C.RANGE],
    ['MAXV', C.MAX_SPEED],
  ] as const) {
    assert.match(header, new RegExp(`\\b${name}=${value}\\b`), `${name} should be ${value}`);
  }
  assert.match(header, /DT=1\/120/);
  assert.equal(C.DT, 1 / 120);
  assert.match(src, /Math\.max\(70,p\.L-55\*DT\)/); // MIN_ROPE, REEL_SPEED
  assert.equal(C.MIN_ROPE, 70);
  assert.equal(C.REEL_SPEED, 55);
  assert.match(src, /p\.vx\*=1-\.04\*DT/);
  assert.equal(C.AIR_DRAG, 0.04);
  assert.match(src, /x:60,y:150,vx:270/);
});

void test('course generator is a faithful port of the prototype', () => {
  const proto = loadPrototype();
  for (const seed of [1, 42, hashString('2026-11-22#0'), 0xdeadbeef]) {
    const a = proto.genCourse(seed);
    const b = prototypeCourse(seed);
    assert.equal(b.hooks.length, a.hooks.length);
    a.hooks.forEach((h, i) => {
      const m = b.hooks[i]!;
      assert.equal(m.bx, h.bx);
      assert.equal(m.y, h.y);
      assert.equal(m.amp, h.A);
      if (h.A) assert.equal(m.freq, h.w);
    });
    assert.deepEqual(b.spikes, a.spikes);
  }
});

void test('bot results track the prototype bot on the same courses', () => {
  const proto = loadPrototype();
  let same = 0;
  const N = 30;
  for (let k = 0; k < N; k++) {
    const seed = hashString('port#' + k);
    const a = proto.runBot(proto.genCourse(seed));
    const b = runBot(prototypeCourse(seed)).result;
    if (a.won === b.finished && Math.abs(a.maxX - b.maxX) < 1) same++;
  }
  // dsin/sqrt differ from Math.sin/hypot by ~1e-16, which can tip a chaotic run; most must match.
  assert.ok(same >= N * 0.8, `only ${same}/${N} runs matched the prototype`);
});

void test('dsin matches Math.sin closely', () => {
  for (let x = -50; x <= 50; x += 0.037) assert.ok(Math.abs(dsin(x) - Math.sin(x)) < 1e-9, `x=${x}`);
});

void test('same inputs give identical results across 100 runs', () => {
  const { course } = winningSeed();
  const { log } = runBot(course);
  const first = replayCourse(course, log);
  for (let i = 0; i < 100; i++) assert.deepEqual(replayCourse(course, log), first);
});

void test('replaying a recorded log reproduces the exact time', () => {
  const { seed, course } = winningSeed();
  const { result, log } = runBot(course);
  assert.equal(result.finished, true);
  const r = replay(seed, 'neon-night', log);
  assert.equal(r.finished, true);
  assert.equal(r.ticks, result.ticks);
  assert.deepEqual(r.splitTicks, result.splitTicks);
  assert.ok(r.splitTicks.every((t) => t > 0));
});

void test('a tampered log does not reproduce the claimed time', () => {
  const { course } = winningSeed();
  const { result, log } = runBot(course);
  const tampered: InputLog = log.map((e, i) => (i === 3 ? { ...e, t: e.t + 25 } : e));
  const r = replayCourse(course, tampered);
  assert.ok(!r.finished || r.ticks !== result.ticks);
});

void test('isValidLog rejects malformed logs', () => {
  assert.equal(isValidLog([{ t: 1, hold: true, choice: 'auto' }]), true);
  assert.equal(isValidLog([{ t: 5, hold: true, choice: 'auto' }, { t: 5, hold: false, choice: 'auto' }]), false);
  assert.equal(isValidLog([{ t: 1, hold: true, choice: 'sideways' }]), false);
  assert.equal(isValidLog([{ t: 1.5, hold: true, choice: 'auto' }]), false);
  assert.equal(isValidLog('nope'), false);
});

void test('recorder stores changes only', () => {
  const rec = new InputRecorder();
  rec.record(1, false, 'auto');
  rec.record(2, true, 'far');
  rec.record(3, true, 'far');
  rec.record(4, false, 'far');
  rec.record(5, false, 'high'); // choice change while released is irrelevant
  assert.deepEqual(rec.log, [
    { t: 2, hold: true, choice: 'far' },
    { t: 4, hold: false, choice: 'far' },
  ]);
});

const flatCourse = (over: Partial<Course>): Course => ({
  seed: 0,
  worldId: 'test',
  end: 5600,
  hooks: [],
  buildings: [],
  spikes: [],
  splits: [],
  sections: [{ name: 'Warm-up', from: 0 }],
  ...EMPTY_EXTRAS,
  ...over,
});

void test('falling below the street kills', () => {
  const c = flatCourse({});
  const r = replayCourse(c, []);
  assert.equal(r.deathCause, 'fell');
  assert.equal(r.deathSection, 'Warm-up');
});

void test('rooftops are safe, walls kill', () => {
  // player starts at (60,150) moving right; a wide roof just below catches them
  const roof = flatCourse({ buildings: [{ x: 0, y: 200, w: 400, h: 360 }] });
  const p = newPlayer(roof);
  for (let i = 0; i < 60; i++) step(roof, p, { hold: false, choice: 'auto' });
  assert.equal(p.dead, null);
  assert.equal(p.onRoof, true);
  assert.equal(p.y, 200 - C.PLAYER_RADIUS);

  // a tall building straight ahead: hits the wall side
  const wall = flatCourse({ buildings: [{ x: 120, y: 0, w: 50, h: 560 }] });
  assert.equal(replayCourse(wall, []).deathCause, 'wall');
});

void test('roofs keep you running (no soft-locks)', () => {
  const roof = flatCourse({ buildings: [{ x: 0, y: 200, w: 3000, h: 360 }] });
  const p = newPlayer(roof);
  for (let i = 0; i < 1200; i++) step(roof, p, { hold: false, choice: 'auto' });
  assert.equal(p.onRoof, true);
  assert.ok(p.vx >= C.ROOF_RUN_SPEED);
  assert.ok(p.x > 2000);
});

void test('pressing on a roof hops you up to re-grab an out-of-reach hook', () => {
  // roof at y=400; hook 300 px above the roof: out of RANGE while running
  const c = flatCourse({ buildings: [{ x: 0, y: 400, w: 3000, h: 160 }], hooks: [{ bx: 700, y: 100, amp: 0, freq: 0, phase: 0 }] });
  const p = newPlayer(c);
  while (!p.onRoof) step(c, p, { hold: false, choice: 'auto' });
  assert.equal(hookOptions(c, p).auto, -1);
  let hooked = false;
  for (let i = 0; i < 400 && !hooked; i++) {
    step(c, p, { hold: p.x > 520, choice: 'auto' });
    hooked = p.hook === 0;
  }
  assert.ok(hooked);
  assert.equal(p.dead, null);
});

void test('spikes kill', () => {
  const c = flatCourse({ spikes: [{ x: 100, y: 100, w: 28, h: 200 }] });
  assert.equal(replayCourse(c, []).deathCause, 'spiked');
});

void test('high / far options pick different hooks when available', () => {
  const c = flatCourse({
    hooks: [
      { bx: 150, y: 120, amp: 0, freq: 0, phase: 0 }, // near: auto
      { bx: 200, y: 20, amp: 0, freq: 0, phase: 0 }, // highest
      { bx: 280, y: 110, amp: 0, freq: 0, phase: 0 }, // farthest
    ],
  });
  const o = hookOptions(c, newPlayer(c));
  assert.deepEqual(o, { auto: 0, high: 1, far: 2 });

  const one = flatCourse({ hooks: [{ bx: 150, y: 120, amp: 0, freq: 0, phase: 0 }] });
  assert.deepEqual(hookOptions(one, newPlayer(one)), { auto: 0, high: 0, far: 0 });
});

void test('sim, solver and generator use no Math.random / Date / inexact Math', () => {
  for (const f of ['constants', 'math', 'course', 'step', 'replay', 'solver', 'generator', 'daily', 'movers', 'level', 'endless']) {
    const src = readFileSync(new URL(`./${f}.ts`, import.meta.url), 'utf8').replace(/\/\/.*|\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(src, /Math\.random|Date\.|performance\.now|Math\.(sin|cos|hypot|atan2|pow)\b/, f);
  }
});

// ---------------------------------------------------------------- daily extras

const still = { hold: false, choice: 'auto' } as const;
const run = (c: Course, ticks: number) => {
  const p = newPlayer(c);
  for (let i = 0; i < ticks && !p.dead; i++) step(c, p, still);
  return p;
};

void test('stars are collected once and take 0.5 s off the score', () => {
  const c = flatCourse({
    end: 200,
    buildings: [{ x: 0, y: 200, w: 400, h: 360 }],
    pickups: [
      { x: 120, y: 191, kind: 'star', dx: 0, dy: 0 },
      { x: 160, y: 191, kind: 'star', dx: 0, dy: 0 },
    ],
  });
  const r = replayCourse(c, []);
  assert.equal(r.finished, true);
  assert.equal(r.stars, 2);
  assert.equal(r.scoreTicks, r.ticks - 2 * STAR_BONUS_TICKS);
});

void test('boost rings push along their direction once', () => {
  const ring = { x: 70, y: 150, kind: 'boost' as const, dx: 0, dy: -1 };
  const p = run(flatCourse({ pickups: [ring] }), 2);
  assert.ok(p.vy < -300, `vy ${p.vy}`);
  assert.deepEqual(p.picked, [0]);
});

void test('wind zones and low gravity change the flight', () => {
  const plain = run(flatCourse({}), 30);
  const up = run(flatCourse({ winds: [{ x: 0, y: -600, w: 1000, h: 1200, ax: 0, ay: -900 }] }), 30);
  const low = run(flatCourse({ gravity: 0.75 }), 30);
  assert.ok(up.y < plain.y);
  assert.ok(low.y < plain.y && low.y > up.y);
});

void test('moving hazards and falling billboards kill', () => {
  const drone = flatCourse({ movers: [{ kind: 'drone', x: 100, y: 160, amp: 0, freq: 1, phase: 0, len: 0 }] });
  assert.equal(replayCourse(drone, []).deathCause, 'hit');
  // running along a roof under a billboard that breaks loose as you pass x = 100
  const roof = { x: 0, y: 200, w: 3000, h: 360 };
  const drop = flatCourse({ buildings: [roof], drops: [{ x: 160, y: 20, w: 200, h: 60, trigger: 100 }] });
  assert.equal(replayCourse(drop, []).deathCause, 'crushed');
  const never = flatCourse({ buildings: [roof], end: 1200, drops: [{ x: 160, y: 20, w: 200, h: 60, trigger: 5000 }] });
  assert.equal(replayCourse(never, []).finished, true);
});

void test('mover positions are periodic and exact', () => {
  const m = { kind: 'ball' as const, x: 0, y: 0, amp: 0.7, freq: 2, phase: 0.3, len: 100 };
  const a = moverPos(m, 10);
  assert.ok(Math.abs(dist(a.x, a.y) - 100) < 1e-9); // stays on its chain
  assert.deepEqual(moverPos(m, 10), a);
});
