import * as Phaser from 'phaser';
import { context } from '@devvit/web/client';
import { setBootLevel } from './game/levelStore';
import { Builder } from './scenes/Builder';
import { Creator } from './scenes/Creator';
import { HowTo } from './scenes/HowTo';
import { Leaderboard } from './scenes/Leaderboard';
import { Levels } from './scenes/Levels';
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
  scene: [Play, Creator, HowTo, Leaderboard, Levels, Builder],
};

document.addEventListener('DOMContentLoaded', () => {
  // a community level's own post opens straight into that level
  setBootLevel(postLevelId());
  const game = new Phaser.Game(config);

  // local debugging only (never on reddit.com)
  if (location.hostname === 'localhost') Object.assign(window, { __hookline: game });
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
