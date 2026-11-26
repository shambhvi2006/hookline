// Coins and powers. Everyone starts with enough coins for one power; playing earns more.
// You own powers and upgrade them, but carry only one per run. Powers work in Endless and
// community levels; the daily course stays the same for everyone.
// Pure rules, shared by the server (authoritative) and the client (offline fallback).

import { DASH_CHARGES, JUMP_MULT, MAX_POWER_LEVEL, POWER_IDS, ROPE_MULT, SHIELD_HITS, isPowerId } from './sim/powers.ts';
import type { PowerId } from './sim/powers.ts';
import type { Medal } from './medals.ts';

export type Wallet = {
  coins: number;
  /** level owned per power: 0 = not owned, 1–3 */
  powers: Record<PowerId, number>;
  /** the power you carry into Endless and levels (null = none) */
  equipped: PowerId | null;
};

export const START_COINS = 150;
/** Price to reach level n (index n - 1): unlock, level 2, level 3. */
export const POWER_PRICES = [100, 200, 400] as const;

export const priceFor = (w: Wallet, id: PowerId): number | null => {
  const owned = w.powers[id];
  return owned >= MAX_POWER_LEVEL ? null : POWER_PRICES[owned]!;
};

export const newWallet = (): Wallet => ({ coins: START_COINS, powers: { jump: 0, dash: 0, shield: 0, rope: 0 }, equipped: null });

export const parseWallet = (v: unknown): Wallet | null => {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.coins !== 'number' || !Number.isInteger(o.coins) || o.coins < 0) return null;
  const pw = typeof o.powers === 'object' && o.powers !== null ? (o.powers as Record<string, unknown>) : {};
  const powers = newWallet().powers;
  for (const id of POWER_IDS) {
    const n = pw[id];
    powers[id] = typeof n === 'number' && Number.isInteger(n) ? Math.max(0, Math.min(MAX_POWER_LEVEL, n)) : 0;
  }
  const equipped = isPowerId(o.equipped) && powers[o.equipped] > 0 ? o.equipped : null;
  return { coins: o.coins, powers, equipped };
};

/** Buy or upgrade a power. Returns the new wallet, or an error message. */
export const buyPower = (w: Wallet, id: PowerId): Wallet | string => {
  const price = priceFor(w, id);
  if (price === null) return 'already at max level';
  if (w.coins < price) return 'not enough coins';
  const owned = w.powers[id];
  return { coins: w.coins - price, powers: { ...w.powers, [id]: owned + 1 }, equipped: owned === 0 ? id : w.equipped };
};

export const equipPower = (w: Wallet, id: PowerId | null): Wallet | string => {
  if (id !== null && w.powers[id] === 0) return 'not owned';
  return { ...w, equipped: id };
};

// ---------------------------------------------------------------- earning

/** What has already been paid out today, per player (so replays of the same day pay once). */
export type Earned = { played: boolean; finished: boolean; medal: Medal | null; stars: number; metres: number; levels: string[]; streak: number };
export const newEarned = (): Earned => ({ played: false, finished: false, medal: null, stars: 0, metres: 0, levels: [], streak: 0 });

export const parseEarned = (v: unknown): Earned => {
  const e = newEarned();
  if (typeof v !== 'object' || v === null) return e;
  const o = v as Record<string, unknown>;
  return {
    played: o.played === true,
    finished: o.finished === true,
    medal: o.medal === 'gold' || o.medal === 'silver' || o.medal === 'bronze' ? o.medal : null,
    stars: typeof o.stars === 'number' ? o.stars : 0,
    metres: typeof o.metres === 'number' ? o.metres : 0,
    levels: Array.isArray(o.levels) ? o.levels.filter((x): x is string => typeof x === 'string').slice(-200) : [],
    streak: typeof o.streak === 'number' ? o.streak : 0,
  };
};

export const EARN = {
  firstRun: 10, // first run of the day, any mode
  finish: 20, // first daily finish
  medal: { bronze: 0, silver: 15, gold: 35 } as Record<Medal, number>, // paid up to your best medal
  star: 3, // per star in your best daily run
  metresPerCoin: 20, // endless: 1 coin per 20 m past today's farthest
  levelClear: 15, // first clear of each community level (not your own)
  bossFinish: 60, // first time you beat this week's boss
  modeStar: 5, // each new star on a mode level
} as const;

