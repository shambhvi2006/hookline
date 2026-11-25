import * as Phaser from 'phaser';
import { lp, uiCamera, vh, vw } from '../game/view';
import { LEVELS_PER_MODE, MODE_IDS, MODE_INFO, SKY_SHAPES, SHAPES, levelUnlocked, modeUnlocked, samplePolyline } from '../../shared/sim';
import type { ModeId } from '../../shared/sim';
import { loadStars, packStars, totalStars } from '../game/stars';
import { FONT, THEME } from '../game/theme';
import { sfx } from '../game/sfx';
import { drawCat, drawColorShape } from '../game/extrasDraw';

// Modes: level packs built around one obstacle each. Pick a pack, then a level.

const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;
type Box = { x: number; y: number; w: number; h: number };
const inBox = (b: Box, x: number, y: number): boolean => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;

export class Modes extends Phaser.Scene {
  private g!: Phaser.GameObjects.Graphics;
  private texts: Phaser.GameObjects.Text[] = [];
  private pack: ModeId | null = null;
  private boxes: { box: Box; act: () => void }[] = [];
  private toast!: Phaser.GameObjects.Text;
  private toastAt = -9999;
  private textFn!: (size: number, color: string, weight?: string) => Phaser.GameObjects.Text;

  constructor() {
    super('Modes');
  }

  create(data?: { pack?: ModeId }): void {
    this.pack = data?.pack ?? null;
    const res = Math.min(window.devicePixelRatio || 1, 2);
    this.textFn = (size, color, weight = '700') =>
      this.add.text(0, 0, '', { fontFamily: FONT, fontSize: `${size}px`, color, fontStyle: weight }).setResolution(res).setDepth(3);
    this.cameras.main.setBackgroundColor(THEME.skyTop);
    uiCamera(this.cameras.main);
    this.g = this.add.graphics().setDepth(1);
    this.toast = this.textFn(15, '#ffffff', '800').setOrigin(0.5).setPadding(14, 10, 14, 10).setBackgroundColor('#3a3f78').setDepth(6).setVisible(false);
    this.input.on('pointerup', (raw: Phaser.Input.Pointer) => {
      const p = lp(raw);
      const hit = this.boxes.find((b) => inBox(b.box, p.x, p.y));
      if (hit) hit.act();
    });
    this.scale.on('resize', this.build, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off('resize', this.build, this));
    this.build();
    void loadStars().then(() => this.scene.isActive() && this.build());
  }

  private say(msg: string): void {
    this.toast.setText(msg).setVisible(true);
    this.toastAt = this.time.now;
  }

