import { context, requestExpandedMode } from '@devvit/web/client';
import { featureFor, twistFor } from '../shared/sim/daily';
import { SECTION_INFO } from '../shared/sim/features';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** "Flood Tuesday · Blackout", or "Today's twist: Blackout" on plain days. */
const dayLine = (d: string, twistTitle: string): string => {
  const f = featureFor(d);
  return f === 'rooftops' ? `Today's twist: ${twistTitle}` : `${SECTION_INFO[f].day} ${WEEKDAYS[new Date(`${d}T00:00:00Z`).getUTCDay()]} · ${twistTitle}`;
};
import { fetchSplash } from './game/api';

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
if (twist) twist.textContent = dayLine(today, TWIST_TITLES[twistFor(today)] ?? 'Calm night');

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

// An older daily post still plays today's course; say so instead of showing an old date.
const dailyPostDay = (): string | null => {
  try {
    const d = context.postData;
    return d && d.kind === 'daily' && typeof d.day === 'string' ? d.day : null;
  } catch {
    return null;
  }
};
const postDay = dailyPostDay();
if (!level && postDay && postDay !== today) setText('day', "Today's course is live");

// Today at a glance. Fails soft: without the server the card stays as it is.
if (!level) {
  void fetchSplash().then((s) => {
    const box = document.getElementById('stats');
    if (!s || !box) return;
    const chips: [string, string][] = [];
    if (s.leader) chips.push([`#1 today: u/${s.leader.username} · ${(s.leader.score / 120).toFixed(2)}s`, 'gold']);
    else chips.push(['No finishers yet. Be the first!', 'gold']);
    if (s.endlessLeader) chips.push([`∞ ${s.endlessLeader.metres} m by u/${s.endlessLeader.username}`, 'teal']);
    if (s.deadliest) chips.push([`💀 Level ${s.deadliest.level} · ${s.deadliest.name}`, 'red']);
    // at most 4 chips so the card fits short feed heights: yours replaces the player count
    const mine = [s.me && s.me.streak > 1 ? `🔥 ${s.me.streak}-day streak` : '', s.me?.rank ? `you're #${s.me.rank}` : ''].filter(Boolean).join(' · ');
    if (mine) chips.push([mine, 'gold']);
    else if (s.live > 1) chips.push([`🟢 ${s.live} swinging now`, 'teal']);
    else if (s.players) chips.push([`${s.players} ${s.players === 1 ? 'player' : 'players'} today`, '']);
    box.replaceChildren(
      ...chips.map(([text, cls]) => {
        const el = document.createElement('span');
        el.className = `chip ${cls}`.trim();
        el.textContent = text;
        return el;
      }),
    );
    box.hidden = false;
    const twistEl = document.getElementById('twist');
    if (twistEl) twistEl.textContent = dayLine(s.day, TWIST_TITLES[s.twist] ?? 'Calm night');
  });
}
