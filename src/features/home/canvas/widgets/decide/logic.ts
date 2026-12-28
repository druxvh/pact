import { MAX_LENGTH } from './options';

export const MODES = ['wheel', 'dice', 'coin'] as const;
export type Mode = (typeof MODES)[number];
export const SIDES = [4, 6, 8, 10, 12, 20] as const;
export type Sides = (typeof SIDES)[number];
export const MAX_DICE = 6;
const KEEP = 12;

export type Data = {
  mode: Mode;
  sides: Sides;
  count: number;
  /** Newest first, per mode. A dice result is its total. */
  last: { wheel: string[]; dice: string[]; coin: string[] };
};

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
export function clean(raw: unknown): Data {
  const r = isRec(raw) ? raw : {};
  const last = isRec(r.last) ? r.last : {};
  const list = (v: unknown, ok: (s: string) => boolean = () => true) =>
    Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string' && s !== '' && s.length <= MAX_LENGTH * 2 && ok(s)).slice(0, KEEP) : [];
  return {
    mode: MODES.find((m) => m === r.mode) ?? 'wheel',
    sides: SIDES.find((s) => s === r.sides) ?? 6,
    count: typeof r.count === 'number' && Number.isFinite(r.count) ? Math.min(MAX_DICE, Math.max(1, Math.round(r.count))) : 2,
    last: {
      wheel: list(last.wheel),
      dice: list(last.dice, (s) => /^\d{1,3}$/.test(s)),
      coin: list(last.coin, (s) => s === 'heads' || s === 'tails'),
    },
  };
}
export const DEMO: Data = { mode: 'wheel', sides: 6, count: 2, last: { wheel: ['Tacos', 'Ramen', 'Pizza'], dice: [], coin: [] } };

export const remember = (d: Data, mode: Mode, result: string): Data => ({ ...d, last: { ...d.last, [mode]: [result, ...d.last[mode]].slice(0, KEEP) } });

// ── the wheel ────────────────────────────────────────────────────────────────
// Wedge i of n lies clockwise from the top; the pointer is at the top; a rotation is degrees clockwise and only ever grows.

export function indexAt(rotation: number, n: number): number {
  if (n < 1) return -1;
  const under = (((-rotation % 360) + 360) % 360) / (360 / n);
  return Math.min(n - 1, Math.floor(under));
}
/** The rotation at which wedge `index` has come to rest under the pointer after at least `turns` whole turns. `where` (0 … 1) is the spot inside the wedge; the rims are avoided, so nobody has to argue about a line. */
export function landing(from: number, index: number, n: number, turns: number, where = 0.5): number {
  const spot = (index + 0.12 + 0.76 * where) * (360 / n);
  const least = from + turns * 360;
  return least + ((((-spot - least) % 360) + 360) % 360);
}
export const easeSpin = (t: number): number => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3.6;

/** Which of the three fills each wedge gets: neighbours always differ, also where the circle closes. */
export function toneOf(i: number, n: number): 0 | 1 | 2 {
  if (n === 1) return 0;
  if (i === n - 1 && n % 3 === 1) return 1;
  return (i % 3) as 0 | 1 | 2;
}

const polar = (r: number, deg: number): [number, number] => {
  const a = ((deg - 90) * Math.PI) / 180;
  return [r * Math.cos(a), r * Math.sin(a)];
};
export function wedge(i: number, n: number, r: number): string {
  if (n === 1) return `M0 ${-r}A${r} ${r} 0 1 1 0 ${r}A${r} ${r} 0 1 1 0 ${-r}Z`;
  const step = 360 / n;
  const [x0, y0] = polar(r, i * step);
  const [x1, y1] = polar(r, (i + 1) * step);
  return `M0 0L${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${step > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}Z`;
}

/** A careful guess at the width of a line in em, for any of the styles' faces: wide scripts and pictographs take a whole em. */
export function widthEm(text: string): number {
  let w = 0;
  for (const c of text) {
    const p = c.codePointAt(0) ?? 0;
    w +=
      p >= 0x1100
        ? p >= 0x2000 && p < 0x2e80
          ? 0.7
          : p >= 0x1f000
            ? 1.4
            : 1.05
        : /[ijl.,:;'|! ]/.test(c)
          ? 0.34
          : /[tfr]/.test(c)
            ? 0.44
            : /[MW@%ЖМФШЩЫЮ]/.test(c)
              ? 1.1
              : /[mwжмфшщыю]/.test(c)
                ? 0.92
                : /[A-Z0-9]/.test(c)
                  ? 0.68
                  : /\p{Lu}/u.test(c)
                    ? 0.8
                    : 0.58;
  }
  return w;
}
export function fitText(text: string, room: number, size: number): string {
  if (widthEm(text) * size <= room) return text;
  const chars = [...text];
  while (chars.length > 1 && widthEm(`${chars.join('')}…`) * size > room) chars.pop();
  return `${chars.join('').trimEnd()}…`;
}
/** Size and text of each label, or null when the wedges are too thin for readable ones. A long word is set smaller before it is cut. */
export function labels(options: readonly string[], r: number, room: number): Array<{ text: string; size: number }> | null {
  const arc = (2 * Math.PI * r * 0.78) / options.length;
  if (arc < 11.5) return null;
  const most = Math.max(11, Math.min(arc * 0.62, r * 0.135, 20));
  return options.map((o) => {
    const size = Math.max(11, Math.min(most, room / Math.max(0.1, widthEm(o))));
    return { size: Math.round(size * 10) / 10, text: fitText(o, room + 0.5, size) };
  });
}

// ── dice ─────────────────────────────────────────────────────────────────────

/** The largest squares, n of them, that fit a box, and in how many columns. */
export function pack(n: number, w: number, h: number, gap: number): { cols: number; size: number } {
  let best = { cols: 1, size: 0 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const size = Math.floor(Math.min((w - gap * (cols - 1)) / cols, (h - gap * (rows - 1)) / rows));
    if (size > best.size) best = { cols, size };
  }
  return best;
}
/** The pips of an ordinary die on a 3 × 3 board (0 … 8, reading order). */
export const PIPS: Record<number, readonly number[]> = { 1: [4], 2: [2, 6], 3: [2, 4, 6], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
