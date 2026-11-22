import * as Phaser from 'phaser';
import {
  DT,
  InputRecorder,
  MAX_SPEED,
  PLAYER_RADIUS,
  VIEW_H,
  dailyCourse,
  hookOptions,
  hookX,
  mulberry32,
  newPlayer,
  replayCourse,
  sectionAt,
  step,
  trace,
} from '../../shared/sim';
import type { Choice, Course, DailyCourse, PlayerState } from '../../shared/sim';
import { loadDay, loadTotalAttempts, saveDay, saveTotalAttempts } from '../game/storage';
import type { DayRecord } from '../game/storage';
import { FONT, THEME } from '../game/theme';

type Mode = 'ready' | 'run' | 'dead' | 'won';
type Pt = { x: number; y: number };

const WORLD_ID = 'neon-night';
const RESTART_LOCK_MS = 150; // ignore presses right after a run ends (no accidental restarts)
const HINT_ATTEMPTS = 3;
const CHUNK_W = 1024;
const CHUNK_TOP = -420; // world y covered by baked chunks
const CHUNK_H = 1400;
const BAND_TOP = -140; // vertical camera band
const BAND_BOTTOM = VIEW_H + 50;
const TRAIL_LEN = 16;
const EDGE_ZONE = 0.28; // left/right fraction of the screen for high/far

const todayUTC = (): string => new Date().toISOString().slice(0, 10);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
const fmt = (ticks: number): string => (ticks / 120).toFixed(2);

export class Play extends Phaser.Scene {
  private day = todayUTC();
  private daily!: DailyCourse;
  private course!: Course;
  private record!: DayRecord;
  private totalAttempts = 0;

  private p!: PlayerState;
  private prev: Pt = { x: 0, y: 0 };
  private acc = 0;
  private mode: Mode = 'ready';
  private endedAt = 0;
  private recorder = new InputRecorder();
  private trail: Pt[] = [];
  private shownSplits = new Set<number>();

  private pointers = new Map<number, Choice>();
  private keys = new Map<string, Choice>();
  private choice: Choice = 'auto';

  private parPath: Pt[] = [];
  private parSplits: number[] = [];
  private bestPath: Pt[] = [];

  private skyCam!: Phaser.Cameras.Scene2D.Camera;
  private worldCam!: Phaser.Cameras.Scene2D.Camera;
  private hudCam!: Phaser.Cameras.Scene2D.Camera;
  private camX = 0;
  private camY = 0;
  private zoom = 1;

  private sky!: Phaser.GameObjects.Graphics;
  private far!: Phaser.GameObjects.Graphics;
  private dyn!: Phaser.GameObjects.Graphics;
  private hud!: Phaser.GameObjects.Graphics;
  private chunks: Phaser.GameObjects.Image[] = [];
  private timerText!: Phaser.GameObjects.Text;
  private attemptText!: Phaser.GameObjects.Text;
  private sectionText!: Phaser.GameObjects.Text;
  private msg!: Phaser.GameObjects.Text;
  private msg2!: Phaser.GameObjects.Text;
  private splitText!: Phaser.GameObjects.Text;
  private zoneLeft!: Phaser.GameObjects.Text;
  private zoneRight!: Phaser.GameObjects.Text;
  private hintText!: Phaser.GameObjects.Text;
  private splitUntil = 0;

  constructor() {
    super('Play');
  }

