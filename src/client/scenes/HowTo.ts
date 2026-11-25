import * as Phaser from 'phaser';
import { lp, uiCamera, vh, vw } from '../game/view';
import { twistFor } from '../../shared/sim';
import { loadLook, markHowToSeen } from '../game/storage';
import { TWIST_INFO, drawStarShape } from '../game/extrasDraw';
import { drawRope, drawSwinger } from '../game/swingerDraw';
import { FONT, THEME } from '../game/theme';
import type { Look } from '../../shared/swinger';

type Card = {
  title: string;
  body: string;
  /** animated picture, drawn in a box centred on (cx, cy) */
  draw: (g: Phaser.GameObjects.Graphics, cx: number, cy: number, t: number, look: Look) => void;
};

const today = (): string => new Date().toISOString().slice(0, 10);

const hook = (g: Phaser.GameObjects.Graphics, x: number, y: number, ring = false): void => {
  g.fillStyle(THEME.hook, 0.14).fillCircle(x, y, 20);
  g.fillStyle(THEME.drone, 1).fillRoundedRect(x - 10, y - 14, 20, 5, 2);
  g.fillStyle(THEME.hook, 1).fillCircle(x, y, 6);
  if (ring) g.lineStyle(3, 0xffffff, 0.9).strokeCircle(x, y, 15);
};

const finger = (g: Phaser.GameObjects.Graphics, x: number, y: number, down: boolean): void => {
  g.fillStyle(0xffffff, down ? 0.35 : 0.12).fillCircle(x, y, down ? 26 : 20);
  g.fillStyle(0xffffff, 0.95).fillRoundedRect(x - 7, y - 4, 14, 30, 7);
};

