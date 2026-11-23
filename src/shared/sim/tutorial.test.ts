import assert from 'node:assert/strict';
import { test } from 'node:test';
import { levelCourse, parseLevel } from './level.ts';
import { newPlayer, step } from './step.ts';
import { TUTORIAL_LEVEL, coachPrompt } from './tutorial.ts';

void test('the practice level is a valid level', () => {
  assert.deepEqual(parseLevel(TUTORIAL_LEVEL), TUTORIAL_LEVEL);
});

void test('a player who follows every prompt finishes the practice run (and has to hop once)', () => {
  const course = levelCourse(TUTORIAL_LEVEL, 'Practice');
  const p = newPlayer(course);
  let holding = false;
  const seen = { hold: 0, release: 0, hop: 0 };
  let hopTicks = 0;
  while (!p.dead && !p.finished) {
    const prompt = coachPrompt(course, p, holding);
    if (prompt) seen[prompt]++;
    if (prompt === 'hold') holding = true;
    else if (prompt === 'release') holding = false;
    else if (prompt === 'hop') {
      holding = true;
      hopTicks = 1;
    } else if (hopTicks > 0 && p.hook === -1 && !p.onRoof && ++hopTicks > 60) holding = false; // hop missed: let go
    if (p.hook !== -1) hopTicks = 0;
    step(course, p, { hold: holding, choice: 'auto' });
  }
  assert.equal(p.dead, null, `died (${p.dead}) at x=${Math.round(p.x)}`);
  assert.ok(p.finished);
  assert.ok(seen.hop > 0, 'the roof lesson needs a hop');
});
