import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryKV } from './kv.ts';
import { bossFor, getWeekly, getWeeklyBoard, submitWeeklyRun } from './weekly.ts';
import { getWallet } from './wallet.ts';
import { RunRejected } from './service.ts';
import { EARN, START_COINS } from '../wallet.ts';

const NOW = new Date('2026-11-25T15:00:00Z');
const WEEK = '2026-11-23';

void test('boss runs are replayed and ranked for the whole week', async () => {
  const kv = new MemoryKV();
  const boss = bossFor(WEEK);
  const par = boss.parLog;
  const short = par.filter((e) => e.t < 600).concat([{ t: 600, hold: false, choice: 'auto' }]);

  const miss = await submitWeeklyRun(kv, 'ann', { week: WEEK, log: short }, NOW);
  assert.equal(miss.finished, false);
  assert.equal(miss.rank, null);

  const win = await submitWeeklyRun(kv, 'ann', { week: WEEK, log: par }, NOW);
  assert.equal(win.finished, true);
  assert.equal(win.newBest, true);
  assert.equal(win.rank, 1);
  // first win pays the boss bonus (plus the first-run-of-the-day bonus from the earlier try)
  assert.equal((await getWallet(kv, 'ann')).wallet.coins, START_COINS + EARN.firstRun + EARN.bossFinish);
  const again = await submitWeeklyRun(kv, 'ann', { week: WEEK, log: par }, NOW);
  assert.equal(again.coins?.earned, 0);

  // later in the same week, still the same boss and board
  const sunday = new Date('2026-11-29T22:00:00Z');
  const w = await getWeekly(kv, 'ann', sunday);
  assert.equal(w.week, WEEK);
  assert.equal(w.me.rank, 1);
  assert.equal(w.top[0]?.username, 'ann');
  assert.equal(w.endsInMs, 2 * 3_600_000);
  const board = await getWeeklyBoard(kv, null, sunday);
  assert.equal(board.rows.length, 1);
  assert.equal(board.weekly?.week, WEEK);

  // a new week: new board
  await assert.rejects(submitWeeklyRun(kv, 'ann', { week: WEEK, log: par }, new Date('2026-11-30T01:00:00Z')), RunRejected);
  assert.equal((await getWeeklyBoard(kv, null, new Date('2026-11-30T01:00:00Z'))).rows.length, 0);
});