  create(): void {
    this.daily = dailyCourse(this.day, WORLD_ID);
    this.course = this.daily.course;
    this.record = loadDay(this.day);
    this.totalAttempts = loadTotalAttempts();
    this.parPath = trace(this.course, this.daily.parLog);
    this.parSplits = replayCourse(this.course, this.daily.parLog).splitTicks;
    this.rebuildBestPath();

    // cameras: sky (main, no zoom) -> world (zoomed, follows) -> hud (screen space)
    this.skyCam = this.cameras.main;
    this.skyCam.setBackgroundColor(THEME.skyTop);
    this.worldCam = this.cameras.add(0, 0, this.scale.width, this.scale.height);
    this.hudCam = this.cameras.add(0, 0, this.scale.width, this.scale.height);

    this.sky = this.add.graphics();
    this.far = this.add.graphics();
    this.bakeWorld();
    this.dyn = this.add.graphics();
    this.hud = this.add.graphics();

    const res = Math.min(window.devicePixelRatio || 1, 2);
    const text = (size: number, color: string, weight = '700'): Phaser.GameObjects.Text =>
      this.add
        .text(0, 0, '', { fontFamily: FONT, fontSize: `${size}px`, color, fontStyle: weight })
        .setResolution(res)
        .setShadow(0, 2, '#04060f', 8, false, true);
    this.timerText = text(30, THEME.hud, '800');
    this.attemptText = text(13, THEME.hudMuted, '600');
    this.sectionText = text(15, THEME.hud).setOrigin(1, 0);
    this.msg = text(30, THEME.hud, '800').setOrigin(0.5);
    this.msg2 = text(16, THEME.hudMuted, '600').setOrigin(0.5).setAlign('center');
    this.splitText = text(22, THEME.good, '800').setOrigin(0.5);
    this.zoneLeft = text(13, THEME.hudMuted, '700').setOrigin(0, 1).setText('◀ HIGH');
    this.zoneRight = text(13, THEME.hudMuted, '700').setOrigin(1, 1).setText('FAR ▶');
    this.hintText = text(18, THEME.gold, '800').setOrigin(0.5);

    const skyObjs = [this.sky, this.far];
    const worldObjs = [...this.chunks, this.dyn];
    const hudObjs = [
      this.hud,
      this.timerText,
      this.attemptText,
      this.sectionText,
      this.msg,
      this.msg2,
      this.splitText,
      this.zoneLeft,
      this.zoneRight,
      this.hintText,
    ];
    this.skyCam.ignore([...worldObjs, ...hudObjs]);
    this.worldCam.ignore([...skyObjs, ...hudObjs]);
    this.hudCam.ignore([...skyObjs, ...worldObjs]);

    this.setupInput();
    this.scale.on('resize', this.onResize, this);
    this.onResize();
    this.resetRun();
    this.mode = 'ready';
    this.snapCamera();
  }

  // ---------------------------------------------------------------- input

  private setupInput(): void {
    this.input.addPointer(2);
    this.input.on('pointerdown', (ptr: Phaser.Input.Pointer) => {
      const w = this.scale.width;
      const c: Choice = ptr.x < w * EDGE_ZONE ? 'high' : ptr.x > w * (1 - EDGE_ZONE) ? 'far' : 'auto';
      this.pointers.set(ptr.id, c);
      this.press(c);
    });
    const up = (ptr: Phaser.Input.Pointer): void => {
      this.pointers.delete(ptr.id);
    };
    this.input.on('pointerup', up);
    this.input.on('pointerupoutside', up);

    const keyChoice: Record<string, Choice> = {
      Space: 'auto',
      ArrowUp: 'auto',
      KeyW: 'auto',
      ArrowLeft: 'high',
      KeyA: 'high',
      ArrowRight: 'far',
      KeyD: 'far',
    };
    const kb = this.input.keyboard;
    kb?.on('keydown', (e: KeyboardEvent) => {
      const c = keyChoice[e.code];
      if (!c) return;
      e.preventDefault();
      if (e.repeat || this.keys.has(e.code)) return;
      this.keys.set(e.code, c);
      this.press(c);
    });
    kb?.on('keyup', (e: KeyboardEvent) => {
      this.keys.delete(e.code);
    });
    kb?.addCapture('SPACE,UP,LEFT,RIGHT');
    this.game.events.on(Phaser.Core.Events.BLUR, () => {
      this.pointers.clear();
      this.keys.clear();
    });
  }

  private get holding(): boolean {
    return this.pointers.size > 0 || this.keys.size > 0;
  }

