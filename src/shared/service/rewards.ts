// Daily rewards on the server: one collect per UTC day, coins straight into the wallet.

import type { RewardsResponse } from '../api.ts';
import { DAILY_REWARDS, claim, parseLogin, rewardsView } from '../rewards.ts';
import type { KV } from './kv.ts';
import { RunRejected, dayOf, parseJson } from './service.ts';
import { loadWallet, saveWallet } from './wallet.ts';

const key = (user: string): string => `login:${user}`;

export const getRewards = async (kv: KV, user: string | null, now: Date): Promise<RewardsResponse> => {
  const day = dayOf(now);
  if (!user) return { type: 'rewards', day, calendar: [...DAILY_REWARDS], ...rewardsView(parseLogin(null), day), saved: false, total: null };
  const [s, w] = await Promise.all([kv.get(key(user)), loadWallet(kv, user)]);
  return { type: 'rewards', day, calendar: [...DAILY_REWARDS], ...rewardsView(parseLogin(parseJson(s)), day), saved: true, total: w.coins };
};

export const claimReward = async (kv: KV, user: string, now: Date): Promise<RewardsResponse> => {
  const day = dayOf(now);
  const r = claim(parseLogin(parseJson(await kv.get(key(user)))), day);
  if (typeof r === 'string') throw new RunRejected(r);
  const w = await loadWallet(kv, user);
  w.coins += r.coins;
  await Promise.all([kv.set(key(user), JSON.stringify(r.state)), saveWallet(kv, user, w)]);
  return { type: 'rewards', day, calendar: [...DAILY_REWARDS], ...rewardsView(r.state, day), saved: true, total: w.coins, collected: r.coins };
};
