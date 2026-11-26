// Your coins and powers. Inside Reddit the server owns the wallet; without a server (local
// preview, logged out) a local copy is used so the shop still works.

import type { CoinsInfo, WalletResponse } from '../../shared/api';
import type { Power, PowerId } from '../../shared/sim';
import { buyPower, equipPower, newWallet, parseWallet } from '../../shared/wallet';
import type { Wallet } from '../../shared/wallet';
import { read, write } from './storage';

const KEY = 'hookline:wallet:v1';

let wallet: Wallet = parseWallet(read(KEY)) ?? newWallet();
/** true once the server has answered (then it is the source of truth) */
let online = false;
const listeners = new Set<() => void>();

const set = (w: Wallet): void => {
  wallet = w;
  write(KEY, w);
  for (const f of listeners) f();
};

export const getWallet = (): Wallet => wallet;
export const onWallet = (f: () => void): (() => void) => {
  listeners.add(f);
  return () => listeners.delete(f);
};

/** The power to carry into a run (Endless and levels only), at the level you own. */
export const equippedPower = (): Power | null => {
  const id = wallet.equipped;
  return id && wallet.powers[id] > 0 ? { id, level: wallet.powers[id] } : null;
};

const post = async (path: string, body: unknown): Promise<WalletResponse | { error: string } | null> => {
  try {
    const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const data = (await res.json().catch(() => null)) as (WalletResponse & { message?: string }) | null;
    if (res.ok && data?.type === 'wallet') return data;
    if (res.status === 404 || !data) return null; // no server here
    return { error: typeof data.message === 'string' ? data.message : `server said ${res.status}` };
  } catch {
    return null;
  }
};

export const loadWallet = async (): Promise<void> => {
  try {
    const res = await fetch('/api/wallet');
    if (!res.ok) return;
    const data = (await res.json()) as WalletResponse;
    const w = parseWallet(data.wallet);
    if (data.type === 'wallet' && w && data.saved) {
      online = true;
      set(w);
    }
  } catch {
    // offline: keep the local wallet
  }
};

const act = async (path: string, body: unknown, local: (w: Wallet) => Wallet | string): Promise<string | null> => {
  const r = online ? await post(path, body) : null;
  if (r && 'error' in r) return r.error;
  if (r) {
    const w = parseWallet(r.wallet);
    if (w) set(w);
    return null;
  }
  if (online) return "can't reach the server";
  const w = local(wallet);
  if (typeof w === 'string') return w;
  set(w);
  return null;
};

/** Buy or upgrade. Returns an error message, or null on success. */
export const buy = (id: PowerId): Promise<string | null> => act('/api/wallet/buy', { id }, (w) => buyPower(w, id));
export const equip = (id: PowerId | null): Promise<string | null> => act('/api/wallet/equip', { id }, (w) => equipPower(w, id));

/** Daily reward without a server: add the coins locally. */
export const addLocalCoins = (n: number): void => set({ ...wallet, coins: wallet.coins + n });

/** After a verified run: the server tells us the new total. */
export const applyCoins = (c: CoinsInfo | undefined): void => {
  if (!c) return;
  set({ ...wallet, coins: c.total });
};
