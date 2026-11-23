import { context, requestExpandedMode } from '@devvit/web/client';
import { twistFor } from '../shared/sim/daily';

const TWIST_TITLES: Record<string, string> = {
  calm: 'Calm night',
  windy: 'Wind storm',
  'low-gravity': 'Low gravity',
  blackout: 'Blackout',
  'rush-hour': 'Rush hour',
  'star-shower': 'Star shower',
};

const today = new Date().toISOString().slice(0, 10);

const start = document.getElementById('start-button');
start?.addEventListener('click', (e) => {
  requestExpandedMode(e, 'game');
});

const levelPost = (): { name: string; creator: string } | null => {
  try {
    const d = context.postData;
    if (d && typeof d.levelId === 'string' && typeof d.name === 'string' && typeof d.creator === 'string') return { name: d.name, creator: d.creator };
  } catch {
    // no Reddit context
  }
  return null;
};
const level = levelPost();
const setText = (id: string, text: string): void => {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
};

const twist = document.getElementById('twist');
if (twist) twist.textContent = `Today's twist: ${TWIST_TITLES[twistFor(today)] ?? 'Calm night'}`;

const day = document.getElementById('day');
if (day) day.textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });

if (level) {
  // a community level's post: show the level, not today's course
  setText('day', 'Community level');
  setText('title', level.name);
  setText('tagline', `made by u/${level.creator}`);
  setText('twist', 'They cleared it. Can you?');
  setText('hint', 'Hookline · player-made level');
  setText('start-button', '▶ Play level');
  document.getElementById('title')?.classList.add('title-level');
}
