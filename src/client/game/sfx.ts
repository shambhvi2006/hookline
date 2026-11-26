// Sound, synthesized with Web Audio: no audio files, nothing to download or license.
// Client-only (the sim never touches this). Everything fails soft: no AudioContext, no sound.
//
// The hook is musical: every grab plays the next note of a melody over a I–vi–IV–V loop
// (C, Am, F, G), with a bass note when the chord changes. A clean run builds a little tune
// that climbs as your streak grows; a crash resets it. Everything sits in C major
// pentatonic-friendly notes, so nothing ever clashes.

import { read, write } from './storage';

const MUTE_KEY = 'hookline:muted';
const VOLUME = 0.6;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let comp: DynamicsCompressorNode | null = null;
let echo: GainNode | null = null; // send bus into a soft feedback delay
let noiseBuf: AudioBuffer | null = null;
let muted = read(MUTE_KEY) === true;
let wind: { src: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode } | null = null;
let streak = 0; // grabs this run (drives the melody)

const now = (): number => ctx?.currentTime ?? 0;
const midi = (n: number): number => 440 * 2 ** ((n - 69) / 12);

// ---------------------------------------------------------------- iOS: play as media

/** A tiny silent WAV: playing it through an <audio> element moves iOS into the "media" audio
 *  session, so Web Audio isn't silenced by the ring/silent switch (it is by default). */
const silentWav = (): string => {
  const rate = 8000;
  const n = 800; // 0.1 s
  const buf = new ArrayBuffer(44 + n);
  const v = new DataView(buf);
  const str = (o: number, t: string) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + n, true);
  str(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate, true);
  v.setUint16(32, 1, true);
  v.setUint16(34, 8, true);
  str(36, 'data');
  v.setUint32(40, n, true);
  for (let i = 0; i < n; i++) v.setUint8(44 + i, 128);
  let bin = '';
  new Uint8Array(buf).forEach((b) => (bin += String.fromCharCode(b)));
  return `data:audio/wav;base64,${btoa(bin)}`;
};
let mediaSession: HTMLAudioElement | null = null;

const playAsMedia = (): void => {
  try {
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    if (nav.audioSession) nav.audioSession.type = 'playback'; // Safari 17+
    if (!mediaSession) {
      mediaSession = new Audio(silentWav()); // older iOS
      mediaSession.loop = true;
      mediaSession.setAttribute('playsinline', '');
      mediaSession.volume = 0.01;
    }
    if (mediaSession.paused) void mediaSession.play().catch(() => undefined);
  } catch {
    // not supported: the switch may silence sound on iPhone
  }
};

// ---------------------------------------------------------------- setup

/** Creates / resumes the audio context. Call from a user gesture (pointerdown / keydown). */
export const unlock = (): void => {
  if (!muted) playAsMedia();
  try {
    if (!ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.connect(ctx.destination);
      master = ctx.createGain();
      master.gain.value = muted ? 0 : VOLUME;
      master.connect(comp);
      // soft echo: delay -> lowpass -> feedback, mixed back into master
      echo = ctx.createGain();
      echo.gain.value = 0.32;
      const delay = ctx.createDelay(1);
      delay.delayTime.value = 0.19;
      const tone = ctx.createBiquadFilter();
      tone.type = 'lowpass';
      tone.frequency.value = 2600;
      const fb = ctx.createGain();
      fb.gain.value = 0.3;
      echo.connect(delay).connect(tone).connect(fb).connect(delay);
      tone.connect(master);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') void ctx.resume();
  } catch {
    ctx = null;
  }
};

/** Local recording (localhost only, see game.ts): the game's sound as a MediaStream. */
export const audioTap = (): MediaStream | null => {
  if (!ctx || !comp) return null;
  const d = ctx.createMediaStreamDestination();
  comp.connect(d);
  return d.stream;
};

export const isMuted = (): boolean => muted;
export const setMuted = (m: boolean): void => {
  muted = m;
  write(MUTE_KEY, m);
  if (ctx && master) master.gain.setTargetAtTime(m ? 0 : VOLUME, now(), 0.02);
};

const ready = (): boolean => !!ctx && !!master && ctx.state === 'running' && !muted;

// ---------------------------------------------------------------- voices

type Voice = { type?: OscillatorType; vol?: number; to?: number; delay?: number; attack?: number; wet?: number };

/** One enveloped oscillator note; `wet` sends some of it into the echo. */
const tone = (freq: number, dur: number, o: Voice = {}): void => {
  if (!ready() || !ctx || !master) return;
  const t = now() + (o.delay ?? 0);
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(freq, t);
  if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + dur);
  const vol = o.vol ?? 0.25;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + (o.attack ?? 0.004));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(master);
  if (o.wet && echo) {
    const s = ctx.createGain();
    s.gain.value = o.wet;
    g.connect(s).connect(echo);
  }
  osc.start(t);
  osc.stop(t + dur + 0.05);
};