/** Daily streak rewards: coins on the day your streak reaches each milestone. */
export const STREAK_REWARDS: Readonly<Record<number, number>> = { 3: 30, 7: 75, 14: 150, 30: 300 };
export const STREAK_MILESTONES = Object.keys(STREAK_REWARDS).map(Number);
/** The next milestone above `streak` (null after the last one). */
export const nextStreakReward = (streak: number): { days: number; coins: number } | null => {
  const d = STREAK_MILESTONES.find((m) => m > streak);
  return d === undefined ? null : { days: d, coins: STREAK_REWARDS[d]! };
};

export type Payout = { coins: number; reasons: string[]; earned: Earned };

const MEDAL_RANK: Record<Medal, number> = { bronze: 1, silver: 2, gold: 3 };

/** Coins for a verified run. `run` describes what the server's replay found. */
export const payout = (
  prev: Earned,
  run:
    | { kind: 'daily'; finished: boolean; medal: Medal | null; stars: number; streak?: number }
    | { kind: 'endless'; metres: number }
    | { kind: 'level'; id: string; cleared: boolean; ownLevel: boolean }
    | { kind: 'weekly'; firstFinish: boolean }
    | { kind: 'mode'; newStars: number },
): Payout => {
  const e: Earned = { ...prev, levels: [...prev.levels] };
  let coins = 0;
  const reasons: string[] = [];
  const add = (n: number, why: string): void => {
    if (n <= 0) return;
    coins += n;
    reasons.push(`+${n} ${why}`);
  };
  if (!e.played) {
    e.played = true;
    add(EARN.firstRun, 'first run today');
  }
  if (run.kind === 'daily') {
    const s = run.streak ?? 0;
    const reward = STREAK_REWARDS[s];
    if (reward && e.streak < s) {
      e.streak = s;
      add(reward, `${s}-day streak`);
    }
    if (run.finished && !e.finished) {
      e.finished = true;
      add(EARN.finish, 'finished today');
    }
    if (run.medal && (!e.medal || MEDAL_RANK[run.medal] > MEDAL_RANK[e.medal])) {
      add(EARN.medal[run.medal] - (e.medal ? EARN.medal[e.medal] : 0), `${run.medal} medal`);
      e.medal = run.medal;
    }
    if (run.stars > e.stars) {
      add((run.stars - e.stars) * EARN.star, run.stars - e.stars === 1 ? 'new ★' : 'new ★s');
      e.stars = run.stars;
    }
  } else if (run.kind === 'endless') {
    const paid = Math.floor(e.metres / EARN.metresPerCoin);
    const now = Math.floor(run.metres / EARN.metresPerCoin);
    if (now > paid) {
      add(now - paid, `for ${run.metres} m`);
      e.metres = run.metres;
    }
  } else if (run.kind === 'mode') {
    if (run.newStars > 0) add(run.newStars * EARN.modeStar, run.newStars === 1 ? 'new star' : 'new stars');
  } else if (run.kind === 'weekly') {
    if (run.firstFinish) add(EARN.bossFinish, 'boss beaten');
  } else if (run.cleared && !run.ownLevel && !e.levels.includes(run.id)) {
    e.levels.push(run.id);
    add(EARN.levelClear, 'level cleared');
  }
  return { coins, reasons, earned: e };
};

// ---------------------------------------------------------------- shop text

export const POWER_INFO: Record<PowerId, { name: string; icon: string; color: number; blurb: string; level: (l: number) => string }> = {
  jump: {
    name: 'Super Jump',
    icon: '⤒',
    color: 0x9be564,
    blurb: 'Roof hops go higher and push you forward.',
    level: (l) => `${Math.round(JUMP_MULT[l - 1]! ** 2 * 100)}% hop`,
  },
  dash: {
    name: 'Air Dash',
    icon: '»',
    color: 0x1fb6ff,
    blurb: 'Tap in mid-air with no hook in reach to dash. Refills on roofs.',
    level: (l) => `${DASH_CHARGES[l - 1]} per landing`,
  },
  shield: {
    name: 'Shield',
    icon: '◈',
    color: 0xff6ec7,
    blurb: 'Hit something or fall? Bounce back up.',
    level: (l) => `${SHIELD_HITS[l - 1]} hit${SHIELD_HITS[l - 1] === 1 ? '' : 's'} a run`,
  },
  rope: {
    name: 'Long Rope',
    icon: '➰',
    color: 0xffd84a,
    blurb: 'Grab hooks from farther away.',
    level: (l) => `+${Math.round((ROPE_MULT[l - 1]! - 1) * 100)}% reach`,
  },
};
