/**
 * The raw material of the sounds, worked out sample by sample: no recordings. Each buffer is long, made once, and closes on itself without a seam; what the ear
 * would recognise as a repeat (a wave, a gust, a crackle, a chirp) is not in the buffers but is played by the engine at moments of its own.
 */
export type Rand = () => number;

/** Folds the last `fade` samples over the first ones, so that the end runs into the beginning. Returns a shorter array. */
export function seamless(x: Float32Array, fade: number): Float32Array {
  const n = x.length - fade;
  const out = x.slice(0, n);
  for (let i = 0; i < fade; i++) {
    const t = (i / fade) * (Math.PI / 2);
    // equal power: noise is uncorrelated, a straight cross-fade would dip in the middle
    out[i] = (x[i] as number) * Math.sin(t) + (x[n + i] as number) * Math.cos(t);
  }
  return out;
}
/** Scales to a given loudness (RMS), but never past `peak`. */
export function level(x: Float32Array, rms: number, peak = 0.98): Float32Array {
  let sum = 0;
  let top = 0;
  for (const v of x) {
    sum += v * v;
    top = Math.max(top, Math.abs(v));
  }
  const now = Math.sqrt(sum / Math.max(1, x.length));
  const k = now > 0 ? Math.min(rms / now, peak / top) : 0;
  for (let i = 0; i < x.length; i++) x[i] = (x[i] as number) * k;
  return x;
}

export function white(n: number, rand: Rand): Float32Array {
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = rand() * 2 - 1;
  return x;
}
/** −3 dB per octave (Paul Kellet's filter): the hiss of rain and air. */
export function pink(n: number, rand: Rand): Float32Array {
  const x = new Float32Array(n);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  for (let i = 0; i < n; i++) {
    const w = rand() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.016898;
    x[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
    b6 = w * 0.115926;
  }
  return x;
}
/** −6 dB per octave, leaking so that it never drifts away: distance, rumble, depth. */
export function brown(n: number, rand: Rand): Float32Array {
  const x = new Float32Array(n);
  let v = 0;
  for (let i = 0; i < n; i++) {
    v = (v + 0.02 * (rand() * 2 - 1)) / 1.004;
    x[i] = v;
  }
  return x;
}

/** A tone that dies away, added into `x` from sample `at` (running over the end back to the start, so the loop stays seamless). */
function ring(x: Float32Array, at: number, rate: number, hz: number, to: number, seconds: number, gain: number) {
  const n = Math.floor(seconds * 5 * rate);
  const rise = Math.max(8, rate * 0.0006);
  const dies = Math.exp(-1 / (seconds * rate));
  let phase = 0;
  let loud = gain;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    phase += (2 * Math.PI * (hz + (to - hz) * Math.min(1, t / (seconds * 3)))) / rate;
    const k = (at + i) % x.length;
    x[k] = (x[k] as number) + Math.sin(phase) * loud * Math.min(1, i / rise);
    loud *= dies;
  }
}
/** Drops on leaves and glass: many tiny clicks with a pitch, most of them far away. */
export function drops(n: number, rate: number, rand: Rand, perSecond = 70): Float32Array {
  const x = new Float32Array(n);
  const count = Math.round((n / rate) * perSecond);
  for (let i = 0; i < count; i++) {
    const hz = 1300 + rand() ** 2 * 5200;
    ring(x, Math.floor(rand() * n), rate, hz, hz * 0.82, 0.0014 + rand() * 0.0035, rand() ** 3.2);
  }
  return x;
}
/** Water over stones: bubbles, each a short tone that rises as the bubble closes. */
export function bubbles(n: number, rate: number, rand: Rand, perSecond = 46): Float32Array {
  const x = new Float32Array(n);
  const count = Math.round((n / rate) * perSecond);
  for (let i = 0; i < count; i++) {
    const hz = 330 + rand() ** 1.7 * 1500;
    ring(x, Math.floor(rand() * n), rate, hz, hz * (1.12 + rand() * 0.45), 0.009 + rand() * 0.026, 0.2 + 0.6 * rand() ** 1.8);
  }
  return x;
}
/** One crack of a log: a burst that is over in milliseconds, sometimes with a second one on its heels. */
export function crackle(rate: number, rand: Rand): Float32Array {
  const n = Math.floor(rate * 0.09);
  const x = new Float32Array(n);
  const bursts = rand() < 0.35 ? 2 + Math.floor(rand() * 2) : 1;
  for (let b = 0; b < bursts; b++) {
    const at = b === 0 ? 0 : Math.floor(rand() * n * 0.6);
    const dies = rate * (0.0012 + rand() * 0.006);
    let low = 0;
    for (let i = at; i < n; i++) {
      low += (rand() * 2 - 1 - low) * 0.62; // takes the glassy edge off
      x[i] = (x[i] as number) + low * Math.exp(-(i - at) / dies) * Math.min(1, (i - at) / 6) * (b === 0 ? 1 : 0.6);
    }
  }
  for (let i = 0; i < 64; i++) x[n - 1 - i] = ((x[n - 1 - i] as number) * i) / 64;
  return level(x, 1, 0.95);
}
/** One "crick" of a cricket: a few quick strokes of the wing on one high note. */
export function chirp(rate: number, rand: Rand, hz: number): Float32Array {
  const strokes = 3 + Math.floor(rand() * 2);
  const every = 0.021 + rand() * 0.004;
  const n = Math.floor(rate * (strokes * every + 0.02));
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const k = Math.floor(t / every);
    const u = (t - k * every) / (every * 0.72);
    if (k >= strokes || u >= 1) continue;
    const env = Math.sin(Math.PI * u) ** 2 * (0.55 + (0.45 * (k + 1)) / strokes);
    x[i] = env * (Math.sin(2 * Math.PI * hz * t) + 0.12 * Math.sin(4 * Math.PI * hz * t)) * 0.8;
  }
  return x;
}
