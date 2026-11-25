import * as Phaser from 'phaser';
import { lp, uiCamera, vh, vw } from '../game/view';
import {
  ART_SIZE,
  BODIES,
  FACES,
  HEADWEAR,
  PALETTE,
  PATTERNS,
  PIXEL_PALETTE,
  PRESETS,
  ROPES,
  SKIN_TONES,
  STARTER_ART,
  TRAILS,
  UNLOCKS,
  isUnlocked,
  randomLook,
  sameLook,
} from '../../shared/swinger';
import type { Look, Progress } from '../../shared/swinger';
import { loadLook, loadProgress, saveLook } from '../game/storage';
import { SKIES, isSkyUnlocked, loadSkyId, saveSkyId } from '../game/skies';
import { postLook } from '../game/api';
import { drawHead, drawPixelArt, drawRope, drawSwinger, drawTrail } from '../game/swingerDraw';
import { FONT, THEME } from '../game/theme';

type Tab = 'Presets' | 'Draw' | 'Body' | 'Suit' | 'Pattern' | 'Face' | 'Head' | 'Rope' | 'Trail' | 'Sky';
const TABS: readonly Tab[] = ['Presets', 'Draw', 'Body', 'Suit', 'Pattern', 'Face', 'Head', 'Rope', 'Trail', 'Sky'];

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
  /** the pixel-art paint grid (handled by drag, not tap) */
  paintGrid?: true;
};

type Header = { y: number; text: string };

