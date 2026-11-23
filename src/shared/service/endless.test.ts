import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryKV } from './kv.ts';
import { getEndless, getEndlessBoard, submitEndlessRun } from './endless.ts';
import { RunRejected } from './service.ts';
import { Endless, endlessSeed, metres, runEndless } from '../sim/endless.ts';
import type { InputLog } from '../sim/types.ts';

const NOW = new Date('2026-11-25T15:00:00Z');
const DAY = '2026-11-25';

/** The par line cut short after `ticks`: a run that gets some way and then falls. */
const runTo = (ticks: number): InputLog => {
  const e = new Endless(endlessSeed(DAY));
  while (e.ready < 6) e.next();
  return e.par.filter((ev) => ev.t <= ticks).concat([{ t: ticks + 1, hold: false, choice: 'auto' }]);
};

void test('endless runs are replayed on the server and ranked by distance', async () => {
  const kv = new MemoryKV();
  const short = runTo(600);
  const long = runTo(2400);
  const expect = metres(runEndless(new Endless(endlessSeed(DAY)), long).maxX);

  const a = await submitEndlessRun(kv, 'ann', { day: DAY, log: short }, NOW);
  assert.equal(a.newBest, true);
  assert.equal(a.rank, 1);
  const b = await submitEndlessRun(kv, 'bo', { day: DAY, log: long }, NOW);
  assert.equal(b.metres, expect);
  assert.equal(b.rank, 1);
  const again = await submitEndlessRun(kv, 'bo', { day: DAY, log: short }, NOW);
  assert.equal(again.newBest, false);
  assert.equal(again.best, expect);

  const board = await getEndlessBoard(kv, 'ann', NOW);
  assert.equal(board.endless, true);
  assert.deepEqual(board.rows.map((r) => [r.username, r.score]), [['bo', expect], ['ann', a.metres]]);
  assert.equal(board.me?.rank, 2);

  const today = await getEndless(kv, 'ann', NOW);
  assert.equal(today.top[0]?.username, 'bo');
  assert.equal(today.top[0]?.score, expect);
  assert.equal(today.me.best?.score, a.metres);
  assert.equal(today.players, 2);
});

void test('endless rejects stale days and broken logs', async () => {
  const kv = new MemoryKV();
  await assert.rejects(submitEndlessRun(kv, 'ann', { day: '2026-11-24', log: [] }, NOW), /stale day/);
  await assert.rejects(submitEndlessRun(kv, 'ann', { day: DAY, log: [{ t: 0, hold: true, choice: 'auto' }] }, NOW), RunRejected);
});