/** A plucked, bell-ish note: triangle body + quiet octave sparkle, with echo. */
const pluck = (freq: number, vol = 0.22, delay = 0, dur = 0.42): void => {
  tone(freq, dur, { type: 'triangle', vol, delay, wet: 0.7 });
  tone(freq * 2, dur * 0.5, { type: 'sine', vol: vol * 0.35, delay, wet: 0.5 });
};

const noise = (dur: number, o: { freq?: number; to?: number; q?: number; vol?: number; type?: BiquadFilterType; delay?: number } = {}): void => {
  if (!ready() || !ctx || !master || !noiseBuf) return;
  const t = now() + (o.delay ?? 0);
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = o.type ?? 'bandpass';
  f.frequency.setValueAtTime(o.freq ?? 1500, t);
  if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + dur);
  f.Q.value = o.q ?? 1;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(o.vol ?? 0.2, t + Math.min(0.03, dur / 3));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t, Math.random() * 0.5);
  src.stop(t + dur + 0.05);
};

// ---------------------------------------------------------------- the tune

// I–vi–IV–V in C: chord tones (MIDI) and bass roots. Two grabs per chord.
const CHORDS = [
  { tones: [60, 64, 67], bass: 36 }, // C
  { tones: [57, 60, 64], bass: 33 }, // Am
  { tones: [53, 57, 60], bass: 29 }, // F
  { tones: [55, 59, 62], bass: 31 }, // G
];

/** The note for grab number n: walks up the current chord, and the whole line climbs an
 *  octave every 8 grabs (up to two), so a long clean run sounds like it's building. */
const melodyNote = (n: number): { note: number; bass: number | null } => {
  const chord = CHORDS[Math.floor(n / 2) % 4]!;
  const lift = Math.min(2, Math.floor(n / 8)) * 12;
  const tone = chord.tones[(n % 2) + (Math.floor(n / 8) % 2)]!; // vary the voicing each pass
  return { note: tone + 12 + lift, bass: n % 2 === 0 ? chord.bass : null };
};

/** Current place in the tune (0 at the start of a run). */
export const comboCount = (): number => streak;

// ---------------------------------------------------------------- the game's sounds

