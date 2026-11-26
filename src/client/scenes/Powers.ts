import * as Phaser from 'phaser';
import { lp, uiCamera, vh, vw } from '../game/view';
import { MAX_POWER_LEVEL, POWER_IDS } from '../../shared/sim';
import type { PowerId } from '../../shared/sim';
import { EARN, POWER_INFO, STREAK_REWARDS, priceFor } from '../../shared/wallet';
import { buy, equip, getWallet, loadWallet, onWallet } from '../game/wallet';
import { FONT, THEME } from '../game/theme';
import { sfx } from '../game/sfx';

// The power shop: own several, upgrade them with coins, carry one per run.

type Card = {
  id: PowerId;
  name: Phaser.GameObjects.Text;
  blurb: Phaser.GameObjects.Text;
  level: Phaser.GameObjects.Text;
  buy: Phaser.GameObjects.Text;
  equip: Phaser.GameObjects.Text;
  y: number;
  h: number;
};

const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;

export class Powers extends Phaser.Scene {
  private g!: Phaser.GameObjects.Graphics;
  private title!: Phaser.GameObjects.Text;
  private coins!: Phaser.GameObjects.Text;
  private sub!: Phaser.GameObjects.Text;
  private earn!: Phaser.GameObjects.Text;
  private back!: Phaser.GameObjects.Text;
  private none!: Phaser.GameObjects.Text;
  private toast!: Phaser.GameObjects.Text;
  private toastAt = -9999;
  private cards: Card[] = [];
  private busy = false;
  private bump: { id: PowerId; at: number } | null = null;
  private coinShown = 0;

  constructor() {
    super('Powers');
  }

