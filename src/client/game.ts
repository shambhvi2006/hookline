import * as Phaser from 'phaser';
import { context } from '@devvit/web/client';
import { setBootLevel } from './game/levelStore';
import { pruneOldDays } from './game/storage';
import { audioTap, unlock } from './game/sfx';
import { RES } from './game/view';
import { Builder } from './scenes/Builder';
import { Powers } from './scenes/Powers';
import { Rewards } from './scenes/Rewards';
import { Modes } from './scenes/Modes';
import { Creator } from './scenes/Creator';
import { HowTo } from './scenes/HowTo';
import { Leaderboard } from './scenes/Leaderboard';
import { Levels } from './scenes/Levels';
import { Play } from './scenes/Play';

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: 'game-container',
  backgroundColor: '#070a1f',
  // Rendered at RES × the CSS size and shown at the CSS size, so phones get sharp pixels
  // (see game/view.ts). The size follows the container (fitToContainer below).
  scale: {
    mode: Phaser.Scale.NONE,
    width: 360 * RES,
    height: 640 * RES,
    zoom: 1 / RES,
  },
  input: { activePointers: 3 },
  render: { antialias: true },
  fps: { target: 60 },
  scene: [Play, Creator, HowTo, Leaderboard, Levels, Builder, Powers, Modes, Rewards],
};

document.addEventListener('DOMContentLoaded', () => {
  pruneOldDays(new Date().toISOString().slice(0, 10));
  // a community level's own post opens straight into that level
  setBootLevel(postLevelId());
  const container = document.getElementById('game-container');
  const startW = Math.max(1, Math.round(container?.clientWidth || window.innerWidth));
  const startH = Math.max(1, Math.round(container?.clientHeight || window.innerHeight));
  const game = new Phaser.Game({ ...config, scale: { ...config.scale, width: Math.round(startW * RES), height: Math.round(startH * RES) } });
  const fitToContainer = (): void => {
    const w = Math.max(1, Math.round(container?.clientWidth ?? window.innerWidth));
    const h = Math.max(1, Math.round(container?.clientHeight ?? window.innerHeight));
    const cw = Math.round(w * RES); // RES can be 1.5: keep the canvas a whole number of pixels
    const ch = Math.round(h * RES);
    if (game.scale.width !== cw || game.scale.height !== ch) game.scale.resize(cw, ch);
    game.scale.setZoom(1 / RES);
  };
  game.events.once(Phaser.Core.Events.READY, fitToContainer);
  window.addEventListener('resize', fitToContainer);
  if (container && 'ResizeObserver' in window) new ResizeObserver(fitToContainer).observe(container);
  // audio may only start from a user gesture: any first tap or key unlocks it
  for (const ev of ['pointerdown', 'keydown', 'touchend'] as const) document.addEventListener(ev, unlock, { capture: true, passive: true });

  // local debugging only (never on reddit.com)
  if (location.hostname === 'localhost') Object.assign(window, { __hookline: game, __hooklineAudio: audioTap });
});

function postLevelId(): string | null {
  try {
    const id: unknown = context.postData?.levelId;
    if (typeof id === 'string') return id;
  } catch {
    // no Reddit context (local preview)
  }
  const q = new URLSearchParams(location.search).get('level');
  return location.hostname === 'localhost' && q ? q : null;
}
