export const SOUNDS = ['rain', 'waves', 'wind', 'fire', 'stream', 'night', 'brown'] as const;
export type Sound = (typeof SOUNDS)[number];
export const SOUND_LABEL: Record<Sound, string> = {
  rain: 'Rain',
  waves: 'Waves',
  wind: 'Wind',
  fire: 'Fire',
  stream: 'Stream',
  night: 'Crickets',
  brown: 'Deep noise',
};

/** 0 … 100 each. */
export type Levels = Record<Sound, number>;
export const STOPS = [0, 15, 30, 60] as const;
export type Data = {
  levels: Levels;
  /** What a sound comes back to when it is switched on again. */
  before: Levels;
  volume: number;
  /** Minutes, 0 = keeps playing. */
  stop: (typeof STOPS)[number];
};

const mix = (over: Partial<Levels>): Levels => ({ rain: 0, waves: 0, wind: 0, fire: 0, stream: 0, night: 0, brown: 0, ...over });
export const PRESETS: ReadonlyArray<{ id: string; label: string; levels: Levels }> = [
  { id: 'cabin', label: 'Rainy cabin', levels: mix({ rain: 65, fire: 55, wind: 20 }) },
  { id: 'sea', label: 'Seaside', levels: mix({ waves: 80, wind: 25 }) },
  { id: 'deep', label: 'Deep focus', levels: mix({ brown: 70, rain: 25 }) },
  { id: 'woods', label: 'Summer night', levels: mix({ night: 50, stream: 40, wind: 15 }) },
  { id: 'storm', label: 'Storm', levels: mix({ rain: 90, wind: 70, brown: 40 }) },
];

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const level = (v: unknown, or: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(100, Math.max(0, Math.round(v))) : or);
const levelsOf = (raw: unknown, or: Levels): Levels => {
  const r = isRec(raw) ? raw : {};
  return Object.fromEntries(SOUNDS.map((s) => [s, level(r[s], or[s])])) as Levels;
};
const USUAL = mix({ rain: 60, waves: 60, wind: 40, fire: 50, stream: 50, night: 40, brown: 60 });

export function clean(raw: unknown): Data {
  const r = isRec(raw) ? raw : {};
  const before = levelsOf(r.before, USUAL);
  return {
    levels: isRec(r.levels) ? levelsOf(r.levels, mix({})) : (PRESETS[0] as (typeof PRESETS)[number]).levels,
    before: Object.fromEntries(SOUNDS.map((s) => [s, before[s] || USUAL[s]])) as Levels,
    volume: level(r.volume, 70),
    stop: STOPS.find((m) => m === r.stop) ?? 0,
  };
}
export const DEMO: Data = clean(null);

export const silent = (l: Levels): boolean => SOUNDS.every((s) => l[s] === 0);
/** Below this a level is hardly heard: on the way down to nothing, not a place to come back to. */
const HEARD = 20;
export function setLevel(d: Data, s: Sound, v: number): Data {
  const n = level(v, 0);
  return { ...d, levels: { ...d.levels, [s]: n }, before: n >= HEARD ? { ...d.before, [s]: n } : d.before };
}
export function toggle(d: Data, s: Sound): Data {
  const now = d.levels[s];
  return now > 0 ? { ...d, levels: { ...d.levels, [s]: 0 }, before: { ...d.before, [s]: now } } : setLevel(d, s, d.before[s]);
}
export const presetOf = (l: Levels) => PRESETS.find((p) => SOUNDS.every((s) => p.levels[s] === l[s]));

/** What the mix is called: a preset, the sounds in it, or how many there are. */
export function nameOf(l: Levels): string {
  const preset = presetOf(l);
  if (preset) return preset.label;
  const on = SOUNDS.filter((s) => l[s] > 0).sort((a, b) => l[b] - l[a]);
  if (!on.length) return 'Nothing on';
  const [first, second] = on.map((s) => SOUND_LABEL[s]);
  if (on.length === 1) return first as string;
  if (on.length === 2) return `${first} and ${(second as string).toLowerCase()}`;
  return `Your mix of ${on.length}`;
}
/** "28 min", and seconds only in the last one. */
export function timeLeft(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return s > 60 ? `${Math.ceil(s / 60)} min` : `${s} s`;
}

/** Tiles in a box: how many columns make them about twice as wide as high while all fit. `th` is 0 when they can't. */
export function tileGrid(n: number, w: number, h: number, gap: number): { cols: number; tw: number; th: number } {
  let best = { cols: 1, tw: w, th: 0 };
  let score = Number.POSITIVE_INFINITY;
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const tw = (w - gap * (cols - 1)) / cols;
    const th = (h - gap * (rows - 1)) / rows;
    if (tw < 40 || th < 26) continue;
    // about 2 : 1, and no lonely tile on the last line
    const s = Math.abs(Math.log(tw / th / 1.9)) + (rows * cols - n) * 0.09;
    if (s < score) {
      score = s;
      best = { cols, tw: Math.floor(tw), th: Math.floor(th) };
    }
  }
  return best;
}
