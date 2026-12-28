/**
 * Calendar days as whole numbers, for the widgets that look back over a year. A local day key (`dayKey`) becomes the number of days since 1970 read as if
 * it were a UTC date, so stepping a day is `+ 1` and no daylight-saving change can skip or repeat one.
 */
const DAY = 86_400_000;

export const dayNum = (key: string): number => Math.round(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8, 10))) / DAY);
const utc = (n: number): Date => new Date(n * DAY);
const two = (n: number): string => String(n).padStart(2, '0');
export const keyOf = (n: number): string => {
  const d = utc(n);
  return `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`;
};
/** 0 = Sunday, as `Date.getDay`. (1 January 1970 was a Thursday.) */
export const weekdayOf = (n: number): number => (((n + 4) % 7) + 7) % 7;
/** `YYYY-MM` part and day of the month. */
export const monthOf = (n: number): string => keyOf(n).slice(0, 7);

/** A real calendar day of this century: nothing else is worth walking to. */
export const isDay = (v: unknown): v is string => typeof v === 'string' && /^20\d\d-\d\d-\d\d$/.test(v) && keyOf(dayNum(v)) === v;

/** The person's first day of the week (0 = Sunday); Monday where the browser does not say. */
export function localWeekStart(language = typeof navigator === 'undefined' ? 'en-GB' : navigator.language): number {
  try {
    const l = new Intl.Locale(language) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
    return ((l.getWeekInfo?.() ?? l.weekInfo)?.firstDay ?? 1) % 7;
  } catch {
    return 1;
  }
}

const cache = new Map<string, Intl.DateTimeFormat>();
/** A day in words, in the browser's language: `sayDay(n, { month: 'short' })`. */
export function sayDay(n: number, options: Intl.DateTimeFormatOptions): string {
  const k = JSON.stringify(options);
  let f = cache.get(k);
  if (!f) {
    f = new Intl.DateTimeFormat(undefined, { ...options, timeZone: 'UTC' });
    cache.set(k, f);
  }
  return f.format(utc(n));
}
export const longDay = (n: number): string => sayDay(n, { weekday: 'long', day: 'numeric', month: 'long' });
/** One letter for a weekday (0 = Sunday). 4 January 1970 was a Sunday. */
export const dayLetter = (weekday: number): string => sayDay(3 + weekday, { weekday: 'narrow' });
export const dayName = (weekday: number): string => sayDay(3 + weekday, { weekday: 'long' });
