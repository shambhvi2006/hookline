// Skies: personal, earned looks for the city (sky gradient, building and window colours, and a
// weather effect). Cosmetic only: the course is identical for everyone, whatever sky you use.

import type { Progress } from '../../shared/swinger';
import { read, write } from './storage';
import { THEME } from './theme';

export type SkyId = 'sunset' | 'aurora' | 'rain' | 'dawn' | 'snow' | 'retro' | 'ember';
export type SkyFx = 'none' | 'aurora' | 'rain' | 'snow' | 'grid';
type Key = { at: number; top: number; bottom: number; haze: number };

/** City colours a sky may recolour (the rest of THEME stays). */
export type CityColors = Record<
  'building' | 'buildingSide' | 'roofTop' | 'buildingEdge' | 'window' | 'windowOff' | 'farBuilding' | 'farWindow' | 'midBuilding' | 'midWindow' | 'street' | 'sidewalk' | 'prop',
  number
>;

export type Sky = {
  id: SkyId;
  name: string;
  /** null = always available */
  unlock: { label: string; test: (p: Progress) => boolean } | null;
  /** sky colours through a run: start → middle → end */
  keys: readonly [Key, Key, Key];
  city: CityColors;
  fx: SkyFx;
  sun: boolean;
  moon: boolean;
};

const BASE_CITY: CityColors = {
  building: THEME.building,
  buildingSide: THEME.buildingSide,
  roofTop: THEME.roofTop,
  buildingEdge: THEME.buildingEdge,
  window: THEME.window,
  windowOff: THEME.windowOff,
  farBuilding: THEME.farBuilding,
  farWindow: THEME.farWindow,
  midBuilding: THEME.midBuilding,
  midWindow: THEME.midWindow,
  street: THEME.street,
  sidewalk: THEME.sidewalk,
  prop: THEME.prop,
};

