// The automatic daily post: once a day (scheduler, 00:00 UTC) a new post for the new course,
// pinned, with a comment recapping yesterday. Also the data behind the feed card (splash).
// Pure logic over KV + injected Reddit calls so it can be unit-tested.

import type { DailyPostData, SplashResponse } from '../api.ts';
import { sectionIndexAt } from '../sim/course.ts';
import { featureFor, twistFor } from '../sim/daily.ts';
import { SECTION_INFO } from '../sim/features.ts';
import type { Twist } from '../sim/types.ts';
import type { KV } from './kv.ts';
import { courseFor, dayOf, liveCount, markLive, parseJson } from './service.ts';

export const TWIST_TITLES: Record<Twist, string> = {
  calm: 'Calm night',
  windy: 'Wind storm',
  'low-gravity': 'Low gravity',
  blackout: 'Blackout',
  'rush-hour': 'Rush hour',
  'star-shower': 'Star shower',
};

const K = {
  post: (day: string) => `dailypost:${day}`,
  latest: 'dailypost:latest',
};

export const prevDay = (day: string): string => new Date(Date.parse(day) - 86_400_000).toISOString().slice(0, 10);
const fmt = (ticks: number): string => (ticks / 120).toFixed(2);
const prettyDay = (day: string): string =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

export type DaySummary = {
  day: string;
  twist: Twist;
  players: number;
  finishes: number;
  top: { username: string; score: number }[];
  endless: { username: string; metres: number } | null;
  endlessPlayers: number;
  deadliest: { level: number; name: string; deaths: number } | null;
};

/** Which level killed the most players on `day` (from the 100-px graveyard buckets). */
const deadliestLevel = async (kv: KV, day: string): Promise<DaySummary['deadliest']> => {
  const grave = await kv.hGetAll(`grave:${day}`);
  const { course } = courseFor(day);
  const byLevel = new Map<number, number>();
  for (const [x, n] of Object.entries(grave)) {
    const lvl = sectionIndexAt(course, Number(x) + 50);
    byLevel.set(lvl, (byLevel.get(lvl) ?? 0) + Number(n));
  }
  let best: DaySummary['deadliest'] = null;
  for (const [level, deaths] of byLevel)
    if (deaths > 0 && (!best || deaths > best.deaths)) best = { level: level + 1, name: course.sections[level]?.name ?? '', deaths };
  return best;
};

export const summarizeDay = async (kv: KV, day: string): Promise<DaySummary> => {
  const [stats, top, endlessTop, endlessPlayers, deadliest] = await Promise.all([
    kv.hGetAll(`stats:${day}`),
    kv.zRange(`lb:${day}`, 0, 2),
    kv.zRange(`elb:${day}`, 0, 0),
    kv.zCard(`elb:${day}`),
    deadliestLevel(kv, day),
  ]);
  const e = endlessTop[0];
  return {
    day,
    twist: twistFor(day),
    players: Number(stats.players ?? 0),
    finishes: Number(stats.finishes ?? 0),
    top: top.map((m) => ({ username: m.member, score: m.score })),
    endless: e ? { username: e.member, metres: -e.score } : null,
    endlessPlayers,
    deadliest,
  };
};

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
/** "Flood Tuesday", or null on plain rooftop days (Mondays). */
export const featureDay = (day: string): string | null => {
  const f = featureFor(day);
  return f === 'rooftops' ? null : `${SECTION_INFO[f].day} ${WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]}`;
};
const shortDay = (day: string): string => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** "Hookline · Flood Tuesday · Nov 24 · Blackout" (Mondays: "Hookline · Mon, Nov 23 · Today's twist: …"). */
export const dailyPostTitle = (day: string): string => {
  const fd = featureDay(day);
  return fd ? `Hookline · ${fd} · ${shortDay(day)} · ${TWIST_TITLES[twistFor(day)]}` : `Hookline · ${prettyDay(day)} · Today's twist: ${TWIST_TITLES[twistFor(day)]}`;
};

