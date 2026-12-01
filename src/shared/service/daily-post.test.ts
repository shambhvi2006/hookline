import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryKV } from './kv.ts';
import { courseFor, submitRun } from './service.ts';
import { TWIST_TITLES, dailyPostTitle, featureDay, getSplash, runDailyPost, summarizeDay } from './daily-post.ts';
import { twistFor } from '../sim/daily.ts';
import type { RedditOps } from './daily-post.ts';
import { submitEndlessRun } from './endless.ts';
import { Endless, endlessSeed } from '../sim/endless.ts';

const DAY1 = '2026-11-24';
const NOON1 = new Date(`${DAY1}T12:00:00Z`);
const MIDNIGHT2 = new Date('2026-11-25T00:00:05Z');

const fakeReddit = () => {
  const calls: { posts: { title: string; text: string; day: string }[]; comments: [string, string][]; pins: [string, string | null][] } = {
    posts: [],
    comments: [],
    pins: [],
  };
  const ops: RedditOps = {
    submit: async ({ title, text, postData }) => {
      calls.posts.push({ title, text, day: postData.day });
      return { postId: `t3_${calls.posts.length}`, url: `https://reddit.test/${calls.posts.length}` };
    },
    comment: async (id, text) => {
      calls.comments.push([id, text]);
      return `t1_recap${calls.comments.length}`;
    },
    pin: async (id, prev) => {
      calls.pins.push([id, prev]);
    },
  };
  return { calls, ops };
};

const playDay1 = async (kv: MemoryKV): Promise<void> => {
  const { parLog } = courseFor(DAY1);
  await submitRun(kv, 'ann', { day: DAY1, log: parLog }, NOON1); // finishes
  await submitRun(kv, 'bo', { day: DAY1, log: [{ t: 1, hold: false, choice: 'auto' }] }, NOON1); // falls at the start
  await submitRun(kv, 'cy', { day: DAY1, log: [{ t: 1, hold: false, choice: 'auto' }] }, NOON1);
  const e = new Endless(endlessSeed(DAY1));
  while (e.ready < 3) e.next();
  await submitEndlessRun(kv, 'bo', { day: DAY1, log: e.par.filter((x) => x.t < 1500) }, NOON1);
};

void test('post titles name the featured section', () => {
  assert.equal(dailyPostTitle('2026-11-24'), `Hookline · Flood Tuesday · Nov 24 · ${TWIST_TITLES[twistFor('2026-11-24')]}`);
  assert.equal(dailyPostTitle('2026-11-25'), `Hookline · Colour Wednesday · Nov 25 · ${TWIST_TITLES[twistFor('2026-11-25')]}`);
  // Mondays are plain rooftops: the old title
  assert.equal(dailyPostTitle('2026-11-23'), `Hookline · Mon, Nov 23 · Today's twist: ${TWIST_TITLES[twistFor('2026-11-23')]}`);
  assert.equal(featureDay('2026-11-23'), null);
});

void test("the daily job posts today's course with a recap of yesterday, once", async () => {
  const kv = new MemoryKV();
  await playDay1(kv);
  const { calls, ops } = fakeReddit();

  const first = await runDailyPost(kv, MIDNIGHT2, ops);
  assert.equal(first.created, true);
  assert.equal(calls.posts.length, 1);
  assert.equal(calls.posts[0]!.title, dailyPostTitle('2026-11-25'));
  assert.match(calls.posts[0]!.title, /^Hookline · Colour Wednesday · Nov 25 · /);
  assert.equal(calls.posts[0]!.day, '2026-11-25');
  const recap = calls.comments[0]![1];
  assert.equal(calls.comments[0]![0], first.postId);
  assert.match(recap, /🥇 u\/ann \d+\.\d\ds/);
  assert.match(recap, /∞ Endless: u\/bo swung \*\*\d+ m\*\*/);
  assert.match(recap, /Deadliest level: Level 1 · Warm-up \(2 falls\)/);
  assert.match(recap, /3 players swung, 1 run reached the finish/);
  // the recap is the stickied comment that shared score cards reply to
  assert.equal(await kv.get(`sharethread:${first.postId}`), 't1_recap1');
  assert.deepEqual(calls.pins, [[first.postId, null]]);

  const again = await runDailyPost(kv, new Date('2026-11-25T09:00:00Z'), ops);
  assert.equal(again.created, false);
  assert.equal(again.postId, first.postId);
  assert.equal(calls.posts.length, 1, 'no second post the same day');

  const next = await runDailyPost(kv, new Date('2026-11-26T00:00:01Z'), ops);
  assert.deepEqual(calls.pins.at(-1), [next.postId, first.postId], 'pins the new post, unpins the old');
  assert.match(calls.comments.at(-1)![1], /Nobody finished the course/);
});

void test('a failing comment or pin does not lose the post', async () => {
  const kv = new MemoryKV();
  const { calls, ops } = fakeReddit();
  const broken: RedditOps = { ...ops, comment: async () => Promise.reject(new Error('no')), pin: async () => Promise.reject(new Error('not a mod')) };
  const r = await runDailyPost(kv, MIDNIGHT2, broken);
  assert.equal(r.created, true);
  assert.equal((await runDailyPost(kv, MIDNIGHT2, broken)).created, false);
  assert.equal(calls.posts.length, 1);
});

void test('the feed card shows the leader, endless #1, deadliest level and your streak', async () => {
  const kv = new MemoryKV();
  await playDay1(kv);
  const s = await getSplash(kv, 'ann', NOON1);
  assert.equal(s.players, 3);
  assert.equal(s.leader?.username, 'ann');
  assert.equal(s.endlessLeader?.username, 'bo');
  assert.equal(s.deadliest?.level, 1);
  assert.deepEqual(s.me, { streak: 1, rank: 1 });
  assert.equal((await getSplash(kv, null, NOON1)).me, null);
  const empty = await summarizeDay(new MemoryKV(), DAY1);
  assert.equal(empty.deadliest, null);
  assert.deepEqual(empty.top, []);
});
