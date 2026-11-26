import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryKV } from './kv.ts';
import { courseFor, submitRun } from './service.ts';
import { MAX_SHARES_PER_DAY, shareRun, shareText } from './share.ts';
import { submitEndlessRun } from './endless.ts';
import { Endless, endlessSeed } from '../sim/endless.ts';
import { medalFor } from '../medals.ts';

const DAY = '2026-11-24';
const NOW = new Date(`${DAY}T12:00:00Z`);

void test('the share card is built from the verified best run, not from the client', async () => {
  const kv = new MemoryKV();
  await assert.rejects(shareText(kv, 'ann', { kind: 'daily' }, NOW), /finish the course first/);
  await submitRun(kv, 'ann', { day: DAY, log: courseFor(DAY).parLog }, NOW);
  const text = await shareText(kv, 'ann', { kind: 'daily', levels: '🟩🟩🟨🟩🟥🟩', score: 1 }, NOW);
  assert.match(text, /^\*\*Hookline · Nov 24 · /);
  assert.match(text, /🟩🟩🟨🟩🟥🟩 · \*\*\d+\.\d\ds\*\*/);
  assert.match(text, /#1 of 1/);
  assert.match(text, /🥇/, 'the par run itself is gold');
  // anything but the emoji alphabet is dropped, never posted
  const sneaky = await shareText(kv, 'ann', { kind: 'daily', levels: 'buy my stuff' }, NOW);
  assert.doesNotMatch(sneaky, /buy/);
});

void test('endless shares distance and rank; shares are rate limited', async () => {
  const kv = new MemoryKV();
  const e = new Endless(endlessSeed(DAY));
  while (e.ready < 3) e.next();
  await submitEndlessRun(kv, 'bo', { day: DAY, log: e.par.filter((x) => x.t < 1200) }, NOW);
  const posted: string[] = [];
  const r = await shareRun(kv, 'bo', { kind: 'endless' }, NOW, async (t) => void posted.push(t));
  assert.match(r.text, /∞ Endless: \*\*\d+ m\*\*/);
  assert.equal(posted.length, 1);
  for (let i = 1; i < MAX_SHARES_PER_DAY; i++) await shareRun(kv, 'bo', { kind: 'endless' }, NOW, async () => undefined);
  await assert.rejects(shareRun(kv, 'bo', { kind: 'endless' }, NOW, async () => undefined), /too many shares/);
});

void test('medals: gold near par, silver a bit slower, bronze for any finish', () => {
  assert.equal(medalFor(1000, 1000), 'gold');
  assert.equal(medalFor(1120, 1000), 'gold');
  assert.equal(medalFor(1121, 1000), 'silver');
  assert.equal(medalFor(1480, 1000), 'silver');
  assert.equal(medalFor(5000, 1000), 'bronze');
});

void test('sharing a daily run turns it into a ghost challenge anyone can race today', async () => {
  const { getToday } = await import('./service.ts');
  const kv = new MemoryKV();
  await submitRun(kv, 'zed', { day: DAY, log: courseFor(DAY).parLog }, NOW);
  assert.equal((await getToday(kv, 'amy', NOW)).challenges.length, 0);
  let posted = '';
  await shareRun(kv, 'zed', { kind: 'daily' }, NOW, async (t) => {
    posted = t;
  });
  assert.match(posted, /race my ghost/);
  const t = await getToday(kv, 'amy', NOW);
  assert.equal(t.challenges[0]?.username, 'zed');
  assert.deepEqual(t.challenges[0]?.log, courseFor(DAY).parLog);
});
