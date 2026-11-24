import * as Phaser from 'phaser';
import { RES, lp, uiCamera, vh, vw } from '../game/view';
import { navigateTo } from '@devvit/web/client';
import {
  GRID,
  LEVEL_BOTTOM,
  LEVEL_LIMITS,
  LEVEL_MAX_END,
  LEVEL_MIN_END,
  LEVEL_TOP,
  NAME_MAX,
  NAME_MIN,
  START_X,
  START_Y,
  VIEW_H,
  cleanName,
  levelCourse,
  starterLevel,
} from '../../shared/sim';
import type { Level, ThingKind } from '../../shared/sim';
import { publishLevel } from '../game/api';
import { drawMover, drawPickup, drawStarShape } from '../game/extrasDraw';
import { isCleared, loadDraft, saveDraft } from '../game/levelStore';
import type { Draft } from '../game/levelStore';
import { loadLook } from '../game/storage';
import { drawSwinger } from '../game/swingerDraw';
import { FONT, THEME } from '../game/theme';

// Level builder: place pieces on a sideways-scrolling grid, test-play, then publish.
// Tap = place, drag a piece = move it, drag empty space = scroll (Roof/Spikes: drag = size).

type Tool = 'hook' | 'moving' | 'roof' | 'spikes' | ThingKind | 'erase' | 'new';
const TOOLS: { tool: Tool; label: string }[] = [
  { tool: 'hook', label: 'Hook' },
  { tool: 'moving', label: 'Moving' },
  { tool: 'roof', label: 'Roof' },
  { tool: 'spikes', label: 'Spikes' },
  { tool: 'star', label: 'Star' },
  { tool: 'boost', label: 'Boost' },
  { tool: 'ball', label: 'Ball' },
  { tool: 'drone', label: 'Drone' },
  { tool: 'fan', label: 'Fan' },
  { tool: 'birds', label: 'Birds' },
  { tool: 'erase', label: 'Erase' },
  { tool: 'new', label: 'New' },
];
const COLS = 6;
const TOOL_H = 52;
const TOP_H = 140; // top bar + status + minimap
const WORLD_TOP = LEVEL_TOP - 40;
const WORLD_BOTTOM = VIEW_H + 40;
const HIT_PX = 24; // touch radius in screen px

type Ref = { list: 'hooks' | 'roofs' | 'spikes' | 'things'; i: number };
type Drag =
  | { kind: 'pending'; sx: number; sy: number; camX: number }
  | { kind: 'pan'; sx: number; camX: number; mini: boolean }
  | { kind: 'move'; ref: Ref; ox: number; oy: number; moved: boolean; sx: number; sy: number }
  | { kind: 'draw'; tool: 'roof' | 'spikes'; x0: number; y0: number; x1: number; y1: number }
  | { kind: 'erase' }
  | { kind: 'end'; moved: boolean };

const snap = (v: number): number => Math.round(v / GRID) * GRID;
const clampN = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));

export class Builder extends Phaser.Scene {
  private draft!: Draft;
  private tool: Tool = 'hook';
  private camX = 0;
  private zoom = 1;
  private drag: Drag | null = null;
  private undo: string[] = [];
  private wg!: Phaser.GameObjects.Graphics;
  private ui!: Phaser.GameObjects.Graphics;
  private uiCam!: Phaser.Cameras.Scene2D.Camera;
  private toolTexts: Phaser.GameObjects.Text[] = [];
  private backBtn!: Phaser.GameObjects.Text;
  private undoBtn!: Phaser.GameObjects.Text;
  private testBtn!: Phaser.GameObjects.Text;
  private pubBtn!: Phaser.GameObjects.Text;
  private status!: Phaser.GameObjects.Text;
  private toast!: Phaser.GameObjects.Text;
  private endLabel!: Phaser.GameObjects.Text;
  private toastAt = -9999;
  private newArmedAt = -9999;
  private overlay: HTMLDivElement | null = null;

  constructor() {
    super('Builder');
  }

