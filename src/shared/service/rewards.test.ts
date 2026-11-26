import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryKV } from './kv.ts';
import { claimReward, getRewards } from './rewards.ts';
import { RunRejected } from './service.ts';
import { getWallet } from './wallet.ts';
import { DAILY_REWARDS } from '../rewards.ts';
import { START_COINS } from '../wallet.ts';

const at = (day: string): Date => new Date(`${day}T12:00:00Z`);

void test('daily rewards: one collect a day, the calendar walks forward, a missed day starts over', async () => {
  const kv = new MemoryKV();
  const first = await getRewards(kv, 'kim', at('2026-11-20'));
  assert.equal(first.claimedToday, false);
  assert.equal(first.slot, 0);

  const c1 = await claimReward(kv, 'kim', at('2026-11-20'));
  assert.equal(c1.collected, DAILY_REWARDS[0]);
  assert.equal(c1.streak, 1);
  await assert.rejects(claimReward(kv, 'kim', at('2026-11-20')), RunRejected);

  const c2 = await claimReward(kv, 'kim', at('2026-11-21'));
  assert.equal(c2.collected, DAILY_REWARDS[1]);
  assert.equal(c2.streak, 2);
  assert.equal((await getWallet(kv, 'kim')).wallet.coins, START_COINS + DAILY_REWARDS[0] + DAILY_REWARDS[1]);

  // skip the 22nd: back to day 1
  const v = await getRewards(kv, 'kim', at('2026-11-23'));
  assert.equal(v.streak, 0);
  assert.equal(v.slot, 0);
  assert.equal((await claimReward(kv, 'kim', at('2026-11-23'))).collected, DAILY_REWARDS[0]);
});

void test('day 7 is the big one, then the week starts again', async () => {
  const kv = new MemoryKV();
  const got: number[] = [];
  for (let d = 1; d <= 8; d++) got.push((await claimReward(kv, 'lu', at(`2026-11-${String(d).padStart(2, '0')}`))).collected ?? 0);
  assert.deepEqual(got, [...DAILY_REWARDS, DAILY_REWARDS[0]]);
});

void test('logged out: the calendar shows, nothing is saved', async () => {
  const r = await getRewards(new MemoryKV(), null, at('2026-11-20'));
  assert.equal(r.saved, false);
  assert.equal(r.total, null);
});
