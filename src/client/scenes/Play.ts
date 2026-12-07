import * as Phaser from 'phaser';
import {
  DT,
  MODE_HOW,
  demoCrashLog,
  Endless,
  TUTORIAL_LEVEL,
  TUTORIAL_TIPS,
  coachPrompt,
  InputRecorder,
  ZONE_W,
  endlessSeed,
  metres,
  traceEndless,
  zoneName,
  zoneOf,
  MAX_SPEED,
  PLAYER_RADIUS,
  moverDistance,
  VIEW_H,
  dailyCourse,
  modeLevel,
  starsFor,
  MODE_INFO,
  LEVELS_PER_MODE,
  DAILY_STARS,
  featureFor,
  SECTION_INFO,
  levelCourse,
  hashString,
  hookOptions,
  hookX,
  floodLevel,
  mulberry32,
  newPlayer,
  powerCharges,
  replayCourse,
  STAR_BONUS_TICKS,
  sectionAt,
  sectionIndexAt,
  step,
  trace,
} from '../../shared/sim';
import type { Choice, Course, DailyCourse, InputLog, ModeId, ModeLevel, Pickup, PlayerState, Power, Prompt } from '../../shared/sim';
import { STARTER_ART } from '../../shared/swinger';
import type { Look } from '../../shared/swinger';
import { read, write, demoSeen, markDemoSeen, emptyDay, hasSeenHowTo, knowHowToSeen, markHowToSeen, loadDay, loadProgress, recordAchievement, loadHiddenArtists, loadHideArt, loadLook, loadTotalAttempts, recordRun, saveDay, saveServerProgress, saveTotalAttempts } from '../game/storage';
import { getTarget, recordClear, setTarget, takeBootLevel } from '../game/levelStore';
import type { PlayTarget } from '../game/levelStore';
import { fetchEndless, fetchToday, postEndlessRun, postLevelRun, postModeRun, postRun, shareResult } from '../game/api';
import { askShareNote } from '../game/shareDialog';
import { flushPending, keepPending } from '../game/pending';
import { levelStars, loadStars, recordDailyStars, recordLevelStars } from '../game/stars';
import { applyCoins, equippedPower, loadWallet } from '../game/wallet';
import { openSettings } from '../game/settingsMenu';
import { journeyAppReady, journeyEnd, journeyProgress, journeyStart } from '../game/journey';
import { POWER_INFO } from '../../shared/wallet';
import { loadRewards, rewardReady } from '../game/rewards';
import type { CoinsInfo, Ghost, WatchResponse } from '../../shared/api';
import type { EndlessResponse, TodayResponse } from '../../shared/api';
import type { DayRecord } from '../game/storage';
import { drawRope, drawSwinger, drawTrail, fillPoly } from '../game/swingerDraw';
import { FONT, THEME } from '../game/theme';
import { buzz, isMuted, setMuted, setWind, sfx, unlock } from '../game/sfx';
import { MEDAL_EMOJI, medalFor, medalTarget } from '../../shared/medals';
import { SKIES, isSkyUnlocked, loadSkyId, skyById } from '../game/skies';
import type { CityColors, Sky } from '../game/skies';
import { RES, lowerRes, uiCamera, vh, vw } from '../game/view';
import { GATE_COLORS, TWIST_INFO, drawCat, drawColorShape, drawDrop, drawFlood, drawGate, drawMover, drawPaint, drawPickup, drawStarShape, drawWind } from '../game/extrasDraw';

type Mode = 'ready' | 'run' | 'dead' | 'won';
type OtherGhost = { username: string; rank: number; look: Look | null; path: Pt[]; rival?: boolean; challenge?: boolean; score?: number };
type Effect = { kind: 'burst' | 'firework'; x: number; y: number; start: number; color: number };
type Pt = { x: number; y: number };

const WORLD_ID = 'neon-night';
const RESTART_LOCK_MS = 350; // the Retry button ignores taps right after a run ends (no accidental restarts)
const HINT_ATTEMPTS = 3;
const CHUNK_W = 1024;
const CHUNK_TOP = -420; // world y covered by baked chunks
const CHUNK_H = 1400;
const BAND_TOP = -140; // vertical camera band
const BAND_BOTTOM = VIEW_H + 50;
const TRAIL_LEN = 22;
const EDGE_ZONE = 0.28; // left/right fraction of the screen for high/far
const DEPTH_X = 14; // fake-3D extrusion of buildings (px right / up)
const DEPTH_Y = -9;
const LAYER_W = 2048; // parallax texture width (tiles)
const POWER_HOW: Record<Power['id'], string> = { jump: 'tap on a roof', dash: 'let go + tap fast', shield: 'automatic', rope: 'automatic' };
const FIGURE_SCALE = 1.25;
const DOCK_H = 62; // bottom menu dock
const TAB_H = 44; // Daily / Endless / Levels switch above the dock
const REDUCED_MOTION = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Practice run: how many times each move is taught in slow motion before the coach lets go. */
const LEARN = { hold: 3, release: 3, hop: 1 } as const; // swinger art is drawn a bit larger than the hitbox so it reads on phones

const PAR_LOOK: Look = {
  body: 'round',
  primary: 2,
  secondary: 2,
  pattern: 'plain',
  face: 'visor',
  skin: 0,
  headwear: 'none',
  hair: 2,
  rope: 'cord',
  ropeColor: 2,
  trail: 'ribbon',
  art: STARTER_ART,
  useArt: false,
};

/** Today's UTC date; on localhost, `?day=YYYY-MM-DD` previews another day (dev only). */
const todayUTC = (): string => {
  const real = new Date().toISOString().slice(0, 10);
  if (location.hostname !== 'localhost') return real;
  const q = new URLSearchParams(location.search).get('day');
  return q && /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : real;
};
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
const fmt = (ticks: number): string => (ticks / 120).toFixed(2);
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const mixColor = (a: number, b: number, t: number): number => {
  const ch = (c: number, s: number) => (c >> s) & 0xff;
  const m = (s: number) => Math.round(lerp(ch(a, s), ch(b, s), t)) << s;
  return m(16) | m(8) | m(0);
};

/** Sky colour through a run (progress 0 → 1), from the player's chosen sky's three keyframes. */
const skyAt = (f: number, SKY: Sky['keys']): { top: number; bottom: number; haze: number } => {
  const a = f < SKY[1].at ? SKY[0] : SKY[1];
  const b = f < SKY[1].at ? SKY[1] : SKY[2];
  const t = smooth(0, 1, (f - a.at) / (b.at - a.at));
  return { top: mixColor(a.top, b.top, t), bottom: mixColor(a.bottom, b.bottom, t), haze: mixColor(a.haze, b.haze, t) };
};

// The endless city keeps growing as people play; one per day, kept for the session.
let endlessCache: { day: string; e: Endless } | null = null;
const getEndless = (day: string): Endless => {
  if (endlessCache?.day !== day) endlessCache = { day, e: new Endless(endlessSeed(day), WORLD_ID) };
  return endlessCache.e;
};
const ENDLESS_NIGHT_ZONES = 7; // fully night by this zone
const KEEP_CHUNKS = 3; // endless: chunks near the start stay baked (instant restarts)
const IDLE_ZONES = 12; // endless: between runs, build the city this many zones out (about 2.4 km)

/**
 * Turns a Graphics into a texture. With WebGL it draws straight into a GPU texture
 * (generateTexture draws on a CPU canvas and uploads it, which stalls a frame for 40+ ms
 * on a 1024×1400 chunk). Falls back to generateTexture on the canvas renderer.
 */
const bake = (scene: Phaser.Scene, g: Phaser.GameObjects.Graphics, key: string, w: number, h: number): void => {
  if (scene.game.renderer.type === Phaser.WEBGL) {
    const dt = scene.textures.addDynamicTexture(key, w, h);
    if (dt) {
      dt.draw(g, 0, 0);
      dt.render();
      return;
    }
  }
  g.generateTexture(key, w, h);
};

// The daily course is the same for the whole session: build it once.
let dailyCache: { day: string; daily: DailyCourse } | null = null;
const getDaily = (day: string): DailyCourse => {
  if (dailyCache?.day !== day) dailyCache = { day, daily: dailyCourse(day, WORLD_ID) };
  return dailyCache.daily;
};

export class Play extends Phaser.Scene {
  private day = todayUTC();
  private daily!: DailyCourse;
  private course!: Course;
  private record!: DayRecord;
  private look!: Look;
  private totalAttempts = 0;

  private p!: PlayerState;
  private prev: Pt = { x: 0, y: 0 };
  private acc = 0;
  private mode: Mode = 'ready';
  private endedAt = 0;
  private recorder = new InputRecorder();
  private trail: Pt[] = [];
  private tilt = 0;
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
  private layers: { sprite: Phaser.GameObjects.TileSprite; factor: number; h: number; anchor: number }[] = [];
  private dyn!: Phaser.GameObjects.Graphics;
  private fore!: Phaser.GameObjects.Graphics;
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
  private live = false; // false until create() finished (first visit jumps to HowTo)
  private serverText!: Phaser.GameObjects.Text;
  private tagTexts: Phaser.GameObjects.Text[] = [];
  private server: TodayResponse | null = null;
  private endlessServer: EndlessResponse | null = null;
  private modeLv: ModeLevel | null = null;
  /** stars from your last finished mode run (shown on the finish screen) */
  private runStars = 0;
  /** stars result after a mode clear: big stars, the goals, Redo / Next */
  private resTitle!: Phaser.GameObjects.Text;
  private resGoals!: Phaser.GameObjects.Text;
  private redoBtn!: Phaser.GameObjects.Text;
  private nextBtn!: Phaser.GameObjects.Text;
  private starsShown = 0;
  private prevBestStars = 0;
  private others: OtherGhost[] = [];
  private runId = 0;
  private lastRun: { id: number; res: { rank: number | null; players: number; ranked?: boolean; openRank?: number | null } | null; pending: boolean } | null = null;
  private target: PlayTarget = { kind: 'daily' };
  private recordKey: string | null = null;
  private hideArt = false;
  private hiddenArtists: string[] = [];
  private splitUntil = 0;
  private starText!: Phaser.GameObjects.Text;
  private twistText!: Phaser.GameObjects.Text;
  private twistBlurb!: Phaser.GameObjects.Text;
  private bannerSmall!: Phaser.GameObjects.Text;
  private bannerBig!: Phaser.GameObjects.Text;
  private popText!: Phaser.GameObjects.Text;
  private mapCaption!: Phaser.GameObjects.Text;
  private mapNums: Phaser.GameObjects.Text[] = [];
  private mapStars: Phaser.GameObjects.Text[] = [];
  private dark: Phaser.GameObjects.Image | null = null;
  private effects: Effect[] = [];
  private fired = new Set<number>();
  private seenPicked = 0;
  private level = 0;
  private bannerAt = -9999;
  private popAt = -9999;
  /** grabs in a row without touching a roof (cosmetic: the music and rope follow it) */
  private flow = 0;
  private flowAt = -9999;
  private flowText!: Phaser.GameObjects.Text;
  private nearAt = -9999;
  private dayCheckAt = 0;
  private trainAt = -9999;
  private searchAt = -9999;
  private endless: Endless | null = null;
  private chunkMap = new Map<number, Phaser.GameObjects.Image>();
  /** endless: the chunk to bake at the start of the next game step (see bakeQueued) */
  private queuedChunk = -1;
  private chunkWorld = '';
  private decor: (bi: number) => { lit: number; kind: number; at: number } = () => ({ lit: 0, kind: 0, at: 0 });
  private passedBest = false;
  private bestTag!: Phaser.GameObjects.Text;
  private gearBtn!: Phaser.GameObjects.Text;
  private helpBtn!: Phaser.GameObjects.Text;
  private menuOpen = false;
  /** 👻 button: show or hide the ghosts (saved): par, your best and other players'; only a challenger you picked stays */
  /** after a run: the only way back in (taps elsewhere do nothing), see press() */
  private retryBtn!: Phaser.GameObjects.Text;
  private homeBtn!: Phaser.GameObjects.Text;
  /** a press since the last sim tick: a quick tap during a slow frame still counts as one tick of hold */
  private tapLatch = false;
  private ghostsOff = read('hookline:ghostsOff') === true;
  /** frame-rate watch during runs: sustained slow frames lower the render scale after the run */
  private fpsAcc = 0;
  private fpsN = 0;
  private slowWindows = 0;
  private wantLowerRes = false;
  private shareBtn!: Phaser.GameObjects.Text;
  private theme: Sky = SKIES[0]!;
  private city: CityColors = SKIES[0]!.city;
  private shareState: 'idle' | 'sending' | 'done' | string = 'idle';
  private dock: { icon: Phaser.GameObjects.Text; label: Phaser.GameObjects.Text; zone: Phaser.GameObjects.Zone; accent: number | null; badge: (() => boolean) | null }[] = [];
  /** the power carried into this run (Endless and levels only) */
  private runPower: Power | null = null;
  private powerText!: Phaser.GameObjects.Text;
  private modeTabs: { label: Phaser.GameObjects.Text; zone: Phaser.GameObjects.Zone; on: boolean }[] = [];
  private tipText!: Phaser.GameObjects.Text;
  /** practice run: slow-motion coach */
  private prompt: Prompt = null;
  private timeScale = 1;
  private learned = { hold: 0, release: 0, hop: 0 };
  private promptCued: Prompt = null;
  /** watching someone's run from a board: inputs come from their log, nothing is saved */
  private watch: (WatchResponse & { rank?: number }) | null = null;
  private watchIdx = 0;
  private watchIn: { hold: boolean; choice: Choice } = { hold: false, choice: 'auto' };
  private watchText!: Phaser.GameObjects.Text;
  /** release feedback (PERFECT / GOOD / EARLY / LATE) */
  private releaseText!: Phaser.GameObjects.Text;
  private releaseAt = -9999;
  private perfects = 0;
  private perfectRun = 0;
  /** mode demo: a clean run, then a crash, with captions (watch playback underneath) */
  private demo: { log: InputLog; title: string; caption: string; crash: boolean }[] = [];
  private demoIdx = -1;
  private demoNextAt = 0;
  /** ghost challenges shared today; chalIdx = the one you're racing (-1 = none) */
  private challenges: Ghost[] = [];
  private chalIdx = -1;
  private chalBtn!: Phaser.GameObjects.Text;
  /** the end-of-run message didn't fit above the level map last frame: hide the map */

  constructor() {
    super('Play');
  }