export const SKIES: readonly Sky[] = [
  {
    id: 'sunset',
    name: 'Sunset',
    unlock: null,
    keys: [
      { at: 0, top: 0x2b2a6b, bottom: 0xff8a5c, haze: 0xff6f61 },
      { at: 0.45, top: 0x161447, bottom: 0x7a2f6e, haze: 0x6b2a6e },
      { at: 1, top: THEME.skyTop, bottom: THEME.skyBottom, haze: THEME.haze },
    ],
    city: BASE_CITY,
    fx: 'none',
    sun: true,
    moon: true,
  },
  {
    id: 'aurora',
    name: 'Aurora',
    unlock: { label: 'Play 3 days in a row', test: (p) => p.streak >= 3 },
    keys: [
      { at: 0, top: 0x04121f, bottom: 0x0d3b4a, haze: 0x0f5c5a },
      { at: 0.45, top: 0x050d1c, bottom: 0x0b2c45, haze: 0x0e4a55 },
      { at: 1, top: 0x03060f, bottom: 0x0a1f38, haze: 0x0b3448 },
    ],
    city: { ...BASE_CITY, building: 0x14284a, buildingSide: 0x0d1c36, roofTop: 0x21416e, buildingEdge: 0x2f8fa0, window: 0x9ffff0, windowOff: 0x1b3456, farBuilding: 0x0a1830, midBuilding: 0x0d1d3a, farWindow: 0x173a55, midWindow: 0x1f4a6a },
    fx: 'aurora',
    sun: false,
    moon: true,
  },
  {
    id: 'rain',
    name: 'Rainy Neon',
    unlock: { label: 'Finish 5 courses', test: (p) => p.finishes >= 5 },
    keys: [
      { at: 0, top: 0x1a1d2e, bottom: 0x3d3352, haze: 0x5a4070 },
      { at: 0.45, top: 0x12141f, bottom: 0x2c2540, haze: 0x45305e },
      { at: 1, top: 0x090a12, bottom: 0x1e1a30, haze: 0x35284d },
    ],
    city: { ...BASE_CITY, building: 0x1c1b33, buildingSide: 0x121126, roofTop: 0x2d2b4f, buildingEdge: 0xff4fd8, window: 0xff6ec7, windowOff: 0x2a2544, farWindow: 0x3a2a55, midWindow: 0x4a2f66 },
    fx: 'rain',
    sun: false,
    moon: false,
  },
  {
    id: 'dawn',
    name: 'Dawn',
    unlock: { label: 'Win a gold medal', test: (p) => p.golds >= 1 },
    keys: [
      { at: 0, top: 0x1c2a5e, bottom: 0x8f6bb8, haze: 0xb27ac8 },
      { at: 0.45, top: 0x3d6fb8, bottom: 0xf4a6a0, haze: 0xffb59a },
      { at: 1, top: 0x6fb3f0, bottom: 0xffe3b0, haze: 0xffd9a8 },
    ],
    city: { ...BASE_CITY, building: 0x2a3466, buildingSide: 0x1e2752, roofTop: 0x4a5a9c, buildingEdge: 0xffc28a, window: 0xfff1c9, windowOff: 0x36407a, farBuilding: 0x4a4f8c, midBuilding: 0x3a427c, farWindow: 0x6a70ad, midWindow: 0x5a62a0 },
    fx: 'none',
    sun: true,
    moon: false,
  },
  {
    id: 'snow',
    name: 'Snowfall',
    unlock: { label: 'Find every ★ in a day', test: (p) => p.allStarDays >= 1 },
    keys: [
      { at: 0, top: 0x2a3550, bottom: 0x7d8fb5, haze: 0x9fb0d6 },
      { at: 0.45, top: 0x1a2340, bottom: 0x4c5c86, haze: 0x6a7aa8 },
      { at: 1, top: 0x0b1024, bottom: 0x28345c, haze: 0x3c4a78 },
    ],
    city: { ...BASE_CITY, building: 0x26304f, buildingSide: 0x1a2240, roofTop: 0xdfe8ff, buildingEdge: 0xeef4ff, window: 0xffe0a0, windowOff: 0x303b60, sidewalk: 0xc9d4f0 },
    fx: 'snow',
    sun: false,
    moon: true,
  },
  {
    id: 'retro',
    name: 'Retro Grid',
    unlock: { label: 'Swing 1000 m in Endless', test: (p) => p.bestEndless >= 1000 },
    keys: [
      { at: 0, top: 0x12002a, bottom: 0xff2e88, haze: 0xff5fa8 },
      { at: 0.45, top: 0x0c0020, bottom: 0x9a1a7a, haze: 0xc8288f },
      { at: 1, top: 0x050012, bottom: 0x3a0a5c, haze: 0x6a1a8c },
    ],
    city: { ...BASE_CITY, building: 0x14082e, buildingSide: 0x0c041e, roofTop: 0x2a0f55, buildingEdge: 0x00e5ff, window: 0x00e5ff, windowOff: 0x231048, farBuilding: 0x1a0838, midBuilding: 0x1e0a40, farWindow: 0x3a1a6a, midWindow: 0x4a1f80 },
    fx: 'grid',
    sun: true,
    moon: false,
  },
  {
    id: 'ember',
    name: 'Ember Week',
    unlock: { label: 'Play 7 days in a row', test: (p) => p.streak >= 7 },
    keys: [
      { at: 0, top: 0x3a1206, bottom: 0xff7a1a, haze: 0xffa43a },
      { at: 0.45, top: 0x240a10, bottom: 0xb8321a, haze: 0xd8582a },
      { at: 1, top: 0x0e0508, bottom: 0x4a1410, haze: 0x7a2416 },
    ],
    city: { ...BASE_CITY, building: 0x2a1216, buildingSide: 0x1c0a0e, roofTop: 0x4a1e1a, buildingEdge: 0xffb347, window: 0xffcf6a, windowOff: 0x3a1a1a, farBuilding: 0x2a0e10, midBuilding: 0x34121a, farWindow: 0x5a2418, midWindow: 0x7a321c },
    fx: 'none',
    sun: true,
    moon: false,
  },
];

export const skyById = (id: string): Sky => SKIES.find((s) => s.id === id) ?? SKIES[0]!;
export const isSkyUnlocked = (s: Sky, p: Progress): boolean => !s.unlock || s.unlock.test(p);

const KEY = 'hookline:sky';
export const loadSkyId = (): SkyId => {
  const v = read(KEY);
  return typeof v === 'string' && SKIES.some((s) => s.id === v) ? (v as SkyId) : 'sunset';
};
export const saveSkyId = (id: SkyId): void => write(KEY, id);
