import { COURSE_END, VIEW_H } from './constants.ts';
import { mulberry32 } from './math.ts';
import type { Course, Hook, Rect, Section } from './types.ts';

export const SECTIONS: readonly Section[] = [
  { name: 'Warm-up', from: 0 },
  { name: 'Easy Street', from: 0.15 },
  { name: 'First Spikes', from: 0.3 },
  { name: 'Moving Parts', from: 0.45 },
  { name: 'The Gauntlet', from: 0.65 },
  { name: 'Last Stretch', from: 0.85 },
];

/** A course with none of the daily extras (prototype, tests). */
export const EMPTY_EXTRAS = {
  twist: 'calm',
  gravity: 1,
  pickups: [],
  movers: [],
  winds: [],
  drops: [],
  events: [],
} as const satisfies Pick<Course, 'twist' | 'gravity' | 'pickups' | 'movers' | 'winds' | 'drops' | 'events'>;

/** Index (0-based) of the section/level at x. */
export const sectionIndexAt = (course: Course, x: number): number => {
  const f = x / course.end;
  let idx = 0;
  course.sections.forEach((s, i) => {
    if (f >= s.from) idx = i;
  });
  return idx;
};

export const sectionAt = (course: Course, x: number): string => {
  const f = x / course.end;
  let name = course.sections[0]?.name ?? '';
  for (const s of course.sections) if (f >= s.from) name = s.name;
  return name;
};

/**
 * Straight port of the prototype's genCourse (hooks + spikes, no buildings).
 * Phase 2 replaces this with the full skyline generator; kept so the tuned prototype
 * feel can be compared against.
 */
export const prototypeCourse = (seed: number, worldId = 'neon-night'): Course => {
  const R = mulberry32(seed);
  const hooks: Hook[] = [{ bx: 170, y: 130, amp: 0, freq: 0, phase: 0 }];
  const spikes: Rect[] = [];
  const END = COURSE_END;
  let x = 170;
  while (x < END - 260) {
    const d = x / END;
    const gap = 150 + d * 105 + R() * 45;
    x += gap;
    const y = 95 + R() * (55 + d * 105);
    const moving = d > 0.55 && R() < 0.35;
    hooks.push({
      bx: x,
      y,
      amp: moving ? 26 + R() * 22 : 0,
      freq: 1 + R() * 1.1,
      phase: R() * 6,
    });
    if (d > 0.22 && R() < 0.45 + d * 0.35) {
      const sx = x - gap * (0.35 + R() * 0.3) - 14;
      if (d > 0.45 && R() < 0.4) {
        spikes.push({ x: sx, y: 0, w: 28, h: 40 + R() * (30 + d * 50) });
      } else {
        const hg = 110 + R() * (90 + d * 150);
        spikes.push({ x: sx, y: VIEW_H - hg, w: 28, h: hg });
      }
    }
  }
  return {
    seed,
    worldId,
    end: END,
    hooks,
    buildings: [],
    spikes,
    splits: [END * 0.25, END * 0.5, END * 0.75],
    sections: SECTIONS,
    ...EMPTY_EXTRAS,
  };
};