  private build(): void {
    for (const t of this.texts) t.destroy();
    this.texts = [];
    this.boxes = [];
    const T = (size: number, color: string, weight?: string): Phaser.GameObjects.Text => {
      const t = this.textFn(size, color, weight);
      this.texts.push(t);
      return t;
    };
    const w = vw(this);
    const h = vh(this);
    const pad = 16;
    const cw = Math.min(w - pad * 2, 520);
    const x0 = (w - cw) / 2;
    const total = totalStars();
    T(26, THEME.hud, '800').setText(this.pack ? MODE_INFO[this.pack].name : 'Modes').setPosition(x0, 18);
    T(18, '#0b0e1c', '800').setText(`★ ${total}`).setOrigin(1, 0).setPadding(14, 8, 14, 8).setBackgroundColor('#ffd84a').setPosition(x0 + cw, 16);
    const back = T(16, '#0b0e1c', '800').setText('◀ Back').setPadding(20, 12, 20, 12).setBackgroundColor('#ffd84a').setPosition(x0, h - 60).setDepth(5);
    this.boxes.push({
      box: { x: back.x, y: back.y, w: back.width, h: back.height },
      act: () => {
        sfx.click();
        if (this.pack) this.scene.restart({});
        else this.scene.start('Play');
      },
    });

    if (!this.pack) {
      T(13, THEME.hudMuted, '600')
        .setText('Level packs built around one obstacle. Earn ★ here and from daily medals (🥉1 🥈2 🥇3) to open more packs.')
        .setWordWrapWidth(cw)
        .setLineSpacing(3)
        .setPosition(x0, 60);
      const top = 126;
      const ch = Math.max(96, Math.min(130, (h - top - 80 - 30) / 4));
      MODE_IDS.forEach((id, i) => {
        const info = MODE_INFO[id];
        const y = top + i * (ch + 10);
        const open = modeUnlocked(id, total);
        const got = packStars(id, LEVELS_PER_MODE).reduce((a, b) => a + b, 0);
        T(19, open ? THEME.hud : THEME.hudMuted, '800').setText(info.name).setPosition(x0 + 84, y + 14);
        T(12, THEME.hudMuted, '600').setText(info.blurb).setWordWrapWidth(cw - 100).setPosition(x0 + 84, y + 40);
        T(13, open ? hex(info.color) : THEME.hudMuted, '800')
          .setText(open ? `★ ${got} / ${LEVELS_PER_MODE * 3}` : `🔒 needs ★ ${info.unlock}  (you have ${total})`)
          .setPosition(x0 + 84, y + ch - 28);
        this.boxes.push({
          box: { x: x0, y, w: cw, h: ch },
          act: () => {
            if (!open) {
              sfx.crash();
              this.say(`Earn ${info.unlock - total} more ★ to open ${info.name}`);
              return;
            }
            sfx.click();
            this.scene.restart({ pack: id });
          },
        });
      });
      return;
    }

    // a pack: 12 levels
    const id = this.pack;
    const info = MODE_INFO[id];
    const stars = packStars(id, LEVELS_PER_MODE);
    T(13, THEME.hudMuted, '600').setText(info.blurb).setWordWrapWidth(cw).setPosition(x0, 60);
    const cols = 3;
    const gap = 10;
    const top = 92;
    const bw = (cw - gap * (cols - 1)) / cols;
    const bh = Math.max(84, Math.min(120, (h - top - 80 - gap * 3) / 4));
    for (let i = 0; i < LEVELS_PER_MODE; i++) {
      const x = x0 + (i % cols) * (bw + gap);
      const y = top + Math.floor(i / cols) * (bh + gap);
      const open = levelUnlocked(stars, i);
      T(22, open ? THEME.hud : THEME.hudMuted, '800').setText(`${i + 1}`).setOrigin(0.5, 0).setPosition(x + bw / 2, y + 8);
      T(16, open ? '#ffd84a' : THEME.hudMuted, '800')
        .setText(open ? '★'.repeat(stars[i] ?? 0) + '☆'.repeat(3 - (stars[i] ?? 0)) : '🔒')
        .setOrigin(0.5, 1)
        .setPosition(x + bw / 2, y + bh - 8);
      this.boxes.push({
        box: { x, y, w: bw, h: bh },
        act: () => {
          if (!open) {
            sfx.crash();
            this.say(`Get a ★ on level ${i} first`);
            return;
          }
          sfx.click();
          this.scene.start('Play', { target: { kind: 'mode', mode: id, index: i } });
        },
      });
    }
  }

