import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryKV } from './kv.ts';
import { getModeBoard, getStars, submitModeRun } from './modes.ts';
import { submitRun, courseFor, RunRejected } from './service.ts';
import { buy, getWallet } from './wallet.ts';
import { getWatch } from './watch.ts';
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

void test('power runs only count on the open board; the fair board is power-free', async () => {
  const kv = new MemoryKV();
  const lv = modeLevel('flood', 0);
  await buy(kv, 'pow', { id: 'shield' });
  const powered = await submitModeRun(kv, 'pow', { mode: 'flood', index: 0, log: lv.parLog, power: { id: 'shield', level: 1 } }, NOW);
  assert.equal(powered.finished, true);
  assert.equal(powered.ranked, false);
  assert.equal(powered.rank, null);
  assert.equal(powered.openRank, 1);
  assert.equal((await getModeBoard(kv, null, { mode: 'flood', index: 0 })).rows.length, 0);
  assert.equal((await getModeBoard(kv, null, { mode: 'flood', index: 0 }, true)).rows[0]?.username, 'pow');

  const pure = await submitModeRun(kv, 'sky', { mode: 'flood', index: 0, log: lv.parLog }, NOW);
  assert.equal(pure.ranked, true);
  assert.equal(pure.rank, 1);
  const fair = await getModeBoard(kv, null, { mode: 'flood', index: 0 });
  assert.deepEqual(fair.rows.map((r) => r.username), ['sky']);
  assert.equal(fair.boards, 'fair');

  // a board row can be watched: the stored log plays back to the same time
  const w = await getWatch(kv, { kind: 'mode', mode: 'flood', index: '0', user: 'sky' }, NOW);
  assert.deepEqual(w.log, lv.parLog);
  assert.equal(w.ticks, lv.parTicks);
  await assert.rejects(getWatch(kv, { kind: 'mode', mode: 'flood', index: '0', user: 'pow' }, NOW), RunRejected);
  assert.equal((await getWatch(kv, { kind: 'mode', mode: 'flood', index: '0', user: 'pow', open: '1' }, NOW)).power?.id, 'shield');
  await assert.rejects(getWatch(kv, { kind: 'nope', user: 'sky' }, NOW), RunRejected);
});
