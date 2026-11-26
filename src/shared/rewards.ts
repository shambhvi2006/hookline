// Daily rewards: come back every day and collect coins. Seven days make a week; day 7 is the
// big one, then it starts again. Miss a day and you're back to day 1.
// Pure rules, shared by the server (authoritative) and the client (offline fallback).

export const DAILY_REWARDS = [20, 30, 40, 50, 60, 80, 150] as const;

/** Your login streak: the last day you collected and how many days in a row. */
export type LoginState = { last: string; count: number };

const prevDay = (day: string): string => new Date(Date.parse(day) - 86_400_000).toISOString().slice(0, 10);

export const parseLogin = (v: unknown): LoginState => {
  if (typeof v === 'object' && v !== null) {
    const o = v as Record<string, unknown>;
    if (typeof o.last === 'string' && typeof o.count === 'number' && Number.isInteger(o.count) && o.count >= 0) return { last: o.last, count: o.count };
  }
  return { last: '', count: 0 };
};

export type RewardsView = {
  /** days in a row so far (0 if the streak is broken) */
  streak: number;
  claimedToday: boolean;
  /** 0–6: the calendar day you can collect today (or collected today) */
  slot: number;
  /** coins for that slot */
  coins: number;
};

/** What the calendar shows today. */
export const rewardsView = (s: LoginState, day: string): RewardsView => {
  const claimedToday = s.last === day;
  const alive = claimedToday || s.last === prevDay(day);
  const streak = alive ? s.count : 0;
  const n = claimedToday ? streak : streak + 1; // the day number being (or just) collected
  const slot = (n - 1) % DAILY_REWARDS.length;
  return { streak, claimedToday, slot, coins: DAILY_REWARDS[slot]! };
};

/** Collect today's reward. Returns the new state and the coins, or an error. */
export const claim = (s: LoginState, day: string): { state: LoginState; coins: number; slot: number } | string => {
  const v = rewardsView(s, day);
  if (v.claimedToday) return 'already collected today';
  return { state: { last: day, count: v.streak + 1 }, coins: v.coins, slot: v.slot };
};
