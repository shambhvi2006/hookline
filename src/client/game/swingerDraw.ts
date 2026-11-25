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

/** Where the parts of each body shape sit (local units, y down, origin = hitbox centre). */
type Geo = { headY: number; headR: number; hipY: number; leg: number; shoulderY: number; legW: number; armW: number };
const GEO: Record<Look['body'], Geo> = {
  round: { headY: -11, headR: 8, hipY: 7, leg: 7, shoulderY: -2, legW: 3.4, armW: 3 },
  tall: { headY: -15, headR: 6.6, hipY: 9, leg: 11, shoulderY: -4, legW: 2.8, armW: 2.6 },
  small: { headY: -7.5, headR: 9.6, hipY: 8, leg: 5, shoulderY: 2, legW: 3.2, armW: 2.8 },
  robot: { headY: -12.5, headR: 7, hipY: 8, leg: 7, shoulderY: -3, legW: 4.4, armW: 3.8 },
  caped: { headY: -12, headR: 7.4, hipY: 8, leg: 8, shoulderY: -3, legW: 3, armW: 2.8 },
  blob: { headY: -7, headR: 8, hipY: 9, leg: 0, shoulderY: 0, legW: 0, armW: 2.6 },
};

/**
 * Draws a swinger centred on (x, y) (the hitbox centre). Local units: the figure is about
 * 30 units tall at scale 1. Cosmetic only.
 */
export const drawSwinger = (g: G, look: Look, x: number, y: number, pose: Pose, scale = 1, alpha = 1): void => {
  const P = col(look.primary);
  const S = col(look.secondary);
  const H = col(look.hair);
  const geo = GEO[look.body] ?? GEO.round;
  const { headY, headR, hipY } = geo;
  const body = look.body;

  g.save();
  g.translateCanvas(x, y);
  g.rotateCanvas(pose.tilt);
  g.scaleCanvas(scale * (pose.facing < 0 ? -1 : 1), scale);

  if (look.useArt) {
    drawPixelArt(g, look.art, -ART_SIZE * PIXEL / 2, -ART_SIZE * PIXEL * 0.58, PIXEL, alpha);
    g.restore();
    return;
  }

  const kick = Math.sin(pose.t * 9) * 1.5;
  // cape flies behind everything
  if (body === 'caped') {
    const flap = Math.sin(pose.t * 8) * 2;
    const reach = pose.holding ? 4 : 10;
    g.fillStyle(S, alpha);
    fillPoly(g, [
      { x: -5, y: -5 },
      { x: 5, y: -5 },
      { x: 2 - reach * 0.3, y: 12 + flap },
      { x: -6 - reach, y: 14 - flap },
      { x: -9 - reach * 0.6, y: 6 + flap * 0.5 },
    ]);
  }

  // legs (trail behind when flying, dangle when holding)
  if (geo.leg > 0) {
    g.lineStyle(geo.legW, S, alpha);
    const L = geo.leg;
    if (pose.holding) {
      g.lineBetween(-2.2, hipY, -3 + kick * 0.4, hipY + L);
      g.lineBetween(2.2, hipY, 3 - kick * 0.4, hipY + L);
    } else {
      g.lineBetween(-2.2, hipY, -2.2 - L * 0.8, hipY + L * 0.75 + kick);
      g.lineBetween(2.2, hipY, -1 - L * 0.7, hipY + L - kick);
    }
    if (body === 'robot') {
      // boots
      g.fillStyle(S, alpha);
      const fx = pose.holding ? 0 : -L * 0.75;
      g.fillRoundedRect(-5.5 + fx * 0.9, hipY + L - 1.5, 5, 3.4, 1).fillRoundedRect(1 + fx * 0.85, hipY + L - 1.5, 5, 3.4, 1);
    }
  }

  // back arm
  const sy = geo.shoulderY;
  g.lineStyle(geo.armW, P, alpha);
  if (pose.holding) g.lineBetween(-3, sy, -1, headY - headR - 3);
  else g.lineBetween(-3, sy + 1, -10, sy - 3);

  // torso
  g.fillStyle(P, alpha);
  switch (body) {
    case 'tall':
      g.fillRoundedRect(-5, -7, 10, 17, 4.5);
      g.fillRect(-1.6, headY + headR - 1, 3.2, 4); // neck
      break;
    case 'small':
      g.fillEllipse(0, 4, 11, 10);
      break;
    case 'robot':
      g.fillRoundedRect(-8, -6, 16, 15, 2.5);
      g.fillStyle(0xffffff, alpha * 0.18).fillRect(-8, -6, 16, 2.2);
      g.fillStyle(P, alpha).fillRect(-2, headY + 6, 4, 3); // neck bolt
      break;
    case 'caped':
      g.fillRoundedRect(-6, -6, 12, 15, 5);
      break;
    case 'blob': {
      // one soft bean: head and body together, wavy hem
      g.fillEllipse(0, -4, 21, 24);
      const hem: Pt[] = [{ x: -10.5, y: -2 }];
      for (let k = 0; k <= 6; k++) hem.push({ x: -10.5 + k * 3.5, y: 9 + (k % 2 ? 2.6 : 0) + Math.sin(pose.t * 6 + k) * 0.8 });
      hem.push({ x: 10.5, y: -2 });
      fillPoly(g, hem);
      break;
    }
    default:
      g.fillEllipse(0, 1.5, 15, 15);
  }
  drawPattern(g, look.pattern, S, alpha, body);

  // front arm (+ hand)
  g.lineStyle(geo.armW, P, alpha);
  if (pose.holding) g.lineBetween(3, sy, 1, headY - headR - 3);
  else g.lineBetween(3, sy + 1, 10, sy - 5);
  g.fillStyle(S, alpha);
  if (pose.holding) g.fillCircle(0, headY - headR - 3.5, 2.3);

  // head
  const skin = SKIN_TONES[look.skin] ?? SKIN_TONES[0];
  const helmet = look.face === 'helmet';
  drawHeadwearBack(g, look.headwear, H, alpha, headY, headR, pose.t);
  if (body === 'robot') {
    g.fillStyle(helmet ? P : skin, alpha).fillRoundedRect(-headR - 0.5, headY - headR, headR * 2 + 1, headR * 2 - 0.5, 3);
    g.fillStyle(S, alpha).fillRect(-headR - 2, headY - 2, 2, 4).fillRect(headR + 0.5, headY - 2, 2, 4); // ear bolts
  } else if (body !== 'blob') g.fillStyle(helmet ? P : skin, alpha).fillCircle(0, headY, headR);
  drawFace(g, look.face, alpha, headY, headR, S, P, body === 'blob');
  drawHeadwearFront(g, look.headwear, H, alpha, headY - (body === 'blob' ? 3 : 0), body === 'blob' ? headR + 2 : headR, pose.t);

  g.restore();
};

