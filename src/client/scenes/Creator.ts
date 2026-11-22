import * as Phaser from 'phaser';
import {
  BODIES,
  FACES,
  HEADWEAR,
  PALETTE,
  PATTERNS,
  PRESETS,
  ROPES,
  SKIN_TONES,
  TRAILS,
  UNLOCKS,
  isUnlocked,
  randomLook,
} from '../../shared/swinger';
import type { Look, Progress } from '../../shared/swinger';
import { loadLook, loadProgress, saveLook } from '../game/storage';
import { drawRope, drawSwinger, drawTrail } from '../game/swingerDraw';
import { FONT, THEME } from '../game/theme';

type Tab = 'Presets' | 'Body' | 'Suit' | 'Pattern' | 'Face' | 'Head' | 'Rope' | 'Trail';
const TABS: readonly Tab[] = ['Presets', 'Body', 'Suit', 'Pattern', 'Face', 'Head', 'Rope', 'Trail'];

type Cell = {
  x: number;
  y: number;
  w: number;
  h: number;
  selected: boolean;
  locked: string | null; // unlock condition text when locked
  draw: (g: Phaser.GameObjects.Graphics, cx: number, cy: number) => void;
  onTap: () => void;
  label?: string;
};

type Header = { y: number; text: string };

const PANEL_BG = 0x0d1130;
const CELL_BG = 0x1a2050;
const CELL_SEL = 0xffd84a;
const today = (): string => new Date().toISOString().slice(0, 10);
const sameLook = (a: Look, b: Look): boolean => JSON.stringify(a) === JSON.stringify(b);

export class Creator extends Phaser.Scene {
  private look!: Look;
  private progress!: Progress;
  private tab: Tab = 'Presets';

  private preview!: Phaser.GameObjects.Graphics;
  private panel!: Phaser.GameObjects.Graphics;
  private chrome!: Phaser.GameObjects.Graphics;
  private title!: Phaser.GameObjects.Text;
  private nameText!: Phaser.GameObjects.Text;
  private toast!: Phaser.GameObjects.Text;
  private tabTexts: Phaser.GameObjects.Text[] = [];
  private panelTexts: Phaser.GameObjects.Text[] = [];
  private randomBtn!: Phaser.GameObjects.Text;
  private doneBtn!: Phaser.GameObjects.Text;

  private cells: Cell[] = [];
  private headers: Header[] = [];
  private panelTop = 0;
  private panelBottom = 0;
  private contentH = 0;
  private scroll = 0;
  private dragStart: { y: number; scroll: number; moved: boolean } | null = null;
  private toastUntil = 0;
  private trailPts: { x: number; y: number }[] = [];

  constructor() {
    super('Creator');
  }

  create(): void {
    this.look = loadLook();
    this.progress = loadProgress(today());
    this.tabTexts = [];
    this.panelTexts = [];
    this.trailPts = [];
    this.scroll = 0;

    const res = Math.min(window.devicePixelRatio || 1, 2);
    const text = (size: number, color: string, weight = '700'): Phaser.GameObjects.Text =>
      this.add.text(0, 0, '', { fontFamily: FONT, fontSize: `${size}px`, color, fontStyle: weight }).setResolution(res);

    this.cameras.main.setBackgroundColor(THEME.skyTop);
    this.panel = this.add.graphics().setDepth(1);
    this.chrome = this.add.graphics().setDepth(5);
    this.preview = this.add.graphics().setDepth(6);
    this.title = text(22, THEME.hud, '800').setDepth(7).setText('Your swinger');
    this.nameText = text(14, THEME.gold, '800').setDepth(7).setOrigin(0.5, 0);
    this.toast = text(15, THEME.hud, '700').setDepth(20).setOrigin(0.5).setBackgroundColor('#2a2f6a').setPadding(14, 10, 14, 10);
    for (const t of TABS) this.tabTexts.push(text(14, THEME.hud, '800').setDepth(7).setText(t).setPadding(12, 10, 12, 10));
    this.randomBtn = text(16, THEME.hud, '800').setDepth(7).setText('⟳  Randomise').setPadding(18, 14, 18, 14).setBackgroundColor('#2a2f6a');
    this.doneBtn = text(16, '#0b0e1c', '800').setDepth(7).setText('Done  ▶').setPadding(26, 14, 26, 14).setBackgroundColor('#ffd84a');

    this.setupInput();
    this.scale.on('resize', this.layout, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off('resize', this.layout, this));
    this.layout();
  }

