import * as Phaser from 'phaser';
import { lp, uiCamera, vh, vw } from '../game/view';
import type { LevelListResponse, LevelSort, LevelSummary } from '../../shared/api';
import { fetchLevel, fetchLevels } from '../game/api';
import { FONT, THEME } from '../game/theme';
import { sfx } from '../game/sfx';

// Community levels: browse (new / hardest / most played), open one, or go build your own.
// Also the loader for a level's own Reddit post (started with { openId }).

const ROW_H = 64;
const TABS: { sort: LevelSort; label: string }[] = [
  { sort: 'new', label: 'New' },
  { sort: 'hard', label: 'Hardest' },
  { sort: 'played', label: 'Most played' },
];

export class Levels extends Phaser.Scene {
  private sort: LevelSort = 'new';
  private list: LevelListResponse | null = null;
  private status: 'loading' | 'ready' | 'offline' = 'loading';
  private g!: Phaser.GameObjects.Graphics;
  private title!: Phaser.GameObjects.Text;
  private sub!: Phaser.GameObjects.Text;
  private back!: Phaser.GameObjects.Text;
  private build!: Phaser.GameObjects.Text;
  private tabs: Phaser.GameObjects.Text[] = [];
  private rowTexts: Phaser.GameObjects.Text[][] = [];
  private scroll = 0;
  private drag: { y: number; scroll: number } | null = null;
  private opening: string | null = null;
  private loadId = 0;

  constructor() {
    super('Levels');
  }

  create(data?: { openId?: string }): void {
    this.list = null;
    this.scroll = 0;
    this.rowTexts = [];
    this.opening = null;
    const res = Math.min(window.devicePixelRatio || 1, 2);
    const text = (size: number, color: string, weight = '700'): Phaser.GameObjects.Text =>
      this.add.text(0, 0, '', { fontFamily: FONT, fontSize: `${size}px`, color, fontStyle: weight }).setResolution(res).setDepth(3);
    this.cameras.main.setBackgroundColor(THEME.skyTop)
    uiCamera(this.cameras.main);
    this.cameras.main.fadeIn(160, 11, 14, 28);
    this.g = this.add.graphics().setDepth(1);
    this.title = text(24, THEME.hud, '800').setText('Community levels');
    this.sub = text(13, THEME.hudMuted, '600');
    this.back = text(16, THEME.hud, '800').setText('◀ Daily').setPadding(18, 12, 18, 12).setBackgroundColor('#2a2f6a').setDepth(5);
    this.build = text(16, '#0b0e1c', '800').setText('+ Build a level').setPadding(18, 12, 18, 12).setBackgroundColor('#ffd84a').setDepth(5);
    this.tabs = TABS.map((t) => text(14, THEME.hud, '800').setText(t.label).setPadding(14, 10, 14, 10).setDepth(5));

    this.input.on('pointerdown', (raw: Phaser.Input.Pointer) => {
      const p = lp(raw);
      this.drag = { y: p.y, scroll: this.scroll };
    });
    this.input.on('pointermove', (raw: Phaser.Input.Pointer) => {
      const p = lp(raw);
      if (this.drag && p.isDown) this.setScroll(this.drag.scroll - (p.y - this.drag.y));
    });
    this.input.on('wheel', (_p: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number) => this.setScroll(this.scroll + dy));
    this.input.on('pointerup', (raw: Phaser.Input.Pointer) => this.tap(lp(raw)));
    this.input.keyboard?.on('keydown-ESC', () => this.scene.start('Play', { target: { kind: 'daily' } }));
    this.scale.on('resize', this.layout, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off('resize', this.layout, this));
    this.layout();

    if (data?.openId) void this.open(data.openId);
    else this.reload();
  }

  private tap(p: Phaser.Input.Pointer): void {
    const moved = this.drag ? Math.abs(p.y - this.drag.y) > 8 : false;
    this.drag = null;
    if (moved || this.opening) return;
    if (this.back.getBounds().contains(p.x, p.y)) {
      sfx.click();
      this.scene.start('Play', { target: { kind: 'daily' } });
      return;
    }
    if (this.build.getBounds().contains(p.x, p.y)) {
      sfx.click();
      this.scene.start('Builder');
      return;
    }
    const tab = this.tabs.findIndex((t) => t.getBounds().contains(p.x, p.y));
    if (tab >= 0) {
      const s = TABS[tab]!.sort;
      if (s !== this.sort) {
        this.sort = s;
        this.reload();
      }
      return;
    }
    if (p.y < this.listTop() || p.y > this.listBottom()) return;
    const i = Math.floor((p.y - this.listTop() + this.scroll) / ROW_H);
    const row = this.rows()[i];
    if (row) {
      sfx.click();
      void this.open(row.id);
    }
  }

  private reload(): void {
    this.status = 'loading';
    this.list = null;
    this.scroll = 0;
    this.buildRows();
    const id = ++this.loadId;
    void fetchLevels(this.sort).then((d) => {
      if (!this.scene.isActive() || id !== this.loadId) return;
      this.list = d;
      this.status = d ? 'ready' : 'offline';
      this.buildRows();
    });
  }

  private async open(id: string): Promise<void> {
    this.opening = id;
    const info = await fetchLevel(id);
    if (!this.scene.isActive()) return;
    if (!info) {
      this.opening = null;
      this.status = 'offline';
      if (!this.list) this.reload();
      return;
    }
    this.scene.start('Play', { target: { kind: 'level', info } });
  }

