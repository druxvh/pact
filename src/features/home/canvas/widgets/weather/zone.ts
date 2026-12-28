/** Clock and calendar of another place, and how this person writes times. Shared by weather, sky and launches. */
import { useSettingsStore } from '@/store/useSettingsStore';

const cache = new Map<string, Intl.DateTimeFormat>();
/** Making a formatter is slow and a curve needs dozens of labels. */
export function format(t: number, options: Intl.DateTimeFormatOptions, locale?: string): string {
  const key = `${locale ?? ''}${JSON.stringify(options)}`;
  let f = cache.get(key);
  if (!f) {
    if (cache.size > 80) cache.clear();
    f = new Intl.DateTimeFormat(locale, options);
    cache.set(key, f);
  }
  return f.format(t);
}

export function isZone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return false;
  try {
    return Boolean(new Intl.DateTimeFormat('en', { timeZone: tz }));
  } catch {
    return false;
  }
}

/** `YYYY-MM-DD` of a moment in a time zone (undefined = here). */
export const zonedKey = (t: number, timeZone?: string): string => {
  // en-CA would do, but its shape is a locale's business; the parts are not
  const [m, d, y] = format(t, { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }, 'en-US').split('/');
  return `${y}-${m}-${d}`;
};

const MIN = 60_000;
/** First minute of the zone's day that `t` is in, and of the next one. Found by looking at the dates themselves, so days of 23 or 25 hours, and zones that skip midnight, come out right. */
export function zonedDay(t: number, timeZone?: string): { start: number; end: number } {
  const key = zonedKey(t, timeZone);
  const edge = (inside: number, outside: number) => {
    let [a, b] = [Math.floor(inside / MIN), Math.floor(outside / MIN)];
    while (Math.abs(a - b) > 1) {
      const mid = Math.floor((a + b) / 2);
      if (zonedKey(mid * MIN, timeZone) === key) a = mid;
      else b = mid;
    }
    return Math.max(a, b) * MIN;
  };
  return { start: edge(t, t - 26 * 60 * MIN), end: edge(t, t + 26 * 60 * MIN) };
}

export type Times = {
  /** 16:05 / 4:05 PM */
  time: (t: number, tz?: string) => string;
  /** 16:00 / 4 PM: for a curve’s axis. */
  hour: (t: number, tz?: string) => string;
};
export const timesFor = (clock: 'auto' | '12h' | '24h', locale?: string): Times => {
  const hour12 = clock === 'auto' ? undefined : clock === '12h';
  const twelve = hour12 ?? /[ap]/i.test(format(Date.UTC(2020, 0, 1, 15), { hour: 'numeric', timeZone: 'UTC' }, locale).replace(/\d/g, ''));
  // h23, not hour12: false, which some engines write as 24:00 at midnight
  const cycle: Intl.DateTimeFormatOptions = twelve ? { hour12: true } : { hourCycle: 'h23' };
  return {
    time: (t, timeZone) => format(t, { timeZone, hour: 'numeric', minute: '2-digit', ...cycle }, locale),
    hour: (t, timeZone) => format(t, { timeZone, hour: 'numeric', ...(twelve ? {} : { minute: '2-digit' }), ...cycle }, locale),
  };
};
const MADE = { auto: timesFor('auto'), '12h': timesFor('12h'), '24h': timesFor('24h') };
export const useTimes = (): Times => MADE[useSettingsStore((s) => s.clock)] ?? MADE.auto;

/** "2h 05m", "45m" */
export function span(ms: number): string {
  const m = Math.max(0, Math.round(ms / MIN));
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}
