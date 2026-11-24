import type * as Phaser from 'phaser';

// Sharp rendering on phones. Phaser 4 has no "resolution" setting, so the canvas is created
// at RES × the CSS size and shown at the CSS size (game.ts). Scenes still think in CSS pixels:
// their cameras zoom by RES (uiCamera), vw/vh give the logical size, and lp converts pointers.

/** Render scale: the device pixel ratio, capped at 2 (3× phones look the same and stay fast). */
export const RES = Math.min(2, Math.max(1, Math.round((window.devicePixelRatio || 1) * 4) / 4));

/** Logical (CSS pixel) size of the game. */
export const vw = (s: Phaser.Scene): number => s.scale.width / RES;
export const vh = (s: Phaser.Scene): number => s.scale.height / RES;

/** The pointer with x/y in logical pixels (everything else, like isDown and id, unchanged). */
export const lp = (p: Phaser.Input.Pointer): Phaser.Input.Pointer =>
  Object.assign(Object.create(p) as Phaser.Input.Pointer, { x: p.x / RES, y: p.y / RES });

/** A screen-space camera that draws logical pixels: zoom RES from the top-left corner. */
export const uiCamera = (c: Phaser.Cameras.Scene2D.Camera): Phaser.Cameras.Scene2D.Camera => c.setZoom(RES).setOrigin(0, 0);