/** Just the head (for close-up tiles in the creator), centred on (x, y). */
export const drawHead = (g: G, look: Look, x: number, y: number, scale: number): void => {
  const geo = GEO[look.body] ?? GEO.round;
  const k = 7.6 / geo.headR; // same size head whatever the body
  g.save();
  g.translateCanvas(x, y);
  g.scaleCanvas(scale * k, scale * k);
  g.translateCanvas(0, -geo.headY);
  const H = col(look.hair);
  const skin = SKIN_TONES[look.skin] ?? SKIN_TONES[0];
  const helmet = look.face === 'helmet';
  const { headY, headR } = geo;
  const blob = look.body === 'blob';
  drawHeadwearBack(g, look.headwear, H, 1, headY, headR, 0);
  if (look.body === 'robot') g.fillStyle(helmet ? col(look.primary) : skin, 1).fillRoundedRect(-headR - 0.5, headY - headR, headR * 2 + 1, headR * 2 - 0.5, 3);
  else g.fillStyle(blob ? col(look.primary) : helmet ? col(look.primary) : skin, 1).fillCircle(0, headY, blob ? headR + 2 : headR);
  drawFace(g, look.face, 1, headY, headR, col(look.secondary), col(look.primary), blob);
  drawHeadwearFront(g, look.headwear, H, 1, headY - (blob ? 3 : 0), blob ? headR + 2 : headR, 0);
  g.restore();
};