  // ---------------------------------------------------------------- layout

  private layout(): void {
    const w = this.scale.width;
    const h = this.scale.height;
    const pad = 16;
    this.title.setPosition(pad, pad);
    const previewH = Math.min(240, Math.max(170, h * 0.3));
    this.nameText.setPosition(w / 2, pad + 6 + previewH - 22);

    // tabs (wrap into rows)
    let x = pad;
    let y = pad + previewH + 8;
    for (const t of this.tabTexts) {
      if (x + t.width > w - pad) {
        x = pad;
        y += t.height + 6;
      }
      t.setPosition(x, y);
      x += t.width + 6;
    }
    const tabsBottom = y + (this.tabTexts[0]?.height ?? 36) + 10;

    const barH = 76;
    this.doneBtn.setPosition(w - pad - this.doneBtn.width, h - barH + (barH - this.doneBtn.height) / 2);
    this.randomBtn.setPosition(pad, h - barH + (barH - this.randomBtn.height) / 2);

    this.panelTop = tabsBottom;
    this.panelBottom = h - barH;
    this.buildPanel();
  }

  private buildPanel(): void {
    for (const t of this.panelTexts) t.destroy();
    this.panelTexts = [];
    this.cells = [];
    this.headers = [];
    const w = this.scale.width;
    const pad = 16;
    const L = this.look;
    const P = this.progress;
    let y = 10;

    const grid = (size: number, items: Omit<Cell, 'x' | 'y' | 'w' | 'h'>[], cellH = size): void => {
      const gap = 8;
      const cols = Math.max(1, Math.floor((w - pad * 2 + gap) / (size + gap)));
      items.forEach((it, i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        this.cells.push({ ...it, x: pad + col * (size + gap), y: y + row * (cellH + gap), w: size, h: cellH });
      });
      y += Math.ceil(items.length / cols) * (cellH + gap) + 6;
    };
    const header = (text: string): void => {
      this.headers.push({ y, text });
      y += 26;
    };
    const set = (patch: Partial<Look>) => () => {
      this.look = { ...this.look, ...patch };
      saveLook(this.look);
      this.buildPanel();
    };
    const lockOf = (layer: string, value: string): string | null =>
      isUnlocked(layer, value, P) ? null : (UNLOCKS[`${layer}:${value}`]?.label ?? 'Locked');
    const figure = (patch: Partial<Look>, scale = 1.7) => (g: Phaser.GameObjects.Graphics, cx: number, cy: number) =>
      drawSwinger(g, { ...L, ...patch }, cx, cy + 3, { tilt: 0, facing: 1, holding: false, t: 0 }, scale);
    const swatch = (color: number) => (g: Phaser.GameObjects.Graphics, cx: number, cy: number) =>
      g.fillStyle(color, 1).fillRoundedRect(cx - 15, cy - 15, 30, 30, 8);
    const palette = (key: 'primary' | 'secondary' | 'hair' | 'ropeColor'): void =>
      grid(
        46,
        PALETTE.map((c, i) => ({ selected: L[key] === i, locked: null, draw: swatch(c), onTap: set({ [key]: i }) })),
      );

    switch (this.tab) {
      case 'Presets':
        header('Start from a preset');
        grid(
          96,
          PRESETS.map((pr) => ({
            selected: sameLook(pr.look, L),
            locked: null,
            label: pr.name,
            draw: (g, cx, cy) =>
              drawSwinger(g, pr.look, cx, cy - 6, { tilt: 0, facing: 1, holding: false, t: 0 }, 2.1),
            onTap: set(pr.look),
          })),
          112,
        );
        break;
      case 'Body':
        header('Body shape (looks only, same hitbox)');
        grid(76, BODIES.map((b) => ({ selected: L.body === b, locked: lockOf('body', b), draw: figure({ body: b }, 2.2), onTap: set({ body: b }) })));
        break;
      case 'Suit':
        header('Main colour');
        palette('primary');
        header('Accent colour');
        palette('secondary');
        break;
      case 'Pattern':
        header('Suit pattern');
        grid(
          68,
          PATTERNS.map((pt) => ({ selected: L.pattern === pt, locked: lockOf('pattern', pt), draw: figure({ pattern: pt }, 2.1), onTap: set({ pattern: pt }) })),
        );
        break;
      case 'Face':
        header('Face');
        grid(68, FACES.map((f) => ({ selected: L.face === f, locked: lockOf('face', f), draw: figure({ face: f, headwear: 'none' }, 2.4), onTap: set({ face: f }) })));
        header('Skin (open face)');
        grid(46, SKIN_TONES.map((c, i) => ({ selected: L.skin === i, locked: null, draw: swatch(c), onTap: set({ skin: i }) })));
        break;
      case 'Head':
        header('Hair & headwear');
        grid(68, HEADWEAR.map((hw) => ({ selected: L.headwear === hw, locked: lockOf('headwear', hw), draw: figure({ headwear: hw }, 2.2), onTap: set({ headwear: hw }) })));
        header('Colour');
        palette('hair');
        break;
      case 'Rope':
        header('Rope style');
        grid(
          76,
          ROPES.map((r) => ({
            selected: L.rope === r,
            locked: lockOf('rope', r),
            draw: (g, cx, cy) => drawRope(g, { ...L, rope: r }, { x: cx - 22, y: cy + 22 }, { x: cx + 22, y: cy - 22 }),
            onTap: set({ rope: r }),
          })),
        );
        header('Rope colour');
        palette('ropeColor');
        break;
      case 'Trail':
        header('Trail');
        grid(
          76,
          TRAILS.map((tr) => ({
            selected: L.trail === tr,
            locked: lockOf('trail', tr),
            draw: (g, cx, cy) => {
              const pts = Array.from({ length: 22 }, (_, i) => ({ x: cx - 30 + i * 2.8, y: cy + Math.sin(i * 0.35) * 12 }));
              drawTrail(g, { ...L, trail: tr }, pts, 1);
            },
            onTap: set({ trail: tr }),
          })),
        );
        break;
    }

    this.contentH = y + 10;
    this.scroll = Math.min(this.scroll, Math.max(0, this.contentH - (this.panelBottom - this.panelTop)));
    const res = Math.min(window.devicePixelRatio || 1, 2);
    for (const h of this.headers)
      this.panelTexts.push(
        this.add.text(pad, 0, h.text, { fontFamily: FONT, fontSize: '13px', color: THEME.hudMuted, fontStyle: '700' }).setResolution(res).setDepth(2),
      );
    for (const c of this.cells)
      if (c.label)
        this.panelTexts.push(
          this.add.text(0, 0, c.label, { fontFamily: FONT, fontSize: '14px', color: THEME.hud, fontStyle: '800' }).setResolution(res).setOrigin(0.5, 1).setDepth(2),
        );
    this.drawPanel();
  }

