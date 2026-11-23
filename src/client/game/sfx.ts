// Sound effects, synthesized with Web Audio: no audio files, nothing to download or license.
// Client-only (the sim never touches this). Everything fails soft: no AudioContext, no sound.
// Browsers only allow audio after a user gesture, so `unlock()` is called from the first press.

import { read, write } from './storage';

const MUTE_KEY = 'hookline:muted';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let muted = read(MUTE_KEY) === true;
// rushing air while you swing (gain follows your speed)
let wind: { src: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode } | null = null;

const now = (): number => ctx?.currentTime ?? 0;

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
    // Safari 17+: say it directly
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    if (nav.audioSession) nav.audioSession.type = 'playback';
    // older iOS: a silent looping <audio> element does the same
    if (!mediaSession) {
      mediaSession = new Audio(silentWav());
      mediaSession.loop = true;
      mediaSession.setAttribute('playsinline', '');
      mediaSession.volume = 0.01;
    }
    if (mediaSession.paused) void mediaSession.play().catch(() => undefined);
  } catch {
    // not supported: the switch may silence sound on iPhone
  }
};

/** Creates / resumes the audio context. Call from a user gesture (pointerdown / keydown). */
export const unlock = (): void => {
  if (!muted) playAsMedia();
  try {
    if (!ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      const comp = ctx.createDynamicsCompressor();
      comp.connect(ctx.destination);
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.55;
      master.connect(comp);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') void ctx.resume();
  } catch {
    ctx = null;
  }
};

export const isMuted = (): boolean => muted;
export const setMuted = (m: boolean): void => {
  muted = m;
  write(MUTE_KEY, m);
  if (ctx && master) master.gain.setTargetAtTime(m ? 0 : 0.55, now(), 0.02);
};

const ready = (): boolean => !!ctx && !!master && ctx.state === 'running' && !muted;

type Wave = OscillatorType;

/** One enveloped oscillator note, optionally sliding in pitch. */
const tone = (freq: number, dur: number, opts: { type?: Wave; vol?: number; to?: number; delay?: number; attack?: number } = {}): void => {
  if (!ready() || !ctx || !master) return;
  const t = now() + (opts.delay ?? 0);
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = opts.type ?? 'sine';
  o.frequency.setValueAtTime(freq, t);
  if (opts.to) o.frequency.exponentialRampToValueAtTime(opts.to, t + dur);
  const vol = opts.vol ?? 0.3;
  const a = opts.attack ?? 0.005;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
};

/** A filtered noise burst (whooshes, thuds, crashes). */
const noise = (dur: number, opts: { freq?: number; to?: number; q?: number; vol?: number; type?: BiquadFilterType; delay?: number } = {}): void => {
  if (!ready() || !ctx || !master || !noiseBuf) return;
  const t = now() + (opts.delay ?? 0);
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = opts.type ?? 'bandpass';
  f.frequency.setValueAtTime(opts.freq ?? 1500, t);
  if (opts.to) f.frequency.exponentialRampToValueAtTime(opts.to, t + dur);
  f.Q.value = opts.q ?? 1;
  const g = ctx.createGain();
  g.gain.setValueAtTime(opts.vol ?? 0.3, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t, Math.random() * 0.5);
  src.stop(t + dur + 0.02);
};

const jitter = (v: number, amt = 0.06): number => v * (1 + (Math.random() - 0.5) * amt * 2);

// ---------------------------------------------------------------- the game's sounds

export const sfx = {
  /** rope shoots out and catches: a quick "thwip" */
  grab(): void {
    noise(0.09, { freq: 3800, to: 1400, q: 2, vol: 0.22 });
    tone(jitter(820), 0.08, { type: 'triangle', to: 520, vol: 0.16 });
  },
  /** letting go: a soft upward whoosh */
  release(): void {
    noise(0.16, { freq: 700, to: 2400, q: 1.2, vol: 0.12 });
  },
  land(): void {
    tone(130, 0.1, { to: 60, vol: 0.32 });
    noise(0.06, { freq: 500, type: 'lowpass', vol: 0.18 });
  },
  hop(): void {
    tone(jitter(320), 0.12, { type: 'triangle', to: 680, vol: 0.18 });
  },
  star(): void {
    tone(1318.5, 0.12, { type: 'triangle', vol: 0.2 });
    tone(1760, 0.22, { type: 'triangle', vol: 0.2, delay: 0.07 });
  },
  boost(): void {
    tone(260, 0.3, { type: 'sawtooth', to: 1300, vol: 0.09 });
    noise(0.3, { freq: 900, to: 4000, q: 0.8, vol: 0.14 });
  },
  crash(): void {
    noise(0.35, { freq: 1600, to: 180, type: 'lowpass', vol: 0.45 });
    tone(220, 0.32, { type: 'square', to: 55, vol: 0.12 });
  },
  finish(): void {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, i === 3 ? 0.5 : 0.16, { type: 'triangle', vol: 0.22, delay: i * 0.09 }));
    noise(0.6, { freq: 6000, q: 0.5, vol: 0.05, delay: 0.27 });
  },
  newBest(): void {
    [1046.5, 1318.5, 1568, 2093].forEach((f, i) => tone(f, 0.18, { type: 'sine', vol: 0.15, delay: i * 0.06 }));
  },
  /** entering a new level / zone */
  level(): void {
    tone(659.25, 0.12, { type: 'triangle', vol: 0.14 });
    tone(987.77, 0.2, { type: 'triangle', vol: 0.14, delay: 0.1 });
  },
  split(ahead: boolean): void {
    if (ahead) {
      tone(880, 0.1, { type: 'sine', vol: 0.16 });
      tone(1174.7, 0.16, { type: 'sine', vol: 0.16, delay: 0.08 });
    } else {
      tone(440, 0.12, { type: 'sine', vol: 0.14 });
      tone(349.2, 0.18, { type: 'sine', vol: 0.14, delay: 0.1 });
    }
  },
  click(): void {
    tone(1400, 0.04, { type: 'square', vol: 0.05 });
  },
  firework(): void {
    noise(0.5, { freq: 3000, to: 800, q: 0.7, vol: 0.12 });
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
      filter.Q.value = 0.7;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(master);
      src.start();
      wind = { src, gain, filter };
    }
    if (!wind) return;
    const s = Math.max(0, Math.min(1, speed01));
    wind.gain.gain.setTargetAtTime(s * s * 0.1, now(), 0.08);
    wind.filter.frequency.setTargetAtTime(300 + s * 1500, now(), 0.08);
  } catch {
    wind = null;
  }
};
