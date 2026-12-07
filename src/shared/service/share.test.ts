import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryKV } from './kv.ts';
import { courseFor, submitRun } from './service.ts';
import { MAX_SHARES_PER_DAY, cleanNote, shareRun, shareText } from './share.ts';
import type { ShareOps } from './share.ts';
import { submitEndlessRun } from './endless.ts';
import { Endless, endlessSeed } from '../sim/endless.ts';
import { medalFor } from '../medals.ts';

const DAY = '2026-11-24';
const NOW = new Date(`${DAY}T12:00:00Z`);

/** fake Reddit: records the app's results comment and the player's comments */
const fakeOps = () => {
  const log = { threads: [] as string[], replies: [] as [string, string][] };
  const ops: ShareOps = {
    thread: async (postId) => {
      log.threads.push(postId);
      return `t1_res${log.threads.length}`;
    },
    reply: async (parent, text) => void log.replies.push([parent, text]),
    gone: async (id) => id === 't1_gone',
  };
  return { log, ops };
};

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
  const { log, ops } = fakeOps();
  const r = await shareRun(kv, 'bo', { kind: 'endless' }, NOW, 't3_p', ops);
  assert.match(r.text, /∞ Endless: \*\*\d+ m\*\*/);
  assert.equal(log.replies.length, 1);
  for (let i = 1; i < MAX_SHARES_PER_DAY; i++) await shareRun(kv, 'bo', { kind: 'endless' }, NOW, 't3_p', ops);
  await assert.rejects(shareRun(kv, 'bo', { kind: 'endless' }, NOW, 't3_p', ops), /too many shares/);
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
  const { log, ops } = fakeOps();
  await shareRun(kv, 'zed', { kind: 'daily' }, NOW, 't3_p', ops);
  assert.match(log.replies[0]![1], /race my ghost/);
  const t = await getToday(kv, 'amy', NOW);
  assert.equal(t.challenges[0]?.username, 'zed');
  assert.deepEqual(t.challenges[0]?.log, courseFor(DAY).parLog);
});

void test('score cards (with or without a message) reply to one results comment per post', async () => {
  const kv = new MemoryKV();
  for (const u of ['a1', 'a2']) await submitRun(kv, u, { day: DAY, log: courseFor(DAY).parLog }, NOW);
  const { log, ops } = fakeOps();
  const r1 = await shareRun(kv, 'a1', { kind: 'daily' }, NOW, 't3_p', ops);
  await shareRun(kv, 'a2', { kind: 'daily' }, NOW, 't3_p', ops);
  assert.equal(r1.where, 'thread');
  assert.deepEqual(log.threads, ['t3_p'], 'one results comment, made once');
  assert.deepEqual(log.replies.map((x) => x[0]), ['t1_res1', 't1_res1']);
  const r3 = await shareRun(kv, 'a1', { kind: 'daily', note: '  that last level!!  ' }, NOW, 't3_p', ops);
  assert.equal(r3.where, 'thread');
  assert.equal(log.replies.at(-1)![0], 't1_res1', 'never top-level');
  assert.match(log.replies.at(-1)![1], /^that last level!!\n\n---\n\n\*\*Hookline/);
  assert.equal(cleanNote('   '), null);
  assert.equal(cleanNote('!!!'), null);
  assert.equal(cleanNote('x'.repeat(400))!.length, 280);
});

void test('if the results comment was removed, a new one is made', async () => {
  const kv = new MemoryKV();
  await submitRun(kv, 'a1', { day: DAY, log: courseFor(DAY).parLog }, NOW);
  const { log, ops } = fakeOps();
  await kv.set('sharethread:t3_p', 't1_gone');
  const flaky: ShareOps = { ...ops, reply: async (p, t) => (p === 't1_gone' ? Promise.reject(new Error('deleted')) : ops.reply(p, t)) };
  await shareRun(kv, 'a1', { kind: 'daily' }, NOW, 't3_p', flaky);
  assert.deepEqual(log.replies.map((x) => x[0]), ['t1_res1']);
  assert.equal(await kv.get('sharethread:t3_p'), 't1_res1');
});

void test('a share that fails for another reason does not make a new results comment', async () => {
  const kv = new MemoryKV();
  await submitRun(kv, 'a1', { day: DAY, log: courseFor(DAY).parLog }, NOW);
  const { log, ops } = fakeOps();
  await kv.set('sharethread:t3_p', 't1_live');
  const failing: ShareOps = { ...ops, reply: async () => Promise.reject(new Error('rate limited')) };
  await assert.rejects(shareRun(kv, 'a1', { kind: 'daily' }, NOW, 't3_p', failing), /rate limited/);
  assert.deepEqual(log.threads, []);
  assert.equal(await kv.get('sharethread:t3_p'), 't1_live');
});