const CARDS: Card[] = [
  {
    title: 'Hold to grab',
    body: 'Press and hold anywhere. Your rope grabs the glowing hook.',
    draw: (g, cx, cy, t, look) => {
      const a = Math.sin(t * 2.2) * 0.7;
      const hx = cx;
      const hy = cy - 50;
      const px = hx + Math.sin(a) * 80;
      const py = hy + Math.cos(a) * 80;
      hook(g, hx, hy, true);
      drawRope(g, look, { x: px, y: py }, { x: hx, y: hy });
      drawSwinger(g, look, px, py, { tilt: -a, facing: Math.cos(t * 2.2) > 0 ? 1 : -1, holding: true, t }, 2);
      finger(g, cx + 95, cy + 60, true);
    },
  },
  {
    title: 'Let go to fly',
    body: 'Let go on the upswing to fly forward. Grab the next hook before you fall.',
    draw: (g, cx, cy, t, look) => {
      const u = (t * 0.6) % 1;
      const x = cx - 110 + u * 220;
      const y = cy + 10 - Math.sin(u * Math.PI) * 90;
      hook(g, cx - 110, cy - 60);
      hook(g, cx + 110, cy - 60, true);
      for (let i = 1; i < 10; i++) {
        const v = u - i * 0.03;
        if (v < 0) break;
        g.fillStyle(0xffffff, 0.3 - i * 0.03).fillCircle(cx - 110 + v * 220, cy + 10 - Math.sin(v * Math.PI) * 90, 3);
      }
      drawSwinger(g, look, x, y, { tilt: 0.3, facing: 1, holding: false, t }, 2);
      finger(g, cx + 95, cy + 70, false);
    },
  },
  {
    title: 'Roofs yes, red no',
    body: 'Land on rooftops and tap to hop. Spikes, walls, the street and moving things end your run.',
    draw: (g, cx, cy, t, look) => {
      g.fillStyle(THEME.building, 1).fillRect(cx - 120, cy + 20, 90, 90);
      g.fillStyle(THEME.roofTop, 1).fillRect(cx - 120, cy + 14, 90, 6);
      g.fillStyle(THEME.building, 1).fillRect(cx + 30, cy + 30, 90, 80);
      g.fillStyle(THEME.spike, 1);
      for (let k = 0; k < 7; k++) g.fillTriangle(cx + 30 + k * 13, cy + 30, cx + 43 + k * 13, cy + 30, cx + 36.5 + k * 13, cy + 16);
      g.lineStyle(4, 0x2fe0b0, 1).lineBetween(cx - 90, cy - 12, cx - 80, cy - 2).lineBetween(cx - 80, cy - 2, cx - 62, cy - 24);
      g.lineStyle(4, 0xff5a5f, 1).lineBetween(cx + 66, cy - 20, cx + 84, cy - 2).lineBetween(cx + 84, cy - 20, cx + 66, cy - 2);
      drawSwinger(g, look, cx - 75, cy - 2 + Math.sin(t * 3) * 2 - 10, { tilt: 0, facing: 1, holding: false, t }, 1.6);
    },
  },
  {
    title: 'Pick your hook',
    body: 'Hold the left edge for a higher hook, the right edge for a farther one. The middle picks for you.',
    draw: (g, cx, cy, t) => {
      hook(g, cx - 40, cy - 70);
      hook(g, cx + 10, cy - 10, true);
      hook(g, cx + 110, cy - 30);
      g.fillStyle(THEME.markerHigh, 1).fillTriangle(cx - 47, cy - 96, cx - 36, cy - 102, cx - 36, cy - 90);
      g.fillStyle(THEME.markerFar, 1).fillTriangle(cx + 117, cy - 56, cx + 106, cy - 62, cx + 106, cy - 50);
      const pulse = 0.5 + 0.5 * Math.sin(t * 4);
      g.fillStyle(THEME.markerHigh, 0.15 + pulse * 0.2).fillRoundedRect(cx - 150, cy + 50, 80, 50, 10);
      g.fillStyle(THEME.markerFar, 0.15 + (1 - pulse) * 0.2).fillRoundedRect(cx + 70, cy + 50, 80, 50, 10);
      g.fillStyle(0xffffff, 0.08).fillRoundedRect(cx - 60, cy + 50, 120, 50, 10);
    },
  },
  {
    title: "Today's challenge",
    body: '',
    draw: (g, cx, cy, t) => {
      for (let i = 0; i < 6; i++) {
        const x = cx - 125 + i * 50;
        const y = cy - 20 + (i % 2 ? 8 : -8);
        if (i < 5) g.lineStyle(3, 0xffffff, 0.2).lineBetween(x, y, x + 50, cy - 20 + ((i + 1) % 2 ? 8 : -8));
        g.fillStyle(i === 0 ? 0xffd84a : 0x262c5e, 1).fillCircle(x, y, 14);
      }
      g.fillStyle(0xffd84a, 1);
      drawStarShape(g, cx - 40, cy + 50, 14, Math.sin(t * 2) * 0.3);
      drawStarShape(g, cx + 40, cy + 50, 14, Math.sin(t * 2 + 1) * 0.3);
    },
  },
];

export class HowTo extends Phaser.Scene {
  private look!: Look;
  private index = 0;
  private g!: Phaser.GameObjects.Graphics;
  private title!: Phaser.GameObjects.Text;
  private body!: Phaser.GameObjects.Text;
  private next!: Phaser.GameObjects.Text;
  private back!: Phaser.GameObjects.Text;
  private skip!: Phaser.GameObjects.Text;
  private practice!: Phaser.GameObjects.Text;

  constructor() {
    super('HowTo');
  }

