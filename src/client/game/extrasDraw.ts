import type * as Phaser from 'phaser';
import { MOVER_RADIUS, dropRect, fanAngle, moverPos } from '../../shared/sim';
import { GATE_W, VIEW_H } from '../../shared/sim';
import type { Drop, Flood, Gate, Mover, Pickup, Twist, Wind } from '../../shared/sim';
import { fillPoly } from './swingerDraw';

type G = Phaser.GameObjects.Graphics;

export const TWIST_INFO: Record<Twist, { title: string; blurb: string; color: number }> = {
  calm: { title: 'Calm night', blurb: 'No surprises in the air. Just you and the drop.', color: 0x9ffff0 },
  windy: { title: 'Wind storm', blurb: 'Gusts shove you around. Watch the streaks.', color: 0xbfe3ff },
  'low-gravity': { title: 'Low gravity', blurb: 'Everything floats a little longer.', color: 0xb98cff },
  blackout: { title: 'Blackout', blurb: 'The city lights are out. Hooks still glow.', color: 0xffd84a },
  'rush-hour': { title: 'Rush hour', blurb: 'Drones, birds and wrecking balls everywhere.', color: 0xff9f1c },
  'star-shower': { title: 'Star shower', blurb: 'Twice the stars. Each one is −0.5 s.', color: 0xffd84a },
};

const star = (g: G, x: number, y: number, r: number, rot: number): void => {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const a = rot - Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    pts.push({ x: x + Math.cos(a) * rr, y: y + Math.sin(a) * rr });
  }
  fillPoly(g, pts);
};

export const drawStarShape = star;

export const drawPickup = (g: G, k: Pickup, t: number, foundBefore: boolean): void => {
  if (k.kind === 'star') {
    const bob = Math.sin(t * 3 + k.x * 0.01) * 3;
    const spin = Math.sin(t * 2 + k.x) * 0.35;
    g.fillStyle(0xffd84a, 0.12).fillCircle(k.x, k.y + bob, 22);
    g.fillStyle(0xffd84a, foundBefore ? 0.75 : 1);
    star(g, k.x, k.y + bob, 11, spin);
    g.fillStyle(0xffffff, 0.8);
    star(g, k.x - 2, k.y + bob - 2, 3, spin);
    return;
  }
  // boost ring: a tilted ring with chevrons showing the push direction
  const a = Math.atan2(k.dy, k.dx);
  const pulse = 0.5 + 0.5 * Math.sin(t * 6);
  g.lineStyle(7, 0x2fe0b0, 0.18).strokeEllipse(k.x, k.y, 30, 46);
  g.lineStyle(3, 0x2fe0b0, 0.9).strokeEllipse(k.x, k.y, 26, 42);
  for (let i = 0; i < 3; i++) {
    const d = -10 + i * 10 + pulse * 4;
    const cx = k.x + Math.cos(a) * d;
    const cy = k.y + Math.sin(a) * d;
    const px = -Math.sin(a);
    const py = Math.cos(a);
    g.lineStyle(2.5, 0xffffff, 0.35 + i * 0.25);
    g.lineBetween(cx - Math.cos(a) * 5 + px * 6, cy - Math.sin(a) * 5 + py * 6, cx, cy);
    g.lineBetween(cx - Math.cos(a) * 5 - px * 6, cy - Math.sin(a) * 5 - py * 6, cx, cy);
  }
};

