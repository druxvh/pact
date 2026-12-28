import { formatMinutes } from '@/lib/format';

export const SPANS = ['year', 'month', 'week', 'day'] as const;
export type Span = (typeof SPANS)[number];
export const SPAN_LABEL: Record<Span, string> = { year: 'Year', month: 'Month', week: 'Week', day: 'Day' };

const HOUR = 3_600_000;

export type Progress = {
  span: Span;
  /** 0 … 1, by the clock: a day the clocks change is a longer or a shorter one. */
  fraction: number;
  /** Days, or hours of a day. */
  units: number;
  /** The one we are in. */
  index: number;
  /** How far into it. */
  within: number;
  /** When unit `i` begins (local). */
  unitStart: (i: number) => Date;
  left: string;
};

export function progressOf(span: Span, at: number, monday = true): Progress {
  const now = new Date(at);
  const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()];
  const back = span === 'week' ? (now.getDay() - (monday ? 1 : 0) + 7) % 7 : 0;
  // (calendar arithmetic of Date itself: month ends, leap years and clock changes come out right)
  const [start, end] = {
    year: [new Date(y, 0, 1), new Date(y + 1, 0, 1)],
    month: [new Date(y, m, 1), new Date(y, m + 1, 1)],
    week: [new Date(y, m, d - back), new Date(y, m, d - back + 7)],
    day: [new Date(y, m, d), new Date(y, m, d + 1)],
  }[span] as [Date, Date];
  const fraction = Math.min(1, Math.max(0, (at - start.getTime()) / (end.getTime() - start.getTime())));
  if (span === 'day') {
    const units = Math.ceil((end.getTime() - start.getTime()) / HOUR);
    const hours = (at - start.getTime()) / HOUR;
    const index = Math.min(units - 1, Math.floor(hours));
    return {
      span,
      fraction,
      units,
      index,
      within: hours - index,
      unitStart: (i) => new Date(start.getTime() + i * HOUR),
      left: `${formatMinutes(Math.ceil((end.getTime() - at) / 60_000))} left`,
    };
  }
  const days = (to: Date) =>
    Math.round((Date.UTC(to.getFullYear(), to.getMonth(), to.getDate()) - Date.UTC(start.getFullYear(), start.getMonth(), start.getDate())) / (24 * HOUR));
  const units = days(end);
  const index = days(now);
  const today = new Date(y, m, d).getTime();
  const rest = units - index - 1;
  return {
    span,
    fraction,
    units,
    index,
    within: (at - today) / (new Date(y, m, d + 1).getTime() - today),
    unitStart: (i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i),
    left: rest === 0 ? 'Last day' : `${rest} ${rest === 1 ? 'day' : 'days'} left`,
  };
}

/** Always rounded down: it says 100 only when it is over, which is never. */
export function percent(fraction: number, digits: 0 | 1 = 0): string {
  const k = 10 ** digits;
  return (Math.floor(fraction * 100 * k + 1e-9) / k).toFixed(digits);
}

export type Layout = { cols: number; rows: number; dx: number; dy: number; dot: number };
/** `n` round dots as large as they go in a w × h box; spread a little to reach its edges. */
export function dotGrid(n: number, w: number, h: number): Layout {
  let best = { cols: 1, rows: n, pitch: 0 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const pitch = Math.min(w / cols, h / rows);
    if (pitch > best.pitch) best = { cols, rows, pitch };
  }
  const { cols, rows, pitch } = best;
  const dot = Math.max(1, Math.min(64, pitch * (pitch > 20 ? 0.84 : 0.72)));
  // the outer dots touch the edges of the box
  const spread = (room: number, count: number) => (count < 2 ? 0 : Math.min((room - dot) / (count - 1), pitch * (n > 60 ? 1.25 : 1.7)));
  return { cols, rows, dx: spread(w, cols), dy: spread(h, rows), dot };
}
/** Which dot is nearest a point, or null outside the grid. */
export function dotAt(g: Layout, n: number, x: number, y: number): number | null {
  const col = g.dx ? Math.round((x - g.dot / 2) / g.dx) : 0;
  const row = g.dy ? Math.round((y - g.dot / 2) / g.dy) : 0;
  const i = row * g.cols + col;
  return col >= 0 && col < g.cols && row >= 0 && i >= 0 && i < n ? i : null;
}
