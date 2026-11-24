// Daily medals: targets anyone can chase, not just #1. Based on the course's par time
// (the solver's run), which a good human can beat thanks to stars and hook choices.

export type Medal = 'gold' | 'silver' | 'bronze';

export const MEDAL_GAPS = { gold: 120, silver: 480 } as const; // ticks over par (1 s, 4 s)

/** Medal for a finishing score (ticks minus star bonus); any finish gets bronze. */
export const medalFor = (score: number, parTicks: number): Medal =>
  score <= parTicks + MEDAL_GAPS.gold ? 'gold' : score <= parTicks + MEDAL_GAPS.silver ? 'silver' : 'bronze';

export const medalTarget = (m: Exclude<Medal, 'bronze'>, parTicks: number): number => parTicks + MEDAL_GAPS[m];

export const MEDAL_EMOJI: Record<Medal, string> = { gold: '🥇', silver: '🥈', bronze: '🥉' };
export const MEDAL_COLOR: Record<Medal, number> = { gold: 0xffd84a, silver: 0xd7deef, bronze: 0xe0965a };