  private press(c: Choice): void {
    this.choice = c;
    if (this.mode === 'ready') {
      this.mode = 'run';
      return;
    }
    if ((this.mode === 'dead' || this.mode === 'won') && this.time.now - this.endedAt >= RESTART_LOCK_MS) {
      this.resetRun();
      this.mode = 'run';
    }
  }

  // ---------------------------------------------------------------- run lifecycle

  private resetRun(): void {
    this.p = newPlayer(this.course);
    this.prev = { x: this.p.x, y: this.p.y };
    this.acc = 0;
    this.recorder = new InputRecorder();
    this.trail = [];
    this.shownSplits.clear();
    this.splitUntil = 0;
  }

  private endRun(): void {
    const p = this.p;
    this.endedAt = this.time.now;
    this.record.attempts++;
    this.totalAttempts++;
    saveTotalAttempts(this.totalAttempts);
    if (p.finished) {
      this.mode = 'won';
      const isBest = this.record.bestTicks === null || p.tick < this.record.bestTicks;
      if (isBest) {
        this.record.bestTicks = p.tick;
        this.record.bestLog = [...this.recorder.log];
        this.record.bestSplits = [...p.splitTicks];
        this.rebuildBestPath();
      }
      this.record.bestMaxX = this.course.end;
    } else {
      this.mode = 'dead';
      this.record.deaths.push(Math.round(p.x));
      this.record.bestMaxX = Math.max(this.record.bestMaxX, p.maxX);
    }
    saveDay(this.day, this.record);
  }

  private rebuildBestPath(): void {
    this.bestPath = this.record.bestLog ? trace(this.course, this.record.bestLog) : [];
  }

  // ---------------------------------------------------------------- frame

  override update(_time: number, deltaMs: number): void {
    const dt = Math.min(deltaMs / 1000, 0.1);
    if (this.mode === 'run') {
      this.acc += dt;
      while (this.acc >= DT) {
        this.acc -= DT;
        this.prev = { x: this.p.x, y: this.p.y };
        const hold = this.holding;
        this.recorder.record(this.p.tick + 1, hold, this.choice);
        step(this.course, this.p, { hold, choice: this.choice });
        this.checkSplits();
        if (this.p.dead || this.p.finished) {
          this.endRun();
          this.acc = 0;
          break;
        }
      }
    }
    const alpha = this.mode === 'run' ? this.acc / DT : 1;
    const pos = { x: lerp(this.prev.x, this.p.x, alpha), y: lerp(this.prev.y, this.p.y, alpha) };
    if (this.mode === 'run') {
      this.trail.push(pos);
      if (this.trail.length > TRAIL_LEN) this.trail.shift();
    }
    this.updateCamera(pos, dt);
    this.drawSky();
    this.drawDynamic(pos, alpha);
    this.drawHud(pos);
  }

  private checkSplits(): void {
    const p = this.p;
    p.splitTicks.forEach((t, i) => {
      if (t < 0 || this.shownSplits.has(i)) return;
      this.shownSplits.add(i);
      const ref = this.record.bestSplits?.[i] ?? this.parSplits[i];
      if (ref === undefined || ref < 0) return;
      const d = t - ref;
      const label = this.record.bestSplits ? 'vs best' : 'vs par';
      this.splitText.setText(`${d <= 0 ? '−' : '+'}${fmt(Math.abs(d))}  ${label}`);
      this.splitText.setColor(d <= 0 ? THEME.good : THEME.bad);
      this.splitUntil = this.time.now + 1300;
    });
  }

  // ---------------------------------------------------------------- camera

  private targetZoom(speed: number): number {
    const w = this.scale.width;
    const h = this.scale.height;
    const base = Math.min(h / 700, w / 380); // >= 380 world px wide: one full grab range ahead of the player
    const fast = clamp((speed - 450) / (MAX_SPEED - 450), 0, 1);
    return base * lerp(1, 0.78, fast);
  }

