import { hookOptions, hookX, newPlayer, step } from './step.ts';
import { InputRecorder, toResult } from './replay.ts';
import type { Course, InputLog, PlayerState, RunResult } from './types.ts';

/**
 * The prototype's hold/release policy. The bot only *produces* an input log; the log is
 * what gets replayed and verified, so this may use non-exact math (Math.atan2) freely.
 */
export const botHold = (course: Course, p: PlayerState): boolean => {
  const tick = p.tick + 1;
  if (p.hook === -1) {
    const h = course.hooks[hookOptions(course, p, tick).auto];
    if (!h) return false;
    const hx = hookX(h, tick);
    return hx > p.x + 30 && (p.vy > 60 || p.y > h.y + 150);
  }
  const h = course.hooks[p.hook]!;
  const hx = hookX(h, tick);
  const ang = Math.atan2(p.x - hx, p.y - h.y);
  if (ang > 0.75 && p.vy < 0) return false;
  if (p.vy < -380 && p.x > hx) return false;
  return true;
};

export const runBot = (course: Course): { result: RunResult; log: InputLog } => {
  const p = newPlayer(course);
  const rec = new InputRecorder();
  while (!p.dead && !p.finished) {
    const hold = botHold(course, p);
    rec.record(p.tick + 1, hold, 'auto');
    step(course, p, { hold, choice: 'auto' });
  }
  return { result: toResult(course, p), log: rec.log };
};
