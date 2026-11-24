import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryKV } from './kv.ts';
import { courseFor, getToday, liveCount, submitRun } from './service.ts';

const DAY = '2026-11-24';
const NOW = new Date(`${DAY}T12:00:00Z`);


void test('your rival is the player just above you; before you finish, the slowest finisher', async () => {
  const kv = new MemoryKV();
  const par = courseFor(DAY).parLog;
  // five finishers with the same time: ranks 1..5 in insertion order of equal scores
  for (const u of ['a', 'b', 'c', 'd', 'e']) await submitRun(kv, u, { day: DAY, log: par }, NOW);
  const fresh = await getToday(kv, 'newbie', NOW);
  assert.equal(fresh.rival?.rank, 5, 'not on the board yet: race the last finisher');
  const e = await getToday(kv, 'e', NOW);
  assert.equal(e.rival?.rank, 4, 'rank 5 races rank 4');
  const a = await getToday(kv, 'a', NOW);
  assert.equal(a.rival, null, 'top 3 are already shown as ghosts');
});

void test('live count: distinct players active in the last two minutes', async () => {
  const kv = new MemoryKV();
  await getToday(kv, 'x', NOW);
  await getToday(kv, 'y', new Date(NOW.getTime() + 61_000));
  await getToday(kv, 'x', new Date(NOW.getTime() + 62_000));
  assert.equal(await liveCount(kv, new Date(NOW.getTime() + 65_000)), 2);
  assert.equal(await liveCount(kv, new Date(NOW.getTime() + 10 * 60_000)), 0);
  const t = await getToday(kv, null, new Date(NOW.getTime() + 65_000));
  assert.equal(t.live, 2, 'logged-out viewers see the count but are not counted');
});
