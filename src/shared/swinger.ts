// Swinger (player character) definitions. Data only: shared by client (drawing, creator)
// and server (validation). Everything is cosmetic: hitbox and physics are identical for all.
// All names are original. Do not add options named after, or designed to mimic, existing heroes.

export const PALETTE = [
  0xff5a5f, // coral
  0xff9f1c, // tangerine
  0xffd84a, // sun
  0x9be564, // lime
  0x2fe0b0, // mint
  0x1fb6ff, // sky
  0x3d5afe, // cobalt
  0x7c4dff, // violet
  0xff6ec7, // bubblegum
  0xb5179e, // plum
  0xf4f1de, // cream
  0x9aa5b1, // steel
  0x3a3f58, // slate
  0x14161f, // ink
  0x8d5a3b, // cocoa
  0x2e7d32, // forest
] as const;

/** Colours for hand-drawn pixel art. Index 0 is transparent; 1–15 map to this list. */
export const PIXEL_PALETTE = [
  0x14161f, // 1 ink
  0xffffff, // 2 white
  0xff5a5f, // 3 coral
  0xff9f1c, // 4 tangerine
  0xffd84a, // 5 sun
  0x9be564, // 6 lime
  0x2fe0b0, // 7 mint
  0x1fb6ff, // 8 sky
  0x3d5afe, // 9 cobalt
  0x7c4dff, // a violet
  0xff6ec7, // b bubblegum
  0x8d5a3b, // c cocoa
  0xffdbb5, // d light skin
  0xa86b3c, // e dark skin
  0x9aa5b1, // f steel
] as const;

export const ART_SIZE = 16;
/** 16×16 pixels, one hex digit each (row by row). A simple starter figure to edit. */
export const STARTER_ART =
  '00000000000000000000011111100000000011111111000000001dddddd100000000dd1dd1dd000000000dddddd00000000000dddd00000000003333333300000003333553333000000d33333333d000000003333330000000000111111000000000099009900000000009900990000000001110011100000000000000000000';
const ART_RE = /^[0-9a-f]{256}$/;

export const SKIN_TONES = [0xffdbb5, 0xf1c08f, 0xd9a066, 0xa86b3c, 0x7a4a2a, 0x4e2f1d] as const;

export const BODIES = ['round', 'tall', 'small', 'robot', 'caped', 'blob'] as const;
export const PATTERNS = ['plain', 'stripes', 'dots', 'stars', 'waves', 'lightning', 'circuit', 'flames'] as const;
export const FACES = ['round-eyes', 'open-face', 'grin', 'sharp-eyes', 'sleepy-eyes', 'cyclops', 'shades', 'mask', 'visor', 'helmet'] as const;
export const HEADWEAR = ['none', 'spiky', 'ponytail', 'bun', 'beanie', 'cap', 'horns', 'antenna'] as const;
export const ROPES = ['cord', 'chain', 'vine', 'laser'] as const;
export const TRAILS = ['ribbon', 'spark', 'bubbles', 'petals', 'pixels', 'comet'] as const;

export type Body = (typeof BODIES)[number];
export type Pattern = (typeof PATTERNS)[number];
export type Face = (typeof FACES)[number];
export type Headwear = (typeof HEADWEAR)[number];
export type RopeStyle = (typeof ROPES)[number];
export type Trail = (typeof TRAILS)[number];

export type Look = {
  body: Body;
  primary: number; // index into PALETTE
  secondary: number; // index into PALETTE
  pattern: Pattern;
  face: Face;
  skin: number; // index into SKIN_TONES (every face but the helmet)
  headwear: Headwear;
  hair: number; // index into PALETTE (headwear colour)
  rope: RopeStyle;
  ropeColor: number; // index into PALETTE
  trail: Trail;
  /** hand-drawn pixel art (see PIXEL_PALETTE); used instead of the layered figure when useArt */
  art: string;
  useArt: boolean;
};

export type Preset = { name: string; look: Look };

export const PRESETS: readonly Preset[] = [
  {
    name: 'Kite',
    look: { body: 'round', primary: 0, secondary: 2, pattern: 'stripes', face: 'round-eyes', skin: 1, headwear: 'spiky', hair: 1, rope: 'cord', ropeColor: 0, trail: 'ribbon', art: STARTER_ART, useArt: false },
  },
  {
    name: 'Mira',
    look: { body: 'tall', primary: 7, secondary: 4, pattern: 'stars', face: 'open-face', skin: 3, headwear: 'ponytail', hair: 8, rope: 'cord', ropeColor: 4, trail: 'bubbles', art: STARTER_ART, useArt: false },
  },
  {
    name: 'Bolt',
    look: { body: 'small', primary: 2, secondary: 13, pattern: 'dots', face: 'helmet', skin: 0, headwear: 'antenna', hair: 11, rope: 'chain', ropeColor: 11, trail: 'pixels', art: STARTER_ART, useArt: false },
  },
  {
    name: 'Fern',
    look: { body: 'round', primary: 15, secondary: 3, pattern: 'waves', face: 'sleepy-eyes', skin: 4, headwear: 'beanie', hair: 1, rope: 'vine', ropeColor: 3, trail: 'petals', art: STARTER_ART, useArt: false },
  },
  {
    name: 'Pip',
    look: { body: 'blob', primary: 4, secondary: 10, pattern: 'plain', face: 'grin', skin: 0, headwear: 'none', hair: 4, rope: 'cord', ropeColor: 10, trail: 'bubbles', art: STARTER_ART, useArt: false },
  },
  {
    name: 'Nova',
    look: { body: 'tall', primary: 13, secondary: 8, pattern: 'circuit', face: 'mask', skin: 2, headwear: 'bun', hair: 13, rope: 'cord', ropeColor: 8, trail: 'ribbon', art: STARTER_ART, useArt: false },
  },
];

