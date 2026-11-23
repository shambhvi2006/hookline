// Physics constants ported 1:1 from reference/prototype-core.js. Tune here only.
export const DT = 1 / 120; // fixed timestep (s)
export const TICKS_PER_SECOND = 120;
export const MAX_TICKS = TICKS_PER_SECOND * 60; // runs time out after 60 s

export const VIEW_W = 360;
export const VIEW_H = 560; // also the street level: falling below VIEW_H + FALL_MARGIN = death
export const FALL_MARGIN = 30;
export const COURSE_END = 5600; // finish line x (prototype END)

export const GRAVITY = 1500;
export const RANGE = 235; // max grab distance
export const MAX_SPEED = 1150;
export const REEL_SPEED = 55; // rope shortens this many px/s while attached
export const MIN_ROPE = 70;
export const AIR_DRAG = 0.04; // vx *= 1 - AIR_DRAG * DT
export const PLAYER_RADIUS = 9;
export const ROOF_FRICTION = 1.2; // vx *= 1 - ROOF_FRICTION * DT while standing on a roof...
export const ROOF_RUN_SPEED = 230; // ...but never below this: on a roof you keep running (no soft-locks)

export const ROOF_JUMP_SPEED = 760; // press on a roof: hop ~190 px (apex v²/2g), then grab mid-air

export const START_X = 60;
export const START_Y = 150;
export const START_VX = 270;