const drawPattern = (g: G, pattern: Look['pattern'], c: number, a: number, body: Look['body']): void => {
  const tall = body === 'tall';
  const small = body === 'small';
  const w = body === 'robot' ? 14 : body === 'blob' ? 14 : tall ? 9 : small ? 9 : body === 'caped' ? 11 : 12;
  const top = body === 'blob' ? 1 : tall ? -6 : small ? -1 : -4;
  const bot = body === 'blob' ? 9 : tall ? 9 : small ? 8 : 7;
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
      g.fillCircle(-2.5, top + 3, 1.5).fillCircle(2.5, top + 5.5, 1.5).fillCircle(-1, top + 8.5, 1.5);
      break;
    case 'stars':
      star(g, 0, top + 5.5, 3.6);
      break;
    case 'waves':
      for (let k = 0; k < 2; k++) {
        const y = top + 3.5 + k * 4;
        g.beginPath();
        g.moveTo(-w / 2 + 1, y);
        for (let x = -w / 2 + 1; x <= w / 2 - 1; x += 1.5) g.lineTo(x, y + Math.sin(x * 1.3) * 1.1);
        g.strokePath();
      }
      break;
    case 'lightning':
      g.fillTriangle(1, top + 0.5, -3, top + 6.5, 0.5, top + 6.5);
      g.fillTriangle(-0.5, top + 5.5, 3, top + 5.5, -1, top + 11.5);
      break;
    case 'circuit':
      g.lineBetween(-3, top + 2, -3, top + 7).lineBetween(-3, top + 7, 2, top + 7).lineBetween(2, top + 7, 2, top + 10);
      g.fillCircle(-3, top + 2, 1.3).fillCircle(2, top + 10, 1.3).fillCircle(3, top + 3, 1.3);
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

const arcLine = (g: G, cx: number, cy: number, r: number, from: number, to: number, width: number, color: number, a: number): void => {
  g.lineStyle(width, color, a);
  g.beginPath();
  g.arc(cx, cy, r, from, to, false);
  g.strokePath();
};

/** Faces are drawn big and bold: they have to read at 30 px tall. */
const drawFace = (g: G, face: Look['face'], a: number, hy: number, hr: number, accent: number, suit: number, blob: boolean): void => {
  const k = hr / 7; // everything scales with the head
  const fx = 1.4 * k; // features lean toward the facing direction
  const ex = 2.8 * k;
  const ey = hy - 0.6 * k;
  const my = hy + 3 * k; // mouth line
  switch (face) {
    case 'round-eyes':
      g.fillStyle(WHITE, a).fillEllipse(fx - ex, ey, 3.8 * k, 4.6 * k).fillEllipse(fx + ex, ey, 3.8 * k, 4.6 * k);
      g.fillStyle(INK, a).fillCircle(fx - ex + 0.7 * k, ey + 0.5 * k, 1.1 * k).fillCircle(fx + ex + 0.7 * k, ey + 0.5 * k, 1.1 * k);
      arcLine(g, fx, my - 1.4 * k, 1.8 * k, 0.3, Math.PI - 0.3, 1 * k, INK, a);
      break;
    case 'open-face':
      g.fillStyle(INK, a).fillCircle(fx - ex + 0.5, ey, 1.1 * k).fillCircle(fx + ex + 0.5, ey, 1.1 * k);
      g.fillStyle(0xff7a8a, a * 0.55).fillCircle(fx - ex - 0.8 * k, ey + 2.6 * k, 1.3 * k).fillCircle(fx + ex + 1.2 * k, ey + 2.6 * k, 1.3 * k);
      arcLine(g, fx + 0.3, my - 1.2 * k, 1.4 * k, 0.4, Math.PI - 0.4, 0.9 * k, INK, a);
      break;
    case 'grin':
      // happy closed eyes and a big open grin
      arcLine(g, fx - ex, ey + 0.8 * k, 1.5 * k, Math.PI + 0.3, -0.3, 1.1 * k, INK, a);
      arcLine(g, fx + ex, ey + 0.8 * k, 1.5 * k, Math.PI + 0.3, -0.3, 1.1 * k, INK, a);
      g.fillStyle(INK, a);
      g.slice(fx, my - 1 * k, 3.2 * k, 0, Math.PI, false).fillPath();
      g.fillStyle(WHITE, a).fillRect(fx - 2.6 * k, my - 1 * k, 5.2 * k, 1.1 * k);
      break;
    case 'sharp-eyes':
      g.fillStyle(WHITE, a);
      g.fillTriangle(fx - ex - 2.2 * k, ey - 1.8 * k, fx - ex + 2 * k, ey - 0.3 * k, fx - ex - 1.6 * k, ey + 1.8 * k);
      g.fillTriangle(fx + ex + 2.2 * k, ey - 1.8 * k, fx + ex - 2 * k, ey - 0.3 * k, fx + ex + 1.6 * k, ey + 1.8 * k);
      g.lineStyle(1 * k, INK, a).lineBetween(fx - 1.4 * k, my, fx + 2 * k, my - 0.8 * k); // smirk
      break;
    case 'sleepy-eyes':
      arcLine(g, fx - ex, ey - 0.6 * k, 1.6 * k, 0.2, Math.PI - 0.2, 1.1 * k, INK, a);
      arcLine(g, fx + ex, ey - 0.6 * k, 1.6 * k, 0.2, Math.PI - 0.2, 1.1 * k, INK, a);
      g.lineStyle(0.9 * k, INK, a).strokeCircle(fx + 0.5 * k, my + 0.3 * k, 1 * k);
      break;
    case 'cyclops':
      g.fillStyle(WHITE, a).fillCircle(fx, ey, 3.4 * k);
      g.fillStyle(accent, a).fillCircle(fx + 0.9 * k, ey + 0.3 * k, 1.9 * k);
      g.fillStyle(INK, a).fillCircle(fx + 1.1 * k, ey + 0.4 * k, 1 * k);
      g.lineStyle(0.9 * k, INK, a).lineBetween(fx - 1.3 * k, my + 0.6 * k, fx + 1.8 * k, my + 0.6 * k);
      break;
    case 'shades':
      g.fillStyle(INK, a).fillRoundedRect(fx - ex - 2.4 * k, ey - 1.7 * k, 4.6 * k, 3.4 * k, 1.2 * k).fillRoundedRect(fx + ex - 2.2 * k, ey - 1.7 * k, 4.6 * k, 3.4 * k, 1.2 * k);
      g.fillRect(fx - 0.6 * k, ey - 1.2 * k, 1.4 * k, 0.9 * k);
      g.fillStyle(WHITE, a * 0.6).fillRect(fx - ex - 1.4 * k, ey - 1.1 * k, 1.2 * k, 0.8 * k).fillRect(fx + ex - 1.2 * k, ey - 1.1 * k, 1.2 * k, 0.8 * k);
      arcLine(g, fx + 0.8 * k, my - 1.6 * k, 1.8 * k, 0.5, Math.PI - 1.2, 1 * k, INK, a);
      break;
    case 'mask':
      g.fillStyle(accent, a).fillRoundedRect(-hr + 0.6, ey - 2.2 * k, hr * 2 - 1.2, 4.4 * k, 2 * k);
      g.fillStyle(WHITE, a).fillEllipse(fx - ex, ey, 3 * k, 2.2 * k).fillEllipse(fx + ex, ey, 3 * k, 2.2 * k);
      g.lineStyle(0.9 * k, INK, a).lineBetween(fx - 1 * k, my + 0.4 * k, fx + 1.6 * k, my + 0.4 * k);
      break;
    case 'visor':
      g.fillStyle(INK, a).fillRoundedRect(-hr + 0.8, ey - 2.2 * k, hr * 2 - 0.8, 4.4 * k, 2 * k);
      g.fillStyle(accent, a).fillRect(fx + 0.8 * k, ey - 1.2 * k, 3.4 * k, 1.3 * k);
      arcLine(g, fx, my - 0.6 * k, 1.5 * k, 0.35, Math.PI - 0.35, 0.9 * k, INK, a);
      break;
    case 'helmet':
      // the head is drawn in the suit colour; a big dark visor window
      g.fillStyle(INK, a).fillRoundedRect(fx - hr * 0.75, ey - 2.4 * k, hr * 1.55, 5 * k, 2.4 * k);
      g.fillStyle(accent, a * 0.9).fillRect(fx + 0.6 * k, ey - 1.4 * k, 3.2 * k, 1.2 * k);
      g.lineStyle(1, 0xffffff, a * 0.25).strokeCircle(0, hy, hr - 0.6);
      break;
  }
  if (blob) {
    // the bean's highlight
    g.fillStyle(0xffffff, a * 0.18).fillEllipse(-5, hy - 6, 4, 6);
    void suit;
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
