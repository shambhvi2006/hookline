// Powers: one per run, picked by the player, used only in Endless and community levels
// (the daily course is the same for everyone). They live in the sim so the server can
// replay runs that use them. A run without a power (null) behaves exactly as before.

export const POWER_IDS = ['jump', 'dash', 'shield', 'rope'] as const;
export type PowerId = (typeof POWER_IDS)[number];
export const MAX_POWER_LEVEL = 3;
/** A power and its level (1–3). */
export type Power = { id: PowerId; level: number };

// Strength by level (index = level - 1). Tune here only.
/** Roof hop speed multiplier (height grows with the square). */
export const JUMP_MULT = [1.2, 1.32, 1.45] as const;
/** Extra forward speed on a roof hop. */
export const JUMP_PUSH = [60, 110, 160] as const;
/** Air dashes per landing (they refill when you land on a roof). */
export const DASH_CHARGES = [1, 2, 3] as const;
export const DASH_SPEED = 430; // added forward
export const DASH_LIFT = 160; // at least this much upward speed after a dash
/** A tap this soon after letting go (0.25 s) is a dash, not a grab. */
export const DASH_WINDOW = 30;
/** A used dash comes back after this long (3 s), on top of refilling on roofs. */
export const DASH_RECHARGE = 360;
/** Hits you survive per run. */
export const SHIELD_HITS = [1, 2, 3] as const;
export const SHIELD_TICKS = 120; // 1 s of safety after a hit
export const SHIELD_BOUNCE = 900; // upward speed after a save (~270 px)
/** Grab range multiplier. */
export const ROPE_MULT = [1.15, 1.25, 1.35] as const;

const lvl = (p: Power): number => Math.min(MAX_POWER_LEVEL, Math.max(1, p.level)) - 1;
export const jumpMult = (p: Power | null): number => (p?.id === 'jump' ? JUMP_MULT[lvl(p)]! : 1);
export const jumpPush = (p: Power | null): number => (p?.id === 'jump' ? JUMP_PUSH[lvl(p)]! : 0);
export const ropeMult = (p: Power | null): number => (p?.id === 'rope' ? ROPE_MULT[lvl(p)]! : 1);
/** Starting charges: dashes for dash, hits for shield, 0 otherwise. */
export const powerCharges = (p: Power | null): number =>
  p?.id === 'dash' ? DASH_CHARGES[lvl(p)]! : p?.id === 'shield' ? SHIELD_HITS[lvl(p)]! : 0;

export const isPowerId = (v: unknown): v is PowerId => typeof v === 'string' && (POWER_IDS as readonly string[]).includes(v);

/** Validates a power sent by a client. `null`/undefined = no power. Returns undefined if invalid. */
export const parsePower = (v: unknown): Power | null | undefined => {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  if (!isPowerId(o.id)) return undefined;
  if (typeof o.level !== 'number' || !Number.isInteger(o.level) || o.level < 1 || o.level > MAX_POWER_LEVEL) return undefined;
  return { id: o.id, level: o.level };
};