export const DEFAULT_LOOK: Look = PRESETS[0]!.look;

// ---------------------------------------------------------------- unlocks

export type Progress = {
  finishes: number;
  totalDeaths: number;
  streak: number; // consecutive days played
  bestRank: number | null; // best daily rank ever (server, Phase 6)
  golds: number; // days with a gold medal
  allStarDays: number; // days you found every star
  bestEndless: number; // farthest endless run ever (m)
};

export type Unlock = { id: string; label: string; test: (p: Progress) => boolean };

/** Option values that start locked, keyed as `${layer}:${value}`. */
export const UNLOCKS: Record<string, Unlock> = {
  'trail:comet': { id: 'trail:comet', label: 'Finish a course once', test: (p) => p.finishes >= 1 },
  'pattern:lightning': { id: 'pattern:lightning', label: 'Play 3 days in a row', test: (p) => p.streak >= 3 },
  'rope:laser': { id: 'rope:laser', label: 'Play 7 days in a row', test: (p) => p.streak >= 7 },
  'trail:spark': { id: 'trail:spark', label: 'Fall 100 times (persistence pays)', test: (p) => p.totalDeaths >= 100 },
  'pattern:flames': { id: 'pattern:flames', label: 'Finish 5 courses', test: (p) => p.finishes >= 5 },
  'headwear:horns': { id: 'headwear:horns', label: 'Reach a daily top 10', test: (p) => p.bestRank !== null && p.bestRank <= 10 },
  'body:robot': { id: 'body:robot', label: 'Finish 3 courses', test: (p) => p.finishes >= 3 },
  'body:caped': { id: 'body:caped', label: 'Win a gold medal', test: (p) => p.golds >= 1 },
  'face:shades': { id: 'face:shades', label: 'Play 2 days in a row', test: (p) => p.streak >= 2 },
  'face:cyclops': { id: 'face:cyclops', label: 'Swing 500 m in Endless', test: (p) => p.bestEndless >= 500 },
};

export const isUnlocked = (layer: string, value: string, p: Progress): boolean => {
  const u = UNLOCKS[`${layer}:${value}`];
  return !u || u.test(p);
};

// ---------------------------------------------------------------- validation

const inList = <T extends string>(list: readonly T[], v: unknown): v is T =>
  typeof v === 'string' && (list as readonly string[]).includes(v);
const idx = (v: unknown, n: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < n;

/** Returns a valid Look or null. Used on load (client) and on save (server). */
export const parseLook = (v: unknown): Look | null => {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  if (!inList(BODIES, o.body) || !inList(PATTERNS, o.pattern) || !inList(FACES, o.face)) return null;
  if (!inList(HEADWEAR, o.headwear) || !inList(ROPES, o.rope) || !inList(TRAILS, o.trail)) return null;
  if (!idx(o.primary, PALETTE.length) || !idx(o.secondary, PALETTE.length) || !idx(o.hair, PALETTE.length)) return null;
  if (!idx(o.ropeColor, PALETTE.length) || !idx(o.skin, SKIN_TONES.length)) return null;
  // art is optional for looks saved before pixel art existed
  const art = o.art === undefined ? STARTER_ART : typeof o.art === 'string' && ART_RE.test(o.art) ? o.art : null;
  if (art === null) return null;
  const useArt = o.useArt === true;
  return {
    body: o.body,
    primary: o.primary,
    secondary: o.secondary,
    pattern: o.pattern,
    face: o.face,
    skin: o.skin,
    headwear: o.headwear,
    hair: o.hair,
    rope: o.rope,
    ropeColor: o.ropeColor,
    trail: o.trail,
    art,
    useArt,
  };
};

/** Same character, ignoring the drawing when neither look uses it. */
export const sameLook = (a: Look, b: Look): boolean => {
  const strip = (l: Look) => ({ ...l, art: l.useArt ? l.art : '' });
  return JSON.stringify(strip(a)) === JSON.stringify(strip(b));
};

/** A random look from unlocked options. `rand` returns [0, 1). */
export const randomLook = (rand: () => number, p: Progress, art: string = STARTER_ART): Look => {
  const pick = <T extends string>(layer: string, list: readonly T[]): T => {
    const open = list.filter((v) => isUnlocked(layer, v, p));
    return open[Math.floor(rand() * open.length)] ?? list[0]!;
  };
  const n = (k: number): number => Math.floor(rand() * k);
  const primary = n(PALETTE.length);
  let secondary = n(PALETTE.length);
  if (secondary === primary) secondary = (secondary + 5) % PALETTE.length;
  return {
    body: pick('body', BODIES),
    primary,
    secondary,
    pattern: pick('pattern', PATTERNS),
    face: pick('face', FACES),
    skin: n(SKIN_TONES.length),
    headwear: pick('headwear', HEADWEAR),
    hair: n(PALETTE.length),
    rope: pick('rope', ROPES),
    ropeColor: n(PALETTE.length),
    trail: pick('trail', TRAILS),
    art,
    useArt: false,
  };
};
