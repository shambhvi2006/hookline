import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BODIES, DEFAULT_LOOK, FACES, STARTER_ART, HEADWEAR, PATTERNS, PRESETS, ROPES, TRAILS, UNLOCKS, isUnlocked, parseLook, randomLook } from './swinger.ts';
import { mulberry32 } from './sim/math.ts';

const fresh = { finishes: 0, totalDeaths: 0, streak: 0, bestRank: null, golds: 0, allStarDays: 0, bestEndless: 0 };

void test('presets are valid, unique and unlocked from the start', () => {
  assert.equal(PRESETS.length, 6);
  assert.deepEqual(PRESETS.map((p) => p.name), ['Kite', 'Mira', 'Bolt', 'Fern', 'Pip', 'Nova']);
  for (const p of PRESETS) {
    assert.deepEqual(parseLook(p.look), p.look, p.name);
    for (const [layer, value] of Object.entries(p.look))
      if (typeof value === 'string') assert.ok(isUnlocked(layer, value, fresh), `${p.name} uses locked ${layer}:${value}`);
  }
  assert.equal(new Set(PRESETS.map((p) => JSON.stringify(p.look))).size, PRESETS.length);
  // every preset has its own body + face combination, so they look different
  assert.equal(new Set(PRESETS.map((p) => `${p.look.body}/${p.look.face}`)).size, PRESETS.length);
  assert.deepEqual(parseLook(DEFAULT_LOOK), DEFAULT_LOOK);
});

void test('SPEC minimums: 5+ options per layer, 6 unlocks', () => {
  for (const list of [PATTERNS, HEADWEAR, TRAILS, FACES, BODIES]) assert.ok(list.length >= 5);
  assert.equal(ROPES.length, 4);
  assert.ok(Object.keys(UNLOCKS).length >= 6);
});

void test('parseLook rejects tampered looks', () => {
  assert.equal(parseLook(null), null);
  assert.equal(parseLook({ ...DEFAULT_LOOK, body: 'giant' }), null);
  assert.equal(parseLook({ ...DEFAULT_LOOK, primary: 99 }), null);
  assert.equal(parseLook({ ...DEFAULT_LOOK, skin: -1 }), null);
  assert.equal(parseLook({ ...DEFAULT_LOOK, trail: 'fire' }), null);
  // extra fields are dropped
  assert.deepEqual(parseLook({ ...DEFAULT_LOOK, admin: true }), DEFAULT_LOOK);
  // pixel art must be exactly 256 hex digits
  assert.equal(parseLook({ ...DEFAULT_LOOK, art: 'zz' }), null);
  assert.equal(parseLook({ ...DEFAULT_LOOK, art: '0'.repeat(255) }), null);
  assert.equal(parseLook({ ...DEFAULT_LOOK, art: '<script>'.padEnd(256, '0') }), null);
  const drawn = { ...DEFAULT_LOOK, art: '1'.repeat(256), useArt: true };
  assert.deepEqual(parseLook(drawn), drawn);
  // looks saved before pixel art existed still load
  const { art: _a, useArt: _u, ...old } = DEFAULT_LOOK;
  assert.deepEqual(parseLook(old), { ...DEFAULT_LOOK, art: STARTER_ART, useArt: false });
});

void test('unlocks open with progress', () => {
  assert.equal(isUnlocked('trail', 'comet', fresh), false);
  assert.equal(isUnlocked('trail', 'comet', { ...fresh, finishes: 1 }), true);
  assert.equal(isUnlocked('rope', 'laser', { ...fresh, streak: 7 }), true);
  assert.equal(isUnlocked('headwear', 'horns', { ...fresh, bestRank: 3 }), true);
});

void test('randomLook only uses unlocked options and is valid', () => {
  const R = mulberry32(7);
  for (let i = 0; i < 300; i++) {
    const l = randomLook(R, fresh);
    assert.deepEqual(parseLook(l), l);
    for (const [layer, value] of Object.entries(l))
      if (typeof value === 'string') assert.ok(isUnlocked(layer, value, fresh), `${layer}:${value}`);
    assert.notEqual(l.primary, l.secondary);
  }
});