  create(): void {
    this.draft = loadDraft();
    this.drag = null;
    this.undo = [];
    this.toolTexts = [];
    this.input.keyboard?.clearCaptures(); // the game captures Space/arrows; the name box needs them
    const res = Math.min(window.devicePixelRatio || 1, 2);
    const text = (size: number, color: string, weight = '700'): Phaser.GameObjects.Text =>
      this.add.text(0, 0, '', { fontFamily: FONT, fontSize: `${size}px`, color, fontStyle: weight }).setResolution(res).setDepth(5);

    const main = this.cameras.main;
    main.setBackgroundColor(THEME.skyTop);
    this.wg = this.add.graphics();
    this.uiCam = uiCamera(this.cameras.add(0, 0, this.scale.width, this.scale.height));
    this.ui = this.add.graphics().setDepth(1);
    const btn = (label: string, bg: string, color: string = THEME.hud) => text(15, color, '800').setText(label).setPadding(14, 13, 14, 13).setBackgroundColor(bg);
    this.backBtn = btn('◀', '#2a2f6a');
    this.undoBtn = btn('Undo', '#2a2f6a');
    this.testBtn = btn('▶ Test', '#2fe0b0', '#0b0e1c');
    this.pubBtn = btn('Publish', '#ffd84a', '#0b0e1c');
    this.status = text(13, THEME.hud, '700');
    this.toast = text(15, '#0b0e1c', '800').setOrigin(0.5).setPadding(14, 10, 14, 10).setBackgroundColor('#ffd84a').setDepth(8);
    this.endLabel = text(12, THEME.gold, '800').setOrigin(0.5, 1).setText('FINISH ⇔ drag');
    this.toolTexts = TOOLS.map((t) => text(11, THEME.hud, '800').setText(t.label).setOrigin(0.5, 1));
    const uiObjs = [this.ui, this.backBtn, this.undoBtn, this.testBtn, this.pubBtn, this.status, this.toast, ...this.toolTexts];
    main.ignore(uiObjs);
    this.uiCam.ignore([this.wg]);
    // the finish label lives in the world (it moves with the flag)
    this.uiCam.ignore(this.endLabel);

    this.input.on('pointerdown', (raw: Phaser.Input.Pointer) => this.onDown(lp(raw)));
    this.input.on('pointermove', (raw: Phaser.Input.Pointer) => this.onMove(lp(raw)));
    this.input.on('pointerup', (raw: Phaser.Input.Pointer) => this.onUp(lp(raw)));
    this.input.on('wheel', (_p: Phaser.Input.Pointer, _o: unknown, dx: number, dy: number) => this.setCam(this.camX + (dx || dy) / this.zoom));
    this.input.keyboard?.on('keydown', (e: KeyboardEvent) => {
      if (this.overlay) return;
      if ((e.metaKey || e.ctrlKey) && e.key === 'z') this.doUndo();
      else if (e.key === 'ArrowRight') this.setCam(this.camX + 200);
      else if (e.key === 'ArrowLeft') this.setCam(this.camX - 200);
    });
    this.scale.on('resize', this.layout, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off('resize', this.layout, this);
      this.input.keyboard?.removeAllListeners();
      this.closeOverlay();
    });
    this.layout();
    if (this.draft.published) this.showPublished(this.draft.published.id, this.draft.published.url);
  }

  // ---------------------------------------------------------------- geometry

  private viewH(): number {
    return vh(this) - TOP_H - TOOL_H * 2 - 8;
  }

  private layout(): void {
    const w = vw(this);
    const h = vh(this);
    this.uiCam.setSize(this.scale.width, this.scale.height);
    this.zoom = Math.max(0.3, this.viewH() / (WORLD_BOTTOM - WORLD_TOP));
    const main = this.cameras.main;
    main.setViewport(0, TOP_H * RES, this.scale.width, this.viewH() * RES); // viewport is in canvas pixels
    main.setZoom(this.zoom * RES);
    this.setCam(this.camX);
    this.backBtn.setPosition(8, 8);
    this.undoBtn.setPosition(this.backBtn.x + this.backBtn.width + 6, 8);
    this.pubBtn.setPosition(w - 8 - this.pubBtn.width, 8);
    this.testBtn.setPosition(this.pubBtn.x - 6 - this.testBtn.width, 8);
    this.status.setPosition(10, 60).setWordWrapWidth(w - 20);
    this.toast.setPosition(w / 2, TOP_H + 40);
    const cw = w / COLS;
    const ty = h - TOOL_H * 2 - 4;
    this.toolTexts.forEach((t, i) => t.setPosition(cw * (i % COLS) + cw / 2, ty + TOOL_H * Math.floor(i / COLS) + TOOL_H - 6));
  }

  private viewW(): number {
    return vw(this) / this.zoom;
  }

  /** camX = world x at the left edge of the view. */
  private setCam(x: number): void {
    const level = this.draft.level;
    this.camX = clampN(x, -100, Math.max(-100, level.end + 200 - this.viewW()));
    const main = this.cameras.main;
    main.centerOn(this.camX + this.viewW() / 2, (WORLD_TOP + WORLD_BOTTOM) / 2);
  }

  private toWorld(p: Phaser.Input.Pointer): { x: number; y: number } {
    return { x: this.camX + p.x / this.zoom, y: WORLD_TOP + (p.y - TOP_H) / this.zoom };
  }

  private inWorld(p: Phaser.Input.Pointer): boolean {
    return p.y >= TOP_H && p.y < TOP_H + this.viewH();
  }

  private miniRect(): { x: number; y: number; w: number; h: number } {
    return { x: 10, y: 104, w: vw(this) - 20, h: 26 };
  }

  // ---------------------------------------------------------------- editing

  private commit(): void {
    this.undo.push(JSON.stringify(this.draft.level));
    if (this.undo.length > 60) this.undo.shift();
  }

  private changed(): void {
    saveDraft({ ...this.draft, published: null });
    this.draft = loadDraft();
  }

  private doUndo(): void {
    const prev = this.undo.pop();
    if (!prev) return this.say('Nothing to undo');
    this.draft.level = JSON.parse(prev) as Level;
    this.changed();
  }

  private say(msg: string): void {
    this.toast.setText(msg);
    this.toastAt = this.time.now;
  }

  private hitTest(x: number, y: number): Ref | null {
    const L = this.draft.level;
    const r = HIT_PX / this.zoom;
    let best: Ref | null = null;
    let bd = r;
    L.hooks.forEach((h, i) => {
      const d = Math.hypot(h.x - x, h.y - y);
      if (d < bd) [bd, best] = [d, { list: 'hooks', i }];
    });
    L.things.forEach((t, i) => {
      const d = Math.hypot(t.x - x, t.y - y);
      if (d < bd) [bd, best] = [d, { list: 'things', i }];
    });
    if (best) return best;
    for (let i = L.spikes.length - 1; i >= 0; i--) {
      const s = L.spikes[i]!;
      if (x >= s.x - r / 2 && x <= s.x + s.w + r / 2 && y >= s.y - r / 2 && y <= s.y + s.h + r / 2) return { list: 'spikes', i };
    }
    for (let i = L.roofs.length - 1; i >= 0; i--) {
      const b = L.roofs[i]!;
      if (x >= b.x && x <= b.x + b.w && y >= b.y - r / 2 && y <= VIEW_H) return { list: 'roofs', i };
    }
    return null;
  }

  private posOf(ref: Ref): { x: number; y: number } {
    const p = this.draft.level[ref.list][ref.i]!;
    return { x: p.x, y: p.y };
  }

  private remove(ref: Ref): void {
    this.draft.level[ref.list].splice(ref.i, 1);
  }

  private full(list: keyof typeof LEVEL_LIMITS): boolean {
    if (this.draft.level[list].length < LEVEL_LIMITS[list]) return false;
    this.say(`That's the most ${list} a level can have`);
    return true;
  }

  private place(x: number, y: number): void {
    const L = this.draft.level;
    const t = this.tool;
    const sx = clampN(snap(x), 0, L.end);
    const sy = clampN(snap(y), LEVEL_TOP, LEVEL_BOTTOM);
    if (t === 'hook' || t === 'moving') {
      if (this.full('hooks')) return;
      this.commit();
      L.hooks.push({ x: sx, y: sy, move: t === 'moving' });
    } else if (t === 'roof' || t === 'spikes' || t === 'erase' || t === 'new') {
      return;
    } else {
      if (this.full('things')) return;
      this.commit();
      L.things.push({ kind: t, x: sx, y: sy });
    }
    this.changed();
  }

  private finishDraw(d: Extract<Drag, { kind: 'draw' }>): void {
    const L = this.draft.level;
    const moved = Math.abs(d.x1 - d.x0) > 10 || Math.abs(d.y1 - d.y0) > 10;
    const x0 = clampN(snap(Math.min(d.x0, d.x1)), 0, L.end);
    if (d.tool === 'roof') {
      if (this.full('roofs')) return;
      const w = moved ? Math.max(GRID * 2, snap(Math.abs(d.x1 - d.x0))) : 120;
      const y = clampN(snap(d.y0), LEVEL_TOP, LEVEL_BOTTOM);
      this.commit();
      L.roofs.push({ x: moved ? x0 : clampN(snap(d.x0 - 60), 0, L.end), y, w: Math.min(w, L.end + 400 - x0) });
    } else {
      if (this.full('spikes')) return;
      const w = moved ? clampN(snap(Math.abs(d.x1 - d.x0)), GRID, 1000) : 60;
      const h = moved ? clampN(snap(Math.abs(d.y1 - d.y0)), GRID, 900) : GRID;
      const y = clampN(snap(moved ? Math.min(d.y0, d.y1) : d.y0 - 10), LEVEL_TOP, LEVEL_BOTTOM);
      this.commit();
      L.spikes.push({ x: moved ? x0 : clampN(snap(d.x0 - 30), 0, L.end), y, w, h });
    }
    this.changed();
  }

  private eraseAt(x: number, y: number): void {
    const ref = this.hitTest(x, y);
    if (!ref) return;
    this.commit();
    this.remove(ref);
    this.changed();
  }

  private resetLevel(): void {
    if (this.time.now - this.newArmedAt > 2500) {
      this.newArmedAt = this.time.now;
      this.say('Tap New again to start over');
      return;
    }
    this.newArmedAt = -9999;
    this.commit();
    this.draft.level = starterLevel();
    this.draft.name = '';
    this.changed();
    this.setCam(-100);
    this.say('Fresh level (Undo brings the old one back)');
  }

  // ---------------------------------------------------------------- input

  private onDown(p: Phaser.Input.Pointer): void {
    if (this.overlay) return;
    const w = vw(this);
    const h = vh(this);
    // top buttons
    const hit = (t: Phaser.GameObjects.Text): boolean => t.getBounds().contains(p.x, p.y);
    if (hit(this.backBtn)) return void this.scene.start('Levels');
    if (hit(this.undoBtn)) return this.doUndo();
    if (hit(this.testBtn)) return this.test();
    if (hit(this.pubBtn)) return this.askPublish();
    // minimap
    const m = this.miniRect();
    if (p.y >= m.y - 6 && p.y <= m.y + m.h + 6) {
      this.drag = { kind: 'pan', sx: p.x, camX: this.camX, mini: true };
      this.miniJump(p.x);
      return;
    }
    // toolbar
    const ty = h - TOOL_H * 2 - 4;
    if (p.y >= ty) {
      const i = Math.floor((p.y - ty) / TOOL_H) * COLS + Math.floor(p.x / (w / COLS));
      const t = TOOLS[i]?.tool;
      if (t === 'new') this.resetLevel();
      else if (t) this.tool = t;
      return;
    }
    if (!this.inWorld(p)) return;
    const q = this.toWorld(p);
    const L = this.draft.level;
    if (Math.abs(q.x - L.end) < HIT_PX / this.zoom && q.y < VIEW_H) {
      this.drag = { kind: 'end', moved: false };
      return;
    }
    if (this.tool === 'erase') {
      this.drag = { kind: 'erase' };
      this.eraseAt(q.x, q.y);
      return;
    }
    const ref = this.hitTest(q.x, q.y);
    if (ref) {
      const pos = this.posOf(ref);
      this.drag = { kind: 'move', ref, ox: pos.x - q.x, oy: pos.y - q.y, moved: false, sx: p.x, sy: p.y };
      return;
    }
    if (this.tool === 'roof' || this.tool === 'spikes') {
      this.drag = { kind: 'draw', tool: this.tool, x0: q.x, y0: q.y, x1: q.x, y1: q.y };
      return;
    }
    this.drag = { kind: 'pending', sx: p.x, sy: p.y, camX: this.camX };
  }

  private miniJump(px: number): void {
    const m = this.miniRect();
    const total = this.draft.level.end + 300;
    this.setCam(((px - m.x) / m.w) * total - 100 - this.viewW() / 2);
  }

  private onMove(p: Phaser.Input.Pointer): void {
    const d = this.drag;
    if (!d || !p.isDown) return;
    const q = this.toWorld(p);
    const L = this.draft.level;
    switch (d.kind) {
      case 'pending':
        if (Math.abs(p.x - d.sx) > 10 || Math.abs(p.y - d.sy) > 10) this.drag = { kind: 'pan', sx: d.sx, camX: d.camX, mini: false };
        break;
      case 'pan':
        if (d.mini) this.miniJump(p.x);
        else this.setCam(d.camX - (p.x - d.sx) / this.zoom);
        break;
      case 'move': {
        if (!d.moved && Math.abs(p.x - d.sx) < 6 && Math.abs(p.y - d.sy) < 6) break;
        if (!d.moved) {
          this.commit();
          d.moved = true;
        }
        const it = L[d.ref.list][d.ref.i];
        if (!it) break;
        it.x = clampN(snap(q.x + d.ox), 0, L.end);
        it.y = clampN(snap(q.y + d.oy), LEVEL_TOP, LEVEL_BOTTOM);
        break;
      }
      case 'draw':
        d.x1 = q.x;
        d.y1 = q.y;
        break;
      case 'erase':
        this.eraseAt(q.x, q.y);
        break;
      case 'end': {
        const end = clampN(snap(q.x), LEVEL_MIN_END, LEVEL_MAX_END);
        const far = Math.max(0, ...L.hooks.map((k) => k.x), ...L.things.map((k) => k.x), ...L.spikes.map((k) => k.x), ...L.roofs.map((k) => k.x));
        if (end !== L.end && end >= far) {
          if (!d.moved) this.commit();
          d.moved = true;
          L.end = end;
        }
        break;
      }
    }
  }

  private onUp(p: Phaser.Input.Pointer): void {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    if (d.kind === 'pending') this.place(this.toWorld(p).x, this.toWorld(p).y);
    else if (d.kind === 'draw') this.finishDraw(d);
    else if (d.kind === 'move' || d.kind === 'end') this.changed();
  }

  // ---------------------------------------------------------------- test & publish

  private test(): void {
    this.scene.start('Play', { target: { kind: 'test', level: JSON.parse(JSON.stringify(this.draft.level)) as Level } });
  }

  private askPublish(): void {
    if (!isCleared(this.draft)) {
      this.say('Clear it yourself first: tap ▶ Test and finish it');
      return;
    }
    if (JSON.stringify(this.draft.level) === JSON.stringify(starterLevel())) {
      this.say('Change the starter level first');
      return;
    }
    const box = this.openOverlay();
    box.innerHTML = `
      <div style="font-weight:800;font-size:20px;margin-bottom:6px">Name your level</div>
      <div style="color:#a3abc4;font-size:13px;margin-bottom:12px">It becomes a new Reddit post with this title. Everyone can play it, and you'll see how many clear it.</div>
      <input id="hl-name" maxlength="${NAME_MAX}" placeholder="e.g. Spike Alley" autocomplete="off"
        style="width:100%;box-sizing:border-box;font:600 17px ${CSS_FONT};padding:12px;border-radius:10px;border:2px solid #3a4a9c;background:#0b0e1c;color:#eef1fa" />
      <div id="hl-err" style="color:#ff5a5f;font-size:13px;min-height:18px;margin:8px 0"></div>
      <div style="display:flex;gap:8px;justify-content:flex-end">
        <button id="hl-cancel" style="${btnCss('#2a2f6a', '#eef1fa')}">Cancel</button>
        <button id="hl-go" style="${btnCss('#ffd84a', '#0b0e1c')}">Publish</button>
      </div>`;
    const input = box.querySelector<HTMLInputElement>('#hl-name');
    const err = box.querySelector<HTMLDivElement>('#hl-err');
    const go = box.querySelector<HTMLButtonElement>('#hl-go');
    if (!input || !err || !go) return;
    input.value = this.draft.name;
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') go.click();
    });
    setTimeout(() => input.focus(), 50);
    box.querySelector('#hl-cancel')?.addEventListener('click', () => this.closeOverlay());
    go.addEventListener('click', () => {
      const name = cleanName(input.value);
      if (!name) {
        err.textContent = `Use ${NAME_MIN} to ${NAME_MAX} characters.`;
        return;
      }
      const clear = this.draft.clear;
      if (!clear) return;
      saveDraft({ ...this.draft, name });
      this.draft = loadDraft();
      go.disabled = true;
      go.textContent = 'Publishing…';
      err.textContent = '';
      void publishLevel({ name, level: this.draft.level, log: clear.log }).then((r) => {
        if (!this.overlay) return;
        if ('error' in r) {
          err.textContent = r.error;
          go.disabled = false;
          go.textContent = 'Publish';
          return;
        }
        this.draft.published = { id: r.ok.id, url: r.ok.url };
        this.showPublished(r.ok.id, r.ok.url);
      });
    });
  }

  private showPublished(id: string, url: string | null): void {
    const box = this.openOverlay();
    box.innerHTML = `
      <div style="font-weight:800;font-size:22px;margin-bottom:6px">Published! ✓</div>
      <div style="color:#a3abc4;font-size:14px;margin-bottom:16px">"${escapeHtml(this.draft.name)}" is live as its own post. Share it and see who can clear it.</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end">
        <button id="hl-edit" style="${btnCss('#2a2f6a', '#eef1fa')}">Keep editing</button>
        <button id="hl-play" style="${btnCss('#2fe0b0', '#0b0e1c')}">Play it</button>
        ${url ? `<button id="hl-open" style="${btnCss('#ffd84a', '#0b0e1c')}">Open post</button>` : ''}
      </div>`;
    box.querySelector('#hl-edit')?.addEventListener('click', () => {
      this.draft.published = null;
      this.closeOverlay();
    });
    box.querySelector('#hl-play')?.addEventListener('click', () => {
      this.draft.published = null;
      this.scene.start('Levels', { openId: id });
    });
    box.querySelector('#hl-open')?.addEventListener('click', () => {
      if (!url) return;
      try {
        navigateTo(url);
      } catch {
        window.open(url, '_blank');
      }
    });
  }

  private openOverlay(): HTMLDivElement {
    this.closeOverlay();
    const wrap = document.createElement('div');
    wrap.style.cssText = 'position:fixed;inset:0;background:rgba(4,6,15,.72);display:flex;align-items:center;justify-content:center;z-index:10;padding:16px';
    const box = document.createElement('div');
    box.style.cssText = `font-family:${CSS_FONT};color:#eef1fa;background:#141a44;border:2px solid #3a4a9c;border-radius:16px;padding:18px;width:100%;max-width:380px;box-sizing:border-box`;
    wrap.appendChild(box);
    wrap.addEventListener('pointerdown', (e) => e.stopPropagation());
    document.body.appendChild(wrap);
    this.overlay = wrap;
    return box;
  }

  private closeOverlay(): void {
    this.overlay?.remove();
    this.overlay = null;
  }

  // ---------------------------------------------------------------- drawing

  override update(time: number): void {
    const t = time / 1000;
    const L = this.draft.level;
    const course = levelCourse(L);
    const g = this.wg;
    const x0 = this.camX - 40;
    const x1 = this.camX + this.viewW() + 40;
    g.clear();
    // sky + grid
    g.fillGradientStyle(THEME.skyTop, THEME.skyTop, THEME.skyBottom, THEME.skyBottom, 1).fillRect(x0, WORLD_TOP, x1 - x0, WORLD_BOTTOM - WORLD_TOP);
    for (let gx = Math.floor(x0 / 100) * 100; gx < x1; gx += 100) g.fillStyle(0xffffff, gx % 500 === 0 ? 0.09 : 0.04).fillRect(gx, LEVEL_TOP, 1, VIEW_H - LEVEL_TOP);
    g.fillStyle(0xffffff, 0.05).fillRect(x0, LEVEL_TOP, x1 - x0, 1);
    // street
    g.fillStyle(THEME.street, 1).fillRect(x0, VIEW_H, x1 - x0, WORLD_BOTTOM - VIEW_H);
    g.fillStyle(0xff3b5c, 0.5).fillRect(x0, VIEW_H, x1 - x0, 2);
    // roofs
    for (const b of L.roofs) {
      if (b.x > x1 || b.x + b.w < x0) continue;
      g.fillStyle(THEME.building, 1).fillRect(b.x, b.y, b.w, VIEW_H - b.y);
      g.fillStyle(THEME.roofTop, 1).fillRect(b.x, b.y, b.w, 6);
      g.lineStyle(2, THEME.buildingEdge, 1).strokeRect(b.x, b.y, b.w, VIEW_H - b.y);
      for (let wy = b.y + 22; wy < VIEW_H - 16; wy += 30) for (let wx = b.x + 12; wx < b.x + b.w - 14; wx += 26) g.fillStyle(THEME.windowOff, 1).fillRect(wx, wy, 10, 12);
    }
    // spikes
    for (const s of L.spikes) {
      if (s.x > x1 || s.x + s.w < x0) continue;
      g.fillStyle(THEME.hazardBody, 1).fillRect(s.x, s.y, s.w, s.h);
      g.fillStyle(THEME.spike, 1);
      const n = Math.max(1, Math.round(s.w / 14));
      const sw = s.w / n;
      for (let k = 0; k < n; k++) g.fillTriangle(s.x + k * sw, s.y + 4, s.x + (k + 1) * sw, s.y + 4, s.x + (k + 0.5) * sw, s.y - 8);
      g.lineStyle(2, THEME.spike, 0.8).strokeRect(s.x, s.y, s.w, s.h);
    }
    // draw preview
    const d = this.drag;
    if (d?.kind === 'draw') {
      const rx = snap(Math.min(d.x0, d.x1));
      const rw = Math.max(GRID, snap(Math.abs(d.x1 - d.x0)));
      const ry = d.tool === 'roof' ? snap(d.y0) : snap(Math.min(d.y0, d.y1));
      const rh = d.tool === 'roof' ? VIEW_H - ry : Math.max(GRID, snap(Math.abs(d.y1 - d.y0)));
      g.lineStyle(2, 0xffd84a, 1).strokeRect(rx, ry, rw, rh);
    }
    // hooks (with their swing range) and things
    const tick = Math.floor(t * 120);
    for (const h of course.hooks) {
      if (h.bx > x1 + 60 || h.bx < x0 - 60) continue;
      if (h.amp) {
        g.lineStyle(2, THEME.hook, 0.35).lineBetween(h.bx - h.amp, h.y, h.bx + h.amp, h.y);
        const hx = h.bx + h.amp * Math.sin(t * h.freq + h.phase);
        g.fillStyle(THEME.hook, 0.5).fillCircle(hx, h.y, 5);
      }
      g.fillStyle(THEME.hook, 0.22).fillCircle(h.bx, h.y, 20);
      g.fillStyle(THEME.hook, 1).fillCircle(h.bx, h.y, 10);
      g.fillStyle(THEME.hookRing, 1).fillCircle(h.bx, h.y, 4);
    }
    for (const k of course.pickups) if (k.x > x0 && k.x < x1) drawPickup(g, k, t, false);
    for (const m of course.movers) if (m.x > x0 - 200 && m.x < x1 + 200) drawMover(g, m, tick, t);
    // start + finish
    drawSwinger(g, loadLookCached(), START_X, START_Y, { tilt: 0, facing: 1, holding: false, t }, 1.25);
    g.fillStyle(0xffffff, 0.8).fillTriangle(START_X + 18, START_Y, START_X + 30, START_Y - 6, START_X + 30, START_Y + 6);
    for (let k = 0; k < 24; k++) g.fillStyle(k % 2 ? 0xffffff : 0x0b0e1c, 0.9).fillRect(L.end - 6, LEVEL_TOP + k * ((VIEW_H - LEVEL_TOP) / 24), 12, (VIEW_H - LEVEL_TOP) / 24);
    g.fillStyle(0xffd84a, 1).fillRoundedRect(L.end - 14, VIEW_H - 50, 28, 28, 6);
    g.fillStyle(0x0b0e1c, 1).fillTriangle(L.end - 8, VIEW_H - 36, L.end - 2, VIEW_H - 42, L.end - 2, VIEW_H - 30);
    g.fillStyle(0x0b0e1c, 1).fillTriangle(L.end + 8, VIEW_H - 36, L.end + 2, VIEW_H - 42, L.end + 2, VIEW_H - 30);
    this.endLabel.setPosition(L.end, VIEW_H - 56).setScale(1 / this.zoom);

    this.drawUi();
  }

  private drawUi(): void {
    const w = vw(this);
    const h = vh(this);
    const g = this.ui;
    const L = this.draft.level;
    g.clear();
    g.fillStyle(THEME.skyTop, 1).fillRect(0, 0, w, TOP_H);
    // status
    const cleared = isCleared(this.draft);
    const counts = `${L.hooks.length} hooks · ${L.roofs.length} roofs · ${L.spikes.length} spikes · ${L.things.length} extras · ${L.end / 100} m`;
    this.status
      .setText((cleared ? `✓ Cleared in ${(this.draft.clear!.ticks / 120).toFixed(2)}s: ready to publish` : 'Not cleared yet: ▶ Test it and reach the finish') + `\n${counts}`)
      .setColor(cleared ? THEME.good : THEME.hud);
    this.pubBtn.setAlpha(cleared ? 1 : 0.55);
    this.undoBtn.setAlpha(this.undo.length ? 1 : 0.5);
    // minimap
    const m = this.miniRect();
    const total = L.end + 300;
    const X = (x: number): number => m.x + ((x + 100) / total) * m.w;
    const Y = (y: number): number => m.y + ((y - LEVEL_TOP) / (VIEW_H - LEVEL_TOP)) * m.h;
    g.fillStyle(0x161b44, 1).fillRoundedRect(m.x, m.y, m.w, m.h, 6);
    for (const b of L.roofs) g.fillStyle(THEME.roofTop, 1).fillRect(X(b.x), Y(b.y), Math.max(1, X(b.x + b.w) - X(b.x)), m.y + m.h - Y(b.y));
    for (const s of L.spikes) g.fillStyle(THEME.spike, 1).fillRect(X(s.x), Y(s.y), Math.max(1, X(s.x + s.w) - X(s.x)), Math.max(1, Y(s.y + s.h) - Y(s.y)));
    for (const k of L.hooks) g.fillStyle(THEME.hook, 1).fillRect(X(k.x) - 1, Y(k.y) - 1, 2, 2);
    g.fillStyle(0xffd84a, 1).fillRect(X(L.end) - 1, m.y, 2, m.h);
    g.lineStyle(2, 0xffffff, 0.9).strokeRect(X(this.camX), m.y - 2, Math.max(8, X(this.camX + this.viewW()) - X(this.camX)), m.h + 4);
    // toolbar
    const ty = h - TOOL_H * 2 - 4;
    g.fillStyle(THEME.skyTop, 1).fillRect(0, ty - 4, w, h - ty + 4);
    const cw = w / COLS;
    TOOLS.forEach((tool, i) => {
      const cx = cw * (i % COLS) + cw / 2;
      const cy = ty + TOOL_H * Math.floor(i / COLS);
      const on = tool.tool === this.tool;
      g.fillStyle(on ? 0x3a3270 : 0x161b44, 1).fillRoundedRect(cw * (i % COLS) + 3, cy + 2, cw - 6, TOOL_H - 4, 10);
      if (on) g.lineStyle(2, 0xffd84a, 1).strokeRoundedRect(cw * (i % COLS) + 3, cy + 2, cw - 6, TOOL_H - 4, 10);
      this.toolIcon(g, tool.tool, cx, cy + 18);
      this.toolTexts[i]?.setColor(on ? THEME.gold : THEME.hud);
    });
    // toast
    const ta = (this.time.now - this.toastAt) / 2200;
    this.toast.setVisible(ta < 1).setAlpha(ta < 0.8 ? 1 : (1 - ta) / 0.2);
  }

  private toolIcon(g: Phaser.GameObjects.Graphics, tool: Tool, x: number, y: number): void {
    switch (tool) {
      case 'hook':
        g.fillStyle(THEME.hook, 1).fillCircle(x, y, 6);
        break;
      case 'moving':
        g.lineStyle(2, THEME.hook, 0.6).lineBetween(x - 12, y, x + 12, y);
        g.fillStyle(THEME.hook, 1).fillCircle(x + 4, y, 6);
        break;
      case 'roof':
        g.fillStyle(THEME.building, 1).fillRect(x - 12, y - 6, 24, 16);
        g.fillStyle(THEME.roofTop, 1).fillRect(x - 12, y - 8, 24, 4);
        break;
      case 'spikes':
        g.fillStyle(THEME.spike, 1);
        for (let k = 0; k < 3; k++) g.fillTriangle(x - 12 + k * 8, y + 6, x - 4 + k * 8, y + 6, x - 8 + k * 8, y - 6);
        break;
      case 'star':
        g.fillStyle(0xffd84a, 1);
        drawStarShape(g, x, y, 9, 0);
        break;
      case 'boost':
        g.lineStyle(3, 0x2fe0b0, 1).strokeCircle(x, y, 8);
        g.lineStyle(2, 0x2fe0b0, 1).lineBetween(x - 3, y + 3, x + 4, y - 4);
        break;
      case 'ball':
        g.lineStyle(2, 0x8a90b8, 1).lineBetween(x, y - 10, x + 3, y + 1);
        g.fillStyle(THEME.hazardStripe, 1).fillCircle(x + 3, y + 3, 6);
        break;
      case 'drone':
        g.fillStyle(THEME.drone, 1).fillRect(x - 8, y - 3, 16, 7);
        g.fillStyle(THEME.hazardStripe, 1).fillCircle(x, y, 3);
        g.lineStyle(2, 0xdfe6ff, 0.8).lineBetween(x - 12, y - 6, x - 4, y - 6).lineBetween(x + 4, y - 6, x + 12, y - 6);
        break;
      case 'fan':
        g.lineStyle(4, THEME.hazardStripe, 1).lineBetween(x - 10, y - 6, x + 10, y + 6);
        g.fillStyle(0xdfe6ff, 1).fillCircle(x, y, 3);
        break;
      case 'birds':
        g.lineStyle(2, 0xdfe6ff, 1).lineBetween(x - 10, y - 2, x - 5, y + 2).lineBetween(x - 5, y + 2, x, y - 2);
        g.lineBetween(x + 2, y + 2, x + 6, y + 5).lineBetween(x + 6, y + 5, x + 10, y + 2);
        break;
      case 'erase':
        g.lineStyle(3, 0xff5a5f, 1).lineBetween(x - 7, y - 7, x + 7, y + 7).lineBetween(x + 7, y - 7, x - 7, y + 7);
        break;
      case 'new':
        g.lineStyle(2, 0xdfe6ff, 1).strokeRect(x - 7, y - 9, 14, 18);
        g.lineStyle(2, 0xffd84a, 1).lineBetween(x, y - 4, x, y + 4).lineBetween(x - 4, y, x + 4, y);
        break;
    }
  }
}

let lookCache: ReturnType<typeof loadLook> | null = null;
const loadLookCached = (): ReturnType<typeof loadLook> => (lookCache ??= loadLook());

/** FONT has double quotes, which would end an HTML style="…" attribute. */
const CSS_FONT = FONT.replace(/"/g, "'");

const btnCss = (bg: string, color: string): string =>
  `font:800 15px ${CSS_FONT};padding:12px 16px;border-radius:10px;border:0;background:${bg};color:${color};min-height:44px;cursor:pointer`;

const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