  create(data?: { target?: PlayTarget; watch?: WatchResponse & { rank?: number } }): void {
    this.live = false;
    this.watch = data?.watch ?? null;
    if (data?.target) setTarget(data.target);
    this.target = getTarget();
    if (!hasSeenHowTo() && this.target.kind !== 'tutorial') {
      // first visit: learn by doing (a short practice run) instead of reading cards
      setTarget({ kind: 'tutorial' });
      this.target = getTarget();
    }
    const boot = takeBootLevel();
    if (boot) {
      this.scene.start('Levels', { openId: boot });
      return;
    }
    const tg = this.target;
    const noisy = { finishRate: 0, deaths: [] };
    if (tg.kind === 'level') {
      const course = levelCourse(tg.info.level, tg.info.name);
      this.daily = { course, parLog: tg.info.clearLog, parTicks: tg.info.clearTicks, noisy, attempt: 0 };
      this.recordKey = `level-${tg.info.id}`;
    } else if (tg.kind === 'test') {
      this.daily = { course: levelCourse(tg.level, 'Test run'), parLog: [], parTicks: 0, noisy, attempt: 0 };
      this.recordKey = null;
    } else if (tg.kind === 'tutorial') {
      this.daily = { course: levelCourse(TUTORIAL_LEVEL, 'Practice'), parLog: [], parTicks: 0, noisy, attempt: 0 };
      this.recordKey = null;
      this.learned = { hold: 0, release: 0, hop: 0 };
    } else if (tg.kind === 'endless') {
      const e = getEndless(this.day);
      while (e.ready < 3 && !e.broken) e.next();
      this.daily = { course: e.course, parLog: [], parTicks: 0, noisy, attempt: 0 };
      this.recordKey = `endless-${this.day}`;
    } else if (tg.kind === 'mode') {
      this.modeLv = modeLevel(tg.mode, tg.index, WORLD_ID);
      this.daily = this.modeLv;
      this.recordKey = `mode-${tg.mode}-${tg.index}`;
    } else {
      this.daily = getDaily(this.day);
      this.recordKey = this.day;
    }
    this.endless = tg.kind === 'endless' ? getEndless(this.day) : null;
    this.course = this.daily.course;
    this.record = this.recordKey ? loadDay(this.recordKey) : emptyDay();
    this.look = loadLook();
    this.totalAttempts = loadTotalAttempts();
    const hasPar = this.daily.parLog.length > 0;
    this.parPath = hasPar ? trace(this.course, this.daily.parLog) : [];
    this.parSplits = hasPar ? replayCourse(this.course, this.daily.parLog).splitTicks : [];
    this.rebuildBestPath();
    this.pointers.clear();
    this.keys.clear();
    this.server = null;
    this.endlessServer = null;
    this.others = [];
    this.challenges = [];
    this.chalIdx = -1;
    this.lastRun = null;
    this.chunks = [];
    this.chunkMap = new Map();
    this.layers = [];
    this.dark = null;

    // cameras: sky (main, no zoom) -> world (zoomed, follows) -> hud (screen space)
    this.skyCam = uiCamera(this.cameras.main);
    this.skyCam.setBackgroundColor(THEME.skyTop);
    this.worldCam = this.cameras.add(0, 0, this.scale.width, this.scale.height);
    this.hudCam = uiCamera(this.cameras.add(0, 0, this.scale.width, this.scale.height));

    this.theme = skyById(loadSkyId());
    this.city = this.theme.city;
    this.sky = this.add.graphics();
    this.bakeLayers();
    this.bakeWorld();
    this.dyn = this.add.graphics();
    this.fore = this.add.graphics();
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
    this.msg2 = text(16, THEME.hudMuted, '600').setOrigin(0.5, 0).setAlign('center');
    this.splitText = text(22, THEME.good, '800').setOrigin(0.5);
    this.zoneLeft = text(13, THEME.hudMuted, '700').setOrigin(0, 1).setText('◀ HIGH');
    this.zoneRight = text(13, THEME.hudMuted, '700').setOrigin(1, 1).setText('FAR ▶');
    this.hintText = text(18, THEME.gold, '800').setOrigin(0.5);
    this.starText = text(18, THEME.gold, '800');
    this.powerText = text(13, THEME.hud, '800').setPadding(10, 8, 10, 8).setInteractive({ useHandCursor: true });
    this.powerText.on('pointerup', () => {
      if (this.mode === 'run') return;
      sfx.click();
      this.scene.start('Powers');
    });
    this.twistText = text(13, '#0b0e1c', '800').setOrigin(0.5, 0).setPadding(12, 6, 12, 6);
    this.twistBlurb = text(13, THEME.hudMuted, '600').setOrigin(0.5, 0).setAlign('center');
    this.bannerSmall = text(15, THEME.gold, '800').setOrigin(0.5);
    this.bannerBig = text(34, THEME.hud, '800').setOrigin(0.5);
    this.popText = text(18, THEME.gold, '800').setOrigin(0.5);
    this.mapCaption = text(14, THEME.hud, '700').setOrigin(0.5, 0);
    this.mapNums = this.course.sections.map(() => text(14, THEME.hud, '800').setOrigin(0.5));
    this.mapStars = this.course.sections.map(() => text(11, THEME.gold, '700').setOrigin(0.5, 0));
    this.dark = this.makeDarkness();
    this.bestTag = text(11, THEME.gold, '800').setOrigin(0.5, 1);
    this.flowText = text(20, '#7cf7d4', '800').setOrigin(0.5, 0);
    this.releaseText = text(17, '#7cf7d4', '800').setOrigin(0.5, 0);
    this.resTitle = text(22, THEME.hud, '800').setOrigin(0.5).setVisible(false);
    this.resGoals = text(15, THEME.hud, '700').setOrigin(0.5, 0).setAlign('left').setLineSpacing(8).setVisible(false);
    const bigBtn = (label: string, bg: string, fg: string): Phaser.GameObjects.Text =>
      text(19, fg, '800').setOrigin(0.5).setText(label).setPadding(26, 16, 26, 16).setBackgroundColor(bg).setShadow(0, 0, '#000', 0).setInteractive({ useHandCursor: true }).setVisible(false);
    this.redoBtn = bigBtn('↻  Redo', '#2a2f6a', THEME.hud);
    this.nextBtn = bigBtn('Next  ▶', '#ffd84a', '#0b0e1c');
    this.retryBtn = bigBtn('↻  Retry', '#2fe0b0', '#0b0e1c').setFontSize(22).setPadding(44, 18, 44, 18);
    this.retryBtn.on('pointerup', () => {
      if (!this.retryBtn.visible || this.time.now - this.endedAt < RESTART_LOCK_MS) return;
      sfx.click();
      this.retry();
    });
    this.homeBtn = bigBtn('⌂  Home', '#2a2f6a', THEME.hud).setFontSize(22).setPadding(30, 18, 30, 18);
    this.homeBtn.on('pointerup', () => {
      if (!this.homeBtn.visible || this.time.now - this.endedAt < RESTART_LOCK_MS) return;
      sfx.click();
      this.resetRun();
      this.mode = 'ready'; // the start screen: modes, swinger, rewards, ranks
      this.snapCamera();
    });
    this.redoBtn.on('pointerup', () => {
      if (!this.redoBtn.visible) return;
      sfx.click();
      this.resetRun();
      this.mode = 'ready';
    });
    this.nextBtn.on('pointerup', () => {
      const tg = this.target;
      if (!this.nextBtn.visible || tg.kind !== 'mode') return;
      this.nextModeLevel(tg.mode, tg.index);
    });
    this.chalBtn = text(13, THEME.hud, '800').setPadding(12, 12, 12, 12).setBackgroundColor('#b98cff33').setInteractive({ useHandCursor: true }).setVisible(false);
    this.chalBtn.on('pointerup', () => {
      if (this.mode === 'run') return;
      sfx.click();
      this.pickChallenge(this.chalIdx + 1 >= this.challenges.length ? -1 : this.chalIdx + 1);
    });
    this.watchText = text(14, '#0b0e1c', '800').setOrigin(0.5, 1).setAlign('center').setPadding(16, 10, 16, 10).setBackgroundColor('#ffd84a').setShadow(0, 0, '#000', 0);
    this.shareBtn = text(16, '#0b0e1c', '800')
      .setOrigin(0.5, 0)
      .setPadding(22, 13, 22, 13)
      .setBackgroundColor('#ffd84a')
      .setShadow(0, 0, '#000', 0)
      .setInteractive({ useHandCursor: true });
    this.shareBtn.on('pointerup', () => {
      sfx.click();
      void this.share();
    });
    this.gearBtn = text(18, THEME.hud, '800')
      .setOrigin(1, 0)
      .setText('⚙')
      .setPadding(14, 10, 14, 10) // ≥ 44 px touch target
      .setBackgroundColor('#2a2f6a')
      .setShadow(0, 0, '#000', 0)
      .setInteractive({ useHandCursor: true });
    this.helpBtn = text(18, THEME.hud, '800')
      .setOrigin(1, 0)
      .setText('?')
      .setPadding(17, 10, 17, 10)
      .setBackgroundColor('#2a2f6a')
      .setShadow(0, 0, '#000', 0)
      .setInteractive({ useHandCursor: true });
    this.helpBtn.on('pointerup', () => {
      if (this.mode === 'run' || this.menuOpen) return;
      sfx.click();
      // modes replay their demo; everywhere else: the practice run
      if (this.target.kind === 'mode') this.startModeDemo();
      else this.scene.start('Play', { target: { kind: 'tutorial' } });
    });
    this.gearBtn.on('pointerup', () => {
      if (this.mode === 'run' || this.menuOpen) return;
      sfx.click();
      this.openMenu();
    });
    this.serverText = text(13, THEME.hud, '700').setOrigin(0.5, 0).setAlign('center');
    this.tipText = text(16, THEME.gold, '800').setOrigin(0.5, 0).setAlign('center');
    this.buildDock(text);
    this.tagTexts = [0, 1, 2, 3].map(() => text(11, THEME.hudMuted, '700').setOrigin(0.5, 1));
    this.hideArt = loadHideArt();
    this.hiddenArtists = loadHiddenArtists();
    const skyObjs = [this.sky, ...this.layers.map((l) => l.sprite)];
    const worldObjs = [...this.chunks, this.dyn];
    const hudObjs = [
      this.fore,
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
      this.tipText,
      ...this.dock.flatMap((d) => [d.icon, d.label, d.zone]),
      ...this.modeTabs.flatMap((t) => [t.label, t.zone]),
      this.powerText,
      this.bestTag,
      this.gearBtn,
      this.helpBtn,
      this.shareBtn,
      this.flowText,
      this.releaseText,
      this.resTitle,
      this.resGoals,
      this.redoBtn,
      this.nextBtn,
      this.retryBtn,
      this.homeBtn,
      this.watchText,
      this.chalBtn,
      this.serverText,
      ...this.tagTexts,
      this.starText,
      this.twistText,
      this.twistBlurb,
      this.bannerSmall,
      this.bannerBig,
      this.popText,
      this.mapCaption,
      ...this.mapNums,
      ...this.mapStars,
      ...(this.dark ? [this.dark] : []),
    ];
    // HUD stacking: foreground < darkness < HUD graphics < text
    this.fore.setDepth(1);
    this.dark?.setDepth(2);
    this.hud.setDepth(3);
    for (const o of hudObjs) if (o instanceof Phaser.GameObjects.Text) o.setDepth(4);
    this.skyCam.ignore([...worldObjs, ...hudObjs]);
    this.worldCam.ignore([...skyObjs, ...hudObjs]);
    this.hudCam.ignore([...skyObjs, ...worldObjs]);

    this.setupInput();
    this.scale.on('resize', this.onResize, this);
    this.queuedChunk = -1;
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.queuedChunk = -1;
      setWind(0);
      if (this.endless) for (const [i, img] of [...this.chunkMap]) if (i >= KEEP_CHUNKS) this.dropChunk(i, img);
      this.scale.off('resize', this.onResize, this);
      this.input.keyboard?.removeAllListeners();
      this.game.events.off(Phaser.Core.Events.BLUR, this.releaseAll, this);
    });
    this.onResize();
    this.resetRun();
    this.mode = this.watch ? 'run' : 'ready';
    this.demo = [];
    this.demoIdx = -1;
    this.snapCamera();
    this.live = true;
    // first time in a pack: show how it works before you play
    if (tg.kind === 'mode' && !this.watch && !demoSeen(tg.mode)) {
      markDemoSeen(tg.mode);
      this.startModeDemo();
    }
    void this.loadServer();
    journeyAppReady();
    void loadWallet();
    void loadRewards();
  }

  // ---------------------------------------------------------------- server

  /** Loads today's shared data in the background. The game never waits for it. */
  private async loadServer(): Promise<void> {
    const tg = this.target;
    if (tg.kind === 'test') return;
    if (tg.kind === 'endless') {
      const t = await fetchEndless();
      const e = this.endless;
      if (!t || !this.live || !e) return;
      void flushPending(t.day);
      if (t.day !== this.day) {
        this.day = t.day;
        this.scene.restart();
        return;
      }
      this.endlessServer = t;
      this.others = t.top
        .filter((g) => g.username !== t.username)
        .slice(0, 2)
        .map((g) => ({ username: g.username, rank: g.rank, look: g.look, path: traceEndless(e, g.log, g.power ?? null) }));
      const best = t.me.best;
      if (best && best.score > metres(this.record.bestMaxX)) {
        this.record.bestLog = best.log;
        this.record.bestPower = best.power ?? null;
        this.record.bestTicks = best.ticks;
        this.record.bestScore = best.score;
        this.rebuildBestPath();
        this.record.bestMaxX = Math.max(this.record.bestMaxX, ...this.bestPath.map((q) => q.x));
        this.saveRecord();
      }
      return;
    }
    if (tg.kind === 'mode') {
      void loadStars();
      return;
    }
    if (tg.kind === 'level') {
      const info = tg.info;
      this.others = info.top
        .filter((g) => g.username !== info.username)
        .slice(0, 2)
        .map((g) => ({ username: g.username, rank: g.rank, look: g.look, path: trace(this.course, g.log, 1, g.power ?? null) }));
      const best = info.me.best;
      if (best && (this.record.bestScore === null || best.score < this.record.bestScore)) {
        this.record.bestScore = best.score;
        this.record.bestTicks = best.ticks;
        this.record.bestLog = best.log;
        this.record.bestPower = best.power ?? null;
        this.record.bestMaxX = this.course.end;
        this.rebuildBestPath();
        this.saveRecord();
      }
      return;
    }
    const t = await fetchToday();
    if (!t || !this.live) return;
    if (t.day !== this.day) {
      // our clock disagrees with the server's day: rebuild for the server's course
      this.day = t.day;
      this.scene.restart();
      return;
    }
    this.server = t;
    if (t.me.tutorialDone && !hasSeenHowTo()) {
      knowHowToSeen();
      // opened into the practice run only because this device forgot: go to the daily
      if (this.target.kind === 'tutorial' && this.mode === 'ready') {
        this.scene.start('Play', { target: { kind: 'daily' } });
        return;
      }
    }
    void flushPending(t.day); // a best that didn't reach the server last time
    this.others = t.top
      .filter((g) => g.username !== t.username)
      .slice(0, 2)
      .map((g) => ({ username: g.username, rank: g.rank, look: g.look, path: trace(this.course, g.log) }));
    // your rival: the player just above you (beat them and you move up a place)
    if (t.rival) this.others.push({ username: t.rival.username, rank: t.rival.rank, look: t.rival.look, path: trace(this.course, t.rival.log), rival: true });
    this.challenges = (t.challenges ?? []).filter((g) => g.username !== t.username);
    const best = t.me.best;
    if (best && (this.record.bestScore === null || best.score < this.record.bestScore)) {
      this.record.bestScore = best.score;
      this.record.bestTicks = best.ticks;
      this.record.bestLog = best.log;
      this.record.bestPower = best.power ?? null;
      this.record.bestMaxX = this.course.end;
      this.rebuildBestPath();
      this.saveRecord();
    }
    saveServerProgress(t.me.bestRankEver, t.me.streak);
  }

  /** Per-level row for the share card: how today went in each level (from your deaths). */
  private levelEmoji(): string {
    const c = this.course;
    return c.sections
      .map((_, i) => {
        const n = this.record.deaths.filter((x) => sectionIndexAt(c, x) === i).length;
        return n === 0 ? '🟩' : n <= 3 ? '🟨' : '🟥';
      })
      .join('');
  }

  private canShare(): boolean {
    const tg = this.target;
    if (this.watch) return false;
    if (tg.kind === 'daily') return this.mode === 'won' && !!this.server?.username;
    if (tg.kind === 'endless') return this.mode === 'dead' && !!this.endlessServer?.username && this.record.bestMaxX > 0;
    return false;
  }

  /** the last daily/endless run being sent to the server (Share waits for it) */
  private saving: Promise<unknown> = Promise.resolve();

  private async share(): Promise<void> {
    if (this.shareState === 'sending' || this.shareState === 'asking' || this.shareState.startsWith('done')) return;
    this.shareState = 'asking';
    const note = await askShareNote();
    if (!this.live) return;
    if (note === null) {
      this.shareState = 'idle';
      return;
    }
    this.shareState = 'sending';
    const kind = this.target.kind === 'endless' ? 'endless' : 'daily';
    const day = this.day;
    // the run you're sharing may still be on its way to the server: wait for it (and resend a
    // run the server didn't get), or the server has nothing to share yet
    await this.saving;
    await flushPending(day);
    const send = () => shareResult(kind === 'daily' ? { kind, levels: this.levelEmoji(), note } : { kind, note });
    let r = await send();
    if ('error' in r && /finish the course first|no endless run/.test(r.error)) {
      await new Promise((ok) => setTimeout(ok, 1500));
      await flushPending(day);
      r = await send();
    }
    if (!this.live) return;
    this.shareState = 'ok' in r ? (r.where === 'top' ? 'done-top' : 'done') : r.error;
  }

  private saveRecord(): void {
    if (this.recordKey) saveDay(this.recordKey, this.record);
  }

  private submit(): void {
    const tg = this.target;
    if (tg.kind === 'test') {
      if (this.p.finished) recordClear(tg.level, [...this.recorder.log], this.p.tick);
      return;
    }
    if (tg.kind === 'endless') {
      // logged out (the server said so): nothing to save. Not loaded yet: send it anyway.
      if (this.endlessServer && !this.endlessServer.username) return;
      const id = ++this.runId;
      this.lastRun = { id, res: null, pending: true };
      const log = [...this.recorder.log];
      const power = this.p.power;
      const day = this.day;
      const rank = -metres(this.p.maxX);
      this.saving = postEndlessRun(day, log, power).then((res) => {
        if (res) void flushPending(day);
        else keepPending({ kind: 'endless', day, log, power, rank });
        this.gotCoins(res?.coins);
        if (this.lastRun?.id !== id) return;
        this.lastRun = { id, res, pending: false };
        const sv = this.endlessServer;
        if (res && sv) {
          sv.me.rank = res.rank ?? sv.me.rank;
          sv.players = Math.max(sv.players, res.players);
        }
      });
      return;
    }
    if (tg.kind === 'mode') {
      const id = ++this.runId;
      this.lastRun = { id, res: null, pending: true };
      void postModeRun(tg.mode, tg.index, [...this.recorder.log], this.p.power).then((res) => {
        this.gotCoins(res?.coins);
        if (this.lastRun?.id !== id) return;
        this.lastRun = { id, res, pending: false };
      });
      return;
    }
    if (tg.kind === 'level') {
      if (!tg.info.username) return;
      const id = ++this.runId;
      this.lastRun = { id, res: null, pending: true };
      void postLevelRun(tg.info.id, [...this.recorder.log], this.p.power).then((res) => {
        this.gotCoins(res?.coins);
        if (this.lastRun?.id !== id) return;
        this.lastRun = { id, res, pending: false };
        if (res) {
          tg.info.stats = res.stats;
          tg.info.me.rank = res.rank ?? tg.info.me.rank;
        }
      });
      return;
    }
    const t0 = this.server;
    // logged out (the server said so): nothing to save. Not loaded yet: send it anyway.
    if (t0 && !t0.username) return;
    const id = ++this.runId;
    this.lastRun = { id, res: null, pending: true };
    const log = [...this.recorder.log];
    const day = this.day;
    const finished = this.p.finished;
    const rank = this.p.tick - this.p.stars * STAR_BONUS_TICKS;
    this.saving = postRun(day, log).then((res) => {
      if (res) void flushPending(day);
      else if (finished) keepPending({ kind: 'daily', day, log, power: null, rank });
      this.gotCoins(res?.coins);
      if (this.lastRun?.id !== id) return;
      this.lastRun = { id, res, pending: false };
      const t = this.server;
      if (res && t) {
        saveServerProgress(res.rank, res.streak);
        t.me.rank = res.rank ?? t.me.rank;
        t.me.streak = res.streak;
        t.me.attempts++;
        t.stats.players = Math.max(t.stats.players, res.players);
      }
    });
  }

  /** Coins from a verified run: update the wallet and say what they were for. */
  private gotCoins(c: CoinsInfo | undefined): void {
    applyCoins(c);
    if (!c || c.earned <= 0 || !this.live || this.mode === 'run') return;
    this.popText.setText(`+${c.earned} 🪙  ${c.reasons.map((r) => r.replace(/^\+\d+ /, '')).join(' · ')}`).setColor(THEME.gold);
    this.popAt = this.time.now + 1400;
    sfx.star();
  }

  private viewLook(l: Look | null, user?: string): Look {
    const look = l ?? PAR_LOOK;
    return this.hideArt || (user && this.hiddenArtists.includes(user)) ? { ...look, useArt: false } : look;
  }

  // ---------------------------------------------------------------- input

  private setupInput(): void {
    this.input.addPointer(2);
    this.input.on('pointerdown', (ptr: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]) => {
      unlock(); // browsers only start audio from a gesture
      if (over.length > 0) return; // tapped a button
      const w = this.scale.width; // ptr.x is in canvas pixels too
      const c: Choice = ptr.x < w * EDGE_ZONE ? 'high' : ptr.x > w * (1 - EDGE_ZONE) ? 'far' : 'auto';
      this.pointers.set(ptr.id, c);
      this.press(c, false);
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
      unlock();
      const c = keyChoice[e.code];
      if (!c) return;
      e.preventDefault();
      if (e.repeat || this.keys.has(e.code)) return;
      this.keys.set(e.code, c);
      this.press(c, true);
    });
    kb?.on('keyup', (e: KeyboardEvent) => {
      this.keys.delete(e.code);
    });
    kb?.addCapture('SPACE,UP,LEFT,RIGHT');
    this.game.events.on(Phaser.Core.Events.BLUR, this.releaseAll, this);
  }

  private releaseAll(): void {
    this.pointers.clear();
    this.keys.clear();
  }

  private get holding(): boolean {
    return this.pointers.size > 0 || this.keys.size > 0;
  }

  private press(c: Choice, fromKey: boolean): void {
    if (this.mode === 'run') this.tapLatch = true;
    if (this.watch) {
      this.stopWatching();
      return;
    }
    this.choice = c;
    if (this.mode === 'ready') {
      this.mode = 'run';
      return;
    }
    if (this.mode === 'won' && this.target.kind === 'tutorial' && this.time.now - this.endedAt >= RESTART_LOCK_MS) {
      markHowToSeen();
      this.scene.start('Play', { target: { kind: 'daily' } });
      return;
    }
    const tg = this.target;
    if (this.mode === 'won' && tg.kind === 'mode' && !this.watch) return; // the stars panel has Redo / Next
    // after a run only the Retry button (or a key) starts again: a stray tap must not restart
    // the run or open another screen
    if ((this.mode === 'dead' || this.mode === 'won') && this.time.now - this.endedAt >= RESTART_LOCK_MS) {
      if (tg.kind === 'tutorial') {
        // the practice run keeps "tap to try again": it is teaching the tap
        this.resetRun();
        this.mode = 'run';
      } else if (fromKey) this.retry();
    }
  }

  /** Back to the start line, ready: hold to go (the run starts the moment you press). */
  private retry(): void {
    this.resetRun();
    this.mode = 'ready';
    this.snapCamera();
  }

  /** After a clear: on to the next level of the pack (or back to the pack after the last one). */
  private nextModeLevel(mode: ModeId, index: number): void {
    sfx.click();
    if (index >= LEVELS_PER_MODE - 1) this.scene.start('Modes', { pack: mode });
    else this.scene.start('Play', { target: { kind: 'mode', mode, index: index + 1 } });
  }

  /** Race a challenger's ghost (or none). Replaces the previous challenge ghost. */
  private pickChallenge(i: number): void {
    this.others = this.others.filter((o) => !o.challenge);
    const g = this.challenges[i];
    this.chalIdx = g ? i : -1;
    if (g) this.others.push({ username: g.username, rank: g.rank, look: g.look, path: trace(this.course, g.log), challenge: true, score: g.score });
    if (g && this.ghostsOff) this.setGhostsOff(false);
  }

  private setGhostsOff(off: boolean): void {
    this.ghostsOff = off;
    write('hookline:ghostsOff', off);
  }

  /** ⚙: ghosts, sound, how to play. */
  private openMenu(): void {
    this.menuOpen = true;
    void openSettings([
      { kind: 'toggle', icon: '👻', label: 'Ghosts', on: !this.ghostsOff, set: (on) => this.setGhostsOff(!on) },
      { kind: 'toggle', icon: '🔊', label: 'Sound', on: !isMuted(), set: (on) => setMuted(!on) },
      { kind: 'action', icon: '📖', label: 'How to play (cards)', run: () => this.scene.start('HowTo') },
    ]).then(() => {
      this.menuOpen = false;
    });
  }

  /** How your finish compares with the challenger you're racing. */
  private challengeLine(score: number): string {
    const c = this.others.find((o) => o.challenge);
    if (!c || c.score === undefined) return '';
    const d = c.score - score;
    return d > 0 ? `👻 You beat u/${c.username} by ${fmt(d)}s!\n` : d === 0 ? `👻 Dead heat with u/${c.username}!\n` : `👻 u/${c.username} is still ${fmt(-d)}s faster\n`;
  }

  /** How a mode works: watch a clean run, then the way you crash. Tap to skip. */
  private startModeDemo(): void {
    const tg = this.target;
    const lv = this.modeLv;
    if (tg.kind !== 'mode' || !lv) return;
    const how = MODE_HOW[tg.mode];
    this.demo = [
      { log: lv.parLog, title: '▶ HOW TO PLAY', caption: how.how, crash: false },
      { log: demoCrashLog(lv), title: '✕ HOW YOU CRASH', caption: how.die, crash: true },
    ];
    this.playDemoStep(0);
  }

  private playDemoStep(i: number): void {
    const st = this.demo[i];
    if (!st) return;
    this.demoIdx = i;
    this.demoNextAt = 0;
    this.watch = { type: 'watch', username: 'demo', score: 0, ticks: 0, stars: 0, log: st.log, power: null, look: null };
    this.resetRun();
    this.mode = 'run';
    this.snapCamera();
  }

  private get demoStep(): { title: string; caption: string; crash: boolean } | null {
    return this.watch && this.demoIdx >= 0 ? (this.demo[this.demoIdx] ?? null) : null;
  }

  /** Back to your own runs on the same course. */
  private stopWatching(): void {
    const wasDemo = this.demoIdx >= 0;
    this.demo = [];
    this.demoIdx = -1;
    this.demoNextAt = 0;
    if (wasDemo) {
      this.popText.setText('Your turn!').setColor(THEME.gold);
      this.popAt = this.time.now;
    }
    this.watch = null;
    this.resetRun();
    this.mode = 'ready';
    this.endedAt = this.time.now;
    this.snapCamera();
  }

  /** The look drawn for the player: yours, or the watched player's. */
  private runLook(): Look {
    return this.watch ? this.viewLook(this.watch.look, this.watch.username) : this.look;
  }

  // ---------------------------------------------------------------- run lifecycle

  /** Runs that count as journeys: real play, not the practice run or a level being tested. */
  private journeyOn(): boolean {
    return this.target.kind !== 'tutorial' && this.target.kind !== 'test';
  }

  private resetRun(): void {
    const tg = this.target;
    this.runPower = this.watch ? this.watch.power : tg.kind === 'endless' || tg.kind === 'level' || tg.kind === 'mode' ? equippedPower() : null;
    this.watchIdx = 0;
    this.watchIn = { hold: false, choice: 'auto' };
    this.releaseAt = -9999;
    this.perfects = 0;
    this.perfectRun = 0;
    this.p = newPlayer(this.course, this.runPower);
    this.prev = { x: this.p.x, y: this.p.y };
    this.acc = 0;
    this.recorder = new InputRecorder();
    this.trail = [];
    this.tilt = 0;
    this.shownSplits.clear();
    this.splitUntil = 0;
    this.effects = [];
    this.fired.clear();
    this.seenPicked = 0;
    this.level = 0;
    this.bannerAt = -9999;
    this.popAt = -9999;
    this.trainAt = -9999;
    this.searchAt = -9999;
    this.passedBest = false;
    this.flow = 0;
    this.nearAt = -9999;
    sfx.reset();
  }

  private endRun(): void {
    const p = this.p;
    if (this.watch) {
      // someone else's run: nothing is recorded or submitted
      this.endedAt = this.time.now;
      this.mode = p.finished ? 'won' : 'dead';
      setWind(0);
      if (p.finished) sfx.finish();
      else sfx.crash();
      if (this.demoIdx >= 0) this.demoNextAt = this.time.now + 1900;
      return;
    }
    this.shareState = 'idle';
    this.endedAt = this.time.now;
    if (this.journeyOn()) {
      if (this.endless) journeyEnd(true, p.maxX > this.record.bestMaxX, metres(p.maxX));
      else if (p.finished) journeyEnd(true, true, (p.tick - p.stars * STAR_BONUS_TICKS) / 1.2);
      else journeyEnd(false, false, (p.maxX / this.course.end) * 100);
    }
    this.record.attempts++;
    this.totalAttempts++;
    saveTotalAttempts(this.totalAttempts);
    if (this.target.kind !== 'test' && this.target.kind !== 'tutorial') recordRun(this.day, p.finished);
    for (const i of p.picked)
      if (this.course.pickups[i]?.kind === 'star' && !this.record.starsFound.includes(i)) this.record.starsFound.push(i);
    setWind(0);
    if (p.finished) {
      sfx.finish();
      if (this.target.kind === 'tutorial') markHowToSeen();
      this.mode = 'won';
      const score = p.tick - p.stars * STAR_BONUS_TICKS;
      const tgt = this.target;
      if (tgt.kind === 'mode' && this.modeLv) {
        this.prevBestStars = levelStars(tgt.mode, tgt.index);
        this.starsShown = 0;
        this.runStars = starsFor(this.modeLv, { finished: true, ticks: p.tick, paints: p.paints, cats: p.cats });
        recordLevelStars(tgt.mode, tgt.index, this.runStars);
      } else if (tgt.kind === 'daily') {
        recordDailyStars(this.day, DAILY_STARS[medalFor(score, this.daily.parTicks)]);
      }
      const isBest = this.record.bestScore === null || score < this.record.bestScore;
      if (isBest) {
        if (this.record.bestScore !== null)
          this.time.delayedCall(450, () => {
            sfx.newBest();
            buzz([15, 60, 15, 60, 30]);
          });
        this.record.bestScore = score;
        this.record.bestTicks = p.tick;
        this.record.bestLog = [...this.recorder.log];
        this.record.bestPower = p.power;
        this.record.bestSplits = [...p.splitTicks];
        this.rebuildBestPath();
      }
      this.record.bestMaxX = this.course.end;
    } else {
      sfx.crash();
      buzz(35);
      this.mode = 'dead';
      this.record.deaths.push(Math.round(p.x));
      if (this.endless && p.maxX > this.record.bestMaxX) {
        this.record.bestLog = [...this.recorder.log];
        this.record.bestPower = p.power;
        this.record.bestTicks = p.tick;
        this.record.bestScore = metres(p.maxX);
        this.record.bestMaxX = p.maxX;
        this.rebuildBestPath();
      }
      this.record.bestMaxX = Math.max(this.record.bestMaxX, p.maxX);
    }
    this.saveRecord();
    this.checkUnlocks();
    this.submit();
  }

  /** Achievements that unlock skies; a new sky gets a moment of its own. */
  private checkUnlocks(): void {
    const tg = this.target;
    const p = this.p;
    const before = loadProgress(this.day);
    const c = this.course;
    if (tg.kind === 'daily') {
      const stars = c.pickups.filter((k) => k.kind === 'star').length;
      const gold = p.finished && medalFor(p.tick - p.stars * STAR_BONUS_TICKS, this.daily.parTicks) === 'gold';
      recordAchievement({
        goldDay: gold ? this.day : undefined,
        starDay: stars > 0 && this.record.starsFound.length >= stars ? this.day : undefined,
      });
    } else if (tg.kind === 'endless') recordAchievement({ endless: metres(p.maxX) });
    else return;
    const after = loadProgress(this.day);
    const fresh = SKIES.find((sk) => !isSkyUnlocked(sk, before) && isSkyUnlocked(sk, after));
    if (fresh) {
      this.time.delayedCall(700, () => {
        this.popText.setText(`🎨 New sky unlocked: ${fresh.name}!`).setColor(THEME.gold);
        this.popAt = this.time.now + 1600; // stays a little longer
        sfx.newBest();
      });
    }
  }

  private rebuildBestPath(): void {
    const log = this.record.bestLog;
    const pw = this.record.bestPower ?? null;
    this.bestPath = !log ? [] : this.endless ? traceEndless(this.endless, log, pw) : trace(this.course, log, 1, pw);
  }

  // ---------------------------------------------------------------- frame

  override update(_time: number, deltaMs: number): void {
    if (!this.live) return;
    // open across midnight UTC: switch to the new day's course between runs (never mid-run)
    if (this.mode !== 'run' && (this.target.kind === 'daily' || this.target.kind === 'endless') && this.time.now > this.dayCheckAt) {
      this.dayCheckAt = this.time.now + 15_000;
      if (todayUTC() !== this.day) {
        this.day = todayUTC();
        this.scene.restart();
        return;
      }
    }
    const dt = Math.min(deltaMs / 1000, 0.1);
    this.watchFrameRate(deltaMs);
    if (this.mode === 'run' && this.target.kind === 'tutorial') {
      // practice run: at each moment to act, time stops until you do it
      this.prompt = coachPrompt(this.course, this.p, this.holding);
      const teach = this.prompt !== null && this.learned[this.prompt] < LEARN[this.prompt];
      if (this.prompt && this.prompt !== this.promptCued && teach) sfx.cue();
      this.promptCued = this.prompt;
      // while teaching, time eases to a stop and waits for you (no way to miss the moment)
      this.timeScale = teach ? this.timeScale * Math.exp(-dt * 14) : lerp(this.timeScale, 1, 1 - Math.exp(-dt * 6));
    } else {
      this.prompt = null;
      this.timeScale = this.demoIdx >= 0 ? 1.25 : 1;
    }
    if (this.mode === 'run') {
      this.acc += dt * this.timeScale;
      while (this.acc >= DT) {
        this.acc -= DT;
        this.prev = { x: this.p.x, y: this.p.y };
        let hold = this.holding || this.tapLatch;
        this.tapLatch = false;
        // Devvit Journeys: a run counts as started at its first let-go (a committed action)
        if (!hold && !this.watch && this.p.tick > 0 && this.journeyOn()) journeyStart();
        if (this.watch) {
          const log = this.watch.log;
          while (this.watchIdx < log.length && log[this.watchIdx]!.t <= this.p.tick + 1) {
            const ev = log[this.watchIdx++]!;
            this.watchIn = { hold: ev.hold, choice: ev.choice };
          }
          hold = this.watchIn.hold;
          this.choice = this.watchIn.choice;
        } else this.recorder.record(this.p.tick + 1, hold, this.choice);
        this.endless?.ensure(this.p.x); // normally already built ahead (streamEndless)
        const was = { hook: this.p.hook, roof: this.p.onRoof, dashes: this.p.dashes, saves: this.p.saves, color: this.p.color };
        const hookBefore = this.p.hook >= 0 ? this.course.hooks[this.p.hook] : undefined;
        const at = { x: this.p.x, y: this.p.y, vx: this.p.vx, vy: this.p.vy, tick: this.p.tick };
        step(this.course, this.p, { hold, choice: this.choice });
        if (hookBefore && this.p.hook === -1 && !this.p.dead && !this.p.finished && !hold) this.rateRelease(hookBefore, at);
        this.tickSounds(was);
        this.checkNearMiss();
        this.checkSplits();
        if (this.p.dead || this.p.finished) {
          this.endRun();
          this.acc = 0;
          break;
        }
      }
    }
    // demo: on to the next part, or hand over to the player
    if (this.demoIdx >= 0 && this.mode !== 'run' && this.demoNextAt && this.time.now > this.demoNextAt) {
      if (this.demoIdx + 1 < this.demo.length) this.playDemoStep(this.demoIdx + 1);
      else this.stopWatching();
    }
    if (this.mode === 'run') this.runEvents();
    setWind(this.mode === 'run' ? clamp(Math.hypot(this.p.vx, this.p.vy) / MAX_SPEED, 0, 1) : 0);
    const alpha = this.mode === 'run' ? this.acc / DT : 1;
    const pos = { x: lerp(this.prev.x, this.p.x, alpha), y: lerp(this.prev.y, this.p.y, alpha) };
    if (this.mode === 'run') {
      this.trail.push(pos);
      while (this.trail.length > TRAIL_LEN + Math.min(this.flow, 10) * 3) this.trail.shift();
    }
    this.updateCamera(pos, dt);
    this.streamEndless();
    this.drawSky(pos);
    this.drawDynamic(pos, alpha, dt);
    this.drawForeground();
    this.drawHud(pos);
  }

  /** Skimmed past something deadly by a hair: a "CLOSE!" pop (no slow-mo: time never bends). */
  private checkNearMiss(): void {
    const p = this.p;
    if (p.dead || p.onRoof || this.time.now - this.nearAt < 900 || this.target.kind === 'tutorial') return;
    const c = this.course;
    const r = PLAYER_RADIUS;
    const gap = (rect: { x: number; y: number; w: number; h: number }): number => {
      const cx = clamp(p.x, rect.x, rect.x + rect.w);
      const cy = clamp(p.y, rect.y, rect.y + rect.h);
      return Math.hypot(p.x - cx, p.y - cy) - r;
    };
    let near = Infinity;
    for (const sp of c.spikes) if (Math.abs(sp.x + sp.w / 2 - p.x) < sp.w / 2 + 40) near = Math.min(near, gap(sp));
    for (const b of c.buildings) {
      // walls only: being above a roof is normal
      if (p.y < b.y || Math.abs(b.x + b.w / 2 - p.x) > b.w / 2 + 40) continue;
      near = Math.min(near, gap(b));
    }
    for (const m of c.movers) if (Math.abs(m.x - p.x) < m.len + m.amp + 80) near = Math.min(near, moverDistance(m, p.tick, p.x, p.y) - r);
    if (near > 0 && near < 7) {
      this.nearAt = this.time.now;
      this.popText.setText('CLOSE!').setColor('#7cf7d4');
      this.popAt = this.time.now;
      sfx.nearMiss();
    }
  }

  /** Sounds for what happened on this tick (grab, let go, land, hop). The sim itself stays silent. */
  private tickSounds(was: { hook: number; roof: boolean; dashes: number; saves: number; color: number }): void {
    const p = this.p;
    if (p.dead) return;
    const now = this.time.now;
    if (p.color !== was.color && p.color >= 0) {
      sfx.colour(p.color);
      this.effects.push({ kind: 'burst', x: p.x, y: p.y, start: now, color: GATE_COLORS[p.color] ?? 0xffffff });
    }
    if (p.dashes > was.dashes) {
      sfx.boost();
      this.effects.push({ kind: 'burst', x: p.x, y: p.y, start: now, color: 0x1fb6ff });
    }
    if (p.saves > was.saves) {
      sfx.nearMiss();
      this.effects.push({ kind: 'burst', x: p.x, y: p.y, start: now, color: 0xff6ec7 });
      this.popText.setText(p.charges > 0 ? `SHIELD! ${p.charges} left` : 'SHIELD! last one').setColor('#ff9ed8');
      buzz([20, 40, 20]);
      this.popAt = now;
      if (!REDUCED_MOTION) this.worldCam.shake(120, 0.004);
    }
    if (was.hook === -1 && p.hook !== -1) {
      sfx.grab();
      this.learned.hold++;
      this.flow++;
      if (this.flow >= 3) this.flowAt = this.time.now;
    } else if (was.hook !== -1 && p.hook === -1) {
      sfx.release();
      this.learned.release++;
    }
    if (!was.roof && p.onRoof) {
      sfx.land();
      // touching a roof ends the flow (and the tune starts over)
      this.flow = 0;
      sfx.reset();
    }
    else if (was.roof && !p.onRoof && p.vy < -500) {
      sfx.hop();
      this.learned.hop++;
    }
  }

  private checkSplits(): void {
    if (this.watch) return; // someone else's run: no splits against your best
    const p = this.p;
    p.splitTicks.forEach((t, i) => {
      if (t < 0 || this.shownSplits.has(i)) return;
      this.shownSplits.add(i);
      const ref = this.record.bestSplits?.[i] ?? this.parSplits[i];
      if (ref === undefined || ref < 0) return;
      const d = t - ref;
      const label = this.record.bestSplits ? 'vs best' : 'vs par';
      sfx.split(d <= 0);
      this.splitText.setText(`${d <= 0 ? '−' : '+'}${fmt(Math.abs(d))}  ${label}`);
      this.splitText.setColor(d <= 0 ? THEME.good : THEME.bad);
      this.splitUntil = this.time.now + 1300;
    });
  }

  // ---------------------------------------------------------------- camera

  private targetZoom(speed: number): number {
    const w = vw(this);
    const h = vh(this);
    const base = Math.min(h / 700, w / 380); // >= 380 world px wide: one full grab range ahead of the player
    const fast = clamp((speed - 450) / (MAX_SPEED - 450), 0, 1);
    return base * lerp(1, 0.78, fast);
  }

  private cameraTarget(pos: Pt, zoom: number): Pt {
    const visW = vw(this) / zoom;
    const visH = vh(this) / zoom;
    const lead = clamp(this.p.vx * 0.22, -60, 170);
    const x = pos.x + visW * 0.2 + lead;
    const band = BAND_BOTTOM - BAND_TOP;
    const y =
      visH >= band ? (BAND_TOP + BAND_BOTTOM) / 2 : clamp(pos.y + 40, BAND_TOP + visH / 2, BAND_BOTTOM - visH / 2);
    return { x, y };
  }

  /**
   * Phones that can't keep ~54 fps during a run (two 120-frame stretches in a row) get a lower
   * render scale, applied once the run is over so a swing is never interrupted.
   */
  private watchFrameRate(deltaMs: number): void {
    if (this.wantLowerRes && this.mode !== 'run') this.applyLowerRes();
    if (this.mode !== 'run' || this.watch || RES <= 1) {
      this.fpsAcc = this.fpsN = 0;
      return;
    }
    if (deltaMs > 250) return; // a stall (tab switch, GC), not the frame rate
    this.fpsAcc += deltaMs;
    if (++this.fpsN < 120) return;
    const slow = this.fpsAcc / this.fpsN > 18.5; // under ~54 fps: noticeably less smooth
    this.fpsAcc = this.fpsN = 0;
    this.slowWindows = slow ? this.slowWindows + 1 : 0;
    if (this.slowWindows >= 2) this.wantLowerRes = true;
  }

  private applyLowerRes(): void {
    this.wantLowerRes = false;
    this.slowWindows = 0;
    const w = vw(this);
    const h = vh(this);
    if (!lowerRes()) return;
    this.scale.resize(Math.round(w * RES), Math.round(h * RES));
    this.scale.setZoom(1 / RES);
    this.skyCam.setZoom(RES);
    this.hudCam.setZoom(RES);
    this.worldCam.setZoom(this.zoom * RES);
  }

  private snapCamera(): void {
    this.zoom = this.targetZoom(0);
    const t = this.cameraTarget({ x: this.p.x, y: this.p.y }, this.zoom);
    this.camX = t.x;
    this.camY = t.y;
    this.worldCam.setZoom(this.zoom * RES).centerOn(this.camX, this.camY);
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
    this.worldCam.setZoom(this.zoom * RES).centerOn(this.camX, this.camY);
  }

  private onResize(): void {
    const w = vw(this);
    const h = vh(this);
    this.worldCam.setSize(this.scale.width, this.scale.height); // cameras are sized in canvas pixels
    this.hudCam.setSize(this.scale.width, this.scale.height);
    for (const l of this.layers) l.sprite.setSize(w, l.h);
    const pad = Math.max(14, Math.min(24, w * 0.04));
    this.timerText.setPosition(pad, pad + 14);
    this.attemptText.setPosition(pad, pad + 52);
    this.sectionText.setPosition(w - pad, pad + 22);
    this.msg.setPosition(w / 2, h * 0.48);
    this.msg2.setPosition(w / 2, h * 0.48 + 26);
    this.splitText.setPosition(w / 2, h * 0.2);
    this.zoneLeft.setPosition(pad, h - pad);
    this.zoneRight.setPosition(w - pad, h - pad);
    const chipY = Math.max(h * 0.14, pad + 112); // below the power chip
    this.serverText.setPosition(w / 2, chipY + 58).setWordWrapWidth(w - 40);
    this.msg2.setWordWrapWidth(w - pad * 4);
    this.starText.setPosition(pad, pad + 70);
    this.powerText.setPosition(pad - 4, pad + 70);
    this.twistText.setPosition(w / 2, chipY);
    this.twistBlurb.setPosition(w / 2, chipY + 32).setWordWrapWidth(w - pad * 4);
    this.bannerSmall.setPosition(w / 2, h * 0.3);
    this.bannerBig.setPosition(w / 2, h * 0.3 + 32);
    this.bannerBig.setFontSize(Math.min(w, h) < 420 ? 28 : 36);
    const big = Math.min(w, h) < 420 ? 26 : 32;
    this.msg.setFontSize(big);
    this.tipText.setPosition(w / 2, Math.max(118, h * 0.16)).setWordWrapWidth(w - 40);
    this.popText.setX(w / 2).setWordWrapWidth(w - 40).setAlign('center');
    this.layoutDock();
  }

  // ---------------------------------------------------------------- menu dock

  /** The bottom dock: what you can do from here, as big icon buttons (one row, thumb-sized). */
  private buildDock(text: (size: number, color: string, weight?: string) => Phaser.GameObjects.Text): void {
    const tg = this.target;
    this.modeTabs = [];
    const go = (scene: string, data?: object) => () => this.scene.start(scene, data);
    const items: { icon: string; label: string; act: () => void; accent?: number; badge?: () => boolean }[] = [];
    if (tg.kind === 'tutorial') {
      items.push({
        icon: '▶',
        label: 'Skip practice',
        accent: 0xffd84a,
        act: () => {
          markHowToSeen();
          this.scene.start('Play', { target: { kind: 'daily' } });
        },
      });
    } else if (tg.kind === 'test') {
      items.push({ icon: '◀', label: 'Builder', act: go('Builder'), accent: 0xffd84a });
    } else {
      if (tg.kind === 'mode') {
        items.push({ icon: '◀', label: MODE_INFO[tg.mode].name, act: go('Modes', { pack: tg.mode }), accent: 0xffd84a });
        // a clear moves on to the next level when you tap; Retry stays on this one (for ★★★)
        items.push({
          icon: '↻',
          label: 'Retry',
          accent: 0x2fe0b0,
          act: () => {
            if (this.mode === 'run') return;
            this.resetRun();
            this.mode = 'ready';
          },
        });
      }
      if (tg.kind !== 'mode') {
        items.push({ icon: '✦', label: 'Swinger', act: go('Creator') });
        items.push({ icon: '🎁', label: 'Rewards', act: go('Rewards'), accent: 0xffd84a, badge: rewardReady });
      }
      items.push({
        icon: '♛',
        label: 'Ranks',
        act:
          tg.kind === 'level'
            ? go('Leaderboard', { levelId: tg.info.id })
            : tg.kind === 'endless'
              ? go('Leaderboard', { endless: true })
                : tg.kind === 'mode'
                  ? go('Leaderboard', { mode: tg.mode, index: tg.index })
                  : go('Leaderboard'),
      });
      // which game you're playing, always visible between runs
      const modes: { kind: 'daily' | 'endless' | 'mode' | 'level'; label: string; act: () => void }[] = [
        { kind: 'daily', label: 'DAILY', act: go('Play', { target: { kind: 'daily' } }) },
        { kind: 'endless', label: 'ENDLESS', act: go('Play', { target: { kind: 'endless' } }) },
        { kind: 'mode', label: 'MODES', act: go('Modes') },
        { kind: 'level', label: 'LEVELS', act: go('Levels') },
      ];
      this.modeTabs = modes.map((m) => {
        const on = tg.kind === m.kind;
        const label = text(12, on ? '#0b0e1c' : THEME.hud, '800').setOrigin(0.5).setText(m.label).setShadow(0, 0, '#000', 0);
        const zone = this.add.zone(0, 0, 10, 10).setOrigin(0, 0).setInteractive({ useHandCursor: true });
        zone.on('pointerup', () => {
          if (this.mode === 'run' || (on && m.kind !== 'level' && m.kind !== 'mode')) return;
          sfx.click();
          m.act();
        });
        return { label, zone, on };
      });
    }
    this.dock = items.map((it) => {
      const color = it.accent ? `#${it.accent.toString(16).padStart(6, '0')}` : THEME.hud;
      const icon = text(22, color, '800').setOrigin(0.5).setText(it.icon).setShadow(0, 0, '#000', 0);
      const label = text(11, it.accent ? color : THEME.hudMuted, '800').setOrigin(0.5).setText(it.label.toUpperCase()).setShadow(0, 0, '#000', 0);
      const zone = this.add.zone(0, 0, 10, 10).setOrigin(0, 0).setInteractive({ useHandCursor: true });
      zone.on('pointerup', () => {
        if (this.mode === 'run') return;
        sfx.click();
        it.act();
      });
      return { icon, label, zone, accent: it.accent ?? null, badge: it.badge ?? null };
    });
  }

  private layoutDock(): void {
    const w = vw(this);
    const h = vh(this);
    const n = this.dock.length;
    const dw = Math.min(w - 16, n === 1 ? 240 : 96 * n);
    const x0 = (w - dw) / 2;
    const cw = dw / Math.max(1, n);
    const y = h - DOCK_H - 10;
    this.dock.forEach((d, i) => {
      const cx = x0 + cw * i + cw / 2;
      d.icon.setPosition(cx, y + 23);
      d.label.setPosition(cx, y + 47);
      d.zone.setPosition(x0 + cw * i, y).setSize(cw, DOCK_H);
      (d.zone.input?.hitArea as Phaser.Geom.Rectangle | undefined)?.setTo(0, 0, cw, DOCK_H);
    });
    const tw = Math.min(w - 16, 360);
    const tx = (w - tw) / 2;
    const tcw = tw / Math.max(1, this.modeTabs.length);
    const ty = y - TAB_H - 8;
    this.modeTabs.forEach((t, i) => {
      t.label.setPosition(tx + tcw * i + tcw / 2, ty + TAB_H / 2);
      t.zone.setPosition(tx + tcw * i, ty).setSize(tcw, TAB_H);
      (t.zone.input?.hitArea as Phaser.Geom.Rectangle | undefined)?.setTo(0, 0, tcw, TAB_H);
    });
  }

  private drawDock(on: boolean): void {
    if (this.target.kind === 'tutorial') this.dock[0]?.label.setText(this.mode === 'won' ? "TODAY'S COURSE" : 'SKIP PRACTICE');
    for (const d of this.dock) {
      d.icon.setVisible(on);
      d.label.setVisible(on);
      if (d.zone.input) d.zone.input.enabled = on;
    }
    for (const t of this.modeTabs) {
      t.label.setVisible(on);
      if (t.zone.input) t.zone.input.enabled = on;
    }
    if (!on || this.dock.length === 0) return;
    const g = this.hud;
    const w = vw(this);
    const h = vh(this);
    const n = this.dock.length;
    const dw = Math.min(w - 16, n === 1 ? 240 : 96 * n);
    const x0 = (w - dw) / 2;
    const y = h - DOCK_H - 10;
    g.fillStyle(0x0b0e2a, 0.88).fillRoundedRect(x0, y, dw, DOCK_H, 18);
    g.lineStyle(1, 0xffffff, 0.08).strokeRoundedRect(x0, y, dw, DOCK_H, 18);
    const cw = dw / n;
    this.dock.forEach((d, i) => {
      if (i > 0) g.fillStyle(0xffffff, 0.07).fillRect(x0 + cw * i, y + 12, 1, DOCK_H - 24);
      if (d.accent !== null) g.fillStyle(d.accent, 0.12).fillRoundedRect(x0 + cw * i + 4, y + 4, cw - 8, DOCK_H - 8, 14);
      // a red dot: something is waiting for you there (today's reward)
      if (d.badge?.()) {
        const bx = d.icon.x + 16;
        const by = d.icon.y - 12;
        g.fillStyle(0x0b0e2a, 1).fillCircle(bx, by, 8);
        g.fillStyle(0xff5a5f, 1).fillCircle(bx, by, 6);
      }
    });
    if (this.modeTabs.length) {
      const tw = Math.min(w - 16, 360);
      const tx = (w - tw) / 2;
      const tcw = tw / this.modeTabs.length;
      const ty = y - TAB_H - 8;
      g.fillStyle(0x0b0e2a, 0.88).fillRoundedRect(tx, ty, tw, TAB_H, TAB_H / 2);
      this.modeTabs.forEach((t, i) => {
        if (t.on) g.fillStyle(0x2fe0b0, 1).fillRoundedRect(tx + tcw * i + 3, ty + 3, tcw - 6, TAB_H - 6, (TAB_H - 6) / 2);
      });
    }
  }

  // ---------------------------------------------------------------- baked art

  /** Distant skyline layers, baked once into tiling textures and scrolled for parallax. */
  private bakeLayers(): void {
    const R = mulberry32(this.course.seed ^ 0xfa4);
    const specs = [
      { key: 'layer-far', h: 260, factor: 0.08, anchor: 0.8, body: this.city.farBuilding, win: this.city.farWindow, min: 40, max: 200, wmin: 30, wmax: 70, lit: 0.25 },
      { key: 'layer-mid', h: 320, factor: 0.22, anchor: 0.92, body: this.city.midBuilding, win: this.city.midWindow, min: 70, max: 280, wmin: 50, wmax: 110, lit: 0.22 },
    ];
    for (const sp of specs) {
      const key = `${sp.key}-${this.course.seed}-${this.theme.id}`;
      if (this.textures.exists(key)) {
        const sprite = this.add.tileSprite(0, 0, vw(this), sp.h, key).setOrigin(0, 1);
        this.layers.push({ sprite, factor: sp.factor, h: sp.h, anchor: sp.anchor });
        continue;
      }
      const g = this.add.graphics();
      let x = 0;
      while (x < LAYER_W) {
        const bw = Math.min(sp.wmin + R() * (sp.wmax - sp.wmin), LAYER_W - x);
        const bh = sp.min + R() * (sp.max - sp.min);
        const top = sp.h - bh;
        g.fillStyle(sp.body, 1).fillRect(x, top, bw, bh);
        if (R() < 0.3) g.fillRect(x + bw * 0.3, top - 10 - R() * 14, bw * 0.4, 14); // rooftop block
        if (R() < 0.35) {
          const ax = x + bw * (0.2 + R() * 0.6);
          g.lineStyle(2, sp.body, 1).lineBetween(ax, top, ax, top - 18 - R() * 26);
        }
        for (let wy = top + 10; wy < sp.h - 6; wy += 14)
          for (let wx = x + 6; wx < x + bw - 8; wx += 10)
            if (R() < sp.lit) g.fillStyle(sp.win, 0.5 + R() * 0.5).fillRect(wx, wy, 4, 6);
        x += bw + 2 + R() * 10;
      }
      bake(this, g, key, LAYER_W, sp.h);
      g.destroy();
      const sprite = this.add.tileSprite(0, 0, vw(this), sp.h, key).setOrigin(0, 1);
      this.layers.push({ sprite, factor: sp.factor, h: sp.h, anchor: sp.anchor });
    }
  }

  /** Buildings, hazards, gates and street are static: bake them into chunk textures once. */
  private bakeWorld(): void {
    const c = this.course;
    if (this.endless) {
      // endless: chunks are baked as the city grows (streamEndless); decor is per building
      const seed = c.seed;
      this.decor = (bi) => {
        const R = mulberry32((seed ^ Math.imul(bi + 1, 0x2c1b3c6d)) >>> 0);
        return { lit: R(), kind: Math.floor(R() * 5), at: R() };
      };
      this.chunkWorld = `e${seed}-${this.theme.id}`;
      this.dropOtherSkyChunks();
      for (let i = 0; i < KEEP_CHUNKS; i++) this.ensureChunk(i);
      return;
    }
    const R = mulberry32(c.seed ^ 0x51ed);
    const n = Math.ceil((c.end + 2 * CHUNK_W) / CHUNK_W);
    const lit = c.buildings.map(() => R());
    const props = c.buildings.map(() => ({ kind: Math.floor(R() * 5), at: R() }));
    this.decor = (bi) => ({ lit: lit[bi] ?? 0, kind: props[bi]?.kind ?? 0, at: props[bi]?.at ?? 0 });

    // Community levels all have seed 0, so their chunks are keyed by the layout itself;
    // otherwise a later test run would reuse the buildings baked for an earlier version.
    const seeded = this.target.kind === 'daily' || this.target.kind === 'mode';
    const world = seeded ? `${c.seed}` : `lv${hashString(JSON.stringify([c.end, c.buildings, c.spikes]))}`;
    if (!seeded) {
      for (const k of this.textures.getTextureKeys()) if (k.startsWith('chunk-lv') && !k.startsWith(`chunk-${world}-`)) this.textures.remove(k);
    }
    this.chunkWorld = `${world}-${this.theme.id}`;
    this.dropOtherSkyChunks();
    for (let i = 0; i < n; i++) this.ensureChunk(i);
  }

  /** Chunk textures baked for a sky you no longer use are just memory: free them. */
  private dropOtherSkyChunks(): void {
    for (const k of this.textures.getTextureKeys())
      if (k.startsWith('chunk-') && !k.includes(`-${this.theme.id}-`)) this.textures.remove(k);
  }

  private chunkX(i: number): number {
    return -CHUNK_W + i * CHUNK_W;
  }

  /** Shows chunk i, baking its texture first if this session has not yet. */
  private ensureChunk(i: number): void {
    if (this.chunkMap.has(i)) return;
    const x0 = this.chunkX(i);
    const key = `chunk-${this.chunkWorld}-${i}`;
    if (!this.textures.exists(key)) this.paintChunk(key, x0);
    const img = this.add.image(x0, CHUNK_TOP, key).setOrigin(0, 0).setDepth(-1);
    this.chunks.push(img);
    this.chunkMap.set(i, img);
    if (this.live) {
      this.skyCam.ignore(img);
      this.hudCam.ignore(img);
    }
  }

  /**
   * Endless: keep building the city ahead of the player (one zone per frame at most), bake
   * the chunk textures just ahead of the camera (one per frame), and free the ones far away.
   */
  private streamEndless(): void {
    const e = this.endless;
    if (!e) return;
    const view = this.worldCam.worldView;
    const first = Math.floor((view.x - 200 + CHUNK_W) / CHUNK_W);
    const last = Math.floor((view.right + 1600 + CHUNK_W) / CHUNK_W);
    // one heavy job per frame (a zone or a chunk), so phones don't stutter
    let busy = false;
    if (!e.broken && e.readyX < this.p.x + 3 * ZONE_W) {
      e.next();
      busy = true;
    } else if (!e.broken && this.mode !== 'run' && e.readyX < IDLE_ZONES * ZONE_W && !this.idleZoneQueued) {
      // between runs, build the city further ahead (one zone per frame, after the frame), so a
      // long run rarely has to stop and build a zone mid-swing
      this.idleZoneQueued = true;
      setTimeout(() => {
        this.idleZoneQueued = false;
        if (this.live && this.mode !== 'run' && this.endless === e && !e.broken) e.next();
      }, 0);
    }
    for (let i = Math.max(0, first); i <= last && !busy && this.queuedChunk < 0; i++) {
      if (this.chunkMap.has(i)) continue;
      if (this.chunkX(i) + CHUNK_W + 120 > e.readyX) break; // the city is not final that far yet
      // Baking a chunk inside the game loop stalls the renderer (40-60 ms on a laptop);
      // in its own task between frames it takes 1-5 ms. So do it right after this frame.
      this.queuedChunk = i;
      setTimeout(() => this.bakeQueued(), 0);
      break;
    }
    for (const [i, img] of this.chunkMap) {
      if (i < KEEP_CHUNKS || (i >= first - 1 && i <= last + 1)) continue;
      this.dropChunk(i, img);
    }
  }

  private idleZoneQueued = false;

  private bakeQueued(): void {
    const i = this.queuedChunk;
    if (i < 0 || !this.live || !this.sys.isActive()) return;
    this.queuedChunk = -1;
    this.ensureChunk(i);
  }

  private dropChunk(i: number, img: Phaser.GameObjects.Image): void {
    img.destroy();
    this.chunkMap.delete(i);
    this.chunks = this.chunks.filter((c) => c !== img);
    const key = `chunk-${this.chunkWorld}-${i}`;
    if (this.textures.exists(key)) this.textures.remove(key);
  }

  private paintChunk(key: string, x0: number): void {
    const c = this.course;
    const g = this.add.graphics();
    g.translateCanvas(-x0, -CHUNK_TOP); // generateTexture ignores the object transform

    // street: sidewalk + road + lamps
    g.fillStyle(this.city.sidewalk, 1).fillRect(x0 - 2, VIEW_H, CHUNK_W + 4, 14);
    g.fillStyle(this.city.street, 1).fillRect(x0 - 2, VIEW_H + 14, CHUNK_W + 4, CHUNK_TOP + CHUNK_H - VIEW_H);
    for (let lx = Math.ceil(x0 / 180) * 180; lx < x0 + CHUNK_W; lx += 180) {
      g.fillStyle(THEME.lamp, 0.07).fillEllipse(lx, VIEW_H + 2, 46, 14);
      g.fillStyle(THEME.lamp, 0.9).fillRect(lx - 2, VIEW_H + 2, 4, 3);
      for (let k = 0; k < 6; k++) g.fillStyle(0x8a93c0, 0.35).fillRect(lx + 40 + k * 18, VIEW_H + 30, 10, 2);
    }

    c.buildings.forEach((b, bi) => {
      if (b.x > x0 + CHUNK_W || b.x + b.w + DEPTH_X < x0) return;
      // side face (extruded to the right) and roof face (extruded up)
      g.fillStyle(this.city.buildingSide, 1);
      fillPoly(g, [
          { x: b.x + b.w, y: b.y },
          { x: b.x + b.w + DEPTH_X, y: b.y + DEPTH_Y },
          { x: b.x + b.w + DEPTH_X, y: VIEW_H },
          { x: b.x + b.w, y: VIEW_H },
        ]);
      g.fillStyle(this.city.roofTop, 1);
      fillPoly(g, [
          { x: b.x, y: b.y },
          { x: b.x + DEPTH_X, y: b.y + DEPTH_Y },
          { x: b.x + b.w + DEPTH_X, y: b.y + DEPTH_Y },
          { x: b.x + b.w, y: b.y },
        ]);
      // rooftop prop on the roof face
      const pr = this.decor(bi);
      const px = b.x + 8 + pr.at * Math.max(0, b.w - 30);
      const py = b.y + DEPTH_Y * 0.5;
      if (pr.kind === 0) {
        // water tank
        g.fillStyle(this.city.prop, 1).fillRect(px + 2, py - 4, 2, 5).fillRect(px + 12, py - 4, 2, 5);
        g.fillStyle(this.city.prop, 1).fillRoundedRect(px, py - 16, 16, 13, 3);
        g.fillStyle(this.city.buildingEdge, 0.6).fillRect(px, py - 12, 16, 1.5);
      } else if (pr.kind === 1) {
        // antenna with warning light
        g.lineStyle(2, this.city.prop, 1).lineBetween(px + 6, py, px + 6, py - 26);
        g.lineStyle(1.5, this.city.prop, 1).lineBetween(px + 1, py - 16, px + 11, py - 16);
        g.fillStyle(THEME.propLight, 0.25).fillCircle(px + 6, py - 27, 6);
        g.fillStyle(THEME.propLight, 1).fillCircle(px + 6, py - 27, 2);
      } else if (pr.kind === 2) {
        // AC units
        g.fillStyle(this.city.prop, 1).fillRect(px, py - 7, 12, 7).fillRect(px + 15, py - 7, 10, 7);
        g.lineStyle(1, this.city.buildingEdge, 0.6).strokeCircle(px + 6, py - 3.5, 2.4);
      }
      // front face
      g.fillStyle(this.city.building, 1).fillRect(b.x, b.y, b.w, b.h);
      g.fillStyle(this.city.buildingEdge, 1).fillRect(b.x, b.y, b.w, 2.5);
      g.fillStyle(0xffffff, 0.04).fillRect(b.x, b.y, 3, b.h);
      // windows, with a soft glow on lit ones
      const WR = mulberry32((c.seed + bi * 7919) >>> 0);
      const density = 0.15 + pr.lit * 0.5;
      for (let wy = b.y + 14; wy < VIEW_H - 10; wy += 22) {
        for (let wx = b.x + 9; wx < b.x + b.w - 12; wx += 16) {
          const on = WR() < density;
          if (on) g.fillStyle(this.city.window, 0.12).fillRect(wx - 3, wy - 3, 13, 16);
          g.fillStyle(on ? this.city.window : this.city.windowOff, on ? 0.9 : 1).fillRect(wx, wy, 7, 10);
        }
      }
      // ground shading: buildings get darker toward the street (fake ambient occlusion)
      for (let k = 0; k < 6; k++) g.fillStyle(0x000000, 0.06).fillRect(b.x, VIEW_H - 18 * (k + 1), b.w, 18 * (k + 1));
    });

    for (const s of c.spikes) {
      if (s.x > x0 + CHUNK_W || s.x + s.w + DEPTH_X < x0) continue;
      if (s.y < 0) {
        // hanging hazard: billboard with depth, spikes along the bottom edge
        const bottom = s.y + s.h;
        g.fillStyle(0x16081c, 1);
        fillPoly(g, [
            { x: s.x + s.w, y: s.y },
            { x: s.x + s.w + DEPTH_X * 0.6, y: s.y + DEPTH_Y * 0.6 },
            { x: s.x + s.w + DEPTH_X * 0.6, y: bottom - 10 + DEPTH_Y * 0.6 },
            { x: s.x + s.w, y: bottom - 10 },
          ]);
        g.fillStyle(THEME.hazardBody, 1).fillRect(s.x, s.y, s.w, s.h - 10);
        for (let y = s.y; y < bottom - 10; y += 18) g.fillStyle(THEME.hazardStripe, 0.35).fillRect(s.x, y, s.w, 6);
        g.fillStyle(THEME.spike, 0.18).fillRect(s.x - 4, bottom - 14, s.w + 8, 16);
        g.fillStyle(THEME.spike, 1);
        const teeth = Math.max(2, Math.round(s.w / 9));
        const tw = s.w / teeth;
        for (let k = 0; k < teeth; k++) g.fillTriangle(s.x + k * tw, bottom - 10, s.x + (k + 1) * tw, bottom - 10, s.x + (k + 0.5) * tw, bottom);
      } else {
        // spiked roof (with a warning glow)
        g.fillStyle(THEME.spike, 0.15).fillRect(s.x - 2, s.y - 4, s.w + 4, s.h + 4);
        g.fillStyle(THEME.spike, 1);
        const teeth = Math.max(2, Math.round(s.w / 10));
        const tw = s.w / teeth;
        for (let k = 0; k < teeth; k++) g.fillTriangle(s.x + k * tw, s.y + s.h, s.x + (k + 1) * tw, s.y + s.h, s.x + (k + 0.5) * tw, s.y);
      }
    }

    // endless: a dashed gate at every zone boundary
    if (this.endless) {
      for (let zx = Math.ceil(x0 / ZONE_W) * ZONE_W; zx < x0 + CHUNK_W; zx += ZONE_W) {
        if (zx <= 0) continue;
        for (let y = -120; y < VIEW_H; y += 24) g.fillStyle(0x2fe0b0, 0.3).fillRect(zx - 1.5, y, 3, 12);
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

    bake(this, g, key, CHUNK_W, CHUNK_H);
    g.destroy();
  }

  // ---------------------------------------------------------------- per-frame drawing

  /** 0 = sunset at the start line, 1 = deep night at the finish. */
  private nightness(pos: Pt): number {
    if (this.course.twist === 'blackout') return 1;
    if (this.endless) return clamp(pos.x / (ZONE_W * ENDLESS_NIGHT_ZONES), 0, 1);
    return clamp(pos.x / this.course.end, 0, 1);
  }

  private drawSky(pos: Pt): void {
    const w = vw(this);
    const h = vh(this);
    const g = this.sky;
    const view = this.worldCam.worldView;
    const vy = (this.camY - (BAND_TOP + BAND_BOTTOM) / 2) * this.zoom;
    const f = this.nightness(pos);
    const sky = skyAt(f, this.theme.keys);
    g.clear();
    g.fillGradientStyle(sky.top, sky.top, sky.bottom, sky.bottom, 1);
    g.fillRect(0, 0, w, h);

    // setting sun (first half of the run)
    const sunT = smooth(0, 0.5, f);
    if (sunT < 1 && this.theme.sun) {
      const sx = w * 0.22;
      const sy = lerp(h * 0.5, h * 0.95, sunT) - vy * 0.04;
      g.fillStyle(0xffb45c, 0.12 * (1 - sunT)).fillCircle(sx, sy, 110);
      g.fillStyle(0xffc878, 0.2 * (1 - sunT)).fillCircle(sx, sy, 64);
      g.fillStyle(0xffd08a, 1 - sunT * 0.6).fillCircle(sx, sy, 34);
    }

    // stars (twinkle) and moon, barely moving
    const R = mulberry32(0x5ca7);
    const t = this.time.now / 1000;
    for (let i = 0; i < 70; i++) {
      const sx = (R() * (w + 200) - view.x * 0.02) % (w + 200);
      const sy = R() * h * 0.55 - vy * 0.03;
      const tw = (0.35 + 0.35 * Math.sin(t * (1 + R() * 2) + i)) * smooth(0.25, 0.75, f);
      g.fillStyle(THEME.star, tw).fillRect(sx < 0 ? sx + w + 200 : sx, sy, 1.6, 1.6);
    }
    // rising moon (second half of the run)
    const moonT = smooth(0.3, 0.85, f);
    if (moonT > 0 && this.theme.moon) {
      const mx = w * 0.78 - view.x * 0.01;
      const my = lerp(h * 0.62, h * 0.16, moonT) - vy * 0.04;
      g.fillStyle(THEME.moon, 0.05 * moonT).fillCircle(mx, my, 70);
      g.fillStyle(THEME.moon, 0.08 * moonT).fillCircle(mx, my, 44);
      g.fillStyle(THEME.moon, moonT).fillCircle(mx, my, 24);
      g.fillStyle(sky.top, 0.12 * moonT).fillCircle(mx - 7, my - 4, 5).fillCircle(mx + 6, my + 7, 3.5);
    }

    this.drawSkyFx(g, w, h, f, vy);

    // horizon haze
    g.fillGradientStyle(sky.haze, sky.haze, sky.haze, sky.haze, 0, 0, 0.55, 0.55);
    g.fillRect(0, h * 0.45, w, h * 0.55);

    for (const l of this.layers) {
      l.sprite.tilePositionX = view.x * l.factor;
      // whole pixels only: at a fractional y the tile's wrapped bottom row (solid buildings)
      // bleeds into its top edge and draws a thin dark line across the sky
      l.sprite.y = Math.round(h * l.anchor - vy * l.factor * 0.6);
    }
  }

  /** Your sky's signature effect behind the skyline: northern lights or a neon grid. */
  private drawSkyFx(g: Phaser.GameObjects.Graphics, w: number, h: number, f: number, vy: number): void {
    const t = this.time.now / 1000;
    const view = this.worldCam.worldView;
    if (this.theme.fx === 'aurora') {
      const colors = [0x3dffb0, 0x48d6ff, 0xb46bff];
      colors.forEach((c, k) => {
        const base = h * (0.16 + k * 0.07) - vy * 0.03;
        for (let x = 0; x < w; x += 6) {
          const wave = Math.sin(x * 0.012 + t * 0.6 + k * 1.7 + view.x * 0.0004) * 22 + Math.sin(x * 0.031 + t * 0.9 + k) * 8;
          const a = (0.1 + 0.07 * Math.sin(x * 0.02 + t + k)) * (0.7 + 0.3 * f);
          g.fillStyle(c, a).fillRect(x, base + wave, 6, 46 + k * 10);
        }
      });
    } else if (this.theme.fx === 'grid') {
      // a glowing perspective grid under a striped sun
      const hz = h * 0.62 - vy * 0.04;
      g.lineStyle(1.5, 0xff2e88, 0.35);
      for (let i = 1; i < 9; i++) {
        const y = hz + (i * i * (h - hz)) / 64;
        g.lineBetween(0, y, w, y);
      }
      const shift = (view.x * 0.6) % 60;
      for (let x = -w; x < w * 2; x += 60) g.lineBetween(w / 2 + (x - shift - w / 2) * 0.25, hz, x - shift, h);
    }
  }

  private shadowY(x: number): number {
    let y = VIEW_H;
    for (const b of this.course.buildings) if (x >= b.x && x <= b.x + b.w && b.y < y) y = b.y;
    return y;
  }

  private drawDynamic(pos: Pt, alpha: number, dt: number): void {
    const g = this.dyn;
    const c = this.course;
    const p = this.p;
    const tick = p.tick;
    const view = this.worldCam.worldView;
    const now = this.time.now / 1000;
    g.clear();

    // player shadow on the roof or street below
    if (this.mode !== 'dead') {
      const sy = this.shadowY(pos.x);
      const d = sy - pos.y;
      if (d > 0) {
        const k = clamp(1 - d / 420, 0.1, 1);
        g.fillStyle(0x000000, 0.35 * k).fillEllipse(pos.x + 4, sy + DEPTH_Y * 0.4, 26 * k + 6, 6 * k + 2);
      }
    }

    // daily extras: wind, falling billboards, moving hazards, pickups, effects
    for (const wz of c.winds) if (wz.x < view.right + 40 && wz.x + wz.w > view.x - 40) drawWind(g, wz, now, view.y - 40, view.bottom + 40);
    c.drops.forEach((d, i) => {
      if (d.x < view.right + 80 && d.x + d.w > view.x - 80) drawDrop(g, d, p.dropTicks[i] ?? -1, tick, now);
    });
    for (const m of c.movers) if (Math.abs(m.x - (view.x + view.width / 2)) < view.width / 2 + m.amp + m.len + 80) drawMover(g, m, tick, now);
    // floods (water level from when you entered) and colour gates
    (c.floods ?? []).forEach((f, i) => {
      if (f.x1 < view.x - 40 || f.x0 > view.right + 40) return;
      drawFlood(g, f, floodLevel(f, p.floodTicks[i] ?? -1, tick), view.x - 40, view.right + 40, now);
    });
    for (const gt of c.gates ?? []) if (gt.x > view.x - 40 && gt.x < view.right + 40) drawGate(g, gt, p.color, view.y - 40, view.bottom + 40, now);
    // Skywriter: the shape's outline, then its dots (painted ones stay)
    let lastPaint: Pickup | null = null;
    c.pickups.forEach((k) => {
      if (k.kind !== 'paint') return;
      if (lastPaint && Math.abs(k.x - view.x - view.width / 2) < view.width) g.lineStyle(2, 0xffffff, 0.12).lineBetween(lastPaint.x, lastPaint.y, k.x, k.y);
      lastPaint = k;
    });
    c.pickups.forEach((k, i) => {
      if (k.x < view.x - 40 || k.x > view.right + 40) return;
      if (k.kind === 'paint') return drawPaint(g, k, p.picked.includes(i), now);
      if (p.picked.includes(i)) return;
      if (k.kind === 'cat') return drawCat(g, k, now);
      drawPickup(g, k, now, this.record.starsFound.includes(i));
    });
    this.drawEffects(g);
    this.drawFlags(g, view);

    // ghosts (par in gold, your best in your own look)
    const ghostTick = this.mode === 'ready' ? 0 : tick;
    const pose = (facing: number) => ({ tilt: 0, facing, holding: false, t: now });
    const par = this.ghostsOff ? null : this.ghostAt(this.parPath, ghostTick, alpha);
    if (par) drawSwinger(g, PAR_LOOK, par.x, par.y, pose(1), FIGURE_SCALE, 0.3);
    this.others.forEach((o, i) => {
      if (this.ghostsOff) {
        this.tagTexts[i]?.setVisible(false);
        return;
      }
      const q = this.ghostAt(o.path, ghostTick, alpha);
      if (q) drawSwinger(g, this.viewLook(o.look, o.username), q.x, q.y, pose(1), FIGURE_SCALE, 0.35);
      const tag = this.tagTexts[i];
      if (tag) {
        const on = !!q && this.mode !== 'dead' && q.x > view.x && q.x < view.right;
        tag.setVisible(on);
        if (q && on) tag.setText(o.challenge ? `👻 ${o.username}` : o.rival ? `rival · #${o.rank} ${o.username}` : `#${o.rank} ${o.username}`).setPosition((q.x - view.x) * this.zoom, (q.y - view.y) * this.zoom - 24 * this.zoom);
      }
    });
    const best = this.ghostsOff ? null : this.ghostAt(this.bestPath, ghostTick, alpha);
    if (best) drawSwinger(g, this.look, best.x, best.y, pose(1), FIGURE_SCALE, 0.4);

    // hooks: little lantern drones with spinning rotors and a glow
    for (const h of c.hooks) {
      const hx = hookX(h, tick);
      if (hx < view.x - 60 || hx > view.right + 60) continue;
      if (h.amp) g.lineStyle(2, THEME.hook, 0.15).lineBetween(h.bx - h.amp, h.y, h.bx + h.amp, h.y);
      g.fillStyle(THEME.hook, 0.07).fillCircle(hx, h.y, 26);
      g.fillStyle(THEME.hook, 0.12).fillCircle(hx, h.y, 15);
      g.fillStyle(THEME.drone, 1).fillRoundedRect(hx - 9, h.y - 13, 18, 5, 2);
      const spin = Math.abs(Math.sin(now * 30 + hx));
      g.lineStyle(1.5, THEME.hookRing, 0.6).lineBetween(hx - 9 - 6 * spin, h.y - 14, hx - 9 + 6 * spin, h.y - 14);
      g.lineBetween(hx + 9 - 6 * spin, h.y - 14, hx + 9 + 6 * spin, h.y - 14);
      g.lineStyle(1.5, THEME.drone, 1).lineBetween(hx, h.y - 8, hx, h.y - 4);
      if (h.color !== undefined) {
        // colour hook: grabbing it makes you this colour
        const col = GATE_COLORS[h.color] ?? THEME.hook;
        g.fillStyle(col, 0.2).fillCircle(hx, h.y, 17);
        g.lineStyle(3, col, 1).strokeCircle(hx, h.y, 10);
        drawColorShape(g, h.color, hx, h.y, 5);
      } else {
        g.fillStyle(THEME.hook, 1).fillCircle(hx, h.y, 5.5);
        g.lineStyle(2, THEME.hookRing, 0.7).strokeCircle(hx, h.y, 8.5);
      }
    }

    // reachable options: ◀ high · ● auto · ▶ far
    const pulse = 0.5 + 0.5 * Math.sin(this.time.now / 180);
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
          const colr = kind === 'high' ? THEME.markerHigh : THEME.markerFar;
          g.lineStyle(2.5, colr, 0.95).strokeCircle(hx, h.y, 14);
          const dir = kind === 'high' ? -1 : 1;
          const ty = h.y - 26;
          g.fillStyle(colr, 1).fillTriangle(hx + dir * 7, ty, hx - dir * 4, ty - 6, hx - dir * 4, ty + 6);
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

    // trail, rope, player
    const speed01 = clamp(Math.hypot(p.vx, p.vy) / MAX_SPEED, 0, 1);
    drawTrail(g, this.runLook(), this.trail, speed01);
    const hook = c.hooks[p.hook];
    const hookPt = hook ? { x: hookX(hook, tick), y: hook.y } : null;
    if (hookPt && this.mode === 'run') {
      if (this.flow >= 3) {
        // the rope glows hotter the longer your flow
        const k = Math.min(1, (this.flow - 2) / 8);
        g.lineStyle(7 + k * 5, 0x7cf7d4, 0.12 + k * 0.18).lineBetween(pos.x, pos.y, hookPt.x, hookPt.y);
      }
      drawRope(g, this.runLook(), pos, hookPt);
    }

    if (this.mode === 'dead') {
      const t = Math.min(1, (this.time.now - this.endedAt) / 300);
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        g.fillStyle(k % 2 ? THEME.player : THEME.playerTrim, 1 - t).fillCircle(
          pos.x + Math.cos(a) * 36 * t,
          pos.y + Math.sin(a) * 36 * t,
          4 * (1 - t) + 1,
        );
      }
    } else {
      // body tilts toward the hook when holding, leans into the motion when flying
      const target = hookPt
        ? Math.atan2(hookPt.x - pos.x, pos.y - hookPt.y)
        : clamp(p.vx / 1400, -0.45, 0.45) + clamp(p.vy / 2400, -0.3, 0.3) * Math.sign(p.vx || 1);
      this.tilt = lerp(this.tilt, target, 1 - Math.exp(-dt * (hookPt ? 30 : 8)));
      drawSwinger(g, this.runLook(), pos.x, pos.y, { tilt: this.tilt, facing: p.vx >= 0 ? 1 : -1, holding: !!hookPt, t: now }, FIGURE_SCALE);
      if (p.color >= 0) {
        // your colour: an aura and its shape above your head
        const col = GATE_COLORS[p.color] ?? 0xffffff;
        g.lineStyle(3, col, 0.8).strokeCircle(pos.x, pos.y - 4, 20);
        g.fillStyle(0x0b0e1c, 0.85).fillCircle(pos.x, pos.y - 36, 7.5);
        drawColorShape(g, p.color, pos.x, pos.y - 36, 4.5);
      }
      if (p.power?.id === 'shield' && (p.charges > 0 || p.invuln > 0)) {
        const flash = p.invuln > 0 ? 0.5 + 0.5 * Math.sin(now * 30) : 0;
        g.lineStyle(2, 0xff6ec7, 0.35 + flash * 0.5).strokeCircle(pos.x, pos.y - 4, 24 + flash * 3);
        g.fillStyle(0xff6ec7, 0.07 + flash * 0.12).fillCircle(pos.x, pos.y - 4, 24);
      }
    }
  }

  /** Endless: flags in the city at your best distance and today's #1. */
  private drawFlags(g: Phaser.GameObjects.Graphics, view: Phaser.Geom.Rectangle): void {
    this.bestTag.setVisible(false);
    if (!this.endless) return;
    const flags: { x: number; color: number; label: string | null }[] = [];
    const lead = this.endlessServer?.top[0];
    if (lead && lead.username !== this.endlessServer?.username) flags.push({ x: lead.score * 10 + 60, color: 0xff6ec7, label: null });
    if (this.record.bestMaxX > 0) flags.push({ x: this.record.bestMaxX, color: 0xffd84a, label: `YOUR BEST · ${metres(this.record.bestMaxX)} m` });
    for (const f of flags) {
      if (f.x < view.x - 40 || f.x > view.right + 40) continue;
      const top = -90;
      g.lineStyle(3, f.color, 0.9).lineBetween(f.x, VIEW_H, f.x, top);
      g.fillStyle(f.color, 0.12).fillRect(f.x - 10, top, 20, VIEW_H - top);
      g.fillStyle(f.color, 1).fillTriangle(f.x, top, f.x + 34, top + 11, f.x, top + 22);
      if (f.label) {
        const sx = (f.x - view.x) * this.zoom;
        const sy = Math.max(132, (top - view.y) * this.zoom - 6); // stay below the HUD band
        this.bestTag.setText(f.label).setPosition(sx, sy).setVisible(this.mode !== 'ready');
      }
    }
  }

  private ghostAt(path: Pt[], tick: number, alpha: number): Pt | null {
    if (path.length === 0) return null;
    const i = Math.min(path.length - 1, Math.max(0, tick));
    const a = path[i]!;
    const b = path[Math.min(path.length - 1, i + 1)]!;
    return { x: lerp(a.x, b.x, alpha), y: lerp(a.y, b.y, alpha) };
  }

  /** Foreground: power lines and poles scrolling faster than the world, plus street haze. */
  private drawForeground(): void {
    const g = this.fore;
    const w = vw(this);
    const h = vh(this);
    const view = this.worldCam.worldView;
    g.clear();
    // searchlights sweeping the sky (surprise)
    const st = (this.time.now - this.searchAt) / 3500;
    if (st >= 0 && st < 1) {
      const fade = Math.sin(st * Math.PI);
      for (let k = 0; k < 2; k++) {
        const ang = -Math.PI / 2 + Math.sin(st * 6 + k * 2) * 0.5;
        const bx = w * (0.3 + k * 0.4);
        const ex = bx + Math.cos(ang) * h * 1.2;
        const ey = h + Math.sin(ang) * h * 1.2;
        g.fillStyle(0xfff1c9, 0.08 * fade).fillTriangle(bx, h, ex - 60, ey, ex + 60, ey);
      }
    }
    if (this.theme.fx === 'rain') {
      const t = this.time.now / 1000;
      g.lineStyle(1.2, 0xbfc8ff, 0.28);
      for (let i = 0; i < 70; i++) {
        const x = ((i * 97.3 + t * 90 - view.x * 0.9 * this.zoom) % (w + 40) + w + 40) % (w + 40) - 20;
        const y = ((i * 53.7 + t * 900) % (h + 40)) - 20;
        g.lineBetween(x, y, x - 4, y + 16);
      }
    } else if (this.theme.fx === 'snow') {
      const t = this.time.now / 1000;
      for (let i = 0; i < 60; i++) {
        const x = ((i * 89.1 + Math.sin(t + i) * 18 - view.x * 0.5 * this.zoom) % (w + 20) + w + 20) % (w + 20) - 10;
        const y = ((i * 61.3 + t * (40 + (i % 5) * 12)) % (h + 20)) - 10;
        g.fillStyle(0xffffff, 0.35 + (i % 3) * 0.15).fillCircle(x, y, 1.2 + (i % 3) * 0.6);
      }
    }
    const warm = this.theme.id === 'sunset' ? 1 - smooth(0, 0.55, this.nightness({ x: this.camX, y: 0 })) : 0;
    if (warm > 0) g.fillStyle(0xff8a5c, 0.04 * warm).fillRect(0, 0, w, h);
    // a light street haze only: more washed the whole bottom of the screen out on phones
    g.fillGradientStyle(THEME.haze, THEME.haze, THEME.haze, THEME.haze, 0, 0, 0.16, 0.16);
    g.fillRect(0, h * 0.72, w, h * 0.28);

    const factor = 1.45;
    const spacing = 700;
    const off = (view.x * this.zoom * factor) % spacing;
    const poleTop = h * 0.82;
    g.lineStyle(1.5, 0x05060f, 0.75);
    for (let k = -1; k < w / spacing + 2; k++) {
      const x = k * spacing - off;
      g.fillStyle(0x05060f, 0.9).fillRect(x - 4, poleTop, 8, h - poleTop);
      g.fillRect(x - 22, poleTop + 6, 44, 4);
      // sagging cables to the next pole
      for (const dy of [8, 18]) {
        const x2 = x + spacing;
        g.beginPath();
        g.moveTo(x - 20, poleTop + dy);
        for (let s = 1; s <= 12; s++) {
          const u = s / 12;
          g.lineTo(lerp(x - 20, x2 - 20, u), poleTop + dy + Math.sin(u * Math.PI) * 26);
        }
        g.strokePath();
      }
    }
    // elevated train racing past in the foreground (surprise)
    const tt = (this.time.now - this.trainAt) / 2600;
    if (tt >= 0 && tt < 1) {
      const carW = 150;
      const cars = 5;
      const ty = h * 0.9;
      const x = w + 40 - tt * (w + cars * (carW + 8) + 80);
      g.fillStyle(0x05060f, 0.95).fillRect(0, ty + 30, w, 8);
      for (let k = 0; k < cars; k++) {
        const cx = x + k * (carW + 8);
        if (cx > w || cx + carW < 0) continue;
        g.fillStyle(0x10132e, 1).fillRoundedRect(cx, ty - 6, carW, 36, 6);
        g.fillStyle(0xff5a5f, 1).fillRect(cx, ty + 18, carW, 3);
        for (let wx = cx + 10; wx < cx + carW - 14; wx += 18) g.fillStyle(0xffd36e, 0.85).fillRect(wx, ty + 2, 11, 10);
      }
    }
  }

  private drawHud(pos: Pt): void {
    const w = vw(this);
    const h = vh(this);
    const g = this.hud;
    const c = this.course;
    const p = this.p;
    g.clear();

    // scrim so the HUD stays readable over hazards
    g.fillGradientStyle(THEME.skyTop, THEME.skyTop, THEME.skyTop, THEME.skyTop, 0.85, 0.85, 0, 0);
    g.fillRect(0, 0, w, 110);

    // timer / attempts / section
    const e = this.endless;
    this.timerText.setText(e ? `${metres(this.mode === 'ready' ? 0 : Math.max(pos.x, p.maxX))} m` : fmt(this.mode === 'ready' ? 0 : p.tick));
    // one quiet line under the clock: your best and the next thing to chase (no attempt count)
    const line: string[] = [];
    if (e) {
      if (this.record.bestMaxX > 0) line.push(`best ${metres(this.record.bestMaxX)} m`);
      if (this.mode === 'run') line.push(`${fmt(p.tick)}s`);
    } else if (this.target.kind === 'daily') {
      const par = this.daily.parTicks;
      const best = this.record.bestScore;
      const medal = best !== null ? medalFor(best, par) : null;
      const next = medal === 'gold' ? null : medal === 'silver' ? 'gold' : 'silver';
      if (best !== null && medal) line.push(`best ${fmt(best)} ${MEDAL_EMOJI[medal]}`);
      line.push(next ? `${MEDAL_EMOJI[next]} ${fmt(medalTarget(next, par))}` : `par ${fmt(par)}`);
    } else {
      if (this.record.bestScore !== null) line.push(`best ${fmt(this.record.bestScore)}`);
      if (this.daily.parTicks > 0) line.push(`${this.target.kind === 'level' ? 'creator' : 'par'} ${fmt(this.daily.parTicks)}`);
    }
    this.attemptText.setText(line.join('  ·  '));
    const tg = this.target;
    if (tg.kind === 'mode') {
      this.sectionText.setText(`${MODE_INFO[tg.mode].name}\nLevel ${tg.index + 1} of ${LEVELS_PER_MODE}`);
    } else if (tg.kind === 'daily') {
      const lvl = sectionIndexAt(c, Math.max(0, pos.x));
      this.sectionText.setText(`Level ${lvl + 1} · ${sectionAt(c, Math.max(0, pos.x))}`);
    } else if (tg.kind === 'endless') {
      const z = zoneOf(Math.max(0, pos.x));
      this.sectionText.setText(`Endless · Zone ${z + 1}\n${zoneName(z)}`);
    } else if (tg.kind === 'level') this.sectionText.setText(`${tg.info.name}\nby u/${tg.info.creator}`);
    else this.sectionText.setText(tg.kind === 'tutorial' ? 'Practice' : 'Test run');
    this.sectionText.setAlign('right');
    this.starText.setText(this.mode === 'ready' ? '' : `★ ${p.stars}`).setVisible(this.mode !== 'ready' && p.stars > 0);
    // the power you carry (Endless and levels)
    const pw = this.mode === 'run' ? p.power : tg.kind === 'endless' || tg.kind === 'level' || tg.kind === 'mode' ? equippedPower() : null;
    if (pw) {
      const info = POWER_INFO[pw.id];
      const left = this.mode === 'run' ? p.charges : powerCharges(pw);
      const pips = pw.id === 'dash' || pw.id === 'shield' ? ` ${'●'.repeat(left)}${'○'.repeat(Math.max(0, powerCharges(pw) - left))}` : ` Lv${pw.level}`;
      this.powerText
        .setText(`${info.icon} ${info.name.toUpperCase()}${pips}${this.mode === 'run' ? '' : `  ·  ${POWER_HOW[pw.id]}`}`)
        .setBackgroundColor(`#${info.color.toString(16).padStart(6, '0')}33`)
        .setVisible(true);
    } else this.powerText.setVisible(tg.kind === 'endless' && this.mode !== 'run').setText('⚡ no power · tap to pick one').setBackgroundColor('#ffffff14');
    this.starText.setY(this.powerText.visible ? this.powerText.y + 26 : this.powerText.y);
    const chal = tg.kind === 'daily' && this.mode !== 'run' && !this.watch && this.challenges.length > 0;
    this.chalBtn.setVisible(chal);
    if (chal) {
      const g = this.challenges[this.chalIdx];
      this.chalBtn
        .setText(g ? `👻 Racing u/${g.username} · ${fmt(g.score)}s  ▸` : `👻 Race a challenger (${this.challenges.length})  ▸`)
        .setBackgroundColor(g ? '#b98cff66' : '#b98cff33')
        .setPosition(this.powerText.x, this.powerText.y);
    }
    if (tg.kind === 'mode' && this.modeLv && this.modeLv.total > 0 && this.mode !== 'ready') {
      const lv = this.modeLv;
      const have = MODE_INFO[tg.mode].goal === 'paint' ? p.paints : p.cats;
      const target = have >= lv.three ? '★★★' : have >= lv.two ? `★★ · ★★★ at ${lv.three}` : `★★ at ${lv.two}`;
      this.starText.setText(`${MODE_INFO[tg.mode].goal === 'paint' ? '✎' : '🐱'} ${have}/${lv.total}  ${target}`).setVisible(true);
    }

    // progress bar
    const pad = Math.max(14, Math.min(24, w * 0.04));
    const bx = pad;
    const bw = w - pad * 2;
    const by = pad;
    const zone0 = e ? zoneOf(Math.max(0, pos.x)) * ZONE_W : 0;
    const X = (x: number): number => bx + clamp(e ? (x - zone0) / ZONE_W : x / c.end, 0, 1) * bw;
    g.fillStyle(0xffffff, 0.12).fillRoundedRect(bx, by, bw, 6, 3);
    for (const s of c.sections.slice(1)) g.fillStyle(0xffffff, 0.25).fillRect(bx + s.from * bw, by - 2, 1, 10);
    const grave = this.server?.graveyard ?? [];
    if (grave.length) {
      const max = Math.max(...grave.map((b) => b.n));
      for (const b of grave) g.fillStyle(0xff5a5f, 0.15 + 0.6 * (b.n / max)).fillRect(X(b.x), by - 3, Math.max(2, X(b.x + 100) - X(b.x)), 12);
    } else for (const d of this.daily.noisy.deaths) g.fillStyle(0xff5a5f, 0.12).fillRect(X(d) - 1, by - 3, 2, 12);
    for (const d of this.record.deaths.slice(-60)) if (!e || (d >= zone0 && d < zone0 + ZONE_W)) g.fillStyle(0xff3355, 0.9).fillRect(X(d) - 1, by - 4, 2, 14);
    if (this.record.bestMaxX > 0 && (!e || (this.record.bestMaxX >= zone0 && this.record.bestMaxX < zone0 + ZONE_W)))
      g.fillStyle(THEME.ghostBest, 1).fillTriangle(X(this.record.bestMaxX), by + 9, X(this.record.bestMaxX) - 5, by + 16, X(this.record.bestMaxX) + 5, by + 16);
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
        const ang = Math.atan2(hk.y - view.centerY, hk.x - view.centerX);
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        g.fillStyle(THEME.hook, 0.9).fillTriangle(sx + ca * 10, sy + sa * 10, sx - sa * 7 - ca * 6, sy + ca * 7 - sa * 6, sx + sa * 7 - ca * 6, sy - ca * 7 - sa * 6);
      }
    }

    this.splitText.setVisible(this.time.now < this.splitUntil);
    this.drawDarkness(pos);
    this.drawBanner();
    this.drawLevelMap();
    const tw = TWIST_INFO[c.twist];
    if (tg.kind === 'daily') {
      const feat = featureFor(this.day);
      const wd = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'][new Date(`${this.day}T00:00:00Z`).getUTCDay()]!;
      if (feat === 'rooftops') {
        this.twistText.setText(`TODAY'S TWIST · ${tw.title.toUpperCase()}`).setBackgroundColor(`#${tw.color.toString(16).padStart(6, '0')}`);
        this.twistBlurb.setText(tw.blurb);
      } else {
        this.twistText.setText(`${SECTION_INFO[feat].day.toUpperCase()} ${wd} · ${tw.title.toUpperCase()}`).setBackgroundColor(`#${tw.color.toString(16).padStart(6, '0')}`);
        this.twistBlurb.setText(`${SECTION_INFO[feat].blurb} ${tw.blurb}`);
      }
    } else if (tg.kind === 'mode' && this.modeLv) {
      const lv = this.modeLv;
      const info = MODE_INFO[tg.mode];
      const best = levelStars(tg.mode, tg.index);
      this.twistText.setText(`${info.name.toUpperCase()} · LEVEL ${tg.index + 1}${lv.shape ? ` · ${lv.shape.toUpperCase()}` : ''}`).setBackgroundColor(`#${info.color.toString(16).padStart(6, '0')}`);
      const goal =
        info.goal === 'paint'
          ? `Swing through the dots to paint the ${lv.shape}. ★★ at ${lv.two} dots, ★★★ at ${lv.three}.`
          : info.goal === 'cats'
            ? `🐱 ★★ save ${lv.two}  ·  ★★★ save all ${lv.three}`
            : `★★ under ${fmt(lv.two)}s  ·  ★★★ under ${fmt(lv.three)}s`;
      this.twistBlurb.setText(`${goal}${best ? `  ·  best ${'★'.repeat(best)}${'☆'.repeat(3 - best)}` : ''}`);
    } else if (tg.kind === 'endless') {
      this.twistText.setText('ENDLESS · HOW FAR CAN YOU GO?').setBackgroundColor('#2fe0b0');
      this.twistBlurb.setText(
        this.record.bestMaxX > 0
          ? `Your best today: ${metres(this.record.bestMaxX)} m. Same city for everyone, new one every day.`
          : 'The city never ends. It just gets meaner. Same city for everyone today.',
      );
    } else if (tg.kind === 'level') {
      const st = tg.info.stats;
      this.twistText.setText(`COMMUNITY LEVEL · ${tg.info.name.toUpperCase()}`).setBackgroundColor('#ffd84a');
      this.twistBlurb.setText(
        `by u/${tg.info.creator} · ${st.players} ${st.players === 1 ? 'player' : 'players'}` +
          (st.attempts ? ` · ${Math.round((st.clears / st.attempts) * 100)}% of runs clear it` : ' · be the first to try it'),
      );
    } else if (tg.kind === 'tutorial') {
      this.twistText.setText('PRACTICE RUN · 30 SECONDS').setBackgroundColor('#2fe0b0');
      this.twistBlurb.setText('Learn the swing by doing it. The game slows down whenever it is time to act.');
    } else {
      this.twistText.setText('TEST RUN').setBackgroundColor('#2fe0b0');
      this.twistBlurb.setText('Finish your level once to unlock Publish.');
    }
    this.twistText.setVisible(this.mode === 'ready');
    // keep the start screen quiet: the daily and endless speak for themselves
    this.twistBlurb.setVisible(this.mode === 'ready' && tg.kind !== 'daily' && tg.kind !== 'endless');
    const popT = (this.time.now - this.popAt) / 700;
    this.popText.setVisible(popT < 1).setAlpha(1 - popT).setY(h * 0.22 - popT * 30);
    const fl = this.mode === 'run' && this.flow >= 3;
    const bump = 1 + 0.25 * clamp(1 - (this.time.now - this.flowAt) / 180, 0, 1);
    this.flowText.setVisible(fl).setText(`FLOW ×${this.flow}`).setScale(bump).setPosition(w / 2, 96);
    const starsPanel = this.mode === 'won' && tg.kind === 'mode' && !this.watch && !!this.modeLv;
    this.drawDock(this.mode === 'ready' || (tg.kind === 'tutorial' && this.mode !== 'run'));
    const pad2 = Math.max(14, Math.min(24, w * 0.04));
    const gearOn = this.mode === 'ready' && !this.watch && tg.kind !== 'tutorial' && tg.kind !== 'test';
    this.gearBtn.setPosition(w - pad2, pad2 + 8).setVisible(gearOn);
    this.helpBtn.setPosition(w - pad2 - this.gearBtn.width - 8, pad2 + 8).setVisible(gearOn);
    // the level name sits left of ⚙ between runs; daily start screen: the twist chip says it
    this.sectionText
      .setX(gearOn ? w - pad2 - this.gearBtn.width - this.helpBtn.width - 18 : w - pad2)
      .setVisible(!(tg.kind === 'daily' && this.mode === 'ready'));
    this.zoneLeft.setVisible(this.mode === 'run' && !this.watch);
    this.zoneRight.setVisible(this.mode === 'run' && !this.watch);
    const sv = this.server;
    const lead = sv?.top[0];
    this.serverText
      .setText(
        sv
          ? [
              lead ? `#1 today: ${lead.username} · ${fmt(lead.score)}s` : 'No one has finished today yet. Be first!',
              sv.me.rank ? `you're #${sv.me.rank} of ${sv.stats.players}` : '',
            ]
              .filter(Boolean)
              .join('  ·  ')
          : '',
      )
      .setVisible(this.mode === 'ready' && !!sv && tg.kind === 'daily');
    const es = this.endlessServer;
    if (tg.kind === 'endless' && es && this.mode === 'ready') {
      const lead = es.top[0];
      this.serverText
        .setText(
          (lead ? `#1 today: ${lead.username} · ${lead.score} m` : 'No one is on the board yet. Be first!') +
            `\n${es.players} ${es.players === 1 ? 'player' : 'players'}${es.me.rank ? ` · you're #${es.me.rank}` : ''}`,
        )
        .setVisible(true);
    }

    // messages
    this.fitMessage(h);
    this.hintText.setVisible(false);
    if (this.mode !== 'run' && this.msg.text) {
      // a soft panel behind the centre message so it reads over any background
      const mw = Math.min(w - 24, Math.max(this.msg.displayWidth, this.msg2.visible ? this.msg2.width : 0) + 40);
      const top = this.msg.y - this.msg.displayHeight / 2 - 14;
      let bottom = (this.msg2.visible && this.msg2.text ? this.msg2.y + this.msg2.height : this.msg.y + this.msg.displayHeight / 2) + 14;
      let cw = mw;
      if (this.retryBtn.visible) {
        // one card around the result and its buttons
        bottom = this.retryBtn.y + this.retryBtn.height / 2 + 18;
        cw = Math.min(w - 24, Math.max(mw, this.retryBtn.width + this.homeBtn.width + 12 + 40));
      }
      g.fillStyle(0x070a1f, this.retryBtn.visible ? 0.78 : 0.55).fillRoundedRect(w / 2 - cw / 2, top, cw, bottom - top, 18);
    }
    if (this.mode === 'ready') {
      const beat = 1 + 0.05 * Math.sin(this.time.now / 260);
      this.msg.setText('HOLD ANYWHERE').setScale(beat).setVisible(true);
      this.msg2
        .setText(
          tg.kind === 'tutorial'
            ? 'to start your practice run'
            : `to grab the glowing hook · let go to fly${w > 700 ? '\nSpace · ← higher hook · → farther hook' : ''}`,
        )
        // once you know the controls, the big HOLD is enough
        .setVisible(tg.kind === 'tutorial' || this.totalAttempts < 5);
    } else if (this.mode === 'dead' && tg.kind === 'tutorial') {
      this.msg.setText('Almost!').setScale(1).setVisible(true);
      const cause = { fell: 'You fell into the street.', spiked: 'Spikes!', wall: 'You hit a wall.', hit: 'You hit something moving.', crushed: 'Look out above!', gate: 'Wrong colour for that gate!', drowned: 'The flood caught you.', timeout: 'Out of time.' }[p.dead ?? 'fell'];
      this.msg2.setText(`${cause}\nTap to try again. The game slows down to help.`).setVisible(true);
    } else if (this.mode === 'won' && tg.kind === 'tutorial') {
      this.msg.setText("You've got it! ✓").setScale(1).setVisible(true);
      this.msg2.setText("Tap anywhere to play today's course.\nEveryone on Reddit gets the same one.").setVisible(true);
    } else if (this.mode === 'dead' && e) {
      this.msg.setScale(1);
      const m = metres(p.maxX);
      const best = metres(this.record.bestMaxX);
      const z = zoneOf(p.x);
      this.msg.setText(`${m} m`).setVisible(true);
      const cause = { fell: 'fell into the street', spiked: 'hit spikes', wall: 'hit a wall', hit: `hit a moving hazard`, crushed: 'flattened by a billboard', gate: 'wrong colour at a gate', drowned: 'caught by the flood', timeout: 'ran out of time' }[p.dead ?? 'fell'];
      this.msg2
        .setText(`${cause} in Zone ${z + 1} · ${zoneName(z)}\n${m >= best ? 'new best today!' : `best ${best} m`}\n${this.rankLine()}`.trimEnd())
        .setVisible(true);
    } else if (this.mode === 'dead') {
      this.msg.setScale(1);
      const pct = Math.round((p.maxX / c.end) * 100);
      const bestPct = Math.round((this.record.bestMaxX / c.end) * 100);
      this.msg.setText(tg.kind === 'daily' ? `Level ${sectionIndexAt(c, p.x) + 1} · ${pct}%` : `${pct}%`).setVisible(true);
      const cause = { fell: 'fell into the street', spiked: 'hit spikes', wall: 'hit a wall', hit: `hit a moving hazard`, crushed: 'flattened by a billboard', gate: 'wrong colour at a gate', drowned: 'caught by the flood', timeout: 'ran out of time' }[p.dead ?? 'fell'];
      this.msg2
        .setText(`${cause}${tg.kind === 'daily' ? ` in ${sectionAt(c, p.x)}` : ''}\nbest ${Math.min(100, bestPct)}%  ·  ${this.rankLine()}`.trimEnd().replace(/\s+·$/, ''))
        .setVisible(true);
    } else if (this.mode === 'won') {
      this.msg.setScale(1);
      const score = p.tick - p.stars * STAR_BONUS_TICKS;
      const d = score - this.daily.parTicks;
      const vs = tg.kind === 'test' ? '' : `  ·  ${d <= 0 ? '−' : '+'}${fmt(Math.abs(d))} vs ${tg.kind === 'level' ? 'creator' : 'par'}`;
      const medal = tg.kind === 'daily' ? medalFor(score, this.daily.parTicks) : null;
      const medalLine = medal
        ? `${MEDAL_EMOJI[medal]} ${medal === 'gold' ? 'Gold!' : medal === 'silver' ? `Silver · gold at ${fmt(medalTarget('gold', this.daily.parTicks))}s` : `Bronze · silver at ${fmt(medalTarget('silver', this.daily.parTicks))}s`}\n`
        : tg.kind === 'mode' && this.modeLv
          ? `${MODE_INFO[tg.mode].goal === 'paint' ? `✎ ${p.paints}/${this.modeLv.total} painted · ` : MODE_INFO[tg.mode].goal === 'cats' ? `🐱 ${p.cats}/${this.modeLv.total} saved · ` : ''}${this.runStars === 3 ? 'perfect!' : '↻ Retry for ★★★'}\n`
          : '';
      this.msg.setText(tg.kind === 'test' ? 'Cleared! ✓' : tg.kind === 'mode' ? `${'★'.repeat(this.runStars)}${'☆'.repeat(3 - this.runStars)}  ${fmt(p.tick)}s` : `${fmt(score)}s`).setVisible(true);
      this.msg2
        .setText(
          (tg.kind === 'daily' ? this.challengeLine(score) : '') +
            medalLine +
            (tg.kind === 'level' ? `${vs.replace('  ·  ', '')}\n` : '') +
            (tg.kind === 'test' ? 'Now you can publish it.\n' : '') +
            `${score === this.record.bestScore && tg.kind !== 'test' ? 'new best!\n' : ''}${this.rankLine()}${tg.kind === 'mode' ? (tg.index >= LEVELS_PER_MODE - 1 ? 'tap to finish the pack ▶' : `tap for level ${tg.index + 2} ▶`) : ''}`.trimEnd() +
            '',
        )
        .setVisible(true);
    } else {
      this.msg.setVisible(false);
      this.msg2.setVisible(false);
      if (this.totalAttempts < HINT_ATTEMPTS && this.target.kind !== 'tutorial') this.drawHints(pos);
    }
    this.drawStarsPanel(w, h, starsPanel);
    this.drawWatch(w, h);
    this.drawRelease(w);
    this.drawCoach(pos);
    const share = this.canShare();
    this.shareBtn.setVisible(share);
    if (share) {
      const st = this.shareState;
      this.shareBtn
        .setText(st === 'idle' || st === 'asking' ? '↗  Share my result' : st === 'sending' ? 'Sharing…' : st === 'done' ? 'Shared in the results thread ✓' : st === 'done-top' ? 'Posted in the comments ✓' : `Couldn't share: ${st}`)
        .setBackgroundColor(st.startsWith('done') ? '#2fe0b0' : st === 'idle' || st === 'asking' || st === 'sending' ? '#ffd84a' : '#ff8a8d')
        .setAlign('center')
        .setWordWrapWidth(w - 64)
        .setPosition(w / 2, this.msg2.y + this.msg2.height + 26);
    }
    const retry = (this.mode === 'dead' || (this.mode === 'won' && tg.kind !== 'mode')) && !this.watch && this.demoIdx < 0 && tg.kind !== 'tutorial';
    this.retryBtn.setVisible(retry);
    this.homeBtn.setVisible(retry);
    if (retry) {
      // the result card: result, (share), then Retry and Home side by side
      const below = share ? this.shareBtn.y + this.shareBtn.height : this.msg2.visible ? this.msg2.y + this.msg2.height : this.msg.y + this.msg.displayHeight / 2;
      const ready = this.time.now - this.endedAt >= RESTART_LOCK_MS;
      const y = below + 52;
      const gap = 12;
      const total = this.retryBtn.width + gap + this.homeBtn.width;
      this.homeBtn.setPosition(w / 2 - total / 2 + this.homeBtn.width / 2, y).setAlpha(ready ? 1 : 0.5);
      this.retryBtn.setPosition(w / 2 + total / 2 - this.retryBtn.width / 2, y).setAlpha(ready ? 1 : 0.5);
    }
  }

  /** After a mode clear: the stars you got, which goals you hit, and Redo / Next. */
  private drawStarsPanel(w: number, h: number, on: boolean): void {
    for (const t of [this.resTitle, this.resGoals, this.redoBtn, this.nextBtn]) t.setVisible(on);
    const tg = this.target;
    const lv = this.modeLv;
    if (!on || tg.kind !== 'mode' || !lv) return;
    this.msg.setVisible(false);
    this.msg2.setVisible(false);
    this.shareBtn.setVisible(false);
    const g = this.hud;
    const p = this.p;
    const info = MODE_INFO[tg.mode];
    const pw = Math.min(w - 32, 360);
    const ph = 400;
    const x0 = (w - pw) / 2;
    const y0 = Math.max(110, (h - ph) / 2 - 20);
    g.fillStyle(0x070a1f, 0.86).fillRoundedRect(x0, y0, pw, ph, 22);
    g.lineStyle(2, info.color, 0.7).strokeRoundedRect(x0, y0, pw, ph, 22);
    this.resTitle.setText(`${info.name} · Level ${tg.index + 1}`).setPosition(w / 2, y0 + 34);

    // three big stars, popping in one by one
    const age = this.time.now - this.endedAt;
    const shown = Math.min(this.runStars, Math.floor(Math.max(0, age - 250) / 320) + (age > 250 ? 1 : 0));
    if (shown > this.starsShown) {
      this.starsShown = shown;
      sfx.star();
      buzz(12);
    }
    const cy = y0 + 112;
    for (let i = 0; i < 3; i++) {
      const cx = w / 2 + (i - 1) * 84;
      const lift = i === 1 ? -12 : 0;
      const got = i < shown;
      const since = age - 250 - i * 320;
      const pop = got && !REDUCED_MOTION ? 1 + 0.35 * clamp(1 - since / 200, 0, 1) : 1;
      g.fillStyle(0x262c5e, 1);
      drawStarShape(g, cx, cy + lift, 34, 0);
      if (got) {
        g.fillStyle(0xffd84a, 0.25);
        drawStarShape(g, cx, cy + lift, 44 * pop, 0);
        g.fillStyle(0xffd84a, 1);
        drawStarShape(g, cx, cy + lift, 34 * pop, 0);
      }
    }

    // the three goals and whether you hit them
    const fmtGoal = (v: number): string => (info.goal === 'cats' ? `save ${v} 🐱` : info.goal === 'paint' ? `paint ${v} dots` : `under ${fmt(v)}s`);
    const got = info.goal === 'cats' ? p.cats : info.goal === 'paint' ? p.paints : p.tick;
    const meets = (t: number): boolean => (info.goal === 'time' ? got <= t : got >= t);
    const line = (ok: boolean, stars: string, text: string): string => `${ok ? '✓' : '✗'}  ${stars}  ${text}`;
    this.resGoals
      .setText(
        [
          line(true, '★', 'finish'),
          line(meets(lv.two), '★★', fmtGoal(lv.two)),
          line(meets(lv.three), '★★★', fmtGoal(lv.three)),
          '',
          `Your run: ${fmt(p.tick)}s${info.goal === 'cats' ? ` · ${p.cats}/${lv.total} 🐱` : ''}${this.runStars > this.prevBestStars && this.prevBestStars > 0 ? '  ·  new best!' : ''}`,
        ].join('\n'),
      )
      .setPosition(w / 2, y0 + 168);

    const last = tg.index >= LEVELS_PER_MODE - 1;
    this.nextBtn.setText(last ? 'Done  ✓' : 'Next  ▶');
    const by = y0 + ph - 46;
    const gap = 12;
    const total = this.redoBtn.width + this.nextBtn.width + gap;
    this.redoBtn.setPosition(w / 2 - total / 2 + this.redoBtn.width / 2, by);
    this.nextBtn.setPosition(w / 2 + total / 2 - this.nextBtn.width / 2, by);
  }

  /** Watching a board run: who it is, and what to do when it ends. */
  private drawWatch(w: number, h: number): void {
    const wt = this.watch;
    this.watchText.setVisible(!!wt && this.mode === 'run');
    if (!wt) return;
    const st = this.demoStep;
    if (st) {
      this.watchText
        .setText(`${st.title}\n${st.caption}\ntap to skip`)
        .setBackgroundColor(st.crash ? '#ff8a8d' : '#ffd84a')
        .setWordWrapWidth(w - 48)
        .setPosition(w / 2, h - 24);
      if (this.mode === 'run') return;
      this.msg.setScale(1).setText(st.crash ? 'CRASH!' : '✓ LIKE THAT').setVisible(true);
      this.msg2.setText(st.caption).setVisible(true);
      this.shareBtn.setVisible(false);
      return;
    }
    this.watchText.setBackgroundColor('#ffd84a');
    const pw = wt.power ? `  ·  ${POWER_INFO[wt.power.id].icon} ${POWER_INFO[wt.power.id].name}` : '';
    const who = `u/${wt.username}${wt.rank ? `  #${wt.rank}` : ''}${pw}`;
    this.watchText
      .setText(this.mode === 'run' ? `▶ WATCHING ${who}\ntap to stop` : `▶ ${who}`)
      .setWordWrapWidth(w - 48)
      .setPosition(w / 2, h - 24);
    if (this.mode === 'run') return;
    const p = this.p;
    const e = this.endless;
    this.msg.setScale(1).setText(e ? `${metres(p.maxX)} m` : p.finished ? `${fmt(p.tick - p.stars * STAR_BONUS_TICKS)}s` : 'Crashed').setVisible(true);
    const vs = !e && p.finished && this.daily.parTicks ? `\n${fmt(p.tick)}s${p.stars ? ` − ${p.stars}★` : ''} · ${this.perfects} perfect release${this.perfects === 1 ? '' : 's'}` : '';
    this.msg2.setText(`${who}${vs}\nTap to try it yourself`).setVisible(true);
    this.shareBtn.setVisible(false);
  }

  /**
   * How good a release was: the rope angle past straight-down on the forward upswing. Around
   * 36–53° throws you far and fast (the solver's par runs let go at ~44° almost every time);
   * earlier is flat, later is a high lob. Client-only feedback: it never changes the run.
   */
  private rateRelease(h: Course['hooks'][number], at: { x: number; y: number; vx: number; vy: number; tick: number }): void {
    if (this.target.kind === 'tutorial') return;
    const speed = Math.hypot(at.vx, at.vy);
    if (speed < 260) return; // a dangle or a let-go on a roof: nothing to rate
    const hx = hookX(h, at.tick);
    const angle = Math.atan2(at.x - hx, at.y - h.y); // 0 = straight down, + = ahead of the hook
    const rising = at.vy < 0 && at.vx > 0;
    let label: string;
    let color: string;
    if (!rising || angle < 0.35) {
      label = 'EARLY';
      color = THEME.hudMuted;
      this.perfectRun = 0;
    } else if (angle > 1.2) {
      label = 'LATE';
      color = THEME.hudMuted;
      this.perfectRun = 0;
    } else if (angle >= 0.62 && angle <= 0.92) {
      this.perfects++;
      this.perfectRun++;
      label = this.perfectRun >= 2 ? `PERFECT ×${this.perfectRun}` : 'PERFECT';
      color = '#7cf7d4';
      if (!this.watch) sfx.perfect(this.perfectRun);
    } else {
      label = 'GOOD';
      color = THEME.hud;
      this.perfectRun = 0;
    }
    this.releaseText.setText(label).setColor(color);
    this.releaseAt = this.time.now;
  }

  private drawRelease(w: number): void {
    const age = this.time.now - this.releaseAt;
    const on = this.mode === 'run' && age < 650;
    this.releaseText.setVisible(on);
    if (!on) return;
    const t = age / 650;
    const pop = REDUCED_MOTION ? 1 : 1 + 0.25 * Math.max(0, 1 - age / 120);
    this.releaseText.setAlpha(t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3).setScale(pop).setPosition(w / 2, this.flowText.visible ? 124 : 100);
  }

  // ---------------------------------------------------------------- events, levels, effects

  private rankLine(): string {
    const tg = this.target;
    if (tg.kind === 'test') return '';
    const powered = (r: { ranked?: boolean; openRank?: number | null }): string =>
      `⚡ #${r.openRank ?? '–'} with powers · fair board is power-free · `;
    if (tg.kind === 'mode') {
      const r = this.lastRun?.res;
      if (r?.ranked === false) return powered(r);
      return r && 'rank' in r && r.rank ? `rank #${r.rank} of ${r.players} · ` : '';
    }
    const user =
      tg.kind === 'level'
        ? tg.info.username
        : tg.kind === 'endless'
          ? this.endlessServer?.username
            : this.server
              ? this.server.username
              : undefined;
    if (user === undefined) return '';
    if (!user) return 'log in to Reddit to get ranked · ';
    const r = this.lastRun;
    if (!r || r.pending) return 'checking your run… · ';
    if (!r.res) return "couldn't save this run · ";
    if (r.res.ranked === false) return powered(r.res);
    return r.res.rank ? `rank #${r.res.rank} of ${r.res.players} · ` : '';
  }

  /** Per-tick bookkeeping after stepping: pickups, level changes, visual surprises. */
  private runEvents(): void {
    const p = this.p;
    const c = this.course;
    const now = this.time.now;
    while (this.seenPicked < p.picked.length) {
      const k = c.pickups[p.picked[this.seenPicked++]!];
      if (!k) continue;
      if (k.kind === 'paint') {
        sfx.paint(p.paints);
        continue;
      }
      if (k.kind === 'cat') {
        this.effects.push({ kind: 'burst', x: k.x, y: k.y, start: now, color: 0xffa94d });
        this.popText.setText(`🐱 SAVED! ${p.cats}`).setColor('#ffc078');
        this.popAt = now;
        sfx.cat();
        buzz(12);
        continue;
      }
      this.effects.push({ kind: 'burst', x: k.x, y: k.y, start: now, color: k.kind === 'star' ? 0xffd84a : 0x2fe0b0 });
      this.popText.setText(k.kind === 'star' ? `★ −0.5s` : 'BOOST!').setColor(k.kind === 'star' ? THEME.gold : THEME.good);
      if (k.kind === 'star') {
        sfx.star();
        buzz(10);
      }
      else sfx.boost();
      this.popAt = now;
    }
    const lvl = this.endless ? zoneOf(Math.max(0, p.x)) : sectionIndexAt(c, Math.max(0, p.x));
    if (lvl > this.level) {
      this.level = lvl;
      this.bannerAt = now;
      sfx.level();
      if (!this.endless && !this.watch && this.journeyOn()) journeyProgress(lvl / c.sections.length, `level_${lvl + 1}`);
    }
    // endless: passing your best distance today is worth a celebration
    if (this.endless && !this.passedBest && this.record.bestMaxX > 400 && p.x > this.record.bestMaxX) {
      this.passedBest = true;
      sfx.newBest();
      this.popText.setText('NEW BEST!').setColor(THEME.gold);
      this.popAt = now;
      for (let k = 0; k < 4; k++)
        this.effects.push({ kind: 'firework', x: p.x + 140 + k * 80, y: -30 - (k % 2) * 90, start: now + k * 200, color: [0xffd84a, 0x2fe0b0, 0xff6ec7, 0x7c4dff][k]! });
    }
    c.events.forEach((e, i) => {
      if (this.fired.has(i) || p.x < e.x) return;
      this.fired.add(i);
      if (e.kind === 'fireworks') {
        sfx.firework();
        for (let k = 0; k < 4; k++)
          this.effects.push({
            kind: 'firework',
            x: p.x + 160 + k * 90,
            y: -40 - (k % 2) * 90,
            start: now + k * 260,
            color: [0xff6ec7, 0xffd84a, 0x2fe0b0, 0x7c4dff][k]!,
          });
      } else if (e.kind === 'train') this.trainAt = now;
      else this.searchAt = now;
    });
    this.effects = this.effects.filter((f) => now - f.start < 1600);
  }

  private drawEffects(g: Phaser.GameObjects.Graphics): void {
    const now = this.time.now;
    for (const f of this.effects) {
      const t = (now - f.start) / (f.kind === 'burst' ? 450 : 1400);
      if (t < 0 || t > 1) continue;
      const n = f.kind === 'burst' ? 10 : 22;
      const rad = (f.kind === 'burst' ? 34 : 90) * Math.sqrt(t);
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2;
        const drop = f.kind === 'firework' ? t * t * 40 : 0;
        g.fillStyle(k % 3 ? f.color : 0xffffff, 1 - t).fillCircle(f.x + Math.cos(a) * rad, f.y + Math.sin(a) * rad + drop, f.kind === 'burst' ? 2.5 : 2);
      }
      if (f.kind === 'burst') {
        g.fillStyle(f.color, 0.8 * (1 - t));
        drawStarShape(g, f.x, f.y - t * 20, 6 * (1 - t), t * 3);
      }
    }
  }

  /** Big "LEVEL 3 / FIRST SPIKES" banner when entering a level. */
  private drawBanner(): void {
    const t = (this.time.now - this.bannerAt) / 1400;
    const on = this.mode === 'run' && t >= 0 && t < 1;
    this.bannerSmall.setVisible(on);
    this.bannerBig.setVisible(on);
    if (!on) return;
    const s = this.course.sections[this.level];
    const a = t < 0.15 ? t / 0.15 : t > 0.75 ? (1 - t) / 0.25 : 1;
    const slide = (1 - Math.min(1, t / 0.15)) * 40;
    const small = this.endless ? `ZONE ${this.level + 1} · ${(this.level * ZONE_W) / 10} m` : `LEVEL ${this.level + 1} OF ${this.course.sections.length}`;
    const big = this.endless ? zoneName(this.level) : (s?.name ?? '');
    this.bannerSmall.setText(small).setAlpha(a).setX(vw(this) / 2 + slide);
    this.bannerBig.setText(big.toUpperCase()).setAlpha(a).setX(vw(this) / 2 - slide);
  }

  /** Level map: six levels as nodes on a path, with cleared state and stars found. */
  private mapShown(): boolean {
    return false; // the result card is just the result, Retry and Home (the map was too busy)
  }

  /** Level map centre line: just above the dock and mode switch. */
  private mapY(): number {
    return vh(this) - DOCK_H - 10 - (this.modeTabs.length ? TAB_H + 8 : 0) - 92;
  }

  /**
   * Keeps the centre message (and the share button) clear of the level map and the dock:
   * moves it up first, and if it still doesn't fit, hides the map.
   */
  private fitMessage(h: number): void {
    const base = h * 0.48;
    if (this.mode === 'run' || !this.msg.visible) {
      this.msg.setY(base);
      this.msg2.setY(base + 26);
      return;
    }
    // keep the card (message, share, Retry / Home) on screen and above the dock
    const share = this.shareBtn.visible ? this.shareBtn.height + 26 : 0;
    const buttons = this.retryBtn.visible ? 52 + 40 : 0;
    const height = this.msg.displayHeight / 2 + 26 + (this.msg2.visible ? this.msg2.height : 0) + share + buttons + 14;
    const dockOn = this.mode === 'ready' || this.target.kind === 'tutorial';
    const bottom = h - 16 - (dockOn ? DOCK_H + 10 + (this.modeTabs.length ? TAB_H + 8 : 0) : 0);
    const minY = 118 + this.msg.displayHeight / 2;
    const y = Math.max(minY, Math.min(base, bottom - height));
    this.msg.setY(y);
    this.msg2.setY(y + 26);
  }

  private drawLevelMap(): void {
    const show = this.mapShown();
    this.mapCaption.setVisible(show);
    for (const t of [...this.mapNums, ...this.mapStars]) t.setVisible(show);
    if (!show) return;
    const g = this.hud;
    const c = this.course;
    const w = vw(this);
    const n = c.sections.length;
    const mw = Math.min(w - 84, 460);
    const x0 = (w - mw) / 2;
    const y = this.mapY();
    const bestX = this.record.bestMaxX;
    const finished = this.record.bestScore !== null;
    const levelEnd = (i: number): number => (c.sections[i + 1]?.from ?? 1) * c.end;
    const cleared = (i: number): boolean => finished || bestX >= levelEnd(i);
    let current = c.sections.findIndex((_, i) => !cleared(i));
    if (current < 0) current = n;
    const pulse = 0.5 + 0.5 * Math.sin(this.time.now / 220);

    const pos = (i: number): { x: number; y: number } => ({ x: x0 + (mw * i) / (n - 1), y: y + (i % 2 ? 10 : -10) });
    g.fillStyle(THEME.skyTop, 0.55).fillRoundedRect(x0 - 22, y - 44, mw + 44, 108, 18);
    for (let i = 0; i < n - 1; i++) {
      const a = pos(i);
      const b = pos(i + 1);
      g.lineStyle(4, cleared(i) ? 0x2fe0b0 : 0xffffff, cleared(i) ? 0.9 : 0.15).lineBetween(a.x, a.y, b.x, b.y);
    }
    c.sections.forEach((s, i) => {
      const q = pos(i);
      const done = cleared(i);
      const isCur = i === current;
      if (isCur) g.fillStyle(0xffd84a, 0.18 + pulse * 0.2).fillCircle(q.x, q.y, 24);
      g.fillStyle(done ? 0x2fe0b0 : isCur ? 0xffd84a : 0x262c5e, 1).fillCircle(q.x, q.y, 16);
      if (!done && !isCur) g.lineStyle(2, 0xffffff, 0.2).strokeCircle(q.x, q.y, 16);
      this.mapNums[i]?.setText(`${i + 1}`).setPosition(q.x, q.y).setColor(done || isCur ? '#0b0e1c' : THEME.hudMuted);
      const from = s.from * c.end;
      const to = levelEnd(i);
      const stars = c.pickups.map((k, idx) => ({ k, idx })).filter(({ k }) => k.kind === 'star' && k.x >= from && k.x < to);
      const found = stars.filter(({ idx }) => this.record.starsFound.includes(idx)).length;
      this.mapStars[i]?.setText(stars.length ? `★ ${found}/${stars.length}` : '').setPosition(q.x, q.y + 20);
    });
    const totalStars = c.pickups.filter((k) => k.kind === 'star').length;
    const next = c.sections[current];
    this.mapCaption
      .setText(
        (next ? `Next: Level ${current + 1} · ${next.name}` : 'All cleared! Chase par') + `  ·  ★ ${this.record.starsFound.length}/${totalStars}`,
      )
      .setPosition(w / 2, y + 50)
      .setWordWrapWidth(w - 40);
  }

  /** Blackout twist: darkness everywhere except a pool of light around the player. */
  private makeDarkness(): Phaser.GameObjects.Image | null {
    if (this.course.twist !== 'blackout') return null;
    const key = 'blackout-light';
    if (!this.textures.exists(key)) {
      const size = 512;
      const tex = this.textures.createCanvas(key, size, size);
      const ctx = tex?.getContext();
      if (!tex || !ctx) return null;
      const grad = ctx.createRadialGradient(size / 2, size / 2, 30, size / 2, size / 2, size / 2);
      grad.addColorStop(0, 'rgba(3,4,12,0)');
      grad.addColorStop(0.55, 'rgba(3,4,12,0.55)');
      grad.addColorStop(1, 'rgba(3,4,12,0.88)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
      tex.refresh();
    }
    return this.add.image(0, 0, key);
  }

  private drawDarkness(pos: Pt): void {
    if (!this.dark) return;
    const view = this.worldCam.worldView;
    const sx = (pos.x - view.x) * this.zoom;
    const sy = (pos.y - view.y) * this.zoom;
    const scale = (Math.max(vw(this), vh(this)) * 0.9) / 512;
    this.dark.setPosition(sx, sy).setScale(scale);
    const half = 256 * scale;
    const w = vw(this);
    const h = vh(this);
    const g = this.fore;
    g.fillStyle(0x03040c, 0.88);
    g.fillRect(0, 0, w, Math.max(0, sy - half));
    g.fillRect(0, sy + half, w, Math.max(0, h - sy - half));
    g.fillRect(0, sy - half, Math.max(0, sx - half), half * 2);
    g.fillRect(sx + half, sy - half, Math.max(0, w - sx - half), half * 2);
    // hooks keep a faint glow through the dark (drawn on the HUD layer, above the darkness)
    const c = this.course;
    const hg = this.hud;
    for (const hk of c.hooks) {
      const hx = (hookX(hk, this.p.tick) - view.x) * this.zoom;
      const hy = (hk.y - view.y) * this.zoom;
      if (hx < -20 || hx > w + 20) continue;
      hg.fillStyle(THEME.hook, 0.25).fillCircle(hx, hy, 10 * this.zoom);
      hg.fillStyle(THEME.hook, 0.9).fillCircle(hx, hy, 3.5 * this.zoom);
    }
  }

  /** Practice run: the tip for this part of the course, and a big prompt + finger at the right moment. */
  private drawCoach(pos: Pt): void {
    const tut = this.target.kind === 'tutorial';
    const tip = tut ? [...TUTORIAL_TIPS].reverse().find((t) => this.p.x >= t.x) : undefined;
    this.tipText.setText(tip?.text ?? '').setVisible(tut && this.mode === 'run' && !!tip);
    if (this.mode === 'ready') {
      // a finger pressing down, just above the dock: "hold anywhere"
      const g = this.hud;
      const pulse = 0.5 + 0.5 * Math.sin(this.time.now / 200);
      const fx = vw(this) / 2;
      const fy = this.msg2.y + this.msg2.height + 34;
      g.fillStyle(0xffffff, 0.08 + pulse * 0.18).fillCircle(fx, fy + 12, 22 + pulse * 10);
      g.fillStyle(0xffffff, 0.95).fillRoundedRect(fx - 8, fy - 12 + pulse * 6, 16, 36, 8);
      return;
    }
    if (!tut || this.mode !== 'run' || !this.prompt) return;
    const view = this.worldCam.worldView;
    const toScreen = (x: number, y: number): Pt => ({ x: (x - view.x) * this.zoom, y: (y - view.y) * this.zoom });
    const c = this.course;
    const p = this.p;
    const g = this.hud;
    const pulse = 0.5 + 0.5 * Math.sin(this.time.now / 110);
    let at: Pt;
    let label: string;
    if (this.prompt === 'hold') {
      const h = c.hooks[hookOptions(c, p).auto];
      at = h ? toScreen(hookX(h, p.tick), h.y) : toScreen(pos.x, pos.y);
      label = 'HOLD!';
      g.lineStyle(4, 0xffd84a, 0.6 + pulse * 0.4).strokeCircle(at.x, at.y, (22 + pulse * 8) * this.zoom);
    } else if (this.prompt === 'release') {
      at = toScreen(pos.x, pos.y);
      label = 'LET GO!';
    } else {
      at = toScreen(pos.x, pos.y);
      label = 'TAP TO HOP!';
    }
    this.hintText
      .setText(label)
      .setColor(this.prompt === 'release' ? THEME.good : THEME.gold)
      .setFontSize(26 + pulse * 4)
      .setPosition(at.x, at.y - 46 * this.zoom - 10)
      .setVisible(true);
    // a finger at the bottom of the screen: down = hold, up = let go
    const fx = vw(this) / 2;
    const fy = vh(this) - 120;
    const down = this.prompt !== 'release';
    g.fillStyle(0xffffff, down ? 0.18 + pulse * 0.2 : 0.1).fillCircle(fx, fy + 10, down ? 34 : 26);
    g.fillStyle(0xffffff, 0.95).fillRoundedRect(fx - 9, fy - 14 + (down ? 8 : -6), 18, 40, 9);
  }

  /** First attempts only: "Hold!" near the target, "Let go!" on the upswing. */
  private drawHints(pos: Pt): void {
    const p = this.p;
    const c = this.course;
    const view = this.worldCam.worldView;
    const toScreen = (x: number, y: number): Pt => ({ x: (x - view.x) * this.zoom, y: (y - view.y) * this.zoom });
    if (p.hook === -1) {
      const h = c.hooks[hookOptions(c, p).auto];
      if (!h && p.onRoof && !this.holding) {
        const s = toScreen(pos.x, pos.y - 34);
        this.hintText.setText('Tap to hop!').setColor(THEME.gold).setPosition(s.x, s.y).setVisible(true);
      } else if (h && !this.holding) {
        const s = toScreen(hookX(h, p.tick), h.y - 34);
        this.hintText.setText('Hold!').setColor(THEME.gold).setPosition(s.x, s.y).setVisible(true);
      }
    } else if (this.holding) {
      const h = c.hooks[p.hook]!;
      const a = Math.atan2(p.x - hookX(h, p.tick), p.y - h.y);
      if (a > 0.55 && p.vy < 0) {
        const s = toScreen(pos.x, pos.y - 30);
        this.hintText.setText('Let go!').setColor(THEME.good).setPosition(s.x, s.y).setVisible(true);
      }
    }
  }
}
