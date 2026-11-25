import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryKV } from './kv.ts';
import { buy, equip, getWallet } from './wallet.ts';
import { submitEndlessRun } from './endless.ts';
import { RunRejected } from './service.ts';
import { Endless, endlessSeed, metres, runEndless } from '../sim/endless.ts';
import type { InputLog } from '../sim/types.ts';
import { EARN, POWER_PRICES, START_COINS, newEarned, payout } from '../wallet.ts';

const NOW = new Date('2026-11-25T15:00:00Z');
const DAY = '2026-11-25';

const runTo = (ticks: number): InputLog => {
  const e = new Endless(endlessSeed(DAY));
  while (e.ready < 6) e.next();
  return e.par.filter((ev) => ev.t <= ticks).concat([{ t: ticks + 1, hold: false, choice: 'auto' }]);
};

void test('everyone starts with enough coins for one power', async () => {
  const kv = new MemoryKV();
  const w0 = await getWallet(kv, 'ann');
  assert.equal(w0.wallet.coins, START_COINS);
  const w1 = await buy(kv, 'ann', { id: 'dash' });
  assert.equal(w1.wallet.coins, START_COINS - POWER_PRICES[0]);
  assert.equal(w1.wallet.powers.dash, 1);
  assert.equal(w1.wallet.equipped, 'dash');
  // can't afford a second one yet
  await assert.rejects(buy(kv, 'ann', { id: 'jump' }), RunRejected);
  await assert.rejects(buy(kv, 'ann', { id: 'fly' }), RunRejected);
  // equip only what you own
  await assert.rejects(equip(kv, 'ann', { id: 'jump' }), RunRejected);
  assert.equal((await equip(kv, 'ann', { id: null })).wallet.equipped, null);
});

void test('power runs are only accepted if you own the power', async () => {
  const kv = new MemoryKV();
  const log = runTo(1200);
  await assert.rejects(submitEndlessRun(kv, 'bo', { day: DAY, log, power: { id: 'shield', level: 1 } }, NOW), RunRejected);
  await buy(kv, 'bo', { id: 'shield' });
  await assert.rejects(submitEndlessRun(kv, 'bo', { day: DAY, log, power: { id: 'shield', level: 2 } }, NOW), RunRejected);
  const r = await submitEndlessRun(kv, 'bo', { day: DAY, log, power: { id: 'shield', level: 1 } }, NOW);
  // the server replays with the shield on
  const expect = metres(runEndless(new Endless(endlessSeed(DAY)), log, undefined, { id: 'shield', level: 1 }).maxX);
  assert.equal(r.metres, expect);
  assert.ok(r.coins && r.coins.earned > 0);
});

void test('coins are paid once per achievement per day', () => {
  let e = newEarned();
  const a = payout(e, { kind: 'daily', finished: true, medal: 'silver', stars: 2 });
  assert.equal(a.coins, EARN.firstRun + EARN.finish + EARN.medal.silver + 2 * EARN.star);
  e = a.earned;
  const same = payout(e, { kind: 'daily', finished: true, medal: 'silver', stars: 2 });
  assert.equal(same.coins, 0);
  const gold = payout(e, { kind: 'daily', finished: true, medal: 'gold', stars: 3 });
  assert.equal(gold.coins, EARN.medal.gold - EARN.medal.silver + EARN.star);
  e = gold.earned;
  const far = payout(e, { kind: 'endless', metres: 205 });
  assert.equal(far.coins, 10);
  const farther = payout(far.earned, { kind: 'endless', metres: 250 });
  assert.equal(farther.coins, 2);
  const own = payout(e, { kind: 'level', id: 'x', cleared: true, ownLevel: true });
  assert.equal(own.coins, 0);
  const lv = payout(e, { kind: 'level', id: 'x', cleared: true, ownLevel: false });
  assert.equal(lv.coins, EARN.levelClear);
  assert.equal(payout(lv.earned, { kind: 'level', id: 'x', cleared: true, ownLevel: false }).coins, 0);
});