  private drawPanel(): void {
    const g = this.panel;
    g.clear();
    const top = this.panelTop - this.scroll;
    let ti = 0;
    for (const h of this.headers) this.panelTexts[ti++]?.setPosition(16, top + h.y + 4);
    for (const c of this.cells) {
      const x = c.x;
      const y = top + c.y;
      g.fillStyle(CELL_BG, 1).fillRoundedRect(x, y, c.w, c.h, 12);
      if (c.selected) g.lineStyle(3, CELL_SEL, 1).strokeRoundedRect(x + 1.5, y + 1.5, c.w - 3, c.h - 3, 11);
      c.draw(g, x + c.w / 2, y + c.h / 2);
      if (c.locked) {
        g.fillStyle(PANEL_BG, 0.72).fillRoundedRect(x, y, c.w, c.h, 12);
        // padlock
        const lx = x + c.w / 2;
        const ly = y + c.h / 2;
        g.lineStyle(2.5, 0xa3abc4, 1).strokeCircle(lx, ly - 4, 5);
        g.fillStyle(0xa3abc4, 1).fillRoundedRect(lx - 7, ly - 3, 14, 11, 2);
      }
      if (c.label) this.panelTexts[ti++]?.setPosition(x + c.w / 2, y + c.h - 8);
    }
  }

  // ---------------------------------------------------------------- input

