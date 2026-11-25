import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryKV } from './kv.ts';
import { getModeBoard, getStars, submitModeRun } from './modes.ts';
import { submitRun, courseFor, RunRejected } from './service.ts';
import { getWallet } from './wallet.ts';
import { modeLevel } from '../sim/modes.ts';
import { EARN, START_COINS } from '../wallet.ts';

const NOW = new Date('2026-11-25T15:00:00Z');

void test('mode runs are replayed, stars kept per level and paid once', async () => {
  const kv = new MemoryKV();
  const lv = modeLevel('flood', 0);
  const fall = [{ t: 5, hold: false, choice: 'auto' as const }];
  const miss = await submitModeRun(kv, 'ann', { mode: 'flood', index: 0, log: fall }, NOW);
  assert.equal(miss.finished, false);
  assert.equal(miss.stars, 0);

  const win = await submitModeRun(kv, 'ann', { mode: 'flood', index: 0, log: lv.parLog }, NOW);
  assert.equal(win.finished, true);
  assert.equal(win.stars, 3);
  assert.equal(win.newStars, 3);
  assert.equal(win.total, 3);
  assert.equal(win.rank, 1);
  assert.equal((await getWallet(kv, 'ann')).wallet.coins, START_COINS + EARN.firstRun + 3 * EARN.modeStar);
  const again = await submitModeRun(kv, 'ann', { mode: 'flood', index: 0, log: lv.parLog }, NOW);
  assert.equal(again.newStars, 0);
  assert.equal(again.coins?.earned, 0);

  const stars = await getStars(kv, 'ann');
  assert.deepEqual(stars.levels, { 'flood:0': 3 });
  const board = await getModeBoard(kv, null, { mode: 'flood', index: 0 });
  assert.equal(board.rows[0]?.username, 'ann');
  await assert.rejects(submitModeRun(kv, 'ann', { mode: 'flood', index: 12, log: fall }, NOW), RunRejected);
  await assert.rejects(submitModeRun(kv, 'ann', { mode: 'nope', index: 0, log: fall }, NOW), RunRejected);
});

void test('a daily medal adds stars (best per day)', async () => {
  const kv = new MemoryKV();
  const day = '2026-11-25';
  const { parLog } = courseFor(day);
  await submitRun(kv, 'bo', { day, log: parLog }, NOW);
  const s = await getStars(kv, 'bo');
  assert.equal(s.daily, 3); // the par run is gold
  assert.equal(s.total, 3);
});