  override update(time: number): void {
    const w = vw(this);
    const h = vh(this);
    const g = this.g;
    const t = time / 1000;
    g.clear();
    g.fillGradientStyle(THEME.skyTop, THEME.skyTop, THEME.skyBottom, THEME.skyBottom, 1);
    g.fillRect(0, 0, w, h);
    const total = totalStars();
    const pad = 16;
    const cw = Math.min(w - pad * 2, 520);
    const x0 = (w - cw) / 2;
    if (!this.pack) {
      const top = 126;
      const ch = Math.max(96, Math.min(130, (h - top - 80 - 30) / 4));
      MODE_IDS.forEach((id, i) => {
        const info = MODE_INFO[id];
        const y = top + i * (ch + 10);
        const open = modeUnlocked(id, total);
        g.fillStyle(open ? 0x1a2050 : 0x12153a, 1).fillRoundedRect(x0, y, cw, ch, 16);
        if (open) g.lineStyle(2, info.color, 0.6).strokeRoundedRect(x0, y, cw, ch, 16);
        this.drawPackIcon(g, id, x0 + 40, y + ch / 2, t, open ? 1 : 0.35);
      });
    } else {
      const id = this.pack;
      const info = MODE_INFO[id];
      const stars = packStars(id, LEVELS_PER_MODE);
      const cols = 3;
      const gap = 10;
      const top = 92;
      const bw = (cw - gap * (cols - 1)) / cols;
      const bh = Math.max(84, Math.min(120, (h - top - 80 - gap * 3) / 4));
      for (let i = 0; i < LEVELS_PER_MODE; i++) {
        const x = x0 + (i % cols) * (bw + gap);
        const y = top + Math.floor(i / cols) * (bh + gap);
        const open = levelUnlocked(stars, i);
        const full = (stars[i] ?? 0) === 3;
        g.fillStyle(open ? 0x1a2050 : 0x12153a, 1).fillRoundedRect(x, y, bw, bh, 14);
        if (full) g.lineStyle(2, 0xffd84a, 0.9).strokeRoundedRect(x, y, bw, bh, 14);
        else if (open) g.lineStyle(2, info.color, 0.5).strokeRoundedRect(x, y, bw, bh, 14);
        // Skywriter shows the shape you'll paint
        if (id === 'skywriter' && open) {
          const shape = SHAPES[SKY_SHAPES[i % SKY_SHAPES.length]!]!;
          const s = Math.min(bw, bh) * 0.16;
          for (const q of samplePolyline(shape, 18)) g.fillStyle(info.color, 0.8).fillCircle(x + bw / 2 + q.x * s, y + bh / 2 + 2 + q.y * s, 1.6);
        }
      }
    }
    const shown = time - this.toastAt < 1800;
    this.toast.setVisible(shown).setPosition(w / 2, h - 100);
  }

  private drawPackIcon(g: Phaser.GameObjects.Graphics, id: ModeId, x: number, y: number, t: number, a: number): void {
    const info = MODE_INFO[id];
    g.fillStyle(info.color, 0.18 * a).fillCircle(x, y, 28);
    g.lineStyle(2, info.color, a).strokeCircle(x, y, 28);
    switch (id) {
      case 'skywriter': {
        const pts = samplePolyline(SHAPES.heart!, 22);
        const n = Math.floor(((t * 0.8) % 1) * pts.length) + 1;
        pts.slice(0, n).forEach((q) => g.fillStyle(info.color, a).fillCircle(x + q.x * 15, y + q.y * 15, 2.2));
        break;
      }
      case 'flood': {
        const lvl = y + 10 - ((t * 0.5) % 1) * 20;
        g.fillStyle(0x1f6fd1, 0.7 * a).fillRect(x - 20, lvl, 40, y + 20 - lvl);
        drawCat(g, { x, y: lvl - 10, kind: 'cat', dx: 0, dy: 0 }, t);
        break;
      }
      case 'colour':
        [0, 1, 2].forEach((c) => drawColorShape(g, c, x - 13 + c * 13, y + Math.sin(t * 3 + c) * 4, 5, a));
        break;
      case 'crane': {
        const dx = Math.sin(t * 2) * 10;
        g.lineStyle(3, info.color, a).lineBetween(x - 18, y - 12, x + 18, y - 12);
        g.lineStyle(2, 0xffffff, a * 0.8).lineBetween(x + dx, y - 12, x + dx, y + 4);
        g.fillStyle(0x2fe0b0, a).fillCircle(x + dx, y + 6, 5);
        break;
      }
    }
  }
}
