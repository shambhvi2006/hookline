// Coins and powers on the server. The wallet is stored per player; coins are only paid
// for runs the server has replayed itself (see payout in shared/wallet.ts).

import type { CoinsInfo, WalletResponse } from '../api.ts';
import { isPowerId, parsePower } from '../sim/powers.ts';
import type { Power } from '../sim/powers.ts';
import { buyPower, equipPower, newWallet, parseEarned, parseWallet, payout } from '../wallet.ts';
import type { Payout, Wallet } from '../wallet.ts';
import type { KV } from './kv.ts';
import { RunRejected, dayOf, parseJson } from './service.ts';

const K = {
  wallet: (user: string) => `wallet:${user}`,
  earned: (day: string, user: string) => `earn:${day}:${user}`,
};

export const loadWallet = async (kv: KV, user: string): Promise<Wallet> => parseWallet(parseJson(await kv.get(K.wallet(user)))) ?? newWallet();
export const saveWallet = (kv: KV, user: string, w: Wallet): Promise<void> => kv.set(K.wallet(user), JSON.stringify(w));

export const getWallet = async (kv: KV, user: string | null): Promise<WalletResponse> => ({
  type: 'wallet',
  wallet: user ? await loadWallet(kv, user) : newWallet(),
  saved: user !== null,
});

export const buy = async (kv: KV, user: string, body: unknown): Promise<WalletResponse> => {
  const id = typeof body === 'object' && body !== null ? (body as Record<string, unknown>).id : null;
  if (!isPowerId(id)) throw new RunRejected('unknown power');
  const w = buyPower(await loadWallet(kv, user), id);
  if (typeof w === 'string') throw new RunRejected(w);
  await saveWallet(kv, user, w);
  return { type: 'wallet', wallet: w, saved: true };
};

export const equip = async (kv: KV, user: string, body: unknown): Promise<WalletResponse> => {
  const raw = typeof body === 'object' && body !== null ? (body as Record<string, unknown>).id : undefined;
  const id = raw === null ? null : isPowerId(raw) ? raw : undefined;
  if (id === undefined) throw new RunRejected('unknown power');
  const w = equipPower(await loadWallet(kv, user), id);
  if (typeof w === 'string') throw new RunRejected(w);
  await saveWallet(kv, user, w);
  return { type: 'wallet', wallet: w, saved: true };
};

/** The power a run claims, checked against what the player owns. Throws if they don't own it. */
export const ownedPower = async (kv: KV, user: string, body: unknown): Promise<Power | null> => {
  const raw = typeof body === 'object' && body !== null ? (body as Record<string, unknown>).power : null;
  const power = parsePower(raw);
  if (power === undefined) throw new RunRejected('invalid power');
  if (power === null) return null;
  const w = await loadWallet(kv, user);
  if (w.powers[power.id] < power.level) throw new RunRejected('power not owned');
  return power;
};

/** Pays coins for a verified run and returns what was paid. */
export const payFor = async (kv: KV, user: string, now: Date, run: Parameters<typeof payout>[1]): Promise<CoinsInfo> => {
  const day = dayOf(now);
  const prev = parseEarned(parseJson(await kv.get(K.earned(day, user))));
  const p: Payout = payout(prev, run);
  const w = await loadWallet(kv, user);
  if (p.coins > 0) {
    w.coins += p.coins;
    await Promise.all([saveWallet(kv, user, w), kv.set(K.earned(day, user), JSON.stringify(p.earned))]);
  }
  return { earned: p.coins, reasons: p.reasons, total: w.coins };
};