  create(): void {
    this.look = loadLook();
    this.index = 0;
    const res = Math.min(window.devicePixelRatio || 1, 2);
    const text = (size: number, color: string, weight = '700'): Phaser.GameObjects.Text =>
      this.add.text(0, 0, '', { fontFamily: FONT, fontSize: `${size}px`, color, fontStyle: weight }).setResolution(res);
    this.cameras.main.setBackgroundColor(THEME.skyTop)
    uiCamera(this.cameras.main);
    this.cameras.main.fadeIn(160, 11, 14, 28);
    this.g = this.add.graphics();
    this.title = text(28, THEME.hud, '800').setOrigin(0.5, 0);
    this.body = text(20, THEME.hud, '600').setOrigin(0.5, 0).setAlign('center').setLineSpacing(6);
    this.next = text(18, '#0b0e1c', '800').setOrigin(0.5).setPadding(30, 14, 30, 14).setBackgroundColor('#ffd84a');
    this.back = text(16, THEME.hud, '700').setOrigin(0.5).setPadding(18, 14, 18, 14).setText('◀ Back');
    this.skip = text(14, THEME.hudMuted, '700').setOrigin(1, 0).setPadding(12, 10, 12, 10).setText('Skip');
    this.practice = text(16, '#0b0e1c', '800').setOrigin(0.5).setPadding(22, 13, 22, 13).setBackgroundColor('#2fe0b0').setText('▶ Practice run');

    this.input.on('pointerup', (raw: Phaser.Input.Pointer) => {
      const p = lp(raw);
      const hit = (t: Phaser.GameObjects.Text): boolean => t.visible && t.getBounds().contains(p.x, p.y);
      if (hit(this.next)) this.go(1);
      else if (hit(this.back)) this.go(-1);
      else if (hit(this.skip)) this.finish();
      else if (hit(this.practice)) {
        markHowToSeen();
        this.scene.start('Play', { target: { kind: 'tutorial' } });
      }
    });
    this.input.keyboard?.on('keydown', (e: KeyboardEvent) => {
      if (e.code === 'ArrowRight' || e.code === 'Space' || e.code === 'Enter') this.go(1);
      if (e.code === 'ArrowLeft') this.go(-1);
      if (e.code === 'Escape') this.finish();
    });
    this.scale.on('resize', this.layout, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off('resize', this.layout, this));
    this.layout();
  }

  private go(d: number): void {
    const n = this.index + d;
    if (n >= CARDS.length) return this.finish();
    this.index = Math.max(0, n);
    this.layout();
  }

  private finish(): void {
    markHowToSeen();
    this.scene.start('Play');
  }

  private layout(): void {
    const w = vw(this);
    const h = vh(this);
    const card = CARDS[this.index]!;
    const tw = TWIST_INFO[twistFor(today())];
    const body =
      this.index === CARDS.length - 1
        ? `A new course every day, the same for everyone on Reddit. Six levels, fastest time wins. Each ★ is −0.5 s. Beat the targets for 🥉 🥈 🥇 medals.\n\nToday's twist: ${tw.title}. ${tw.blurb}\n\nWant more? ⚔ a weekly Boss, ∞ Endless, and seven Modes packs: Flood, Spike Alley, Colour Rush, Moon Swing and more.`
        : card.body;
    const top = Math.max(40, h * 0.42);
    this.title.setText(card.title).setPosition(w / 2, top);
    this.body
      .setText(body)
      .setPosition(w / 2, top + 48)
      .setWordWrapWidth(Math.min(w - 48, 520))
      .setFontSize(this.index === CARDS.length - 1 ? 17 : 20);
    this.next.setText(this.index === CARDS.length - 1 ? "Let's swing!" : 'Next ▶').setPosition(w / 2 + 60, h - 56);
    this.back.setVisible(this.index > 0).setPosition(w / 2 - 90, h - 56);
    if (this.index === 0) this.next.setX(w / 2);
    this.skip.setPosition(w - 12, 12);
    // try it for real: the slow-motion practice run
    this.practice.setPosition(w / 2, h - 116);
  }

  override update(time: number): void {
    const w = vw(this);
    const h = vh(this);
    const t = time / 1000;
    const g = this.g;
    g.clear();
    g.fillGradientStyle(THEME.skyTop, THEME.skyTop, THEME.skyBottom, THEME.skyBottom, 1);
    g.fillRect(0, 0, w, h);
    const picH = Math.max(40, h * 0.42);
    const cx = w / 2;
    const cy = picH / 2 + 20;
    g.fillStyle(0xffffff, 0.04).fillRoundedRect(cx - Math.min(170, w / 2 - 16), 30, Math.min(340, w - 32), picH - 40, 20);
    CARDS[this.index]!.draw(g, cx, cy, t, this.look);
    // progress dots
    CARDS.forEach((_, i) => {
      g.fillStyle(i === this.index ? 0xffd84a : 0xffffff, i === this.index ? 1 : 0.25).fillCircle(cx - (CARDS.length - 1) * 9 + i * 18, h - 160, 4);
    });
  }
}
