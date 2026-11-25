import * as Phaser from 'phaser';
import { lp, uiCamera, vh, vw } from '../game/view';
import type { LeaderboardResponse, LeaderboardRow } from '../../shared/api';
import { POWER_INFO } from '../../shared/wallet';
import { DEFAULT_LOOK } from '../../shared/swinger';
import { fetchEndlessBoard, fetchLeaderboard, fetchLevelBoard, fetchModeBoard, fetchWatch, fetchWeeklyBoard, reportArt } from '../game/api';
import type { WatchRef } from '../game/api';
import { MODE_INFO, bossName, isModeId, weekOf } from '../../shared/sim';
import type { ModeId } from '../../shared/sim';
import { hideArtist, loadHiddenArtists, loadHideArt, saveHideArt } from '../game/storage';
import { drawSwinger } from '../game/swingerDraw';
import { FONT, THEME } from '../game/theme';
import { sfx } from '../game/sfx';

const ROW_H = 54;
const fmt = (ticks: number): string => (ticks / 120).toFixed(2);

export class Leaderboard extends Phaser.Scene {
  private board: LeaderboardResponse | null = null;
  private status: 'loading' | 'ready' | 'offline' = 'loading';
  private g!: Phaser.GameObjects.Graphics;
  private title!: Phaser.GameObjects.Text;
  private sub!: Phaser.GameObjects.Text;
  private back!: Phaser.GameObjects.Text;
  private hideBtn!: Phaser.GameObjects.Text;
  private rowTexts: Phaser.GameObjects.Text[][] = [];
  private scroll = 0;
  private drag: { y: number; scroll: number } | null = null;
  private hideArt = false;
  private levelId: string | null = null;
  private endless = false;
  private weekly = false;
  private modeRef: { mode: ModeId; index: number } | null = null;
  private hiddenArtists: string[] = [];
  /** ⚑ report buttons, one per row (null where there's no drawing to report) */
  private flags: (Phaser.GameObjects.Text | null)[] = [];
  /** boards that allow powers: false = fair (power-free runs only), true = with powers */
  private open = false;
  private tabs: Phaser.GameObjects.Text[] = [];
  private watching: string | null = null;
  private watchFail = '';

  constructor() {
    super('Leaderboard');
  }

