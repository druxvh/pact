/**
 * Today as a fraction, for the two things that count a day down: the Home "day burn" strip and the Day Grid wallpaper (both Grind's).
 *
 * The day is the local calendar day, midnight to midnight, so a daylight-saving change (a 23- or 25-hour day) stretches or squeezes the
 * minutes rather than breaking the arithmetic. The Day Grid always has 1,440 squares; on an ordinary day one square is one minute.
 */

/** Squares in the Day Grid: one per minute of an ordinary day. */
export const DAY_SQUARES = 1440;

export type DayState = {
  /** 0 … 1: how much of today has gone. */
  fraction: number;
  /** Whole percent of today that has gone (0 … 100), rounded down: it reads 50 at noon, never 49.9. */
  percent: number;
  /** Minutes until midnight, rounded up as a countdown is (so a fresh minute shows the full number). */
  minutesLeft: number;
  /** The Day Grid square the current minute falls in (0 … 1439). */
  square: number;
};

export function dayState(now: Date = new Date()): DayState {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
  const at = now.getTime();
  const fraction = Math.min(1, Math.max(0, (at - start) / (end - start)));
  return {
    fraction,
    percent: Math.min(100, Math.floor(fraction * 100)),
    minutesLeft: Math.max(0, Math.ceil((end - at) / 60_000)),
    square: Math.min(DAY_SQUARES - 1, Math.floor(fraction * DAY_SQUARES)),
  };
}

/** "8H 47M", "47M", "0M": hours and minutes as plain capitals-ready text. */
export function formatLeft(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  return h > 0 ? `${h}H ${String(m % 60).padStart(2, '0')}M` : `${m}M`;
}
