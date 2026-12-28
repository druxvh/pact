/**
 * The sound machine. One for the page: whoever presses play takes it over, and another pact tab that starts playing quiets this one.
 *
 * Steady sounds are loops of noise through filters (synth.ts); swells, gusts, cracks and chirps are scheduled a few seconds ahead by one slow timer, so
 * nothing repeats and nothing depends on the timer being on time (a hidden tab's timers run once a second). Every change of loudness is a ramp: no clicks.
 * Paused means suspended: no work at all.
 */
import { type Levels, SOUNDS, type Sound } from './logic';
import { brown, bubbles, chirp, crackle, drops, level, pink, type Rand, seamless } from './synth';

type Voice = { gain: GainNode /** Plans what happens until `until` (context time). */; plan?: (until: number, now: number) => void; stop: () => void };

const LOOP = 13; // seconds of noise; the ear cannot learn thirteen seconds of hiss
const AHEAD = 3.5;
const EVERY_MS = 1000;
const FADE_IN = 1.6;
const FADE_OUT = 0.7;
/** Loudness of each sound at 100, set so that equal levels sound about equally present. */
const TRIM: Record<Sound, number> = { rain: 0.85, waves: 1.15, wind: 1.1, fire: 1.3, stream: 0.8, night: 1.6, brown: 1.05 };
/** A fader feels even when loudness goes with the square of its position. */
export const loudness = (v: number): number => (Math.min(100, Math.max(0, v)) / 100) ** 2;

export type Contextish = AudioContext;
export type EngineOptions = {
  create: () => Contextish;
  rand?: Rand;
  every?: (fn: () => void, ms: number) => () => void;
  after?: (fn: () => void, ms: number) => () => void;
};
const interval = (fn: () => void, ms: number) => {
  const t = setInterval(fn, ms);
  return () => clearInterval(t);
};
const timeout = (fn: () => void, ms: number) => {
  const t = setTimeout(fn, ms);
  return () => clearTimeout(t);
};

export class Engine {
  private ctx: Contextish | null = null;
  private master!: GainNode;
  private meter!: AnalyserNode;
  private bins = new Uint8Array(0);
  private voices = new Map<Sound, Voice>();
  private buffers = new Map<string, AudioBuffer>();
  private stopTimer: (() => void) | null = null;
  private stopSleep: (() => void) | null = null;
  private levels: Levels | null = null;
  private volume = 0.7;
  private rand: Rand;
  playing = false;

  constructor(private o: EngineOptions) {
    this.rand = o.rand ?? Math.random; // sound, not secrets
  }

  /** Call from a click: browsers let a page make sound only then. Resolves to whether there is sound. */
  async play(levels: Levels, volume: number): Promise<boolean> {
    this.stopSleep?.();
    this.stopSleep = null;
    const already = this.playing;
    this.playing = true;
    this.levels = levels;
    this.volume = volume;
    try {
      if (!this.ctx) this.open();
      const ctx = this.ctx as Contextish;
      if (ctx.state !== 'running') await ctx.resume();
      if (!this.playing) return false; // paused while the browser was waking up
      this.mix(this.levels, already ? 0.6 : 0.05); // (they may have changed while it woke up)
      this.ramp(this.master.gain, loudness(this.volume), FADE_IN);
      this.plan();
      this.stopTimer ??= (this.o.every ?? interval)(() => this.plan(), EVERY_MS);
      return true;
    } catch {
      this.playing = false;
      return false;
    }
  }

  /** Fades out, then lets the machine sleep. */
  pause(fade = FADE_OUT): void {
    if (!this.playing) return;
    this.playing = false;
    this.stopTimer?.();
    this.stopTimer = null;
    if (!this.ctx) return;
    this.ramp(this.master.gain, 0, fade);
    this.stopSleep = (this.o.after ?? timeout)(
      () => {
        this.stopSleep = null;
        if (this.playing) return;
        for (const v of this.voices.values()) v.stop();
        this.voices.clear();
        void this.ctx?.suspend().catch(() => {});
      },
      fade * 1000 + 80,
    );
  }

  set(levels: Levels, volume: number): void {
    this.levels = levels;
    if (volume !== this.volume) {
      this.volume = volume;
      if (this.playing && this.ctx) this.ramp(this.master.gain, loudness(volume), 0.12);
    }
    if (this.playing && this.ctx) {
      this.mix(levels, 0.18);
      this.plan();
    }
  }

  /** The loudness of `n` bands from low to high, 0 … 1 each. */
  bands(n: number): number[] {
    if (!this.ctx || !this.playing) return Array.from({ length: n }, () => 0);
    this.meter.getByteFrequencyData(this.bins as Uint8Array<ArrayBuffer>);
    const top = this.bins.length * 0.62;
    return Array.from({ length: n }, (_, i) => {
      const from = Math.floor(2 + top * (i / n) ** 2);
      const to = Math.max(from + 1, Math.floor(2 + top * ((i + 1) / n) ** 2));
      let sum = 0;
      for (let k = from; k < to; k++) sum += this.bins[k] ?? 0;
      return sum / (to - from) / 255;
    });
  }

