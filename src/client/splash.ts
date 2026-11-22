import { requestExpandedMode } from '@devvit/web/client';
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

const twist = document.getElementById('twist');
if (twist) twist.textContent = `Today's twist: ${TWIST_TITLES[twistFor(today)] ?? 'Calm night'}`;

const day = document.getElementById('day');
if (day) day.textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
