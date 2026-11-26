import * as Phaser from 'phaser';
import { lp, uiCamera, vh, vw } from '../game/view';
import { collect, getRewards, loadRewards } from '../game/rewards';
import { getWallet, loadWallet, onWallet } from '../game/wallet';
import { FONT, THEME } from '../game/theme';
import { buzz, sfx } from '../game/sfx';

// Daily rewards: a 7-day calendar. Come back every day to collect; day 7 is the big one.

const REDUCED_MOTION = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export class Rewards extends Phaser.Scene {
  private g!: Phaser.GameObjects.Graphics;
  private title!: Phaser.GameObjects.Text;
  private coins!: Phaser.GameObjects.Text;
  private sub!: Phaser.GameObjects.Text;
  private streak!: Phaser.GameObjects.Text;
  private dayLabels: Phaser.GameObjects.Text[] = [];
  private dayCoins: Phaser.GameObjects.Text[] = [];
  private claimBtn!: Phaser.GameObjects.Text;
  private powersBtn!: Phaser.GameObjects.Text;
  private back!: Phaser.GameObjects.Text;
  private toast!: Phaser.GameObjects.Text;
  private toastAt = -9999;
  private busy = false;
  private popAt = -9999;
  private tiles: { x: number; y: number; w: number; h: number }[] = [];

  constructor() {
    super('Rewards');
  }

  create(): void {
    this.busy = false;
    const res = Math.min(window.devicePixelRatio || 1, 2);
    const text = (size: number, color: string, weight = '700'): Phaser.GameObjects.Text =>
      this.add.text(0, 0, '', { fontFamily: FONT, fontSize: `${size}px`, color, fontStyle: weight }).setResolution(res).setDepth(3);
    this.cameras.main.setBackgroundColor(THEME.skyTop);
    uiCamera(this.cameras.main);
    this.cameras.main.fadeIn(160, 11, 14, 28);
    this.g = this.add.graphics().setDepth(1);
    this.title = text(26, THEME.hud, '800').setText('Daily rewards');
    this.coins = text(18, '#0b0e1c', '800').setOrigin(1, 0).setPadding(14, 8, 14, 8).setBackgroundColor('#ffd84a');
    this.sub = text(14, THEME.hudMuted, '600').setText('Come back every day for free coins. Day 7 is the big one. Miss a day and it starts again.').setLineSpacing(3);
    this.streak = text(16, THEME.gold, '800').setOrigin(0.5, 0);
    this.dayLabels = Array.from({ length: 7 }, () => text(12, THEME.hudMuted, '800').setOrigin(0.5));
    this.dayCoins = Array.from({ length: 7 }, () => text(17, THEME.hud, '800').setOrigin(0.5));
    this.claimBtn = text(18, '#0b0e1c', '800').setOrigin(0.5).setPadding(26, 16, 26, 16).setDepth(5);
    this.powersBtn = text(15, THEME.hud, '800').setOrigin(0.5).setPadding(20, 13, 20, 13).setBackgroundColor('#2a2f6a').setText('⚡ Spend coins on powers').setDepth(5);
    this.back = text(16, '#0b0e1c', '800').setText('◀ Back').setPadding(20, 12, 20, 12).setBackgroundColor('#ffd84a').setDepth(5);
    this.toast = text(15, '#ffffff', '800').setOrigin(0.5).setPadding(14, 10, 14, 10).setBackgroundColor('#ff5a5f').setDepth(6).setVisible(false);

    this.input.on('pointerup', (raw: Phaser.Input.Pointer) => {
      const p = lp(raw);
      const hit = (t: Phaser.GameObjects.Text): boolean => t.visible && t.getBounds().contains(p.x, p.y);
      if (hit(this.back)) {
        sfx.click();
        this.scene.start('Play');
      } else if (hit(this.powersBtn)) {
        sfx.click();
        this.scene.start('Powers');
      } else if (hit(this.claimBtn)) void this.doClaim();
    });
    this.input.keyboard?.on('keydown-ESC', () => this.scene.start('Play'));
    const off = onWallet(() => this.refresh());
    this.scale.on('resize', this.layout, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      off();
      this.scale.off('resize', this.layout, this);
    });
    this.refresh();
    void loadWallet();
    void loadRewards().then(() => this.scene.isActive() && this.refresh());
  }

  private async doClaim(): Promise<void> {
    if (this.busy || getRewards().claimedToday) return;
    this.busy = true;
    const r = await collect();
    this.busy = false;
    if (!this.scene.isActive()) return;
    if (typeof r === 'string') {
      this.toast.setText(r).setBackgroundColor('#ff5a5f').setVisible(true);
      this.toastAt = this.time.now;
      return;
    }
    sfx.newBest();
    buzz([15, 50, 25]);
    this.popAt = this.time.now;
    this.toast.setText(`+${r} 🪙`).setBackgroundColor('#2fe0b0').setVisible(true);
    this.toastAt = this.time.now;
    this.refresh();
  }

  private refresh(): void {
    const r = getRewards();
    this.coins.setText(`🪙 ${getWallet().coins}`);
    this.streak.setText(r.streak > 0 ? `🔥 ${r.streak} ${r.streak === 1 ? 'day' : 'days'} in a row` : 'Start your streak today');
    r.calendar.forEach((c, i) => {
      this.dayLabels[i]?.setText(i === 6 ? 'DAY 7 ★' : `DAY ${i + 1}`);
      this.dayCoins[i]?.setText(`${c}`);
    });
    const next = r.calendar[(r.slot + 1) % r.calendar.length] ?? 0;
    this.claimBtn
      .setText(r.claimedToday ? `Come back tomorrow for ${next} 🪙` : `🎁 Collect ${r.coins} 🪙`)
      .setBackgroundColor(r.claimedToday ? '#3a3f7a' : '#ffd84a')
      .setColor(r.claimedToday ? THEME.hud : '#0b0e1c');
    this.layout();
  }

  private layout(): void {
    const w = vw(this);
    const h = vh(this);
    this.title.setPosition(16, 16);
    this.coins.setPosition(w - 16, 16);
    this.sub.setPosition(16, 60).setWordWrapWidth(w - 32);
    const top = 60 + this.sub.height + 20;
    this.streak.setPosition(w / 2, top);
    // 4 tiles on the first row, 3 (with the big day 7) on the second
    const gap = 10;
    const cw = Math.min(110, (w - 32 - gap * 3) / 4);
    const th = cw * 1.35;
    const row1 = top + 40;
    const x1 = (w - (cw * 4 + gap * 3)) / 2;
    const tiles: { x: number; y: number; w: number; h: number }[] = [];
    for (let i = 0; i < 4; i++) tiles.push({ x: x1 + i * (cw + gap), y: row1, w: cw, h: th });
    const row2 = row1 + th + gap;
    const bigW = cw * 2 + gap;
    const x2 = (w - (cw * 2 + bigW + gap * 2)) / 2;
    tiles.push({ x: x2, y: row2, w: cw, h: th }, { x: x2 + cw + gap, y: row2, w: cw, h: th }, { x: x2 + (cw + gap) * 2, y: row2, w: bigW, h: th });
    this.tiles = tiles;
    tiles.forEach((t, i) => {
      this.dayLabels[i]?.setPosition(t.x + t.w / 2, t.y + 18);
      this.dayCoins[i]?.setPosition(t.x + t.w / 2, t.y + t.h - 20);
    });
    const after = row2 + th + 30;
    this.claimBtn.setPosition(w / 2, after + this.claimBtn.height / 2);
    this.powersBtn.setPosition(w / 2, after + this.claimBtn.height + 18 + this.powersBtn.height / 2);
    this.back.setPosition(16, h - 16 - this.back.height);
    this.toast.setPosition(w / 2, h - 90);
  }

  override update(time: number): void {
    const w = vw(this);
    const h = vh(this);
    const g = this.g;
    const r = getRewards();
    g.clear();
    g.fillGradientStyle(THEME.skyTop, THEME.skyTop, THEME.skyBottom, THEME.skyBottom, 1).fillRect(0, 0, w, h);
    const pulse = REDUCED_MOTION ? 0.5 : 0.5 + 0.5 * Math.sin(time / 260);
    // days already collected in this week: slots before today's (and today's once collected)
    const done = (i: number): boolean => i < r.slot || (i === r.slot && r.claimedToday);
    this.tiles.forEach((t, i) => {
      const today = i === r.slot;
      const pop = today && time - this.popAt < 400 && !REDUCED_MOTION ? 1 + 0.08 * (1 - (time - this.popAt) / 400) : 1;
      const cx = t.x + t.w / 2;
      const cy = t.y + t.h / 2;
      const tw = t.w * pop;
      const th = t.h * pop;
      if (today && !r.claimedToday) g.fillStyle(0xffd84a, 0.18 + 0.2 * pulse).fillRoundedRect(cx - tw / 2 - 5, cy - th / 2 - 5, tw + 10, th + 10, 18);
      g.fillStyle(done(i) ? 0x1f5a52 : today ? 0x3a3270 : 0x1a2050, 1).fillRoundedRect(cx - tw / 2, cy - th / 2, tw, th, 14);
      g.lineStyle(2, done(i) ? 0x2fe0b0 : today ? 0xffd84a : 0xffffff, done(i) || today ? 0.9 : 0.12).strokeRoundedRect(cx - tw / 2, cy - th / 2, tw, th, 14);
      // the prize: a coin (a chest for day 7), or a tick once collected
      const iy = cy - 4;
      if (done(i)) {
        g.lineStyle(5, 0x2fe0b0, 1).beginPath().moveTo(cx - 12, iy).lineTo(cx - 3, iy + 9).lineTo(cx + 13, iy - 9).strokePath();
      } else if (i === 6) {
        g.fillStyle(0x8a4b22, 1).fillRoundedRect(cx - 22, iy - 10, 44, 26, 5);
        g.fillStyle(0xb8682e, 1).fillRoundedRect(cx - 22, iy - 18, 44, 12, { tl: 8, tr: 8, bl: 2, br: 2 });
        g.fillStyle(0xffd84a, 1).fillRect(cx - 22, iy - 7, 44, 4).fillRect(cx - 4, iy - 10, 8, 12);
      } else {
        g.fillStyle(0xc99a1e, 1).fillCircle(cx, iy + 1, 13);
        g.fillStyle(0xffd84a, 1).fillCircle(cx, iy - 1, 13);
        g.fillStyle(0xfff0a0, 1).fillCircle(cx - 4, iy - 5, 3);
      }
      this.dayLabels[i]?.setColor(today ? THEME.gold : THEME.hudMuted);
      this.dayCoins[i]?.setColor(done(i) ? '#7cf7d4' : THEME.hud);
    });
    if (this.toast.visible && time - this.toastAt > 1800) this.toast.setVisible(false);
  }
}
