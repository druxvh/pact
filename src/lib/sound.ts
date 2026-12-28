/**
 * Tiny synthesised chimes (Web Audio) — no audio files to ship, nothing to download.
 * The old timer called `new Audio('')`, which plays nothing.
 */
let ctx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  try {
    ctx ??= new (window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(c: AudioContext, freq: number, start: number, duration: number, gain = 0.16) {
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = 'sine';
  osc.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(gain, start + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(g).connect(c.destination);
  osc.start(start);
  osc.stop(start + duration + 0.05);
}

/** `up` = a focus session ended (resolve upward); `down` = break over (gentle nudge back). */
export function playChime(kind: 'up' | 'down' = 'up'): void {
  const c = getCtx();
  if (!c) return;
  // A tab nobody has clicked yet may not make a sound. Notes set down now would wait and ring at the first click, minutes later.
  if (c.state === 'suspended') {
    const asked = Date.now();
    void c.resume().then(
      () => Date.now() - asked < 1000 && chime(c, kind),
      () => {},
    );
    return;
  }
  chime(c, kind);
}

function chime(c: AudioContext, kind: 'up' | 'down'): void {
  const t = c.currentTime + 0.02;
  const notes = kind === 'up' ? [523.25, 659.25, 783.99, 1046.5] : [783.99, 659.25, 523.25];
  notes.forEach((f, i) => {
    tone(c, f, t + i * 0.13, 0.55);
  });
}

/** Soft click for UI feedback (not used yet by default; handy for toggles). */
export function playTick(): void {
  const c = getCtx();
  if (!c) return;
  tone(c, 1200, c.currentTime, 0.05, 0.05);
}

/** A camera shutter: a short burst of noise (the curtain) and a low thump (the mirror). Used by the camera. */
export function playShutter(): void {
  const c = getCtx();
  if (!c) return;
  const t = c.currentTime + 0.005;
  const length = Math.floor(c.sampleRate * 0.07);
  const buffer = c.createBuffer(1, length, c.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 2;
  const noise = c.createBufferSource();
  noise.buffer = buffer;
  const hp = c.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 1800;
  const g = c.createGain();
  g.gain.setValueAtTime(0.22, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
  noise.connect(hp).connect(g).connect(c.destination);
  noise.start(t);
  tone(c, 180, t, 0.09, 0.12);
  tone(c, 1500, t + 0.075, 0.04, 0.05);
}