export const sfx = {
  /** new run: the tune starts again from the top */
  reset(): void {
    streak = 0;
  },
  /** rope catches: the next note of the melody, plus a bass note on chord changes */
  grab(): void {
    const m = melodyNote(streak++);
    pluck(midi(m.note), 0.2);
    if (m.bass !== null) tone(midi(m.bass + 12), 0.28, { type: 'sine', vol: 0.3, to: midi(m.bass + 12) * 0.98 });
    noise(0.05, { freq: 4200, q: 3, vol: 0.05 }); // a little rope "tick"
  },
  /** letting go: a quiet breath of air (the melody carries the rhythm) */
  release(): void {
    noise(0.22, { freq: 900, to: 2200, q: 0.8, vol: 0.06 });
  },
  /** a perfect release: a soft high shimmer in key, a step higher for each one in a row */
  perfect(n: number): void {
    const m = melodyNote(Math.max(0, streak - 1));
    tone(midi(m.note + 24 + Math.min(n - 1, 4) * 2), 0.16, { type: 'sine', vol: 0.07, wet: 0.8 });
  },
  land(): void {
    tone(196, 0.09, { type: 'sine', vol: 0.22, to: 150 });
    noise(0.04, { freq: 2400, q: 2, vol: 0.05 });
  },
  hop(): void {
    tone(midi(67), 0.14, { type: 'triangle', vol: 0.14, to: midi(74), wet: 0.4 });
  },
  /** sparkle in key: an octave above the current chord */
  star(): void {
    const m = melodyNote(Math.max(0, streak - 1));
    pluck(midi(m.note + 12), 0.16);
    pluck(midi(m.note + 19), 0.14, 0.07, 0.5);
  },
  boost(): void {
    noise(0.35, { freq: 500, to: 3800, q: 0.9, vol: 0.12 });
    [0, 4, 7, 12].forEach((s, i) => tone(midi(72 + s), 0.12, { type: 'triangle', vol: 0.1, delay: i * 0.035, wet: 0.5 }));
  },
  /** a soft "bwomp" rather than a harsh crash: you'll hear it a lot */
  crash(): void {
    streak = 0;
    tone(midi(52), 0.38, { type: 'sine', vol: 0.32, to: midi(40) });
    tone(midi(59), 0.3, { type: 'triangle', vol: 0.08, to: midi(47) });
    noise(0.18, { freq: 700, to: 200, type: 'lowpass', vol: 0.12 });
  },
  /** strummed C major chord climbing into a high bell */
  finish(): void {
    [60, 64, 67, 72, 76, 79].forEach((n, i) => pluck(midi(n), 0.16, i * 0.06, 0.9));
    tone(midi(36), 0.9, { type: 'sine', vol: 0.3 });
    pluck(midi(84), 0.14, 0.42, 1.2);
  },
  newBest(): void {
    [72, 76, 79, 84, 88].forEach((n, i) => pluck(midi(n), 0.12, i * 0.05, 0.5));
  },
  level(): void {
    pluck(midi(79), 0.12);
    pluck(midi(84), 0.12, 0.09, 0.6);
  },
  split(ahead: boolean): void {
    if (ahead) {
      pluck(midi(76), 0.12);
      pluck(midi(79), 0.12, 0.07);
    } else {
      pluck(midi(67), 0.1);
      pluck(midi(64), 0.1, 0.09);
    }
  },
  click(): void {
    tone(midi(84), 0.05, { type: 'triangle', vol: 0.06 });
  },
  firework(): void {
    noise(0.6, { freq: 2800, to: 700, q: 0.6, vol: 0.08, delay: 0.05 });
    pluck(midi(91), 0.06, 0.1, 0.4);
  },
  /** skimmed past danger: a quick airy swish with a bright ping */
  nearMiss(): void {
    noise(0.25, { freq: 4000, to: 900, q: 1.5, vol: 0.12 });
    pluck(midi(88), 0.08, 0.04, 0.3);
  },
  /** a Skywriter dot: a rising scale as you paint more of the shape */
  paint(n: number): void {
    const scale = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
    pluck(midi(72 + scale[n % scale.length]!), 0.07, 0, 0.25);
  },
  /** a rescued cat: a happy two-note "mew" */
  cat(): void {
    tone(midi(81), 0.12, { type: 'triangle', vol: 0.12, to: midi(86) });
    tone(midi(86), 0.18, { type: 'triangle', vol: 0.1, delay: 0.12, to: midi(83) });
    [0, 4, 7].forEach((st, i) => pluck(midi(76 + st), 0.08, 0.25 + i * 0.05));
  },
  /** your colour changed */
  colour(c: number): void {
    pluck(midi([67, 71, 74][c] ?? 67), 0.12, 0, 0.3);
    pluck(midi([79, 83, 86][c] ?? 79), 0.08, 0.05, 0.3);
  },
  /** tutorial prompt: a gentle "now!" cue */
  cue(): void {
    pluck(midi(72), 0.1);
  },
};

/** Rushing air while running; `speed01` is 0..1. Call every frame; 0 fades it out. */
export const setWind = (speed01: number): void => {
  if (!ctx || !master || !noiseBuf) return;
  try {
    if (!wind && speed01 > 0) {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 0.6;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(master);
      src.start();
      wind = { src, gain, filter };
    }
    if (!wind) return;
    const s = Math.max(0, Math.min(1, speed01));
    wind.gain.gain.setTargetAtTime(s * s * 0.06, now(), 0.1);
    wind.filter.frequency.setTargetAtTime(250 + s * 1200, now(), 0.1);
  } catch {
    wind = null;
  }
};

/** A short buzz on phones that support it (Android). Silent when the game is muted or the user prefers reduced motion. */
const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export const buzz = (pattern: number | number[]): void => {
  if (muted || reduce || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(pattern);
  } catch {
    // some webviews throw instead of ignoring
  }
};