  create(data?: { levelId?: string; endless?: boolean; weekly?: boolean; mode?: string; index?: number; open?: boolean }): void {
    this.open = data?.open === true;
    this.watching = null;
    this.watchFail = '';
    this.levelId = data?.levelId ?? null;
    this.endless = data?.endless === true;
    this.weekly = data?.weekly === true;
    this.modeRef = isModeId(data?.mode) && typeof data?.index === 'number' ? { mode: data.mode, index: data.index } : null;
    this.board = null;
    this.status = 'loading';
    this.scroll = 0;
    this.rowTexts = [];
    this.hideArt = loadHideArt();
    this.hiddenArtists = loadHiddenArtists();
    this.flags = [];
    const res = Math.min(window.devicePixelRatio || 1, 2);
    const text = (size: number, color: string, weight = '700'): Phaser.GameObjects.Text =>
      this.add.text(0, 0, '', { fontFamily: FONT, fontSize: `${size}px`, color, fontStyle: weight }).setResolution(res).setDepth(3);
    this.cameras.main.setBackgroundColor(THEME.skyTop)
    uiCamera(this.cameras.main);
    this.cameras.main.fadeIn(160, 11, 14, 28);
    this.g = this.add.graphics().setDepth(1);
    this.title = text(24, THEME.hud, '800').setText(
      this.levelId
        ? 'Fastest on this level'
        : this.endless
          ? 'Endless · farthest today'
          : this.weekly
            ? `⚔ ${bossName(weekOf(new Date().toISOString().slice(0, 10)))} · this week`
            : this.modeRef
              ? `${MODE_INFO[this.modeRef.mode].name} ${this.modeRef.index + 1} · fastest`
              : "Today's fastest",
    );
    this.sub = text(13, THEME.hudMuted, '600');
    this.back = text(16, '#0b0e1c', '800').setText('◀ Back').setPadding(20, 12, 20, 12).setBackgroundColor('#ffd84a').setDepth(5);
    this.hideBtn = text(13, THEME.hud, '700').setPadding(12, 10, 12, 10).setBackgroundColor('#2a2f6a').setDepth(5);
    this.tabs = ['⚖ FAIR', '⚡ WITH POWERS'].map((t) => text(13, THEME.hud, '800').setText(t).setPadding(14, 12, 14, 12).setDepth(5).setVisible(false));

    this.input.on('pointerdown', (raw: Phaser.Input.Pointer) => {
      const p = lp(raw);
      this.drag = { y: p.y, scroll: this.scroll };
    });
    this.input.on('pointermove', (raw: Phaser.Input.Pointer) => {
      const p = lp(raw);
      if (this.drag && p.isDown) this.setScroll(this.drag.scroll - (p.y - this.drag.y));
    });
    this.input.on('wheel', (_p: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number) => this.setScroll(this.scroll + dy));
    this.input.on('pointerup', (raw: Phaser.Input.Pointer) => {
      const p = lp(raw);
      const moved = this.drag ? Math.abs(p.y - this.drag.y) > 8 : false;
      this.drag = null;
      if (moved) return;
      const flag = this.flags.findIndex((f) => f?.visible && f.getBounds().contains(p.x, p.y));
      if (flag >= 0) {
        this.report(flag);
        return;
      }
      const tab = this.tabs.findIndex((t) => t.visible && t.getBounds().contains(p.x, p.y));
      if (tab >= 0) {
        if ((tab === 1) !== this.open) {
          sfx.click();
          this.scene.restart({ levelId: this.levelId ?? undefined, endless: this.endless, weekly: this.weekly, mode: this.modeRef?.mode, index: this.modeRef?.index, open: tab === 1 });
        }
        return;
      }
      if (this.back.getBounds().contains(p.x, p.y)) {
        sfx.click();
        this.scene.start('Play');
      }
      else if (this.hideBtn.getBounds().contains(p.x, p.y)) {
        this.hideArt = !this.hideArt;
        saveHideArt(this.hideArt);
      } else {
        const row = this.rowAt(p.y);
        if (row) this.watch(row);
      }
    });
    this.input.keyboard?.on('keydown-ESC', () => this.scene.start('Play'));
    this.scale.on('resize', this.layout, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off('resize', this.layout, this));
    this.layout();

    const m = this.modeRef;
    const o = this.open;
    void (this.levelId ? fetchLevelBoard(this.levelId, o) : this.endless ? fetchEndlessBoard(o) : this.weekly ? fetchWeeklyBoard() : m ? fetchModeBoard(m.mode, m.index, o) : fetchLeaderboard()).then((d) => {
      if (!this.scene.isActive()) return;
      this.board = d;
      this.status = d ? 'ready' : 'offline';
      this.buildRows();
      this.layout();
    });
  }

  /** The row under a tap (list area only). */
  private rowAt(y: number): LeaderboardRow | null {
    if (this.status !== 'ready' || y < this.listTop() || y > this.listBottom()) return null;
    const n = this.rows().length;
    const all = this.allRows();
    for (let i = 0; i < all.length; i++) {
      const top = this.listTop() + i * ROW_H - this.scroll + (i >= n ? 12 : 0);
      if (y >= top && y < top + ROW_H) return all[i] ?? null;
    }
    return null;
  }

  private watchRef(): WatchRef {
    const open = this.open;
    if (this.levelId) return { kind: 'level', id: this.levelId, open };
    if (this.endless) return { kind: 'endless', open };
    if (this.weekly) return { kind: 'weekly' };
    if (this.modeRef) return { kind: 'mode', mode: this.modeRef.mode, index: this.modeRef.index, open };
    return { kind: 'daily' };
  }

  /** Loads that player's run and plays it back on the same course. */
  private watch(row: LeaderboardRow): void {
    if (this.watching) return;
    sfx.click();
    this.watching = row.username;
    this.watchFail = '';
    void fetchWatch(this.watchRef(), row.username).then((w) => {
      if (!this.scene.isActive()) return;
      this.watching = null;
      if (!w) {
        this.watchFail = `Couldn't load u/${row.username}'s run.`;
        return;
      }
      const look = this.hideArt || this.hiddenArtists.includes(w.username) ? (w.look ? { ...w.look, useArt: false } : null) : w.look;
      this.scene.start('Play', { watch: { ...w, look, rank: row.rank } });
    });
  }