export const drawMover = (g: G, m: Mover, tick: number, t: number): void => {
  const c = moverPos(m, tick);
  switch (m.kind) {
    case 'ball': {
      // chain links up to the crane arm
      g.lineStyle(3, 0x9aa5b1, 0.9).lineBetween(m.x, m.y, c.x, c.y);
      const n = Math.max(6, Math.round(m.len / 14));
      for (let i = 0; i <= n; i++) {
        const u = i / n;
        g.fillStyle(0xdde3f0, 1).fillCircle(m.x + (c.x - m.x) * u, m.y + (c.y - m.y) * u, 2.2);
      }
      g.fillStyle(0x2a2f4a, 1).fillRect(m.x - 30, m.y - 6, 60, 6);
      g.fillStyle(0xff4d6d, 0.12).fillCircle(c.x, c.y, MOVER_RADIUS.ball + 10);
      g.fillStyle(0x3a3f58, 1).fillCircle(c.x, c.y, MOVER_RADIUS.ball);
      g.fillStyle(0xffffff, 0.15).fillCircle(c.x - 4, c.y - 4, 5);
      g.fillStyle(0xff4d6d, 1);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + tick * 0.01;
        const ox = Math.cos(a);
        const oy = Math.sin(a);
        g.fillTriangle(
          c.x + ox * 12 - oy * 3,
          c.y + oy * 12 + ox * 3,
          c.x + ox * 12 + oy * 3,
          c.y + oy * 12 - ox * 3,
          c.x + ox * 19,
          c.y + oy * 19,
        );
      }
      break;
    }
    case 'drone': {
      const spin = Math.abs(Math.sin(t * 40 + m.x));
      g.fillStyle(0xff3b5c, 0.1).fillTriangle(c.x, c.y + 6, c.x - 18, c.y + 60, c.x + 18, c.y + 60);
      g.fillStyle(0xff3b5c, 0.16).fillCircle(c.x, c.y, MOVER_RADIUS.drone + 9);
      g.fillStyle(0x7a2440, 1).fillRoundedRect(c.x - 12, c.y - 6, 24, 12, 5);
      g.lineStyle(1.5, 0xff8fa3, 0.9).strokeRoundedRect(c.x - 12, c.y - 6, 24, 12, 5);
      g.lineStyle(2, 0xff8fa3, 0.8);
      g.lineBetween(c.x - 14 - 7 * spin, c.y - 9, c.x - 14 + 7 * spin, c.y - 9);
      g.lineBetween(c.x + 14 - 7 * spin, c.y - 9, c.x + 14 + 7 * spin, c.y - 9);
      const blink = Math.sin(t * 8) > 0 ? 1 : 0.4;
      g.fillStyle(0xff3b5c, blink).fillCircle(c.x, c.y, 3.5);
      break;
    }
    case 'birds': {
      const flap = Math.sin(t * 14);
      const offs = [
        [0, 0],
        [-14, -8],
        [-12, 9],
      ] as const;
      g.fillStyle(0xff3b5c, 0.12).fillCircle(c.x - 4, c.y, MOVER_RADIUS.birds + 8);
      g.lineStyle(2.6, 0xffe1e6, 1);
      for (const [ox, oy] of offs) {
        const bx = c.x + ox;
        const by = c.y + oy + Math.sin(t * 5 + ox) * 2;
        g.lineBetween(bx - 7, by - 4 * flap, bx, by);
        g.lineBetween(bx, by, bx + 7, by - 4 * flap);
      }
      break;
    }
    case 'fan': {
      const a = fanAngle(m, tick);
      g.fillStyle(0x2a2f4a, 1).fillRect(c.x - 2, c.y, 4, 600);
      g.fillStyle(0xff3b5c, 0.1).fillCircle(c.x, c.y, m.len + 6);
      for (let k = 0; k < 3; k++) {
        const aa = a - k * 0.12;
        const ex = Math.cos(aa) * m.len;
        const ey = Math.sin(aa) * m.len;
        g.lineStyle(7 - k * 2, 0xff4d6d, k === 0 ? 1 : 0.25);
        g.lineBetween(c.x - ex, c.y - ey, c.x + ex, c.y + ey);
      }
      g.fillStyle(0xdde3f0, 1).fillCircle(c.x, c.y, 5);
      break;
    }
  }
};

