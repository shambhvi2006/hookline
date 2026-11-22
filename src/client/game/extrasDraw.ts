import type * as Phaser from 'phaser';
import { MOVER_RADIUS, dropRect, fanAngle, moverPos } from '../../shared/sim';
import type { Drop, Mover, Pickup, Twist, Wind } from '../../shared/sim';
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
