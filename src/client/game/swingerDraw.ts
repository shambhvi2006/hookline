import type * as Phaser from 'phaser';
import { ART_SIZE, PALETTE, PIXEL_PALETTE, SKIN_TONES } from '../../shared/swinger';
import type { Look } from '../../shared/swinger';

type G = Phaser.GameObjects.Graphics;
type Pt = { x: number; y: number };

/** Fill a polygon from plain points (Graphics.fillPoints wants Vector2 instances). */
export const fillPoly = (g: G, pts: readonly Pt[]): void => {
  const first = pts[0];
  if (!first) return;
  g.beginPath();
  g.moveTo(first.x, first.y);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i]!.x, pts[i]!.y);
  g.closePath();
  g.fillPath();
};

const PIXEL = 1.8; // local units per drawn pixel (the figure is ~29 units tall, like the layered one)

/** Draws a 16×16 hex-digit pixel string with its top-left at (x, y). Merges horizontal runs. */
export const drawPixelArt = (g: G, art: string, x: number, y: number, cell: number, alpha = 1): void => {
  for (let r = 0; r < ART_SIZE; r++) {
    let c = 0;
    while (c < ART_SIZE) {
      const v = parseInt(art[r * ART_SIZE + c] ?? '0', 16);
      let run = 1;
      while (c + run < ART_SIZE && art[r * ART_SIZE + c + run] === art[r * ART_SIZE + c]) run++;
      if (v > 0) {
        // tiny overlap hides seams when the figure is rotated
        g.fillStyle(PIXEL_PALETTE[v - 1] ?? 0xffffff, alpha).fillRect(x + c * cell, y + r * cell, run * cell + 0.15, cell + 0.15);
      }
      c += run;
    }
  }
};

const col = (i: number): number => PALETTE[i] ?? PALETTE[0];
const INK = 0x0b0e1c;
const WHITE = 0xffffff;

export type Pose = {
  /** body "up" direction in radians, 0 = screen up; positive = clockwise */
  tilt: number;
  /** +1 facing right, -1 facing left */
  facing: number;
  /** arms reaching up for a rope */
  holding: boolean;
  /** seconds, drives tiny idle animations */
  t: number;
};

/**
 * Draws a swinger centred on (x, y) (the hitbox centre). Local units: the figure is about
 * 30 units tall at scale 1. Cosmetic only.
 */
export const drawSwinger = (g: G, look: Look, x: number, y: number, pose: Pose, scale = 1, alpha = 1): void => {
  const P = col(look.primary);
  const S = col(look.secondary);
  const H = col(look.hair);
  const small = look.body === 'small';
  const tall = look.body === 'tall';
  const headY = small ? -9 : tall ? -12 : -10;
  const headR = small ? 7.5 : 6.5;

  g.save();
  g.translateCanvas(x, y);
  g.rotateCanvas(pose.tilt);
  g.scaleCanvas(scale * (pose.facing < 0 ? -1 : 1), scale);

  if (look.useArt) {
    drawPixelArt(g, look.art, -ART_SIZE * PIXEL / 2, -ART_SIZE * PIXEL * 0.58, PIXEL, alpha);
    g.restore();
    return;
  }

  // legs (trail behind when flying, dangle when holding)
  const kick = Math.sin(pose.t * 9) * 1.5;
  g.lineStyle(3.2, S, alpha);
  const hipY = tall ? 8 : 6;
  if (pose.holding) {
    g.lineBetween(-2, hipY, -3 + kick * 0.4, hipY + 8);
    g.lineBetween(2, hipY, 3 - kick * 0.4, hipY + 8);
  } else {
    g.lineBetween(-2, hipY, -8, hipY + 6 + kick);
    g.lineBetween(2, hipY, -5, hipY + 8 - kick);
  }

  // back arm
  g.lineStyle(3, P, alpha);
  if (pose.holding) g.lineBetween(-3, -3, -1, headY - 10);
  else g.lineBetween(-3, -2, -10, -6);

  // torso
  g.fillStyle(P, alpha);
  if (tall) g.fillRoundedRect(-5.5, -6, 11, 16, 5);
  else if (small) g.fillEllipse(0, 2, 11, 11);
  else g.fillEllipse(0, 1.5, 14, 14);
  drawPattern(g, look.pattern, S, alpha, tall, small);

  // front arm
  g.lineStyle(3, P, alpha);
  if (pose.holding) g.lineBetween(3, -3, 1, headY - 10);
  else g.lineBetween(3, -2, 10, -8);
  g.fillStyle(S, alpha);
  if (pose.holding) g.fillCircle(0, headY - 10.5, 2.2);

  // head
  const skin = SKIN_TONES[look.skin] ?? SKIN_TONES[0];
  const openFace = look.face === 'open-face';
  drawHeadwearBack(g, look.headwear, H, alpha, headY, headR, pose.t);
  g.fillStyle(openFace ? skin : P, alpha).fillCircle(0, headY, headR);
  drawFace(g, look.face, alpha, headY, headR, S);
  drawHeadwearFront(g, look.headwear, H, alpha, headY, headR, pose.t);

  g.restore();
};