  private open(): void {
    const ctx = this.o.create();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    // catches the moment when a wave, a gust and a crack meet
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -9;
    limit.knee.value = 9;
    limit.ratio.value = 20;
    limit.attack.value = 0.004;
    limit.release.value = 0.25;
    this.meter = ctx.createAnalyser();
    this.meter.fftSize = 512;
    this.meter.smoothingTimeConstant = 0.82;
    this.bins = new Uint8Array(this.meter.frequencyBinCount);
    const lift = ctx.createGain();
    lift.gain.value = 1.6;
    // what no speaker plays would only push the limiter about, and the rest with it
    const audible = this.filter('highpass', 32, 0.7);
    this.master.connect(audible);
    audible.connect(lift);
    lift.connect(limit);
    // it lets short peaks through and lifts what it holds down: this leaves room for them, with everything at full too
    const ceiling = ctx.createGain();
    ceiling.gain.value = 0.8;
    limit.connect(ceiling);
    ceiling.connect(ctx.destination);
    limit.connect(this.meter);
  }

  /** From wherever the value is now, in a straight line. */
  private ramp(p: AudioParam, to: number, seconds: number): void {
    const t = (this.ctx as Contextish).currentTime;
    p.cancelScheduledValues(t);
    p.setValueAtTime(p.value, t);
    p.linearRampToValueAtTime(to, t + seconds);
  }

  private mix(levels: Levels, seconds: number): void {
    for (const s of SOUNDS) {
      const to = loudness(levels[s]) * TRIM[s];
      let v = this.voices.get(s);
      if (!v && to === 0) continue; // a sound nobody asked for is never even made
      if (!v) {
        v = this.voice(s);
        this.voices.set(s, v);
      }
      this.ramp(v.gain.gain, to, Math.max(seconds, 0.03));
      if (to === 0) {
        // switched off: it fades, then its nodes go
        const gone = v;
        this.voices.delete(s);
        (this.o.after ?? timeout)(() => gone.stop(), seconds * 1000 + 80);
      }
    }
  }
  private plan(): void {
    const ctx = this.ctx;
    if (!ctx || !this.playing || !this.levels) return;
    for (const [s, v] of this.voices) if (this.levels[s] > 0) v.plan?.(ctx.currentTime + AHEAD, ctx.currentTime);
  }

  // ── parts ──────────────────────────────────────────────────────────────────

  private between = (lo: number, hi: number) => lo + this.rand() * (hi - lo);

  /** A stereo loop, made on first use. Left and right are different noise, which is what makes it wide. */
  private buffer(name: string, make: (n: number, rate: number) => Float32Array, seconds = LOOP, rms = 0.16): AudioBuffer {
    const hit = this.buffers.get(name);
    if (hit) return hit;
    const ctx = this.ctx as Contextish;
    const rate = ctx.sampleRate;
    const fade = Math.floor(rate * 0.5);
    const n = Math.floor(rate * seconds);
    const b = ctx.createBuffer(2, n, rate);
    for (const side of [0, 1]) b.getChannelData(side).set(level(seamless(make(n + fade, rate), fade), rms));
    this.buffers.set(name, b);
    return b;
  }
  private noise = {
    pink: () => this.buffer('pink', (n) => pink(n, this.rand)),
    brown: () => this.buffer('brown', (n) => brown(n, this.rand), LOOP + 4),
  };
  /** `speed` other than 1 gives the same buffer another length, and two of them together a period of many minutes. */
  private loop(b: AudioBuffer, to: AudioNode, stops: AudioScheduledSourceNode[], speed = 1): void {
    const ctx = this.ctx as Contextish;
    const src = ctx.createBufferSource();
    src.buffer = b;
    src.loop = true;
    src.playbackRate.value = speed;
    src.connect(to);
    src.start(ctx.currentTime, this.rand() * b.duration); // two loops of one buffer never run in step
    stops.push(src);
  }
  private filter(type: BiquadFilterType, hz: number, q = 0.7): BiquadFilterNode {
    const f = (this.ctx as Contextish).createBiquadFilter();
    f.type = type;
    f.frequency.value = hz;
    f.Q.value = q;
    return f;
  }
  private amp(v: number, to: AudioNode): GainNode {
    const g = (this.ctx as Contextish).createGain();
    g.gain.value = v;
    g.connect(to);
    return g;
  }
  private pan(v: number, to: AudioNode): StereoPannerNode {
    const p = (this.ctx as Contextish).createStereoPanner();
    p.pan.value = v;
    p.connect(to);
    return p;
  }
  /** A short sound, once. Its nodes let go of each other when it is over. */
  private hit(b: AudioBuffer, at: number, gain: number, rate: number, pan: number, to: AudioNode): void {
    const ctx = this.ctx as Contextish;
    const src = ctx.createBufferSource();
    src.buffer = b;
    src.playbackRate.value = rate;
    const p = this.pan(pan, to);
    const g = this.amp(gain, p);
    src.connect(g);
    src.onended = () => {
      src.disconnect();
      g.disconnect();
      p.disconnect();
    };
    src.start(at);
  }
  private shots(name: string, count: number, make: (rate: number, i: number) => Float32Array): AudioBuffer[] {
    const ctx = this.ctx as Contextish;
    return Array.from({ length: count }, (_, i) => {
      const key = `${name}${i}`;
      const hit = this.buffers.get(key);
      if (hit) return hit;
      const x = make(ctx.sampleRate, i);
      const b = ctx.createBuffer(1, x.length, ctx.sampleRate);
      b.getChannelData(0).set(x);
      this.buffers.set(key, b);
      return b;
    });
  }

