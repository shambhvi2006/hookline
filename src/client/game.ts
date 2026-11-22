import * as Phaser from 'phaser';
import { Creator } from './scenes/Creator';
import { HowTo } from './scenes/HowTo';
import { Leaderboard } from './scenes/Leaderboard';
import { Play } from './scenes/Play';

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: 'game-container',
  backgroundColor: '#070a1f',
  scale: {
    mode: Phaser.Scale.RESIZE,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  input: { activePointers: 3 },
  render: { antialias: true },
  fps: { target: 60 },
  scene: [Play, Creator, HowTo, Leaderboard],
};

document.addEventListener('DOMContentLoaded', () => {
  const game = new Phaser.Game(config);
  // local debugging only (never on reddit.com)
  if (location.hostname === 'localhost') Object.assign(window, { __hookline: game });
});