const PANEL_BG = 0x0d1130;
const CELL_BG = 0x1a2050;
const CELL_SEL = 0xffd84a;
const today = (): string => new Date().toISOString().slice(0, 10);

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
  private brush = 1; // 0 = eraser, 1-15 = PIXEL_PALETTE index + 1
  private mirror = true;
  private painting = false;
  private previewH = 200;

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

    this.cameras.main.setBackgroundColor(THEME.skyTop)
    uiCamera(this.cameras.main);
    this.cameras.main.fadeIn(160, 11, 14, 28);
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
    const w = vw(this);
    const h = vh(this);
    const pad = 16;
    this.title.setPosition(pad, pad);
    const previewH = Math.min(260, Math.max(180, h * 0.3));
    this.previewH = previewH;
    this.nameText.setPosition(w * 0.3, pad + 6 + previewH - 22);

    // tabs: an even grid (5 per row on phones), every chip the same size
    const cols = w < 560 ? 5 : 10;
    const gap = 6;
    const tw = (Math.min(w, 900) - pad * 2 - gap * (cols - 1)) / cols;
    const tx0 = (w - (tw * cols + gap * (cols - 1))) / 2;
    const th = 40;
    const y = pad + previewH + 8;
    this.tabTexts.forEach((t, i) => {
      t.setFixedSize(tw, th).setAlign('center').setPadding(0, 11, 0, 0).setFontSize(tw < 70 ? 13 : 14);
      t.setPosition(tx0 + (i % cols) * (tw + gap), y + Math.floor(i / cols) * (th + gap));
    });
    const tabsBottom = y + Math.ceil(this.tabTexts.length / cols) * (th + gap) + 6;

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
    const w = vw(this);
    const pad = 16;
    const L = this.look;
    const P = this.progress;
    let y = 10;

    /** Cells at least `size` wide, stretched so each row fills the width (no ragged gap). */
    const grid = (size: number, items: Omit<Cell, 'x' | 'y' | 'w' | 'h'>[], cellH = size): void => {
      const gap = 8;
      const avail = Math.min(w, 760) - pad * 2;
      const x0 = (w - avail) / 2;
      const cols = Math.max(1, Math.floor((avail + gap) / (size + gap)));
      const cw = (avail - gap * (cols - 1)) / cols;
      const ch = cellH === size ? Math.min(cw, size * 1.25) : cellH;
      items.forEach((it, i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        this.cells.push({ ...it, x: x0 + col * (cw + gap), y: y + row * (ch + gap), w: cw, h: ch });
      });
      y += Math.ceil(items.length / cols) * (ch + gap) + 6;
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
      g.fillStyle(color, 1).fillRoundedRect(cx - 16, cy - 16, 32, 32, 9);
    const head = (patch: Partial<Look>, scale = 3.4) => (g: Phaser.GameObjects.Graphics, cx: number, cy: number) =>
      drawHead(g, { ...L, ...patch }, cx, cy + 2, scale);
    const palette = (key: 'primary' | 'secondary' | 'hair' | 'ropeColor'): void =>
      grid(
        44,
        PALETTE.map((c, i) => ({ selected: L[key] === i, locked: null, draw: swatch(c), onTap: set({ [key]: i }) })),
      );

    switch (this.tab) {
      case 'Presets':
        header('Start from a preset');
        grid(
          100,
          PRESETS.map((pr) => ({
            selected: sameLook(pr.look, L),
            locked: null,
            label: pr.name,
            draw: (g, cx, cy) =>
              drawSwinger(g, pr.look, cx, cy - 6, { tilt: 0, facing: 1, holding: false, t: 0 }, 2.1),
            onTap: set({ ...pr.look, art: L.art, useArt: false }),
          })),
          112,
        );
        break;
      case 'Draw': {
        header('Which figure do you swing as?');
        grid(
          (w - pad * 2 - 8) / 2,
          [
            { selected: !L.useArt, locked: null, label: 'Layered figure', draw: (g, cx, cy) => figure({ useArt: false }, 1.8)(g, cx, cy - 12), onTap: set({ useArt: false }) },
            { selected: L.useArt, locked: null, label: 'My drawing', draw: (g, cx, cy) => figure({ useArt: true }, 1.8)(g, cx, cy - 12), onTap: set({ useArt: true }) },
          ],
          104,
        );
        header(this.mirror ? 'Drag to paint · mirror on' : 'Drag to paint');
        const gs = Math.min(w - pad * 2, 360);
        this.cells.push({
          x: (w - gs) / 2,
          y,
          w: gs,
          h: gs,
          selected: false,
          locked: null,
          paintGrid: true,
          onTap: () => undefined,
          draw: (g, cx, cy) => {
            const x0 = cx - gs / 2;
            const y0 = cy - gs / 2;
            const cell = gs / ART_SIZE;
            for (let r = 0; r < ART_SIZE; r++)
              for (let c = 0; c < ART_SIZE; c++)
                g.fillStyle((r + c) % 2 ? 0x161b44 : 0x1d2352, 1).fillRect(x0 + c * cell, y0 + r * cell, cell, cell);
            drawPixelArt(g, this.look.art, x0, y0, cell);
            if (this.mirror) g.lineStyle(1, 0xffd84a, 0.35).lineBetween(cx, y0, cx, y0 + gs);
          },
        });
        y += gs + 12;
        header('Paint colour');
        grid(
          40,
          [0, ...PIXEL_PALETTE.map((_, i) => i + 1)].map((v) => ({
            selected: this.brush === v,
            locked: null,
            draw: (g: Phaser.GameObjects.Graphics, cx: number, cy: number) => {
              if (v === 0) {
                g.lineStyle(2, 0xa3abc4, 1).strokeRoundedRect(cx - 12, cy - 12, 24, 24, 6);
                g.lineBetween(cx - 8, cy + 8, cx + 8, cy - 8);
              } else g.fillStyle(PIXEL_PALETTE[v - 1] ?? 0, 1).fillRoundedRect(cx - 13, cy - 13, 26, 26, 6);
            },
            onTap: () => {
              this.brush = v;
              this.buildPanel();
            },
          })),
        );
        header('Tools');
        grid(
          (w - pad * 2 - 16) / 3,
          [
            {
              selected: this.mirror,
              locked: null,
              label: this.mirror ? 'Mirror: on' : 'Mirror: off',
              draw: (g, cx, cy) => g.lineStyle(2, 0xffd84a, 1).lineBetween(cx, cy - 16, cx, cy + 4),
              onTap: () => {
                this.mirror = !this.mirror;
                this.buildPanel();
              },
            },
            {
              selected: false,
              locked: null,
              label: 'Clear',
              draw: (g, cx, cy) => g.lineStyle(2, 0xa3abc4, 1).strokeRoundedRect(cx - 10, cy - 16, 20, 20, 4),
              onTap: set({ art: '0'.repeat(ART_SIZE * ART_SIZE), useArt: true }),
            },
            {
              selected: false,
              locked: null,
              label: 'Starter',
              draw: (g, cx, cy) => drawPixelArt(g, STARTER_ART, cx - 12, cy - 22, 1.5),
              onTap: set({ art: STARTER_ART, useArt: true }),
            },
          ],
          64,
        );
        break;
      }
      case 'Body':
        header('Body shape (looks only, same hitbox)');
        grid(
          100,
          BODIES.map((b) => ({ selected: L.body === b, locked: lockOf('body', b), label: b[0]!.toUpperCase() + b.slice(1), draw: (g, cx, cy) => figure({ body: b }, 2.7)(g, cx, cy - 10), onTap: set({ body: b }) })),
          118,
        );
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
          78,
          PATTERNS.map((pt) => ({ selected: L.pattern === pt, locked: lockOf('pattern', pt), draw: figure({ pattern: pt }, 2.6), onTap: set({ pattern: pt }) })),
        );
        break;
      case 'Face':
        header('Face');
        grid(68, FACES.map((f) => ({ selected: L.face === f, locked: lockOf('face', f), draw: head({ face: f, headwear: 'none' }), onTap: set({ face: f }) })));
        header(L.face === 'helmet' ? 'Skin (hidden under the helmet)' : 'Skin');
        grid(44, SKIN_TONES.map((c, i) => ({ selected: L.skin === i, locked: null, draw: swatch(c), onTap: set({ skin: i }) })));
        break;
      case 'Head':
        header('Hair & headwear');
        grid(68, HEADWEAR.map((hw) => ({ selected: L.headwear === hw, locked: lockOf('headwear', hw), draw: head({ headwear: hw }, 2.8), onTap: set({ headwear: hw }) })));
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
      case 'Sky': {
        header('Your sky (only you see it)');
        const cur = loadSkyId();
        const cw = Math.floor((w - pad * 2 - 8) / 2);
        grid(
          cw,
          SKIES.map((sk) => ({
            selected: sk.id === cur,
            locked: isSkyUnlocked(sk, P) ? null : (sk.unlock?.label ?? 'Locked'),
            label: sk.name,
            draw: (g, cx, cy) => {
              const bw = cw - 16;
              const bh = 62;
              const x0 = cx - bw / 2;
              const y0 = cy - bh / 2 - 8;
              const k = sk.keys[0];
              g.fillGradientStyle(k.top, k.top, k.bottom, k.bottom, 1).fillRect(x0, y0, bw, bh);
              if (sk.sun) g.fillStyle(0xffd08a, 0.9).fillCircle(x0 + bw * 0.25, y0 + bh * 0.62, 9);
              if (sk.fx === 'aurora') [0x3dffb0, 0x48d6ff].forEach((c, i) => g.fillStyle(c, 0.35).fillRect(x0, y0 + 10 + i * 8, bw, 5));
              if (sk.fx === 'grid') for (let i = 1; i < 4; i++) g.lineStyle(1, 0xff2e88, 0.6).lineBetween(x0, y0 + bh - i * 5, x0 + bw, y0 + bh - i * 5);
              const hs = [26, 40, 20, 34, 46, 24, 32];
              hs.forEach((hh, i) => {
                const bx = x0 + (i * bw) / hs.length;
                const ww = bw / hs.length - 2;
                g.fillStyle(sk.city.building, 1).fillRect(bx, y0 + bh - hh, ww, hh);
                g.fillStyle(sk.city.roofTop, 1).fillRect(bx, y0 + bh - hh, ww, 2);
                for (let wy = y0 + bh - hh + 6; wy < y0 + bh - 4; wy += 8) g.fillStyle(sk.city.window, 0.85).fillRect(bx + 3, wy, 2, 3);
              });
              if (sk.fx === 'rain') for (let i = 0; i < 12; i++) g.lineStyle(1, 0xbfc8ff, 0.5).lineBetween(x0 + i * (bw / 12), y0 + (i * 7) % bh, x0 + i * (bw / 12) - 2, y0 + ((i * 7) % bh) + 8);
              if (sk.fx === 'snow') for (let i = 0; i < 14; i++) g.fillStyle(0xffffff, 0.8).fillCircle(x0 + ((i * 37) % bw), y0 + ((i * 23) % bh), 1.3);
            },
            onTap: () => {
              saveSkyId(sk.id);
              this.buildPanel();
            },
          })),
          92,
        );
        break;
      }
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
    this.input.on('pointerdown', (raw: Phaser.Input.Pointer) => {
      const p = lp(raw);
      if (this.paintAt(p.x, p.y)) {
        this.painting = true;
        return;
      }
      if (p.y >= this.panelTop && p.y < this.panelBottom) this.dragStart = { y: p.y, scroll: this.scroll, moved: false };
    });
    this.input.on('pointermove', (raw: Phaser.Input.Pointer) => {
      const p = lp(raw);
      if (this.painting && p.isDown) {
        this.paintAt(p.x, p.y);
        return;
      }
      if (!this.dragStart || !p.isDown) return;
      const dy = p.y - this.dragStart.y;
      if (Math.abs(dy) > 8) this.dragStart.moved = true;
      if (this.dragStart.moved) this.setScroll(this.dragStart.scroll - dy);
    });
    this.input.on('wheel', (_p: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number) => this.setScroll(this.scroll + dy));
    this.input.on('pointerup', (raw: Phaser.Input.Pointer) => {
      const p = lp(raw);
      if (this.painting) {
        this.painting = false;
        saveLook(this.look);
        this.buildPanel();
        return;
      }
      const drag = this.dragStart;
      this.dragStart = null;
      if (drag?.moved) return;
      this.tap(p.x, p.y);
    });
  }

  /** Paints the pixel under (x, y) if it is on the paint grid. Returns whether it was. */
  private paintAt(x: number, y: number): boolean {
    if (this.tab !== 'Draw' || y < this.panelTop || y >= this.panelBottom) return false;
    const grid = this.cells.find((c) => c.paintGrid);
    if (!grid) return false;
    const py = y - this.panelTop + this.scroll;
    if (x < grid.x || x >= grid.x + grid.w || py < grid.y || py >= grid.y + grid.h) return false;
    const col = Math.floor(((x - grid.x) / grid.w) * ART_SIZE);
    const row = Math.floor(((py - grid.y) / grid.h) * ART_SIZE);
    const ch = this.brush.toString(16);
    const art = this.look.art.split('');
    art[row * ART_SIZE + col] = ch;
    if (this.mirror) art[row * ART_SIZE + (ART_SIZE - 1 - col)] = ch;
    this.look = { ...this.look, art: art.join(''), useArt: true };
    this.drawPanel();
    return true;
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
      void postLook(this.look); // so other players see your swinger on the board and as a ghost
      this.scene.start('Play');
      return;
    }
    if (this.hit(this.randomBtn, x, y)) {
      this.look = randomLook(Math.random, this.progress, this.look.art);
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
    this.toast.setText(msg).setPosition(vw(this) / 2, this.panelTop + 30);
    this.toastUntil = this.time.now + 1800;
  }

  // ---------------------------------------------------------------- frame

  override update(time: number): void {
    const w = vw(this);
    const h = vh(this);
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
    // big portrait on the left (so faces and bodies read), swinging on the right
    const stageTop = 50;
    const stageH = this.previewH - 40; // above the name label
    const ps = Math.max(2.4, Math.min(4, stageH / 48));
    const bob = Math.sin(t * 2.4) * 2;
    const cy = stageTop + stageH * 0.5;
    pg.fillStyle(0x000000, 0.25).fillEllipse(w * 0.3, cy + 17 * ps, 22 * ps, 3 * ps);
    drawSwinger(pg, this.look, w * 0.3, cy + bob, { tilt: Math.sin(t * 1.3) * 0.05, facing: 1, holding: false, t }, ps);
    const hookX = w * 0.7;
    const hookY = 62;
    const len = Math.min(100, this.panelTop * 0.36);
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
    drawSwinger(pg, this.look, px, py, { tilt: -ang, facing: Math.cos(t * 2.1) >= 0 ? 1 : -1, holding: true, t }, 2);

    const preset = PRESETS.find((pr) => sameLook(pr.look, this.look));
    this.nameText.setText(preset ? preset.name : 'Custom');
    this.toast.setVisible(time < this.toastUntil);
  }
}