  /** Hides that player's drawing for you right away and reports it (enough reports hide it for everyone). */
  private report(i: number): void {
    const row = this.allRows()[i];
    const f = this.flags[i];
    if (!row || !f || this.hiddenArtists.includes(row.username)) return;
    sfx.click();
    hideArtist(row.username);
    this.hiddenArtists.push(row.username);
    f.setText('reported').setColor(THEME.hudMuted).setFontSize(11);
    void reportArt(row.username);
  }

  private allRows(): LeaderboardRow[] {
    const all = [...this.rows()];
    const me = this.board?.me;
    if (me && !all.some((r) => r.username === me.username)) all.push(me);
    return all;
  }

  private rows(): LeaderboardRow[] {
    return this.board?.rows ?? [];
  }

  private buildRows(): void {
    for (const r of this.rowTexts) for (const t of r) t.destroy();
    for (const f of this.flags) f?.destroy();
    this.rowTexts = [];
    this.flags = [];
    const res = Math.min(window.devicePixelRatio || 1, 2);
    const mk = (size: number, color: string, weight = '700') =>
      this.add.text(0, 0, '', { fontFamily: FONT, fontSize: `${size}px`, color, fontStyle: weight }).setResolution(res).setDepth(2);
    const all = [...this.rows()];
    const me = this.board?.me;
    if (me && !all.some((r) => r.username === me.username)) all.push(me);
    for (const r of all) {
      const mine = r.username === me?.username;
      this.rowTexts.push([
        mk(18, r.rank <= 3 ? THEME.gold : THEME.hud, '800').setText(`${r.rank}`).setOrigin(0.5),
        mk(15, mine ? THEME.gold : THEME.hud, '800').setText(r.power ? `${r.username} ${POWER_INFO[r.power.id].icon}${r.power.level}` : r.username).setOrigin(0, 0.5),
        mk(16, THEME.hud, '800').setText(this.endless ? `${r.score} m` : `${fmt(r.score)}s`).setOrigin(1, 0.5),
        mk(12, THEME.gold, '700').setText(r.stars ? `★${r.stars}` : '').setOrigin(1, 0.5),
      ]);
      const reportable = !mine && !!r.look?.useArt;
      const hidden = this.hiddenArtists.includes(r.username);
      this.flags.push(
        reportable
          ? mk(hidden ? 11 : 17, hidden ? THEME.hudMuted : THEME.hud, '700')
              .setText(hidden ? 'reported' : '⚑')
              .setOrigin(0.5)
              .setPadding(16, 14, 16, 14) // ≥ 44 px touch target
          : null,
      );
    }
    this.layout();
  }

  /** below the subtitle (and the fair / with-powers tabs) */
  private headY = 96;
  private listTop(): number {
    return this.headY + (this.board?.boards ? 52 : 4);
  }
  private listBottom(): number {
    return vh(this) - 76;
  }

  private setScroll(v: number): void {
    const n = this.rowTexts.length;
    const max = Math.max(0, n * ROW_H - (this.listBottom() - this.listTop()));
    this.scroll = Math.max(0, Math.min(max, v));
  }

  private layout(): void {
    const w = vw(this);
    const h = vh(this);
    this.title.setPosition(16, 16);
    this.back.setPosition(16, h - 16 - this.back.height);
    this.hideBtn.setPosition(w - 16 - this.hideBtn.width, h - 16 - this.hideBtn.height);
    let x = 16;
    this.tabs.forEach((t, i) => {
      const on = (i === 1) === this.open;
      t.setVisible(!!this.board?.boards)
        .setBackgroundColor(on ? '#ffd84a' : '#2a2f6a')
        .setColor(on ? '#0b0e1c' : THEME.hud)
        .setPosition(x, this.headY);
      x += t.width + 8;
    });
  }

