// "Share my result": a Wordle-style card the player posts (as themselves, only when they tap
// Share) on the post they're playing in. The server writes the card from verified data (best
// time, rank, streak, distance); the client only adds a row of level emoji, checked against a
// fixed alphabet. Following the Devvit rules for score comments:
// - a plain score card is a reply to the app's one stickied "results" comment on the post,
//   so repetitive scores stay folded away;
// - if the player writes their own message, it may be a top-level comment (message + card).

import { medalFor, MEDAL_EMOJI } from '../medals.ts';
import { twistFor } from '../sim/daily.ts';
import type { KV } from './kv.ts';
import { parseEndlessBest } from './endless.ts';
import { TWIST_TITLES, threadKey } from './daily-post.ts';
import { RunRejected, addChallenge, courseFor, currentStreak, dayOf, parseBest, parseStreak } from './service.ts';

export const MAX_SHARES_PER_DAY = 5;
const LEVEL_EMOJI = new Set(['🟩', '🟨', '🟥', '⬛']);

const fmt = (ticks: number): string => (ticks / 120).toFixed(2);
const prettyDay = (day: string): string =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

export type ShareRequest = { kind: 'daily' | 'endless'; levels?: string; note?: string };

export const NOTE_MAX = 280;
/** The text of the app's stickied comment that score cards reply to. */
export const RESULTS_THREAD_TEXT =
  "🏁 **Today's results**\n\nTap **Share** after a run and your result is posted here as a reply. Add a message to it and it goes in the main comments instead.";

/** The player's own words for a top-level comment: trimmed, one paragraph-ish, capped. Null = none. */
export const cleanNote = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, NOTE_MAX).trim();
  return /[\p{L}\p{N}]/u.test(t) ? t : null;
};

export type ShareOps = {
  /** the app posts the results comment on the post (stickied when it can) and returns its id */
  thread: (postId: string) => Promise<string>;
  /** a comment by the player under `parentId`: the post (t3) or a comment (t1) */
  reply: (parentId: string, text: string) => Promise<void>;
  /** true if the results comment was deleted or removed (only then is a new one made) */
  gone: (commentId: string) => Promise<boolean>;
};

/** Builds the comment text. Throws RunRejected if there is nothing (verified) to share. */
export const shareText = async (kv: KV, user: string, body: unknown, now: Date): Promise<string> => {
  const day = dayOf(now);
  const o = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  const streak = currentStreak(parseStreak(await kv.get(`streak:${user}`)), day);
  const fire = streak > 1 ? ` · 🔥 ${streak}-day streak` : '';
  const title = `**Hookline · ${prettyDay(day)} · ${TWIST_TITLES[twistFor(day)]}**`;

  if (o.kind === 'endless') {
    const best = parseEndlessBest(await kv.get(`ebest:${day}:${user}`));
    if (!best) throw new RunRejected('no endless run to share yet');
    // fair board (power-free runs) when you're on it, else the with-powers board
    const fair = await kv.zRank(`elbf:${day}`, user);
    const board = fair !== undefined ? `elbf:${day}` : `elb:${day}`;
    const [rank, players] = await Promise.all([kv.zRank(board, user), kv.zCard(board)]);
    return [title, '', `∞ Endless: **${best.score} m**`, `#${(rank ?? 0) + 1} of ${players}${fire}`].join('\n');
  }
  if (o.kind !== 'daily') throw new RunRejected('bad request');
  const best = parseBest(await kv.get(`best:${day}:${user}`));
  if (!best) throw new RunRejected('finish the course first');
  const levels = typeof o.levels === 'string' ? Array.from(o.levels) : [];
  const row = levels.length > 0 && levels.length <= 6 && levels.every((c) => LEVEL_EMOJI.has(c)) ? `${levels.join('')} · ` : '';
  const medal = MEDAL_EMOJI[medalFor(best.score, courseFor(day).parTicks)];
  const [rank, players] = await Promise.all([kv.zRank(`lb:${day}`, user), kv.zCard(`lb:${day}`)]);
  return [
    title,
    '',
    `${row}**${fmt(best.score)}s**${best.stars ? ` ★${best.stars}` : ''} ${medal}`,
    `#${(rank ?? 0) + 1} of ${players}${fire}`,
    '',
    `👻 Think you're faster? Open today's Hookline, tap **👻 Race** and pick u/${user} to race my ghost.`,
  ].join('\n');
};

/** The results comment on this post, made the first time someone shares there. */
const resultsThread = async (kv: KV, postId: string, ops: ShareOps, fresh = false): Promise<string> => {
  const known = fresh ? undefined : await kv.get(threadKey(postId));
  if (known) return known;
  const id = await ops.thread(postId);
  await kv.set(threadKey(postId), id);
  return id;
};

/** Rate-limited share: builds the card, then the player posts it (see the rules at the top). */
export const shareRun = async (
  kv: KV,
  user: string,
  body: unknown,
  now: Date,
  postId: string,
  ops: ShareOps,
): Promise<{ type: 'share'; text: string; where: 'thread' }> => {
  const card = await shareText(kv, user, body, now);
  const n = await kv.hIncrBy(`share:${dayOf(now)}`, user, 1);
  if (n > MAX_SHARES_PER_DAY) throw new RunRejected('too many shares today');
  const note = cleanNote((body as Record<string, unknown>).note);
  const text = note ? `${note}\n\n---\n\n${card}` : card;
  try {
    await postShare(kv, postId, ops, text);
  } catch (e) {
    await kv.hIncrBy(`share:${dayOf(now)}`, user, -1); // a failed share doesn't use up one of today's
    throw e;
  }
  // a shared daily run becomes a ghost challenge anyone can race today
  if ((body as Record<string, unknown>).kind === 'daily') await addChallenge(kv, user, now);
  return { type: 'share', text, where: 'thread' };
};

/**
 * Every score goes in as a reply to the post's one pinned results comment (Devvit Rules: no
 * top-level score comments), with or without the player's own message.
 */
const postShare = async (kv: KV, postId: string, ops: ShareOps, text: string): Promise<void> => {
  const thread = await resultsThread(kv, postId, ops);
  try {
    await ops.reply(thread, text);
  } catch (e) {
    // only a removed results comment gets replaced; any other failure is reported as it is
    if (!(await ops.gone(thread))) throw e;
    console.error('results comment was removed, making a new one');
    await ops.reply(await resultsThread(kv, postId, ops, true), text);
  }
};