/** Streaks drifting with the wind inside the zone. */
export const drawWind = (g: G, w: Wind, t: number, viewTop: number, viewBottom: number): void => {
  const len = Math.hypot(w.ax, w.ay) || 1;
  const dx = w.ax / len;
  const dy = w.ay / len;
  const top = Math.max(w.y, viewTop);
  const bottom = Math.min(w.y + w.h, viewBottom);
  g.fillStyle(0xbfe3ff, 0.035).fillRect(w.x, top, w.w, bottom - top);
  const speed = 260;
  for (let i = 0; i < 26; i++) {
    const sx = ((i * 97.3) % w.w) + w.x;
    const sy = top + ((i * 61.7) % Math.max(1, bottom - top));
    const travel = (t * speed + i * 40) % 240;
    const x = sx + dx * travel - (dx > 0 ? 120 : dx < 0 ? -120 : 0);
    const y = sy + dy * travel - (dy > 0 ? 120 : dy < 0 ? -120 : 0);
    if (x < w.x || x > w.x + w.w) continue;
    const fade = Math.sin((travel / 240) * Math.PI);
    g.lineStyle(1.5, 0xe8f4ff, 0.35 * fade).lineBetween(x, y, x + dx * 26, y + dy * 26);
  }
};

export const drawDrop = (g: G, d: Drop, trigTick: number, tick: number, t: number): void => {
  const r = dropRect(d, trigTick, tick);
  if (trigTick < 0) {
    g.lineStyle(1.5, 0x6b7394, 0.8);
    g.lineBetween(r.x + 6, r.y, r.x + 6, -700);
    g.lineBetween(r.x + r.w - 6, r.y, r.x + r.w - 6, -700);
  } else if (tick - trigTick < 30) {
    // snapped cables whip up
    g.lineStyle(1.5, 0x6b7394, 0.8);
    g.lineBetween(r.x + 6, d.y - 40, r.x + 2, d.y - 90);
    g.lineBetween(r.x + r.w - 6, d.y - 40, r.x + r.w - 2, d.y - 100);
  }
  const flick = trigTick >= 0 && Math.sin(t * 40) > 0 ? 0.5 : 1;
  g.fillStyle(0x2a1030, 1).fillRoundedRect(r.x, r.y, r.w, r.h, 4);
  g.lineStyle(2.5, 0xff6ec7, flick).strokeRoundedRect(r.x + 3, r.y + 3, r.w - 6, r.h - 6, 3);
  g.fillStyle(0xff6ec7, flick * 0.9).fillRect(r.x + 8, r.y + 14, r.w - 16, 4).fillRect(r.x + 8, r.y + 26, r.w - 20, 4);
  g.fillStyle(0x2fe0b0, flick * 0.9).fillRect(r.x + 8, r.y + 40, r.w - 24, 4);
};

// ---------------------------------------------------------------- colour gates, floods, paint, cats

/** Gate colours, each with its own shape so colour is never the only cue: ● coral, ▲ sky, ■ sun. */
export const GATE_COLORS = [0xff5a5f, 0x1fb6ff, 0xffd84a] as const;
export const GATE_SHAPES = ['●', '▲', '■'] as const;

export const drawColorShape = (g: G, c: number, x: number, y: number, r: number, alpha = 1, fill = GATE_COLORS[c] ?? 0xffffff): void => {
  g.fillStyle(fill, alpha);
  if (c === 0) g.fillCircle(x, y, r);
  else if (c === 1) g.fillTriangle(x, y - r * 1.1, x - r, y + r * 0.75, x + r, y + r * 0.75);
  else g.fillRect(x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7);
};

/** A gate: a wall of light in its colour, with its shape repeated down it. Your colour = see-through. */
export const drawGate = (g: G, gate: Gate, yourColor: number, top: number, bottom: number, t: number): void => {
  const col = GATE_COLORS[gate.color] ?? 0xffffff;
  const open = yourColor === gate.color;
  const y0 = Math.max(gate.y, top);
  const y1 = Math.min(gate.y + gate.h, bottom);
  const cx = gate.x + GATE_W / 2;
  if (open) {
    for (let y = y0 - ((y0 % 24) + 24) % 24; y < y1; y += 24) g.fillStyle(col, 0.35).fillRect(gate.x + GATE_W / 2 - 1.5, y, 3, 12);
  } else {
    const pulse = 0.5 + 0.5 * Math.sin(t * 5 + gate.x);
    g.fillStyle(col, 0.12 + pulse * 0.08).fillRect(gate.x - 10, y0, GATE_W + 20, y1 - y0);
    g.fillStyle(col, 0.85).fillRect(gate.x, y0, GATE_W, y1 - y0);
    g.fillStyle(0xffffff, 0.35).fillRect(gate.x + 2, y0, 2, y1 - y0);
  }
  const step = 70;
  for (let y = Math.ceil(y0 / step) * step; y < y1; y += step) {
    g.fillStyle(0x0b0e1c, open ? 0.4 : 0.9).fillCircle(cx, y, 9);
    drawColorShape(g, gate.color, cx, y, 5.5, open ? 0.6 : 1);
  }
};

