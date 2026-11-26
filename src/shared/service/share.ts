// "Share my result": a Wordle-style card posted as a comment on the post you're playing in.
// The server writes the text from verified data (best time, rank, streak, distance); the
// client only adds a row of level emoji, checked against a fixed alphabet. So the button can
// never be used to post arbitrary text.

import { medalFor, MEDAL_EMOJI } from '../medals.ts';
import { twistFor } from '../sim/daily.ts';
import type { KV } from './kv.ts';
import { parseEndlessBest } from './endless.ts';
import { TWIST_TITLES } from './daily-post.ts';
import { RunRejected, addChallenge, courseFor, currentStreak, dayOf, parseBest, parseStreak } from './service.ts';

export const MAX_SHARES_PER_DAY = 5;
const LEVEL_EMOJI = new Set(['🟩', '🟨', '🟥', '⬛']);

const fmt = (ticks: number): string => (ticks / 120).toFixed(2);
const prettyDay = (day: string): string =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

export type ShareRequest = { kind: 'daily' | 'endless'; levels?: string };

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

/** Rate-limited share: builds the text, then `post` puts it in the comments. */
export const shareRun = async (
  kv: KV,
  user: string,
  body: unknown,
  now: Date,
  post: (text: string) => Promise<void>,
): Promise<{ type: 'share'; text: string }> => {
  const text = await shareText(kv, user, body, now);
  const n = await kv.hIncrBy(`share:${dayOf(now)}`, user, 1);
  if (n > MAX_SHARES_PER_DAY) throw new RunRejected('too many shares today');
  await post(text);
  // a shared daily run becomes a ghost challenge anyone can race today
  if ((body as Record<string, unknown>).kind === 'daily') await addChallenge(kv, user, now);
  return { type: 'share', text };
};
