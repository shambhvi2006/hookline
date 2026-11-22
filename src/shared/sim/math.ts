// Deterministic math helpers.
// JS guarantees IEEE-754 results for + - * / and Math.sqrt / Math.floor, but NOT for
// Math.sin / Math.hypot / Math.atan2 (they can differ between V8 on the server and
// JavaScriptCore on iOS). Anything the simulation step depends on must use these instead.

export const mulberry32 = (seed: number): (() => number) => {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** FNV-1a 32-bit string hash. */
export const hashString = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};

export const dist = (dx: number, dy: number): number => Math.sqrt(dx * dx + dy * dy);

const TWO_PI = 6.283185307179586;
const PI = 3.141592653589793;

/** sin(x) using only IEEE-exact operations (Taylor series to x^15 on [-PI/2, PI/2]). */
export const dsin = (x: number): number => {
  let r = x - Math.floor(x / TWO_PI) * TWO_PI; // [0, 2PI)
  if (r > PI) r -= TWO_PI; // [-PI, PI]
  if (r > PI / 2) r = PI - r; // fold to [-PI/2, PI/2], where the series is accurate to ~1e-12
  else if (r < -PI / 2) r = -PI - r;
  const r2 = r * r;
  // Horner form of r - r^3/3! + r^5/5! - ... - r^15/15!
  return (
    r *
    (1 +
      r2 *
        (-1 / 6 +
          r2 *
            (1 / 120 +
              r2 *
                (-1 / 5040 +
                  r2 *
                    (1 / 362880 +
                      r2 * (-1 / 39916800 + r2 * (1 / 6227020800 + r2 * (-1 / 1307674368000))))))))
  );
};

export const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