const drawPattern = (g: G, pattern: Look['pattern'], c: number, a: number, tall: boolean, small: boolean): void => {
  const w = tall ? 10 : small ? 9 : 12;
  const top = tall ? -5 : -4;
  const bot = tall ? 9 : small ? 7 : 7;
  g.fillStyle(c, a);
  g.lineStyle(1.6, c, a);
  switch (pattern) {
    case 'plain':
      g.fillRect(-w / 2 + 1, bot - 4, w - 2, 2.2); // belt
      break;
    case 'stripes':
      for (let y = top + 2; y < bot - 1; y += 4) g.fillRect(-w / 2 + 0.5, y, w - 1, 1.8);
      break;
    case 'dots':
      g.fillCircle(-2.5, top + 4, 1.4).fillCircle(2.5, top + 6, 1.4).fillCircle(-1, top + 9, 1.4);
      break;
    case 'stars':
      star(g, 0, top + 6, 3.4);
      break;
    case 'waves':
      for (let k = 0; k < 2; k++) {
        const y = top + 4 + k * 4;
        g.beginPath();
        g.moveTo(-w / 2 + 1, y);
        for (let x = -w / 2 + 1; x <= w / 2 - 1; x += 1.5) g.lineTo(x, y + Math.sin(x * 1.3) * 1.1);
        g.strokePath();
      }
      break;
    case 'lightning':
      g.fillTriangle(1, top + 1, -3, top + 7, 0.5, top + 7);
      g.fillTriangle(-0.5, top + 6, 3, top + 6, -1, top + 12);
      break;
    case 'circuit':
      g.lineBetween(-3, top + 3, -3, top + 8).lineBetween(-3, top + 8, 2, top + 8).lineBetween(2, top + 8, 2, top + 11);
      g.fillCircle(-3, top + 3, 1.3).fillCircle(2, top + 11, 1.3).fillCircle(3, top + 4, 1.3);
      break;
    case 'flames':
      for (let k = -1; k <= 1; k++) g.fillTriangle(k * 3.6 - 2, bot - 1, k * 3.6 + 2, bot - 1, k * 3.6, bot - 7 + Math.abs(k) * 1.5);
      break;
  }
};

const star = (g: G, cx: number, cy: number, r: number): void => {
  const pts: Pt[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    pts.push({ x: cx + Math.cos(a) * rr, y: cy + Math.sin(a) * rr });
  }
  fillPoly(g, pts);
};