  create(): void {
    this.cards = [];
    this.busy = false;
    this.bump = null;
    this.coinShown = getWallet().coins;
    const res = Math.min(window.devicePixelRatio || 1, 2);
    const text = (size: number, color: string, weight = '700'): Phaser.GameObjects.Text =>
      this.add.text(0, 0, '', { fontFamily: FONT, fontSize: `${size}px`, color, fontStyle: weight }).setResolution(res).setDepth(3);
    this.cameras.main.setBackgroundColor(THEME.skyTop);
    uiCamera(this.cameras.main);
    this.cameras.main.fadeIn(160, 11, 14, 28);
    this.g = this.add.graphics().setDepth(1);
    this.title = text(26, THEME.hud, '800').setText('Powers');
    this.coins = text(18, '#0b0e1c', '800').setOrigin(1, 0).setPadding(14, 8, 14, 8).setBackgroundColor('#ffd84a');
    this.sub = text(13, THEME.hudMuted, '600').setLineSpacing(3);
    this.earn = text(12, THEME.hudMuted, '600').setLineSpacing(3);
    this.back = text(16, '#0b0e1c', '800').setText('◀ Back').setPadding(20, 12, 20, 12).setBackgroundColor('#ffd84a').setDepth(5);
    this.none = text(13, THEME.hud, '700').setText('Carry nothing').setPadding(14, 12, 14, 12).setBackgroundColor('#2a2f6a').setDepth(5);
    this.toast = text(15, '#ffffff', '800').setOrigin(0.5).setPadding(14, 10, 14, 10).setBackgroundColor('#ff5a5f').setDepth(6).setVisible(false);
    for (const id of POWER_IDS) {
      const info = POWER_INFO[id];
      this.cards.push({
        id,
        name: text(17, THEME.hud, '800').setText(info.name),
        blurb: text(12, THEME.hudMuted, '600').setText(info.blurb).setLineSpacing(2),
        level: text(12, hex(info.color), '800'),
        buy: text(14, '#0b0e1c', '800').setOrigin(1, 0.5).setPadding(12, 9, 12, 9),
        equip: text(13, THEME.hud, '800').setOrigin(1, 0.5).setPadding(12, 9, 12, 9),
        y: 0,
        h: 0,
      });
    }

    this.input.on('pointerup', (raw: Phaser.Input.Pointer) => {
      const p = lp(raw);
      const hit = (t: Phaser.GameObjects.Text): boolean => t.visible && t.getBounds().contains(p.x, p.y);
      if (hit(this.back)) {
        sfx.click();
        this.scene.start('Play');
        return;
      }
      if (hit(this.none)) return void this.doEquip(null);
      for (const c of this.cards) {
        if (hit(c.buy)) return void this.doBuy(c.id);
        if (hit(c.equip)) return void this.doEquip(c.id);
        // tapping an owned card equips it
        if (getWallet().powers[c.id] > 0 && p.y >= c.y && p.y <= c.y + c.h && p.x >= 12 && p.x <= vw(this) - 12) return void this.doEquip(c.id);
      }
    });
    const off = onWallet(() => this.refresh());
    this.scale.on('resize', this.layout, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      off();
      this.scale.off('resize', this.layout, this);
    });
    this.refresh();
    void loadWallet();
  }

  private say(msg: string, color = '#ff5a5f'): void {
    this.toast.setText(msg).setBackgroundColor(color).setVisible(true);
    this.toastAt = this.time.now;
  }

  private async doBuy(id: PowerId): Promise<void> {
    if (this.busy) return;
    const w = getWallet();
    const price = priceFor(w, id);
    if (price === null) return;
    if (w.coins < price) {
      sfx.crash();
      this.say(`Need ${price - w.coins} more 🪙`);
      return;
    }
    this.busy = true;
    const err = await buy(id);
    this.busy = false;
    if (err) {
      this.say(err);
      return;
    }
    const lvl = getWallet().powers[id];
    sfx.newBest();
    this.bump = { id, at: this.time.now };
    this.say(lvl === 1 ? `${POWER_INFO[id].name} unlocked!` : `${POWER_INFO[id].name} level ${lvl}!`, '#2fa36b');
  }

  private async doEquip(id: PowerId | null): Promise<void> {
    if (this.busy || getWallet().equipped === id) return;
    this.busy = true;
    const err = await equip(id);
    this.busy = false;
    if (err) return this.say(err);
    sfx.click();
    if (id) this.bump = { id, at: this.time.now };
  }

  private refresh(): void {
    const w = getWallet();
    for (const c of this.cards) {
      const owned = w.powers[c.id];
      const info = POWER_INFO[c.id];
      const price = priceFor(w, c.id);
      c.level.setText(owned === 0 ? `Lv1: ${info.level(1)}` : owned < MAX_POWER_LEVEL ? `Lv${owned}: ${info.level(owned)}  ▸  Lv${owned + 1}: ${info.level(owned + 1)}` : `Lv${owned} max: ${info.level(owned)}`);
      if (price === null) c.buy.setText('MAX').setBackgroundColor('#3a3f58').setColor(THEME.hudMuted);
      else {
        const afford = w.coins >= price;
        c.buy
          .setText(`${owned === 0 ? 'Buy' : 'Upgrade'} ${price} 🪙`)
          .setBackgroundColor(afford ? '#ffd84a' : '#3a3f58')
          .setColor(afford ? '#0b0e1c' : THEME.hudMuted);
      }
      const on = w.equipped === c.id;
      c.equip.setVisible(owned > 0).setText(on ? '✓ Carrying' : 'Carry').setBackgroundColor(on ? hex(info.color) : '#2a2f6a').setColor(on ? '#0b0e1c' : THEME.hud);
    }
    this.none.setText(w.equipped ? 'Carry nothing' : '✓ Carrying nothing');
    this.layout();
  }

  private layout(): void {
    const w = vw(this);
    const h = vh(this);
    const pad = 16;
    const cw = Math.min(w - pad * 2, 520);
    const x0 = (w - cw) / 2;
    this.title.setPosition(x0, 18);
    this.coins.setPosition(x0 + cw, 16);
    this.sub
      .setText('Own as many as you like, carry one per run. Powers work in ∞ Endless and ⚑ community levels. The ☀ daily race is the same for everyone.')
      .setPosition(x0, 60)
      .setWordWrapWidth(cw);
    const top = this.sub.y + this.sub.height + 12;
    this.earn
      .setText(
        `Earn 🪙: first run of the day +${EARN.firstRun} · finish the daily +${EARN.finish} · 🥈 +${EARN.medal.silver} · 🥇 +${EARN.medal.gold} · each ★ +${EARN.star} · Endless +1 per ${EARN.metresPerCoin} m · clear a community level +${EARN.levelClear} · beat the ⚔ boss +${EARN.bossFinish} · new mode star +${EARN.modeStar} · 🔥 streaks: 3 days +${STREAK_REWARDS[3]}, 7 days +${STREAK_REWARDS[7]}`,
      )
      .setWordWrapWidth(cw);
    const bottom = h - 70 - this.earn.height - 10;
    const gap = 10;
    const ch = Math.max(92, Math.min(128, (bottom - top - gap * 3) / 4));
    this.cards.forEach((c, i) => {
      c.y = top + i * (ch + gap);
      c.h = ch;
      const tx = x0 + 70;
      const tw = cw - 80;
      c.name.setPosition(tx, c.y + 10);
      c.blurb.setPosition(tx, c.y + 33).setWordWrapWidth(tw).setFontSize(ch < 104 ? 11 : 12);
      c.level.setPosition(tx, c.blurb.y + c.blurb.height + 4).setWordWrapWidth(tw).setFontSize(ch < 104 ? 11 : 12);
      const by = c.y + ch - 24;
      c.buy.setPosition(x0 + cw - 10, by);
      c.equip.setPosition(c.buy.x - c.buy.width - 8, by);
    });
    const last = this.cards[this.cards.length - 1]!;
    this.earn.setPosition(x0, last.y + last.h + 10);
    this.back.setPosition(x0, h - 60);
    this.none.setPosition(x0 + cw - this.none.width, h - 58);
    this.toast.setPosition(w / 2, h - 100);
  }

  override update(time: number): void {
    const w = vw(this);
    const h = vh(this);
    const g = this.g;
    const wallet = getWallet();
    g.clear();
    g.fillGradientStyle(THEME.skyTop, THEME.skyTop, THEME.skyBottom, THEME.skyBottom, 1);
    g.fillRect(0, 0, w, h);
    // coins count up/down smoothly
    this.coinShown += (wallet.coins - this.coinShown) * 0.2;
    if (Math.abs(wallet.coins - this.coinShown) < 0.5) this.coinShown = wallet.coins;
    this.coins.setText(`🪙 ${Math.round(this.coinShown)}`);
    const t = time / 1000;
    for (const c of this.cards) {
      const info = POWER_INFO[c.id];
      const owned = wallet.powers[c.id];
      const on = wallet.equipped === c.id;
      const x0 = c.name.x - 70;
      const cw = Math.min(w - 32, 520);
      const pop = this.bump?.id === c.id ? Math.max(0, 1 - (time - this.bump.at) / 400) : 0;
      g.fillStyle(on ? 0x262c5e : 0x161a3e, 1).fillRoundedRect(x0, c.y, cw, c.h, 16);
      if (on) g.lineStyle(2, info.color, 1).strokeRoundedRect(x0, c.y, cw, c.h, 16);
      // icon disc with a little animation per power
      const cx = x0 + 36;
      const cy = c.y + 40;
      const r = 24 + pop * 6;
      g.fillStyle(info.color, owned ? 0.25 : 0.1).fillCircle(cx, cy, r);
      g.lineStyle(2, info.color, owned ? 1 : 0.4).strokeCircle(cx, cy, r);
      this.drawIcon(g, c.id, cx, cy, t, owned ? info.color : 0x6a7090);
      // level pips
      for (let k = 0; k < MAX_POWER_LEVEL; k++) {
        g.fillStyle(k < owned ? info.color : 0xffffff, k < owned ? 1 : 0.15).fillCircle(cx - 12 + k * 12, c.y + 76, 4);
      }
      if (!owned) g.fillStyle(0xffffff, 0.5).fillRoundedRect(cx - 6, cy + 14, 12, 9, 2).lineStyle(2, 0xffffff, 0.5).strokeCircle(cx, cy + 14, 4);
    }
    const shown = time - this.toastAt < 1600;
    this.toast.setVisible(shown).setAlpha(Math.min(1, (1600 - (time - this.toastAt)) / 300));
  }

  /** Small animated symbol for each power, drawn in code. */
  private drawIcon(g: Phaser.GameObjects.Graphics, id: PowerId, x: number, y: number, t: number, color: number): void {
    g.fillStyle(color, 1);
    g.lineStyle(3, color, 1);
    switch (id) {
      case 'jump': {
        const b = Math.abs(Math.sin(t * 3)) * 8;
        g.fillRect(x - 12, y + 10, 24, 3);
        g.fillTriangle(x, y - 12 - b, x - 7, y - 3 - b, x + 7, y - 3 - b);
        g.fillRect(x - 2, y - 3 - b, 4, 9);
        break;
      }
      case 'dash': {
        const s = (t * 2) % 1;
        for (let k = 0; k < 3; k++) g.fillStyle(color, 0.3 + k * 0.3).fillTriangle(x - 12 + k * 8 + s * 4, y - 7, x - 12 + k * 8 + s * 4, y + 7, x - 4 + k * 8 + s * 4, y);
        break;
      }
      case 'shield': {
        const p = 1 + Math.sin(t * 4) * 0.08;
        g.beginPath();
        g.moveTo(x, y - 13 * p);
        g.lineTo(x + 11 * p, y - 8 * p);
        g.lineTo(x + 9 * p, y + 5 * p);
        g.lineTo(x, y + 13 * p);
        g.lineTo(x - 9 * p, y + 5 * p);
        g.lineTo(x - 11 * p, y - 8 * p);
        g.closePath();
        g.fillPath();
        break;
      }
      case 'rope': {
        const reach = 10 + Math.sin(t * 2.5) * 5;
        g.lineBetween(x - 12, y + 10, x - 12 + reach + 8, y - 8);
        g.fillCircle(x - 12 + reach + 8, y - 8, 4);
        g.fillCircle(x - 12, y + 10, 4);
        break;
      }
    }
  }
}