  override update(time: number): void {
    const w = vw(this);
    const h = vh(this);
    const g = this.g;
    const t = time / 1000;
    g.clear();
    g.fillGradientStyle(THEME.skyTop, THEME.skyTop, THEME.skyBottom, THEME.skyBottom, 1).fillRect(0, 0, w, h);

    const d = this.board;
    const hint = this.watching
      ? `Loading u/${this.watching}'s run…`
      : this.watchFail ||
        (d?.boards === 'fair'
          ? 'Fair board: runs without powers only, so the best swinger wins. Tap a player to watch their run.'
          : d?.boards === 'open'
            ? 'With powers: any run counts (⚡ = power used). Tap a player to watch their run.'
            : d && d.rows.length
              ? 'Tap a player to watch their run.'
              : '');
    this.sub
      .setText(
        (hint ? `${hint}\n` : '') +
        (this.status === 'loading'
          ? 'Loading…'
          : this.status === 'offline'
            ? "Can't reach the server right now. Play on Reddit to see the board."
            : d?.endless
              ? d.players
                ? `${d.players} ${d.players === 1 ? 'player' : 'players'} in today's endless city · same city for everyone`
                : 'No one has run the endless city today. Go set the distance!'
              : d?.mode
              ? d.players
                ? `${d.players} ${d.players === 1 ? 'player has' : 'players have'} cleared this level`
                : 'No one has cleared this level yet. Be the first on the board!'
              : d?.level
              ? `${d.level.name} by u/${d.level.creator} · ${d.players} ${d.players === 1 ? 'player has' : 'players have'} cleared it`
              : d && d.players
                ? `${d.players} ${d.players === 1 ? 'player has' : 'players have'} finished today · stars count −0.5 s each`
                : 'No one has finished today yet. Be the first on the board!'),
      )
      .setPosition(16, 52)
      .setWordWrapWidth(w - 32);
    const headY = Math.round(52 + this.sub.height + 8);
    if (headY !== this.headY) {
      this.headY = headY;
      this.layout();
    }
    this.hideBtn.setText(this.hideArt ? "Show players' drawings" : "Hide players' drawings");
    this.hideBtn.setX(w - 16 - this.hideBtn.width);

    const top = this.listTop();
    const bottom = this.listBottom();
    const meName = d?.me?.username;
    const all = [...this.rows()];
    if (d?.me && !all.some((r) => r.username === meName)) all.push(d.me);
    all.forEach((r, i) => {
      const y = top + i * ROW_H - this.scroll + (i >= this.rows().length ? 12 : 0);
      const vis = y + ROW_H > top && y < bottom;
      const texts = this.rowTexts[i] ?? [];
      for (const tx of texts) tx.setVisible(vis);
      this.flags[i]?.setVisible(vis);
      if (!vis) return;
      const mine = r.username === meName;
      g.fillStyle(mine ? 0x3a3270 : i % 2 ? 0x161b44 : 0x1a2050, 1).fillRoundedRect(12, y + 3, w - 24, ROW_H - 6, 12);
      if (mine) g.lineStyle(2, 0xffd84a, 0.9).strokeRoundedRect(12, y + 3, w - 24, ROW_H - 6, 12);
      const look = r.look ?? DEFAULT_LOOK;
      const plain = !mine && (this.hideArt || this.hiddenArtists.includes(r.username));
      drawSwinger(g, plain ? { ...look, useArt: false } : look, 78, y + ROW_H / 2 + 2, { tilt: 0, facing: 1, holding: false, t }, 1.15);
      const [rank, name, time, stars] = texts;
      rank?.setPosition(38, y + ROW_H / 2);
      name?.setPosition(104, y + ROW_H / 2);
      time?.setPosition(w - 26, y + ROW_H / 2 - 7);
      stars?.setPosition(w - 26, y + ROW_H / 2 + 12);
      this.flags[i]?.setPosition(w - 118, y + ROW_H / 2);
      // crop is in texture pixels (text renders at devicePixelRatio): leave room for ⚑ and the time
      if (name) name.setCrop(0, 0, Math.max(40, w - 104 - (this.flags[i] ? 150 : 100)) * name.style.resolution, 40 * name.style.resolution);
    });
    // fade the list under the header and footer
    g.fillStyle(THEME.skyTop, 1).fillRect(0, 0, w, top - 4);
    g.fillStyle(THEME.skyBottom, 1).fillRect(0, bottom, w, h - bottom);
  }
}