  private cameraTarget(pos: Pt, zoom: number): Pt {
    const visW = this.scale.width / zoom;
    const visH = this.scale.height / zoom;
    const lead = clamp(this.p.vx * 0.22, -60, 170);
    const x = pos.x + visW * 0.2 + lead;
    const band = BAND_BOTTOM - BAND_TOP;
    const y =
      visH >= band ? (BAND_TOP + BAND_BOTTOM) / 2 : clamp(pos.y + 40, BAND_TOP + visH / 2, BAND_BOTTOM - visH / 2);
    return { x, y };
  }

  private snapCamera(): void {
    this.zoom = this.targetZoom(0);
    const t = this.cameraTarget({ x: this.p.x, y: this.p.y }, this.zoom);
    this.camX = t.x;
    this.camY = t.y;
    this.worldCam.setZoom(this.zoom).centerOn(this.camX, this.camY);
  }

  private updateCamera(pos: Pt, dt: number): void {
    const speed = Math.hypot(this.p.vx, this.p.vy);
    this.zoom = lerp(this.zoom, this.targetZoom(this.mode === 'run' ? speed : 0), 1 - Math.exp(-dt * 2.5));
    const t = this.cameraTarget(pos, this.zoom);
    if (this.mode === 'ready' || (this.mode === 'run' && this.p.tick < 2)) {
      this.camX = t.x;
      this.camY = t.y;
    } else {
      this.camX = lerp(this.camX, t.x, 1 - Math.exp(-dt * 7));
      this.camY = lerp(this.camY, t.y, 1 - Math.exp(-dt * 4));
    }
    this.worldCam.setZoom(this.zoom).centerOn(this.camX, this.camY);
  }

  private onResize(): void {
    const w = this.scale.width;
    const h = this.scale.height;
    this.worldCam.setSize(w, h);
    this.hudCam.setSize(w, h);
    const pad = Math.max(14, Math.min(24, w * 0.04));
    this.timerText.setPosition(pad, pad + 14);
    this.attemptText.setPosition(pad, pad + 52);
    this.sectionText.setPosition(w - pad, pad + 22);
    this.msg.setPosition(w / 2, h * 0.58);
    this.msg2.setPosition(w / 2, h * 0.58 + 46);
    this.splitText.setPosition(w / 2, h * 0.2);
    this.zoneLeft.setPosition(pad, h - pad);
    this.zoneRight.setPosition(w - pad, h - pad);
    this.msg2.setWordWrapWidth(w - pad * 4);
    const big = Math.min(w, h) < 420 ? 26 : 32;
    this.msg.setFontSize(big);
  }

  // ---------------------------------------------------------------- baked world

