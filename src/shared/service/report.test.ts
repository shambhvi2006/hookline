import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryKV } from './kv.ts';
import { ART_REPORT_LIMIT, getLeaderboard, looksFor, reportArt, saveLook, submitRun, courseFor } from './service.ts';
import { DEFAULT_LOOK, STARTER_ART } from '../swinger.ts';

const NOW = new Date('2026-11-25T12:00:00Z');

void test('a drawing is hidden for everyone once enough different players report it', async () => {
  const kv = new MemoryKV();
  await saveLook(kv, 'artist', { look: { ...DEFAULT_LOOK, art: STARTER_ART, useArt: true } });
  await submitRun(kv, 'artist', { day: '2026-11-25', log: courseFor('2026-11-25').parLog }, NOW);

  await assert.rejects(reportArt(kv, 'artist', { username: 'artist' }), /yourself/);
  await assert.rejects(reportArt(kv, 'x', { username: '../evil' }), /bad username/);

  for (let i = 0; i < ART_REPORT_LIMIT - 1; i++) assert.equal((await reportArt(kv, `r${i}`, { username: 'artist' })).hidden, false);
  // the same reporter again does not count twice
  assert.equal((await reportArt(kv, 'r0', { username: 'artist' })).hidden, false);
  assert.equal((await looksFor(kv, ['artist']))[0]?.useArt, true);

  assert.equal((await reportArt(kv, 'last', { username: 'artist' })).hidden, true);
  assert.equal((await looksFor(kv, ['artist']))[0]?.useArt, false);
  const board = await getLeaderboard(kv, null, NOW);
  assert.equal(board.rows[0]?.look?.useArt, false, 'boards and ghosts get the plain swinger');
});