  // ── the sounds ─────────────────────────────────────────────────────────────

  private voice(s: Sound): Voice {
    const ctx = this.ctx as Contextish;
    const out = this.amp(0, this.master);
    const running: AudioScheduledSourceNode[] = [];
    const v: Voice = {
      gain: out,
      stop: () => {
        for (const r of running) {
          try {
            r.stop();
          } catch {
            /* it was over already */
          }
        }
        out.disconnect();
      },
    };
    const chain = (...nodes: BiquadFilterNode[]) => {
      nodes.forEach((n, i) => {
        const next = nodes[i + 1];
        if (next) n.connect(next);
      });
      return nodes[0] as BiquadFilterNode;
    };
    const now = ctx.currentTime;

    if (s === 'rain') {
      // the sheet of rain, its weight on the roof, and single drops near by
      const sheet = this.filter('lowpass', 7200, 0.4);
      sheet.connect(this.amp(0.75, out));
      this.loop(this.noise.pink(), chain(this.filter('highpass', 700, 0.5), sheet), running);
      const roof = this.filter('lowpass', 420, 0.5);
      roof.connect(this.amp(0.35, out));
      this.loop(this.noise.brown(), roof, running);
      const near = this.filter('highpass', 900, 0.5);
      near.connect(this.amp(0.6, out));
      const patter = this.buffer('drops', (n, rate) => drops(n, rate, this.rand), 11, 0.075);
      this.loop(patter, near, running, 0.87);
      this.loop(patter, near, running, 1.13);
    } else if (s === 'waves') {
      // two seas a little apart: while one draws back, the other comes in
      const far = this.filter('lowpass', 420, 0.4);
      far.connect(this.amp(0.38, out));
      this.loop(this.noise.brown(), chain(this.filter('highpass', 70, 0.5), far), running);
      const seas = [-0.35, 0.35].map((side, i) => {
        const g = this.amp(0.04, this.pan(side, out));
        const body = this.filter('lowpass', 500, 0.3);
        body.connect(g);
        this.loop(this.noise.pink(), body, running, i ? 1.09 : 0.94);
        g.gain.setValueAtTime(0.04, now);
        body.frequency.setValueAtTime(500, now);
        return { g: g.gain, f: body.frequency, at: now + 0.1 + i * 4.8 };
      });
      v.plan = (until, t) => {
        for (const w of seas) {
          w.at = Math.max(w.at, t); // the machine slept: what was missed is not made up for
          while (w.at < until) {
            const size = this.between(0.6, 1);
            const rise = this.between(2.4, 4);
            const fall = this.between(4.2, 6.5);
            const top = w.at + rise;
            // it gathers slowly, breaks bright, and runs back over the sand
            w.g.setTargetAtTime(0.28 * size, w.at, rise * 0.45);
            w.f.setTargetAtTime(900, w.at, rise * 0.5);
            w.g.setTargetAtTime(1.35 * size, top - 0.35, 0.22);
            w.f.setTargetAtTime(2600 + 2400 * size, top - 0.35, 0.25);
            w.g.setTargetAtTime(0.05, top + 0.7, fall * 0.34);
            w.f.setTargetAtTime(520, top + 0.9, fall * 0.42);
            w.at = top + fall + this.between(-0.6, 1.8);
          }
        }
      };
    } else if (s === 'wind') {
      const low = this.filter('lowpass', 300, 0.5);
      low.connect(this.amp(0.55, out));
      this.loop(this.noise.brown(), chain(this.filter('highpass', 80, 0.5), low), running);
      const airs = [
        { side: -0.4, hz: 420, q: 1.6 },
        { side: 0.45, hz: 760, q: 2.4 },
      ].map(({ side, hz, q }, i) => {
        const g = this.amp(0.3, this.pan(side, out));
        const f = this.filter('bandpass', hz, q);
        f.connect(g);
        this.loop(this.noise.pink(), f, running, i ? 1.07 : 0.95);
        g.gain.setValueAtTime(0.3, now);
        f.frequency.setValueAtTime(hz, now);
        return { g: g.gain, f: f.frequency, hz, at: now + 0.2 };
      });
      v.plan = (until, t) => {
        for (const a of airs) {
          a.at = Math.max(a.at, t);
          while (a.at < until) {
            // a gust is louder and higher at once, as in a gap under a door
            const gust = this.rand() ** 1.6;
            const takes = this.between(1.6, 4.5);
            a.g.setTargetAtTime(0.35 + gust * 2.1, a.at, takes * 0.4);
            a.f.setTargetAtTime(a.hz * (0.72 + gust * 0.85), a.at, takes * 0.45);
            a.at += takes;
          }
        }
      };
    } else if (s === 'fire') {
      const bed = this.filter('lowpass', 330, 0.6);
      const bedGain = this.amp(0.85, out);
      bed.connect(bedGain);
      this.loop(this.noise.brown(), chain(this.filter('highpass', 75, 0.5), bed), running);
      const hiss = this.filter('bandpass', 2600, 0.5);
      hiss.connect(this.amp(0.14, out));
      this.loop(this.noise.pink(), hiss, running);
      const tone = this.filter('highpass', 500, 0.4);
      tone.connect(out);
      const cracks = this.shots('crack', 12, (rate) => crackle(rate, this.rand));
      bedGain.gain.setValueAtTime(0.85, now);
      let at = now + 0.1;
      let breath = now + 0.3;
      v.plan = (until, t) => {
        breath = Math.max(breath, t);
        at = Math.max(at, t);
        while (breath < until) {
          const takes = this.between(0.5, 1.6);
          bedGain.gain.setTargetAtTime(this.between(0.55, 1.1), breath, takes * 0.4);
          breath += takes;
        }
        while (at < until) {
          const loud = this.rand() ** 4;
          this.hit(
            cracks[Math.floor(this.rand() * cracks.length)] as AudioBuffer,
            at,
            0.06 + loud * 0.85,
            this.between(0.55, 1.7),
            this.between(-0.5, 0.5),
            tone,
          );
          // they come in little flurries with quiet in between
          at += this.rand() < 0.68 ? this.between(0.02, 0.16) : this.between(0.25, 1.3);
        }
      };
    } else if (s === 'stream') {
      const water = this.filter('lowpass', 3800, 0.4);
      water.connect(this.amp(1, out));
      const babble = this.buffer('bubbles', (n, rate) => bubbles(n, rate, this.rand), 17, 0.11);
      this.loop(babble, water, running, 0.9);
      this.loop(babble, water, running, 1.12);
      const rush = this.filter('bandpass', 1300, 0.45);
      rush.connect(this.amp(0.42, out));
      this.loop(this.noise.pink(), rush, running);
    } else if (s === 'night') {
      const air = this.filter('bandpass', 900, 0.35);
      air.connect(this.amp(0.22, out));
      this.loop(this.noise.pink(), air, running);
      const soft = this.filter('lowpass', 6500, 0.5);
      soft.connect(out);
      const singers = [
        { hz: 4350, side: -0.6, gain: 0.34, every: 0.52 },
        { hz: 4720, side: 0.5, gain: 0.24, every: 0.67 },
        { hz: 3980, side: 0.1, gain: 0.13, every: 0.86 },
      ].map((c, i) => ({ ...c, calls: this.shots(`chirp${i}-`, 3, (rate) => chirp(rate, this.rand, c.hz)), at: now + 0.2 + i * 0.6, left: 9 + i * 5 }));
      v.plan = (until, t) => {
        for (const c of singers) {
          c.at = Math.max(c.at, t);
          while (c.at < until) {
            this.hit(
              c.calls[Math.floor(this.rand() * c.calls.length)] as AudioBuffer,
              c.at,
              c.gain * this.between(0.75, 1),
              this.between(0.99, 1.01),
              c.side,
              soft,
            );
            c.at += c.every * this.between(0.93, 1.09);
            if (--c.left <= 0) {
              c.at += this.between(1.5, 7); // it listens for a while
              c.left = Math.floor(this.between(6, 26));
            }
          }
        }
      };
    } else {
      // a steady floor of sound: nothing to schedule
      const deep = this.filter('lowpass', 520, 0.3);
      const warm = this.filter('peaking', 110, 0.7);
      warm.gain.value = 3;
      warm.connect(this.amp(0.95, out));
      const floor = chain(deep, warm);
      this.loop(this.noise.brown(), floor, running, 0.93);
      this.loop(this.noise.brown(), floor, running, 1.08);
    }
    return v;
  }
}