  /** Buildings, hazards, gates and street are static: bake them into chunk textures once. */
  private bakeWorld(): void {
    for (const c of this.chunks) c.destroy();
    this.chunks = [];
    const c = this.course;
    const R = mulberry32(c.seed ^ 0x51ed);
    const start = -CHUNK_W;
    const end = c.end + CHUNK_W;
    const n = Math.ceil((end - start) / CHUNK_W);

    // per-building window pattern is decided once so it doesn't change between chunks
    const lit = c.buildings.map(() => R());

    for (let i = 0; i < n; i++) {
      const x0 = start + i * CHUNK_W;
      const g = this.add.graphics();
      g.translateCanvas(-x0, -CHUNK_TOP); // generateTexture ignores the object transform

      // street
      g.fillStyle(THEME.street, 1).fillRect(x0 - 2, VIEW_H, CHUNK_W + 4, CHUNK_TOP + CHUNK_H - VIEW_H);

      c.buildings.forEach((b, bi) => {
        if (b.x > x0 + CHUNK_W || b.x + b.w < x0) return;
        g.fillStyle(THEME.building, 1).fillRect(b.x, b.y, b.w, b.h);
        g.fillStyle(THEME.buildingEdge, 1).fillRect(b.x, b.y, b.w, 3);
        g.fillStyle(THEME.buildingEdge, 0.35).fillRect(b.x, b.y, 2, b.h);
        // windows
        const WR = mulberry32((c.seed + bi * 7919) >>> 0);
        const density = 0.15 + lit[bi]! * 0.5;
        for (let wy = b.y + 14; wy < VIEW_H - 10; wy += 22) {
          for (let wx = b.x + 9; wx < b.x + b.w - 12; wx += 16) {
            const on = WR() < density;
            g.fillStyle(on ? THEME.window : THEME.windowOff, on ? 0.85 : 1).fillRect(wx, wy, 7, 10);
          }
        }
      });

      for (const s of c.spikes) {
        if (s.x > x0 + CHUNK_W || s.x + s.w < x0) continue;
        if (s.y < 0) {
          // hanging hazard: billboard on a cable, spikes along the bottom edge
          const bottom = s.y + s.h;
          g.fillStyle(THEME.hazardBody, 1).fillRect(s.x, s.y, s.w, s.h - 10);
          for (let y = s.y; y < bottom - 10; y += 18) g.fillStyle(THEME.hazardStripe, 0.35).fillRect(s.x, y, s.w, 6);
          g.fillStyle(THEME.spike, 1);
          const teeth = Math.max(2, Math.round(s.w / 9));
          const tw = s.w / teeth;
          for (let k = 0; k < teeth; k++) g.fillTriangle(s.x + k * tw, bottom - 10, s.x + (k + 1) * tw, bottom - 10, s.x + (k + 0.5) * tw, bottom);
        } else {
          // spiked roof
          g.fillStyle(THEME.spike, 1);
          const teeth = Math.max(2, Math.round(s.w / 10));
          const tw = s.w / teeth;
          for (let k = 0; k < teeth; k++) g.fillTriangle(s.x + k * tw, s.y + s.h, s.x + (k + 1) * tw, s.y + s.h, s.x + (k + 0.5) * tw, s.y);
        }
      }

      // split gates and finish
      for (const sx of c.splits) {
        if (sx < x0 || sx > x0 + CHUNK_W) continue;
        for (let y = -120; y < VIEW_H; y += 24) g.fillStyle(0xffffff, 0.14).fillRect(sx - 1, y, 2, 12);
      }
      if (c.end >= x0 && c.end <= x0 + CHUNK_W + 20) {
        for (let y = -140, k = 0; y < VIEW_H; y += 12, k++) {
          g.fillStyle(k % 2 ? 0xffffff : 0x0b0e1c, 1).fillRect(c.end, y, 8, 12);
          g.fillStyle(k % 2 ? 0x0b0e1c : 0xffffff, 1).fillRect(c.end + 8, y, 8, 12);
        }
      }

      const key = `chunk-${c.seed}-${i}`;
      if (this.textures.exists(key)) this.textures.remove(key);
      g.generateTexture(key, CHUNK_W, CHUNK_H);
      g.destroy();
      this.chunks.push(this.add.image(x0, CHUNK_TOP, key).setOrigin(0, 0));
    }
  }

  // ---------------------------------------------------------------- per-frame drawing

  private drawSky(): void {
    const w = this.scale.width;
    const h = this.scale.height;
    const g = this.sky;
    g.clear();
    g.fillGradientStyle(THEME.skyTop, THEME.skyTop, THEME.skyBottom, THEME.skyBottom, 1);
    g.fillRect(0, 0, w, h);

    // far skyline: deterministic, parallax at 0.3x of the world camera
    const f = this.far;
    f.clear();
    const view = this.worldCam.worldView;
    const offset = view.x * 0.3;
    const base = h * 0.86;
    const R = mulberry32(this.course.seed ^ 0xfa4);
    let x = -200;
    const span = this.course.end * 0.3 + w + 400;
    while (x < span) {
      const bw = 40 + R() * 70;
      const bh = 40 + R() * h * 0.26;
      const sx = x - offset;
      if (sx + bw > 0 && sx < w) {
        f.fillStyle(THEME.farBuilding, 0.9).fillRect(sx, base - bh, bw, bh + h);
        f.fillStyle(THEME.farWindow, 1);
        for (let wy = base - bh + 10; wy < base; wy += 18) if (R() < 0.5) f.fillRect(sx + 6 + R() * (bw - 16), wy, 5, 7);
      } else {
        // keep RNG sequence stable regardless of visibility
        for (let wy = base - bh + 10; wy < base; wy += 18) if (R() < 0.5) R();
      }
      x += bw + 4 + R() * 20;
    }
  }