const drawFace = (g: G, face: Look['face'], a: number, hy: number, hr: number, accent: number): void => {
  const ex = 2.6;
  const ey = hy - 0.5;
  const fx = 1.3; // eyes shifted toward facing direction
  switch (face) {
    case 'round-eyes':
      g.fillStyle(WHITE, a).fillEllipse(fx - ex, ey, 3.4, 4).fillEllipse(fx + ex, ey, 3.4, 4);
      g.fillStyle(INK, a).fillCircle(fx - ex + 0.6, ey + 0.4, 0.9).fillCircle(fx + ex + 0.6, ey + 0.4, 0.9);
      break;
    case 'sharp-eyes':
      g.fillStyle(WHITE, a);
      g.fillTriangle(fx - ex - 2, ey - 1.6, fx - ex + 1.8, ey - 0.4, fx - ex - 1.4, ey + 1.6);
      g.fillTriangle(fx + ex + 2, ey - 1.6, fx + ex - 1.8, ey - 0.4, fx + ex + 1.4, ey + 1.6);
      break;
    case 'sleepy-eyes':
      g.fillStyle(WHITE, a).fillRect(fx - ex - 1.6, ey, 3.2, 1.4).fillRect(fx + ex - 1.6, ey, 3.2, 1.4);
      break;
    case 'visor':
      g.fillStyle(INK, a).fillRoundedRect(-hr + 1, ey - 2, hr * 2 - 1, 4, 2);
      g.fillStyle(accent, a).fillRect(fx + 1, ey - 1.2, 3, 1.2);
      break;
    case 'open-face':
      g.fillStyle(INK, a).fillCircle(fx - ex + 0.5, ey, 0.95).fillCircle(fx + ex + 0.5, ey, 0.95);
      g.fillStyle(0xff7a8a, a * 0.5).fillCircle(fx - ex - 0.5, ey + 2.4, 1.1).fillCircle(fx + ex + 1, ey + 2.4, 1.1);
      g.lineStyle(1, INK, a).lineBetween(fx - 0.6, hy + 3, fx + 1.4, hy + 3);
      break;
  }
};

const drawHeadwearBack = (g: G, hw: Look['headwear'], c: number, a: number, hy: number, hr: number, t: number): void => {
  g.fillStyle(c, a);
  if (hw === 'ponytail') {
    const sway = Math.sin(t * 6) * 1.5;
    g.fillCircle(-hr + 0.5, hy - 2, 3);
    g.fillTriangle(-hr - 1, hy - 3, -hr + 1, hy, -hr - 7, hy + 5 + sway);
  }
};

const drawHeadwearFront = (g: G, hw: Look['headwear'], c: number, a: number, hy: number, hr: number, t: number): void => {
  const top = hy - hr;
  g.fillStyle(c, a);
  g.lineStyle(1.6, c, a);
  switch (hw) {
    case 'none':
      break;
    case 'spiky':
      for (let k = -1; k <= 1; k++) g.fillTriangle(k * 3.5 - 2.6, top + 2.5, k * 3.5 + 2.6, top + 2.5, k * 3.5 - 0.6, top - 3.5);
      break;
    case 'ponytail':
      g.fillEllipse(0, top + 1.5, hr * 2, 4);
      break;
    case 'bun':
      g.fillEllipse(0, top + 1.5, hr * 2, 4);
      g.fillCircle(0, top - 2, 3);
      break;
    case 'beanie':
      g.slice(0, hy - 1, hr + 0.6, Math.PI, 0, false).fillPath();
      g.fillStyle(WHITE, a).fillRect(-hr, hy - 2.5, hr * 2, 2.2);
      g.fillStyle(c, a).fillCircle(0, top - 1.8, 2);
      break;
    case 'cap':
      g.slice(0, hy - 1, hr + 0.4, Math.PI, 0, false).fillPath();
      g.fillRoundedRect(0, hy - 2.6, hr + 5, 2.4, 1);
      break;
    case 'horns':
      g.fillTriangle(-4.5, top + 2, -1.8, top + 1, -5.5, top - 4.5);
      g.fillTriangle(4.5, top + 2, 1.8, top + 1, 5.5, top - 4.5);
      break;
    case 'antenna': {
      const bob = Math.sin(t * 7) * 1;
      g.lineBetween(0, top + 1, 1.5 + bob, top - 6);
      g.fillCircle(1.5 + bob, top - 6.5, 1.8);
      break;
    }
  }
};