  private setupInput(): void {
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (p.y >= this.panelTop && p.y < this.panelBottom) this.dragStart = { y: p.y, scroll: this.scroll, moved: false };
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (!this.dragStart || !p.isDown) return;
      const dy = p.y - this.dragStart.y;
      if (Math.abs(dy) > 8) this.dragStart.moved = true;
      if (this.dragStart.moved) this.setScroll(this.dragStart.scroll - dy);
    });
    this.input.on('wheel', (_p: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number) => this.setScroll(this.scroll + dy));
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      const drag = this.dragStart;
      this.dragStart = null;
      if (drag?.moved) return;
      this.tap(p.x, p.y);
    });
  }

  private setScroll(v: number): void {
    const max = Math.max(0, this.contentH - (this.panelBottom - this.panelTop));
    this.scroll = Math.max(0, Math.min(max, v));
    this.drawPanel();
  }

  private hit(t: Phaser.GameObjects.Text, x: number, y: number): boolean {
    return x >= t.x && x <= t.x + t.width && y >= t.y && y <= t.y + t.height;
  }

  private tap(x: number, y: number): void {
    if (this.hit(this.doneBtn, x, y)) {
      saveLook(this.look);
      this.scene.start('Play');
      return;
    }
    if (this.hit(this.randomBtn, x, y)) {
      this.look = randomLook(Math.random, this.progress);
      saveLook(this.look);
      this.buildPanel();
      return;
    }
    for (let i = 0; i < TABS.length; i++) {
      if (this.hit(this.tabTexts[i]!, x, y)) {
        this.tab = TABS[i]!;
        this.scroll = 0;
        this.buildPanel();
        return;
      }
    }
    if (y < this.panelTop || y >= this.panelBottom) return;
    const py = y - this.panelTop + this.scroll;
    for (const c of this.cells) {
      if (x >= c.x && x <= c.x + c.w && py >= c.y && py <= c.y + c.h) {
        if (c.locked) this.showToast(`🔒 ${c.locked}`);
        else c.onTap();
        return;
      }
    }
  }

  private showToast(msg: string): void {
    this.toast.setText(msg).setPosition(this.scale.width / 2, this.panelTop + 30);
    this.toastUntil = this.time.now + 1800;
  }

  // ---------------------------------------------------------------- frame

  override update(time: number): void {
    const w = this.scale.width;
    const h = this.scale.height;
    const t = time / 1000;
    const g = this.chrome;
    g.clear();
    // opaque header and bottom bar (the panel scrolls underneath)
    g.fillGradientStyle(THEME.skyTop, THEME.skyTop, THEME.skyBottom, THEME.skyBottom, 1);
    g.fillRect(0, 0, w, this.panelTop);
    g.fillStyle(PANEL_BG, 1).fillRect(0, this.panelBottom, w, h - this.panelBottom);
    g.fillStyle(0xffffff, 0.08).fillRect(0, this.panelBottom, w, 1);
    // tab chips
    TABS.forEach((tab, i) => {
      const tt = this.tabTexts[i]!;
      const sel = tab === this.tab;
      g.fillStyle(sel ? 0xffd84a : 0x1f2558, 1).fillRoundedRect(tt.x, tt.y, tt.width, tt.height, tt.height / 2);
      tt.setColor(sel ? '#0b0e1c' : THEME.hud);
    });

    // live preview: swinging from a drone
    const pg = this.preview;
    pg.clear();
    const hookX = w / 2;
    const hookY = 62;
    const len = Math.min(110, this.panelTop * 0.42);
    const ang = Math.sin(t * 2.1) * 0.75;
    const px = hookX + Math.sin(ang) * len;
    const py = hookY + Math.cos(ang) * len;
    this.trailPts.push({ x: px, y: py });
    if (this.trailPts.length > 26) this.trailPts.shift();
    pg.fillStyle(THEME.hook, 0.12).fillCircle(hookX, hookY, 22);
    pg.fillStyle(THEME.drone, 1).fillRoundedRect(hookX - 12, hookY - 16, 24, 6, 2);
    pg.fillStyle(THEME.hook, 1).fillCircle(hookX, hookY, 6);
    drawTrail(pg, this.look, this.trailPts, Math.abs(Math.cos(t * 2.1)));
    drawRope(pg, this.look, { x: px, y: py }, { x: hookX, y: hookY });
    drawSwinger(pg, this.look, px, py, { tilt: -ang, facing: Math.cos(t * 2.1) >= 0 ? 1 : -1, holding: true, t }, 2.4);

    const preset = PRESETS.find((pr) => sameLook(pr.look, this.look));
    this.nameText.setText(preset ? preset.name : 'Custom');
    this.toast.setVisible(time < this.toastUntil);
  }
}