/** Rising water between f.x0 and f.x1, surface at `level`. */
export const drawFlood = (g: G, f: Flood, level: number, left: number, right: number, t: number): void => {
  const x0 = Math.max(f.x0, left);
  const x1 = Math.min(f.x1, right);
  if (x1 <= x0) return;
  const bottom = VIEW_H + 400;
  g.fillStyle(0x1f6fd1, 0.42).fillRect(x0, level, x1 - x0, bottom - level);
  g.fillStyle(0x0b3d8a, 0.35).fillRect(x0, level + 40, x1 - x0, bottom - level);
  // surface waves
  g.lineStyle(3, 0x9fd8ff, 0.85);
  g.beginPath();
  for (let x = x0; x <= x1; x += 8) {
    const y = level + Math.sin(x * 0.05 + t * 4) * 3;
    if (x === x0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.strokePath();
  // the flood's edges
  g.lineStyle(2, 0x9fd8ff, 0.3).lineBetween(f.x0, level, f.x0, bottom).lineBetween(f.x1, level, f.x1, bottom);
};

/** A Skywriter dot: a faint ring until you paint it, then a bright splat. */
export const drawPaint = (g: G, k: Pickup, painted: boolean, t: number): void => {
  if (painted) {
    g.fillStyle(0xff6ec7, 0.25).fillCircle(k.x, k.y, 13);
    g.fillStyle(0xff6ec7, 1).fillCircle(k.x, k.y, 7);
    g.fillStyle(0xffffff, 0.7).fillCircle(k.x - 2, k.y - 2, 2);
  } else {
    const pulse = 0.5 + 0.5 * Math.sin(t * 3 + k.x * 0.05);
    g.lineStyle(2, 0xffffff, 0.35 + pulse * 0.25).strokeCircle(k.x, k.y, 6);
  }
};

/** A stranded cat waving for help. */
export const drawCat = (g: G, k: Pickup, t: number): void => {
  const bob = Math.sin(t * 4 + k.x) * 1.5;
  const x = k.x;
  const y = k.y + bob;
  g.fillStyle(0xffffff, 0.12).fillCircle(x, y, 20);
  const fur = 0xffa94d;
  g.fillStyle(fur, 1).fillEllipse(x, y + 5, 16, 13);
  g.fillCircle(x, y - 5, 7);
  g.fillTriangle(x - 7, y - 7, x - 4, y - 15, x - 1, y - 9).fillTriangle(x + 7, y - 7, x + 4, y - 15, x + 1, y - 9);
  g.lineStyle(2.5, fur, 1);
  const wag = Math.sin(t * 6 + x) * 4;
  g.lineBetween(x + 7, y + 7, x + 13, y - 2 + wag);
  g.fillStyle(0x0b0e1c, 1).fillCircle(x - 2.5, y - 6, 1.2).fillCircle(x + 2.5, y - 6, 1.2);
  g.fillStyle(0xff7a8a, 1).fillCircle(x, y - 3.5, 1);
  // "help!" bubble
  g.fillStyle(0xffffff, 0.9).fillRoundedRect(x + 8, y - 26, 14, 10, 4);
  g.fillStyle(0xff5a5f, 1).fillRect(x + 14, y - 24, 2, 4).fillRect(x + 14, y - 19, 2, 1.5);
};