// ---------------------------------------------------------------- rope

export const drawRope = (g: G, look: Look, from: Pt, to: Pt, alpha = 1): void => {
  const c = col(look.ropeColor);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  switch (look.rope) {
    case 'cord':
      g.lineStyle(2.6, c, alpha).lineBetween(from.x, from.y, to.x, to.y);
      g.lineStyle(1, WHITE, alpha * 0.35).lineBetween(from.x - uy, from.y + ux, to.x - uy, to.y + ux);
      break;
    case 'chain':
      for (let d = 0, k = 0; d < len; d += 5, k++) {
        g.lineStyle(k % 2 ? 2 : 3.2, k % 2 ? c : 0xdde3f0, alpha);
        const e = Math.min(len, d + 5);
        g.lineBetween(from.x + ux * d, from.y + uy * d, from.x + ux * e, from.y + uy * e);
      }
      break;
    case 'vine':
      g.lineStyle(3, 0x2e7d32, alpha).lineBetween(from.x, from.y, to.x, to.y);
      g.fillStyle(c, alpha);
      for (let d = 10, k = 0; d < len - 4; d += 14, k++) {
        const s = k % 2 ? 1 : -1;
        g.fillEllipse(from.x + ux * d - uy * 3 * s, from.y + uy * d + ux * 3 * s, 5, 3);
      }
      break;
    case 'laser':
      g.lineStyle(9, c, alpha * 0.18).lineBetween(from.x, from.y, to.x, to.y);
      g.lineStyle(4, c, alpha * 0.45).lineBetween(from.x, from.y, to.x, to.y);
      g.lineStyle(1.6, WHITE, alpha).lineBetween(from.x, from.y, to.x, to.y);
      break;
  }
};

// ---------------------------------------------------------------- trail

/** `pts` oldest first. */
export const drawTrail = (g: G, look: Look, pts: readonly Pt[], speed01: number, alpha = 1): void => {
  const n = pts.length;
  if (n < 2) return;
  const P = col(look.primary);
  const S = col(look.secondary);
  const strength = 0.35 + speed01 * 0.65;
  for (let i = 1; i < n; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const k = i / n; // 0 old → 1 new
    const fade = k * strength * alpha;
    const seed = Math.sin(i * 12.9898 + b.x * 0.01) * 43758.5453;
    const jitter = seed - Math.floor(seed) - 0.5;
    switch (look.trail) {
      case 'ribbon':
        g.lineStyle(1 + k * 4.5, P, fade * 0.42).lineBetween(a.x, a.y, b.x, b.y);
        break;
      case 'comet':
        g.lineStyle(2 + k * 12, S, fade * 0.25).lineBetween(a.x, a.y, b.x, b.y);
        g.lineStyle(1 + k * 4, WHITE, fade * 0.7).lineBetween(a.x, a.y, b.x, b.y);
        break;
      case 'spark':
        if (i % 2) g.fillStyle(i % 4 === 1 ? 0xffd84a : S, fade).fillCircle(b.x + jitter * 10, b.y + jitter * 8, 1 + k * 2);
        break;
      case 'bubbles':
        if (i % 3 === 0) g.lineStyle(1.3, S, fade).strokeCircle(b.x + jitter * 6, b.y - (1 - k) * 8, 2 + (1 - k) * 4);
        break;
      case 'petals':
        if (i % 2 === 0) g.fillStyle(i % 4 ? 0xffb7d5 : S, fade).fillEllipse(b.x + jitter * 10, b.y + (1 - k) * 10, 5, 2.6);
        break;
      case 'pixels':
        if (i % 2 === 0) {
          const s = 2 + k * 3;
          g.fillStyle(i % 4 ? P : S, fade).fillRect(Math.round((b.x + jitter * 6) / 3) * 3, Math.round(b.y / 3) * 3, s, s);
        }
        break;
    }
  }
};