  private drawFigure(g: Phaser.GameObjects.Graphics, pos: Pt, vx: number, color: number, alpha: number): void {
    const r = PLAYER_RADIUS + 1;
    g.fillStyle(color, alpha).fillCircle(pos.x, pos.y, r);
    g.fillStyle(THEME.visor, alpha).fillEllipse(pos.x + (vx >= 0 ? 3 : -3), pos.y - 2, 10, 6);
    g.fillStyle(THEME.playerTrim, alpha).fillCircle(pos.x + (vx >= 0 ? 5 : -5), pos.y - 2, 1.6);
  }

  private ghostAt(path: Pt[], tick: number, alpha: number): Pt | null {
    if (path.length === 0) return null;
    const i = Math.min(path.length - 1, Math.max(0, tick));
    const a = path[i]!;
    const b = path[Math.min(path.length - 1, i + 1)]!;
    return { x: lerp(a.x, b.x, alpha), y: lerp(a.y, b.y, alpha) };
  }

  private drawDynamic(pos: Pt, alpha: number): void {
    const g = this.dyn;
    const c = this.course;
    const p = this.p;
    const tick = p.tick;
    const view = this.worldCam.worldView;
    g.clear();

    // ghosts (par in gold, your best in blue)
    const ghostTick = this.mode === 'run' ? tick : this.mode === 'ready' ? 0 : tick;
    const par = this.ghostAt(this.parPath, ghostTick, alpha);
    if (par) this.drawFigure(g, par, 1, THEME.ghostPar, 0.35);
    const best = this.ghostAt(this.bestPath, ghostTick, alpha);
    if (best) this.drawFigure(g, best, 1, THEME.ghostBest, 0.45);

    // hooks
    const pulse = 0.5 + 0.5 * Math.sin(this.time.now / 180);
    c.hooks.forEach((h) => {
      const hx = hookX(h, tick);
      if (hx < view.x - 60 || hx > view.right + 60) return;
      if (h.amp) g.lineStyle(2, THEME.hook, 0.18).lineBetween(h.bx - h.amp, h.y, h.bx + h.amp, h.y);
      g.fillStyle(THEME.hook, 1).fillCircle(hx, h.y, 6);
      g.lineStyle(2, THEME.hookRing, 0.6).strokeCircle(hx, h.y, 9);
    });

    // reachable options: ◀ high · ● auto · ▶ far
    if (this.mode !== 'dead' && this.mode !== 'won' && p.hook === -1) {
      const o = hookOptions(c, p, tick);
      const drawn = new Set<number>();
      const mark = (idx: number, kind: Choice): void => {
        const h = c.hooks[idx];
        if (!h) return;
        const hx = hookX(h, tick);
        if (kind === 'auto') {
          g.lineStyle(3, THEME.markerAuto, 0.55 + pulse * 0.45).strokeCircle(hx, h.y, 15 + pulse * 3);
        } else if (!drawn.has(idx)) {
          const col = kind === 'high' ? THEME.markerHigh : THEME.markerFar;
          g.lineStyle(2.5, col, 0.95).strokeCircle(hx, h.y, 14);
          const dir = kind === 'high' ? -1 : 1;
          const ty = h.y - 24;
          g.fillStyle(col, 1).fillTriangle(hx + dir * 7, ty, hx - dir * 4, ty - 6, hx - dir * 4, ty + 6);
        }
        drawn.add(idx);
      };
      mark(o.auto, 'auto');
      if (o.high !== o.auto) mark(o.high, 'high');
      if (o.far !== o.auto && o.far !== o.high) mark(o.far, 'far');
      const showZones = this.mode === 'run' && (o.high !== o.auto || o.far !== o.auto);
      this.zoneLeft.setAlpha(showZones && o.high !== o.auto ? 0.9 : 0.25);
      this.zoneRight.setAlpha(showZones && o.far !== o.auto ? 0.9 : 0.25);
    }

    // trail
    for (let i = 1; i < this.trail.length; i++) {
      const a = this.trail[i - 1]!;
      const b = this.trail[i]!;
      g.lineStyle(2 + (i / this.trail.length) * 5, THEME.rope, (i / this.trail.length) * 0.35).lineBetween(a.x, a.y, b.x, b.y);
    }

    // rope
    const hook = c.hooks[p.hook];
    if (hook && this.mode === 'run') {
      g.lineStyle(2.5, THEME.rope, 1).lineBetween(pos.x, pos.y, hookX(hook, tick), hook.y);
    }

    // player
    if (this.mode === 'dead') {
      const t = Math.min(1, (this.time.now - this.endedAt) / 300);
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 2;
        g.fillStyle(k % 2 ? THEME.player : THEME.playerTrim, 1 - t).fillCircle(
          pos.x + Math.cos(a) * 34 * t,
          pos.y + Math.sin(a) * 34 * t,
          4 * (1 - t) + 1,
        );
      }
    } else {
      this.drawFigure(g, pos, p.vx, THEME.player, 1);
    }
  }

  private drawHud(pos: Pt): void {
    const w = this.scale.width;
    const h = this.scale.height;
    const g = this.hud;
    const c = this.course;
    const p = this.p;
    g.clear();

    // scrim so the HUD stays readable over hazards
    g.fillGradientStyle(THEME.skyTop, THEME.skyTop, THEME.skyTop, THEME.skyTop, 0.85, 0.85, 0, 0);
    g.fillRect(0, 0, w, 110);

    // timer / attempts / section
    this.timerText.setText(fmt(this.mode === 'ready' ? 0 : p.tick));
    this.attemptText.setText(
      `attempt ${this.record.attempts + (this.mode === 'run' || this.mode === 'ready' ? 1 : 0)}` +
        (this.record.bestTicks !== null ? `  ·  best ${fmt(this.record.bestTicks)}` : '') +
        `  ·  par ${fmt(this.daily.parTicks)}`,
    );
    this.sectionText.setText(sectionAt(c, Math.max(0, pos.x)));

    // progress bar
    const pad = Math.max(14, Math.min(24, w * 0.04));
    const bx = pad;
    const bw = w - pad * 2;
    const by = pad;
    const X = (x: number): number => bx + clamp(x / c.end, 0, 1) * bw;
    g.fillStyle(0xffffff, 0.12).fillRoundedRect(bx, by, bw, 6, 3);
    for (const s of c.sections.slice(1)) g.fillStyle(0xffffff, 0.25).fillRect(bx + s.from * bw, by - 2, 1, 10);
    for (const d of this.daily.noisy.deaths) g.fillStyle(0xff5a5f, 0.12).fillRect(X(d) - 1, by - 3, 2, 12);
    for (const d of this.record.deaths.slice(-60)) g.fillStyle(0xff3355, 0.9).fillRect(X(d) - 1, by - 4, 2, 14);
    if (this.record.bestMaxX > 0) g.fillStyle(THEME.ghostBest, 1).fillTriangle(X(this.record.bestMaxX), by + 9, X(this.record.bestMaxX) - 5, by + 16, X(this.record.bestMaxX) + 5, by + 16);
    const parPt = this.ghostAt(this.parPath, this.mode === 'ready' ? 0 : p.tick, 0);
    if (parPt) g.fillStyle(THEME.ghostPar, 1).fillCircle(X(parPt.x), by + 3, 4);
    g.fillStyle(0xffffff, 1).fillRoundedRect(bx, by, Math.max(6, X(pos.x) - bx), 6, 3);
    g.fillStyle(0xffffff, 1).fillCircle(X(pos.x), by + 3, 5);

    // off-screen arrows for the next 2 hooks ahead
    if (this.mode === 'run' || this.mode === 'ready') {
      const view = this.worldCam.worldView;
      const ahead = c.hooks
        .map((hk, i) => ({ i, x: hookX(hk, p.tick), y: hk.y }))
        .filter((hk) => hk.x > p.x + 10 && hk.i !== p.hook)
        .slice(0, 2);
      for (const hk of ahead) {
        const inside = hk.x >= view.x && hk.x <= view.right && hk.y >= view.y && hk.y <= view.bottom;
        if (inside) continue;
        const sx = clamp((hk.x - view.x) * this.zoom, 22, w - 22);
        const sy = clamp((hk.y - view.y) * this.zoom, 70, h - 40);
        const ang = Math.atan2(hk.y - (view.centerY), hk.x - view.centerX);
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        g.fillStyle(THEME.hook, 0.9).fillTriangle(sx + ca * 10, sy + sa * 10, sx - sa * 7 - ca * 6, sy + ca * 7 - sa * 6, sx + sa * 7 - ca * 6, sy - ca * 7 - sa * 6);
      }
    }

    // split delta flash
    this.splitText.setVisible(this.time.now < this.splitUntil);

    // messages
    this.hintText.setVisible(false);
    if (this.mode === 'ready') {
      this.msg.setText('Hold to grab').setVisible(true);
      this.msg2
        .setText(`Let go to fly.\n${w > 700 ? 'Space · ← high hook · → far hook' : 'left edge: high hook · right edge: far hook'}`)
        .setVisible(true);
    } else if (this.mode === 'dead') {
      const pct = Math.round((p.maxX / c.end) * 100);
      const bestPct = Math.round((this.record.bestMaxX / c.end) * 100);
      this.msg.setText(`${pct}% · ${sectionAt(c, p.x)}`).setVisible(true);
      this.msg2.setText(`best ${Math.min(100, bestPct)}%  ·  tap to go again`).setVisible(true);
    } else if (this.mode === 'won') {
      const d = p.tick - this.daily.parTicks;
      this.msg.setText(`${fmt(p.tick)}s`).setVisible(true);
      this.msg2
        .setText(
          `${p.tick === this.record.bestTicks ? 'new best!  ·  ' : ''}${d <= 0 ? '−' : '+'}${fmt(Math.abs(d))} vs par\ntap to go again`,
        )
        .setVisible(true);
    } else {
      this.msg.setVisible(false);
      this.msg2.setVisible(false);
      if (this.totalAttempts < HINT_ATTEMPTS) this.drawHints(pos);
    }
  }

  /** First attempts only: "Hold!" near the target, "Let go!" on the upswing. */
  private drawHints(pos: Pt): void {
    const p = this.p;
    const c = this.course;
    const view = this.worldCam.worldView;
    const toScreen = (x: number, y: number): Pt => ({ x: (x - view.x) * this.zoom, y: (y - view.y) * this.zoom });
    if (p.hook === -1) {
      const h = c.hooks[hookOptions(c, p).auto];
      if (h && !this.holding) {
        const s = toScreen(hookX(h, p.tick), h.y - 30);
        this.hintText.setText('Hold!').setColor(THEME.gold).setPosition(s.x, s.y).setVisible(true);
      }
    } else if (this.holding) {
      const h = c.hooks[p.hook]!;
      const a = Math.atan2(p.x - hookX(h, p.tick), p.y - h.y);
      if (a > 0.55 && p.vy < 0) {
        const s = toScreen(pos.x, pos.y - 26);
        this.hintText.setText('Let go!').setColor(THEME.good).setPosition(s.x, s.y).setVisible(true);
      }
    }
  }
}