/** Markdown recap of yesterday, posted as a comment on the new day's post. */
export const recapText = (y: DaySummary, today: string): string => {
  const lines: string[] = [`**Yesterday on Hookline (${prettyDay(y.day)}, ${TWIST_TITLES[y.twist]})**`, ''];
  if (y.top.length) {
    const medals = ['🥇', '🥈', '🥉'];
    lines.push(y.top.map((t, i) => `${medals[i]} u/${t.username} ${fmt(t.score)}s`).join(' · '), '');
  } else lines.push('Nobody finished the course. It stays undefeated.', '');
  if (y.endless) lines.push(`∞ Endless: u/${y.endless.username} swung **${y.endless.metres} m** before the city got them.`, '');
  if (y.deadliest) lines.push(`💀 Deadliest level: Level ${y.deadliest.level} · ${y.deadliest.name} (${y.deadliest.deaths} falls)`, '');
  lines.push(
    `${y.players} ${y.players === 1 ? 'player' : 'players'} swung, ${y.finishes} ${y.finishes === 1 ? 'run' : 'runs'} reached the finish.`,
    '',
    `${featureDay(today) ? `It's **${featureDay(today)}**: ${SECTION_INFO[featureFor(today)].blurb} ` : ''}Today's twist: **${TWIST_TITLES[twistFor(today)]}**. Same course for everyone. Tap **Share** after a run and your result is posted as a reply here.`,
  );
  return lines.join('\n');
};

/** Redis key: the stickied comment on a post that shared score cards reply to. */
export const threadKey = (postId: string): string => `sharethread:${postId}`;

export type RedditOps = {
  submit: (o: { title: string; postData: DailyPostData; text: string }) => Promise<{ postId: string; url: string }>;
  /** the app's recap comment, stickied; returns its id (score cards are shared as replies to it) */
  comment: (postId: string, text: string) => Promise<string | void>;
  /** pin the new post, unpin the old one (best effort: needs the app to be a moderator) */
  pin: (postId: string, previous: string | null) => Promise<void>;
};

export type DailyPostResult = { created: boolean; day: string; postId: string; url: string };

/** Creates today's post unless it already exists. Safe to run again (cron retries, menu item). */
export const runDailyPost = async (kv: KV, now: Date, ops: RedditOps): Promise<DailyPostResult> => {
  const day = dayOf(now);
  const existing = parseJson(await kv.get(K.post(day))) as { postId?: unknown; url?: unknown } | null;
  if (existing && typeof existing.postId === 'string')
    return { created: false, day, postId: existing.postId, url: typeof existing.url === 'string' ? existing.url : '' };

  const y = await summarizeDay(kv, prevDay(day));
  const recap = recapText(y, day);
  const post = await ops.submit({
    title: dailyPostTitle(day),
    postData: { kind: 'daily', day },
    text: `Hookline, the daily swinging game.${featureDay(day) ? ` It's ${featureDay(day)}.` : ''} Today's twist: ${TWIST_TITLES[twistFor(day)]}. Open this post on new Reddit or the app to play.\n\n${recap}`,
  });
  const previous = (await kv.get(K.latest)) ?? null;
  await kv.set(K.post(day), JSON.stringify(post));
  await kv.set(K.latest, post.postId);
  // the post exists now: a failing comment or pin must not make the job create a second one
  try {
    const id = await ops.comment(post.postId, recap);
    if (id) await kv.set(threadKey(post.postId), id);
  } catch (e) {
    console.error('daily recap comment failed', e);
  }
  try {
    await ops.pin(post.postId, previous);
  } catch (e) {
    console.error('daily pin failed', e);
  }
  return { created: true, day, ...post };
};

/** Data for the inline feed card: today at a glance. */
export const getSplash = async (kv: KV, user: string | null, now: Date): Promise<SplashResponse> => {
  const day = dayOf(now);
  const s = await summarizeDay(kv, day);
  let me: SplashResponse['me'] = null;
  if (user) {
    const [streakRaw, rank] = await Promise.all([kv.get(`streak:${user}`), kv.zRank(`lb:${day}`, user)]);
    const st = parseJson(streakRaw) as { last?: unknown; count?: unknown } | null;
    const live = st && typeof st.count === 'number' && (st.last === day || st.last === prevDay(day));
    me = { streak: live ? (st.count as number) : 0, rank: rank === undefined ? null : rank + 1 };
  }
  const lead = s.top[0];
  await markLive(kv, user, now);
  return {
    type: 'splash',
    live: await liveCount(kv, now),
    day,
    twist: s.twist,
    players: s.players,
    leader: lead ? { username: lead.username, score: lead.score } : null,
    endlessLeader: s.endless,
    deadliest: s.deadliest,
    me,
  };
};
