// Prints an ASCII overview of a daily course.
// Usage: npm run course -- [YYYY-MM-DD] [worldId]
import { dailyCourse, sectionAt, trace } from '../src/shared/sim/index.ts';

const date = process.argv[2] ?? new Date().toISOString().slice(0, 10);
const world = process.argv[3] ?? 'neon-night';
const t0 = performance.now();
const d = dailyCourse(date, world);
const ms = performance.now() - t0;
const c = d.course;

const CW = 40; // px per column
const RH = 28; // px per row
const cols = Math.ceil(c.end / CW) + 2;
const rows = 21;
const grid = Array.from({ length: rows }, () => Array<string>(cols).fill(' '));
const put = (x: number, y: number, ch: string) => {
  const col = Math.floor(x / CW);
  const row = Math.floor(y / RH);
  if (col >= 0 && col < cols && row >= 0 && row < rows) grid[row]![col] = ch;
};

for (const b of c.buildings)
  for (let x = b.x; x < b.x + b.w; x += CW / 2) for (let y = b.y; y < b.y + b.h; y += RH / 2) put(x, y, '#');
for (const s of c.spikes)
  for (let x = s.x; x < s.x + s.w; x += CW / 2) for (let y = Math.max(0, s.y); y < s.y + s.h; y += RH / 2) put(x, y, s.y < 0 ? 'V' : '^');
for (const p of trace(c, d.parLog, 6)) put(p.x, p.y, '.');
for (const h of c.hooks) put(h.bx, h.y, h.amp ? '@' : 'o');
for (const x of c.splits) for (let r = 0; r < rows; r += 4) put(x, r * RH, '|');
for (let r = 0; r < rows; r++) put(c.end, r * RH, 'F');

// graveyard: noisy-bot deaths per column, as a bar under the street
const deaths = Array<number>(cols).fill(0);
for (const x of d.noisy.deaths) deaths[Math.floor(x / CW)]!++;
const shade = ' .:-=+*#%@';
const max = Math.max(1, ...deaths);
const graveRow = deaths.map((n) => shade[Math.min(9, Math.ceil((n / max) * 9))]!).join('');

const sectionsRow = Array<string>(cols).fill(' ');
let last = '';
for (let col = 0; col < cols; col++) {
  const name = sectionAt(c, col * CW);
  if (name !== last) {
    for (let i = 0; i < name.length && col + i < cols; i++) sectionsRow[col + i] = name[i]!;
    last = name;
  }
}

console.log(`Hookline · ${date} · ${world} · seed attempt ${d.attempt} · generated in ${ms.toFixed(0)} ms`);
console.log(
  `par ${(d.parTicks / 120).toFixed(2)} s · noisy-bot finish rate ${(d.noisy.finishRate * 100).toFixed(0)}% · ` +
    `${c.hooks.length} hooks · ${c.buildings.length} buildings · ${c.spikes.length} hazards`,
);
console.log('legend: o hook  @ moving hook  # building  ^ spiked roof  V hanging hazard  . par line  | split  F finish');
console.log(sectionsRow.join(''));
for (const row of grid) console.log(row.join(''));
console.log(graveRow + '   <- graveyard (noisy-bot deaths)');
