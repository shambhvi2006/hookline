// Daily rewards on the client. Inside Reddit the server decides; without a server (local
// preview) the same rules run on a local copy so the page still works.

import type { RewardsResponse } from '../../shared/api';
import { DAILY_REWARDS, claim, parseLogin, rewardsView } from '../../shared/rewards';
import type { RewardsView } from '../../shared/rewards';
import { read, write } from './storage';
import { addLocalCoins, applyCoins } from './wallet';

const KEY = 'hookline:login:v1';
const today = (): string => new Date().toISOString().slice(0, 10);

export type Rewards = RewardsView & { calendar: number[]; online: boolean };

let state: Rewards = { ...rewardsView(parseLogin(read(KEY)), today()), calendar: [...DAILY_REWARDS], online: false };

export const getRewards = (): Rewards => state;
/** True when today's reward is waiting to be collected. */
export const rewardReady = (): boolean => !state.claimedToday;

const fromServer = (r: RewardsResponse): void => {
  state = { streak: r.streak, claimedToday: r.claimedToday, slot: r.slot, coins: r.coins, calendar: r.calendar, online: r.saved };
};

export const loadRewards = async (): Promise<Rewards> => {
  try {
    const res = await fetch('/api/rewards');
    const data = res.ok ? ((await res.json()) as RewardsResponse) : null;
    if (data?.type === 'rewards' && data.saved) fromServer(data);
    else state = { ...rewardsView(parseLogin(read(KEY)), today()), calendar: [...DAILY_REWARDS], online: false };
  } catch {
    // offline: keep the local state
  }
  return state;
};

/** Collect today's reward. Returns the coins added, or an error message. */
export const collect = async (): Promise<number | string> => {
  if (state.online) {
    try {
      const res = await fetch('/api/rewards/claim', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      const data = (await res.json().catch(() => null)) as (RewardsResponse & { message?: string }) | null;
      if (!res.ok || data?.type !== 'rewards') return data?.message ?? "can't reach the server";
      fromServer(data);
      if (data.total !== null) applyCoins({ earned: data.collected ?? 0, reasons: [], total: data.total });
      return data.collected ?? 0;
    } catch {
      return "can't reach the server";
    }
  }
  const r = claim(parseLogin(read(KEY)), today());
  if (typeof r === 'string') return r;
  write(KEY, r.state);
  addLocalCoins(r.coins);
  state = { ...rewardsView(r.state, today()), calendar: [...DAILY_REWARDS], online: false };
  return r.coins;
};
