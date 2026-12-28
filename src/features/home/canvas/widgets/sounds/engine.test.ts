import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Engine, loudness } from './engine';
import { clean, type Levels, SOUNDS } from './logic';
import { brown, bubbles, chirp, crackle, drops, level, pink, seamless, white } from './synth';

const seeded =
  (a = 5) =>
  () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
const RATE = 8000;
const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);

describe('the raw material', () => {
  it('loops without a seam: the step from the end to the beginning is like any other step', () => {
    for (const make of [pink, brown]) {
      const fade = 800;
      const x = seamless(make(20_000 + fade, seeded()), fade);
      expect(x).toHaveLength(20_000);
      let typical = 0;
      for (let i = 1; i < x.length; i++) typical = Math.max(typical, Math.abs((x[i] as number) - (x[i - 1] as number)));
      expect(Math.abs((x[0] as number) - (x[19_999] as number))).toBeLessThanOrEqual(typical);
      // and no dip where the ends were laid over each other
      expect(rms(x.slice(0, fade)) / rms(x)).toBeGreaterThan(0.4);
    }
  });
  it('is finite, never clips, and has the loudness asked for', () => {
    const parts = [white(4000, seeded()), pink(4000, seeded()), brown(4000, seeded()), drops(8000, RATE, seeded()), bubbles(8000, RATE, seeded())];
    for (const x of parts) {
      level(x, 0.1);
      expect(x.every((v) => Number.isFinite(v) && Math.abs(v) <= 0.981)).toBe(true);
      expect(rms(x)).toBeLessThanOrEqual(0.1001);
      expect(rms(x)).toBeGreaterThan(0.02);
    }
    expect(level(new Float32Array(10), 0.5)).toEqual(new Float32Array(10));
  });
  it('short sounds begin and end in silence, so they cannot click', () => {
    for (let i = 0; i < 10; i++)
      for (const x of [crackle(RATE, seeded(i)), chirp(RATE, seeded(i), 3000)]) {
        expect(Math.abs(x[0] as number)).toBeLessThan(0.02);
        expect(Math.abs(x.at(-1) as number)).toBeLessThan(0.02);
        expect(Math.max(...x)).toBeGreaterThan(0.2);
      }
  });
});

// ── a pretend AudioContext that keeps a list of what it is told ─────────────

class Param {
  value = 0;
  log: Array<[string, number, number]> = [];
  setValueAtTime(v: number, t: number) {
    this.log.push(['set', v, t]);
    this.value = v;
  }
  linearRampToValueAtTime(v: number, t: number) {
    this.log.push(['ramp', v, t]);
    this.value = v;
  }
  setTargetAtTime(v: number, t: number) {
    this.log.push(['target', v, t]);
  }
  cancelScheduledValues() {}
}
class Node_ {
  gain = new Param();
  frequency = new Param();
  Q = new Param();
  pan = new Param();
  threshold = new Param();
  knee = new Param();
  ratio = new Param();
  attack = new Param();
  release = new Param();
  playbackRate = new Param();
  frequencyBinCount = 256;
  loop = false;
  buffer: unknown = null;
  onended: (() => void) | null = null;
  started: number | null = null;
  stopped = false;
  connected = 0;
  connect(to: unknown) {
    this.connected++;
    return to;
  }
  disconnect() {
    this.connected = 0;
  }
  start(t: number) {
    this.started = t;
  }
  stop() {
    this.stopped = true;
  }
  getByteFrequencyData(x: Uint8Array) {
    x.fill(128);
  }
}
class FakeContext {
  sampleRate = RATE;
  currentTime = 0;
  state = 'suspended';
  sources: Node_[] = [];
  gains: Node_[] = [];
  buffers = 0;
  resume = vi.fn(async () => {
    this.state = 'running';
  });
  suspend = vi.fn(async () => {
    this.state = 'suspended';
  });
  destination = new Node_();
  createGain() {
    const g = new Node_();
    this.gains.push(g);
    return g;
  }
  createBufferSource() {
    const s = new Node_();
    this.sources.push(s);
    return s;
  }
  createBiquadFilter = () => new Node_();
  createStereoPanner = () => new Node_();
  createDynamicsCompressor = () => new Node_();
  createAnalyser = () => new Node_();
  createBuffer(_channels: number, n: number, rate: number) {
    this.buffers++;
    return { duration: n / rate, getChannelData: () => new Float32Array(n) };
  }
}

const only = (over: Partial<Levels>): Levels => ({ ...clean({ levels: {} }).levels, ...over });
let ctx: FakeContext;
let made: number;
let ticks: Array<() => void>;
let waits: Array<() => void>;
const engine = () =>
  new Engine({
    create: () => {
      made++;
      ctx = new FakeContext();
      return ctx as unknown as AudioContext;
    },
    rand: seeded(),
    every: (fn) => {
      ticks.push(fn);
      return () => {
        ticks = ticks.filter((t) => t !== fn);
      };
    },
    after: (fn) => {
      waits.push(fn);
      return () => {
        waits = waits.filter((w) => w !== fn);
      };
    },
  });
