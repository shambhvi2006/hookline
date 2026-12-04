import type * as Phaser from 'phaser';

// Sharp rendering on phones. Phaser 4 has no "resolution" setting, so the canvas is created
// at RES × the CSS size and shown at the CSS size (game.ts). Scenes still think in CSS pixels:
// their cameras zoom by RES (uiCamera), vw/vh give the logical size, and lp converts pointers.

const RES_KEY = 'hookline:res';
const savedRes = (): number | null => {
  try {
    const v = Number(window.localStorage.getItem(RES_KEY));
    return v >= 1 && v <= 2 ? v : null;
  } catch {
    return null;
  }
};
const deviceRes = Math.min(2, Math.max(1, Math.round((window.devicePixelRatio || 1) * 4) / 4));

/**
 * Render scale: the device pixel ratio, capped at 2 (3× phones look the same and stay fast).
 * Lowered (and remembered) on phones that can't keep up: see lowerRes. Read it at use time,
 * it can change while the game runs.
 */
export let RES = Math.min(deviceRes, savedRes() ?? deviceRes);

/** One step less sharp (2 → 1.5 → 1.25 → 1), remembered for next time. False if already at 1. */
export const lowerRes = (): boolean => {
  if (RES <= 1) return false;
  RES = RES > 1.5 ? 1.5 : RES > 1.25 ? 1.25 : 1;
  try {
    window.localStorage.setItem(RES_KEY, String(RES));
  } catch {
    // not remembered: it is measured again next time
  }
  return true;
};

/** Logical (CSS pixel) size of the game. */
export const vw = (s: Phaser.Scene): number => s.scale.width / RES;
export const vh = (s: Phaser.Scene): number => s.scale.height / RES;

/** The pointer with x/y in logical pixels (everything else, like isDown and id, unchanged). */
export const lp = (p: Phaser.Input.Pointer): Phaser.Input.Pointer =>
  Object.assign(Object.create(p) as Phaser.Input.Pointer, { x: p.x / RES, y: p.y / RES });

/** A screen-space camera that draws logical pixels: zoom RES from the top-left corner. */
export const uiCamera = (c: Phaser.Cameras.Scene2D.Camera): Phaser.Cameras.Scene2D.Camera => c.setZoom(RES).setOrigin(0, 0);
