import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryKV } from './kv.ts';
import { GRAVE_BUCKET, RunRejected, boardDay, courseFor, dayOf, getLeaderboard, getToday, saveLook, submitRun } from './service.ts';
import { STAR_BONUS_TICKS } from '../sim/step.ts';
import { DEFAULT_LOOK } from '../swinger.ts';
import type { InputLog } from '../sim/types.ts';

const NOW = new Date('2026-11-25T15:00:00Z');
const DAY = dayOf(NOW);
const par = (): InputLog => courseFor(DAY).parLog;
/** A log that lets go immediately: falls into the street. */
const fallLog: InputLog = [{ t: 1, hold: false, choice: 'auto' }];

void test('a real finish is verified, scored by the server and ranked', async () => {
  const kv = new MemoryKV();
  const r = await submitRun(kv, 'alice', { day: DAY, log: par() }, NOW);
  assert.equal(r.finished, true);
  assert.equal(r.ticks, courseFor(DAY).parTicks);
  assert.equal(r.score, r.ticks - r.stars * STAR_BONUS_TICKS);
  assert.equal(r.newBest, true);
  assert.equal(r.rank, 1);
  assert.equal(r.players, 1);
  assert.equal(r.streak, 1);
});

void test('the client cannot claim a time: tampered logs score what they actually do', async () => {
  const kv = new MemoryKV();
  // shift one input: the replay no longer reaches the finish the same way
  const tampered = par().map((e, i) => (i === 4 ? { ...e, t: e.t + 30 } : e));
  const r = await submitRun(kv, 'mallory', { day: DAY, log: tampered, ticks: 100, finished: true, score: 1 }, NOW);
  assert.ok(!r.finished || r.ticks !== courseFor(DAY).parTicks);
  if (!r.finished) {
    assert.equal(r.rank, null);
    const lb = await getLeaderboard(kv, 'mallory', NOW);
    assert.equal(lb.rows.length, 0);
  }
});

void test('malformed requests are rejected', async () => {
  const kv = new MemoryKV();
  await assert.rejects(submitRun(kv, 'bob', null, NOW), RunRejected);
  await assert.rejects(submitRun(kv, 'bob', { day: DAY, log: 'nope' }, NOW), RunRejected);
  await assert.rejects(submitRun(kv, 'bob', { day: DAY, log: [{ t: 5, hold: true, choice: 'warp' }] }, NOW), RunRejected);
  await assert.rejects(submitRun(kv, 'bob', { day: '2020-01-01', log: fallLog }, NOW), /stale day/);
});

void test('deaths fill the graveyard and stats; only finishes reach the board', async () => {
  const kv = new MemoryKV();
  const r = await submitRun(kv, 'carol', { day: DAY, log: fallLog }, NOW);
  assert.equal(r.finished, false);
  assert.equal(r.rank, null);
  const today = await getToday(kv, 'carol', NOW);
  assert.equal(today.stats.attempts, 1);
  assert.equal(today.stats.players, 1);
  assert.equal(today.stats.finishes, 0);
  assert.equal(today.graveyard.length, 1);
  assert.equal(today.graveyard[0]!.x % GRAVE_BUCKET, 0);
  assert.equal(today.me.attempts, 1);
  assert.equal(today.me.best, null);
});

void test('a slower finish does not replace your best; board orders by score', async () => {
  const kv = new MemoryKV();
  await submitRun(kv, 'dave', { day: DAY, log: par() }, NOW);
  // same run again: not a new best
  const again = await submitRun(kv, 'dave', { day: DAY, log: par() }, NOW);
  assert.equal(again.newBest, false);
  await submitRun(kv, 'erin', { day: DAY, log: par() }, NOW);
  const lb = await getLeaderboard(kv, 'erin', NOW);
  assert.equal(lb.players, 2);
  assert.deepEqual(
    lb.rows.map((r) => r.rank),
    [1, 2],
  );
  assert.equal(lb.me?.username, 'erin');
});

void test("today's response carries top ghosts with their looks and logs", async () => {
  const kv = new MemoryKV();
  await saveLook(kv, 'fay', { look: { ...DEFAULT_LOOK, primary: 4 } });
  await submitRun(kv, 'fay', { day: DAY, log: par() }, NOW);
  const t = await getToday(kv, null, NOW);
  assert.equal(t.username, null);
  assert.equal(t.top.length, 1);
  assert.equal(t.top[0]!.username, 'fay');
  assert.equal(t.top[0]!.look?.primary, 4);
  assert.deepEqual(t.top[0]!.log, par());
  assert.equal(t.seed, courseFor(DAY).course.seed);
});

void test('looks are validated before saving', async () => {
  const kv = new MemoryKV();
  await assert.rejects(saveLook(kv, 'gus', { look: { ...DEFAULT_LOOK, body: 'giant' } }), RunRejected);
  await assert.rejects(saveLook(kv, 'gus', { look: { ...DEFAULT_LOOK, art: 'x'.repeat(256) } }), RunRejected);
});

void test('streak counts consecutive days', async () => {
  const kv = new MemoryKV();
  const d1 = new Date('2026-11-23T10:00:00Z');
  const d2 = new Date('2026-11-24T10:00:00Z');
  const d4 = new Date('2026-11-26T10:00:00Z');
  assert.equal((await submitRun(kv, 'hal', { day: dayOf(d1), log: fallLog }, d1)).streak, 1);
  assert.equal((await submitRun(kv, 'hal', { day: dayOf(d1), log: fallLog }, d1)).streak, 1);
  assert.equal((await submitRun(kv, 'hal', { day: dayOf(d2), log: fallLog }, d2)).streak, 2);
  assert.equal((await submitRun(kv, 'hal', { day: dayOf(d4), log: fallLog }, d4)).streak, 1);
});

void test("yesterday's board stays readable (last 7 days only)", async () => {
  const kv = new MemoryKV();
  await submitRun(kv, 'alice', { day: DAY, log: par() }, NOW);
  const tomorrow = new Date(NOW.getTime() + 86_400_000);
  assert.equal((await getLeaderboard(kv, 'alice', tomorrow)).rows.length, 0);
  const past = await getLeaderboard(kv, 'alice', tomorrow, 50, boardDay(DAY, tomorrow));
  assert.equal(past.day, DAY);
  assert.equal(past.rows[0]?.username, 'alice');
  const later = new Date(NOW.getTime() + 9 * 86_400_000);
  assert.equal(boardDay(DAY, later), dayOf(later)); // too old: today instead
  assert.equal(boardDay('2099-01-01', NOW), DAY); // the future: today
  assert.equal(boardDay('nope', NOW), DAY);
});

void test('a run that crosses midnight UTC still counts for its own day', async () => {
  const kv = new MemoryKV();
  const justAfter = new Date(`${dayOf(new Date(NOW.getTime() + 86_400_000))}T00:05:00Z`);
  const r = await submitRun(kv, 'bob', { day: DAY, log: par() }, justAfter);
  assert.equal(r.rank, 1);
  assert.equal((await getLeaderboard(kv, 'bob', NOW)).rows[0]?.username, 'bob');
  const late = new Date(justAfter.getTime() + 30 * 60_000);
  await assert.rejects(submitRun(kv, 'bob', { day: DAY, log: par() }, late), RunRejected);
});