  private rows(): LevelSummary[] {
    return this.list?.levels ?? [];
  }

  private buildRows(): void {
    for (const r of this.rowTexts) for (const t of r) t.destroy();
    this.rowTexts = [];
    const res = Math.min(window.devicePixelRatio || 1, 2);
    const mk = (size: number, color: string, weight = '700') =>
      this.add.text(0, 0, '', { fontFamily: FONT, fontSize: `${size}px`, color, fontStyle: weight }).setResolution(res).setDepth(2);
    for (const l of this.rows()) {
      const st = l.stats;
      const rate = st.attempts ? `${Math.round((st.clears / st.attempts) * 100)}% clear` : 'new';
      this.rowTexts.push([
        mk(16, THEME.hud, '800').setText(l.name).setOrigin(0, 0.5),
        mk(12, THEME.hudMuted, '600').setText(`by u/${l.creator} · ${st.players} ${st.players === 1 ? 'player' : 'players'}`).setOrigin(0, 0.5),
        mk(15, st.clearRate !== null ? THEME.gold : THEME.hud, '800').setText(rate).setOrigin(1, 0.5),
      ]);
    }
  }

  private listTop(): number {
    return 150;
  }
  private listBottom(): number {
    return vh(this) - 76;
  }

  private setScroll(v: number): void {
    const max = Math.max(0, this.rows().length * ROW_H - (this.listBottom() - this.listTop()));
    this.scroll = Math.max(0, Math.min(max, v));
  }

  private layout(): void {
    const w = vw(this);
    const h = vh(this);
    this.title.setPosition(16, 16);
    this.back.setPosition(16, h - 16 - this.back.height);
    this.build.setPosition(w - 16 - this.build.width, h - 16 - this.build.height);
    let x = 16;
    for (const t of this.tabs) {
      t.setPosition(x, 96);
      x += t.width + 8;
    }
  }

  override update(time: number): void {
    const w = vw(this);
    const h = vh(this);
    const g = this.g;
    g.clear();
    g.fillGradientStyle(THEME.skyTop, THEME.skyTop, THEME.skyBottom, THEME.skyBottom, 1).fillRect(0, 0, w, h);

    const min = this.list ? `${this.list.minAttempts} runs from ${this.list.minPlayers}+ players` : '20 runs from 5+ players';
    const subs: Record<LevelSort, string> = {
      new: 'Levels made by players. Every one was cleared by its maker. Tap one to play.',
      hard: `The levels fewest people can clear. A level is ranked after ${min}.`,
      played: 'The levels the most players have tried.',
    };
    this.sub
      .setText(
        this.opening
          ? 'Loading level…'
          : this.status === 'loading'
            ? 'Loading…'
            : this.status === 'offline'
              ? "Can't reach the server right now. Community levels work inside Reddit."
              : this.rows().length === 0
                ? this.sort === 'hard'
                  ? `No level has enough plays yet (${min}).`
                  : 'No levels yet. Build the first one!'
                : subs[this.sort],
      )
      .setPosition(16, 50)
      .setWordWrapWidth(w - 32);

    const top = this.listTop();
    const bottom = this.listBottom();
    this.rows().forEach((l, i) => {
      const y = top + i * ROW_H - this.scroll;
      const vis = y + ROW_H > top && y < bottom;
      const texts = this.rowTexts[i] ?? [];
      for (const tx of texts) tx.setVisible(vis);
      if (!vis) return;
      const opening = this.opening === l.id;
      g.fillStyle(opening ? 0x3a3270 : i % 2 ? 0x161b44 : 0x1a2050, 1).fillRoundedRect(12, y + 3, w - 24, ROW_H - 6, 12);
      if (this.sort === 'hard' && l.stats.clearRate !== null) {
        // difficulty bar: fuller = harder
        const hard = 1 - l.stats.clearRate;
        g.fillStyle(0xff5a5f, 0.8).fillRoundedRect(24, y + ROW_H - 12, (w - 48) * hard, 3, 1.5);
      }
      const [name, by, rate] = texts;
      name?.setPosition(24, y + ROW_H / 2 - 9);
      by?.setPosition(24, y + ROW_H / 2 + 12);
      rate?.setPosition(w - 26, y + ROW_H / 2);
      // crop is in texture pixels (text renders at devicePixelRatio)
      name?.setCrop(0, 0, Math.max(40, w - 140) * name.style.resolution, 40 * name.style.resolution);
    });
    if (this.opening) {
      const a = 0.5 + 0.5 * Math.sin(time / 150);
      g.fillStyle(0xffd84a, a).fillCircle(w / 2, h / 2, 6);
    }
    g.fillStyle(THEME.skyTop, 1).fillRect(0, 0, w, top - 4);
    g.fillStyle(THEME.skyBottom, 1).fillRect(0, bottom, w, h - bottom);
    // tabs sit on top of the header fill
    TABS.forEach((t, i) => {
      const tx = this.tabs[i]!;
      const on = t.sort === this.sort;
      g.fillStyle(on ? 0xffd84a : 0x2a2f6a, 1).fillRoundedRect(tx.x, tx.y, tx.width, tx.height, 10);
      tx.setColor(on ? '#0b0e1c' : THEME.hud);
    });
  }
}