const loops = () => ctx.sources.filter((s) => s.loop && !s.stopped);
const shots = () => ctx.sources.filter((s) => !s.loop);
const flush = () => {
  const now = waits;
  waits = [];
  for (const w of now) w();
};

beforeEach(() => {
  made = 0;
  ticks = [];
  waits = [];
});

describe('the engine', () => {
  it('makes nothing until play, then one context for good', async () => {
    const e = engine();
    e.set(only({ rain: 50 }), 50);
    expect(made).toBe(0);
    expect(e.bands(4)).toEqual([0, 0, 0, 0]);
    expect(await e.play(only({ rain: 50 }), 50)).toBe(true);
    e.pause();
    flush();
    await e.play(only({ wind: 50 }), 50);
    expect(made).toBe(1);
  });
  it('fades in from silence and out to silence, then sleeps', async () => {
    const e = engine();
    await e.play(only({ brown: 60 }), 70);
    const master = ctx.gains[0] as Node_;
    const up = master.gain.log.at(-1) as [string, number, number];
    expect(up[0]).toBe('ramp');
    expect(up[1]).toBeCloseTo(0.49, 5);
    expect(up[2]).toBeGreaterThan(1);
    ctx.currentTime = 10;
    e.pause();
    expect(master.gain.log.at(-1)).toEqual(['ramp', 0, expect.closeTo(10.7, 5)]);
    expect(ctx.suspend).not.toHaveBeenCalled(); // not before the fade is over
    expect(ticks).toHaveLength(0);
    flush();
    expect(ctx.suspend).toHaveBeenCalledTimes(1);
    expect(loops()).toHaveLength(0);
  });
  it('play during the fade-out keeps it going', async () => {
    const e = engine();
    await e.play(only({ brown: 60 }), 70);
    e.pause();
    await e.play(only({ brown: 60 }), 70);
    flush();
    expect(ctx.suspend).not.toHaveBeenCalled();
    expect(e.playing).toBe(true);
    expect(ticks).toHaveLength(1);
  });
  it('pause while the browser is still waking up means silence', async () => {
    const e = engine();
    const p = e.play(only({ brown: 60 }), 70);
    e.pause();
    expect(await p).toBe(false);
    expect(ctx.sources).toHaveLength(0);
  });
  it('plays the mix as it is when the browser has woken up, not as it was at the click', async () => {
    const e = engine();
    const p = e.play(only({ brown: 60 }), 70);
    e.set(only({ brown: 60, wind: 50 }), 20);
    await p;
    const master = ctx.gains[0] as Node_;
    expect(master.gain.log.at(-1)?.[1]).toBeCloseTo(loudness(20), 5);
    const running = loops().length;
    flush(); // a sound taken for switched off would be stopped here
    expect(loops()).toHaveLength(running);
  });
  it('says so when the browser gives no sound', async () => {
    const e = new Engine({
      create: () => {
        throw new Error('no audio');
      },
    });
    expect(await e.play(only({ rain: 50 }), 50)).toBe(false);
    expect(e.playing).toBe(false);
  });
  it('makes only the sounds that are wanted, reuses their noise, and drops them after a fade', async () => {
    const e = engine();
    await e.play(only({ brown: 60 }), 70);
    expect(ctx.buffers).toBe(1);
    const before = loops().length;
    e.set(only({ brown: 60, wind: 40 }), 70);
    expect(loops().length).toBeGreaterThan(before);
    const buffers = ctx.buffers;
    e.set(only({ brown: 60 }), 70);
    flush();
    expect(loops()).toHaveLength(before);
    e.set(only({ brown: 60, wind: 40 }), 70);
    expect(ctx.buffers).toBe(buffers);
  });
  it('plans crackles and chirps ahead, spread out, and never in the past, even after a long sleep', async () => {
    for (const s of ['fire', 'night'] as const) {
      const e = engine();
      await e.play(only({ [s]: 60 }), 70);
      const first = shots().length;
      expect(first).toBeGreaterThan(2);
      expect(Math.max(...shots().map((x) => x.started as number))).toBeLessThan(6);
      ctx.currentTime = 5000;
      for (const t of ticks) t();
      const late = shots().slice(first);
      expect(late.length).toBeLessThan(80);
      for (const x of late) expect(x.started).toBeGreaterThanOrEqual(5000);
      // a crackle cleans up after itself
      late[0]?.onended?.();
      expect(late[0]?.connected).toBe(0);
    }
  });
  it('can play every sound at once, and tells how loud the bands are', async () => {
    const e = engine();
    await e.play(only(Object.fromEntries(SOUNDS.map((s) => [s, 100]))), 100);
    for (let i = 1; i < 60; i++) {
      ctx.currentTime = i;
      for (const t of ticks) t();
    }
    const b = e.bands(12);
    expect(b).toHaveLength(12);
    for (const v of b) expect(v).toBeCloseTo(0.5, 1);
  });
  it('a fader is even to the ear and safe at its ends', () => {
    expect([-5, 0, 50, 100, 300].map(loudness)).toEqual([0, 0, 0.25, 1, 1]);
  });
});
