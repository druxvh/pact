import { zoneOffsetMinutes } from '@/lib/omnibox/answers/zones';
import type { ClockFormat } from '@/store/useSettingsStore';

const MIN = 60_000;
export const QUARTER = 15 * MIN;

/** Minutes ahead of UTC. Clocks only ever change on a quarter hour, so one answer serves the whole quarter (a drag asks hundreds of times). */
const known = new Map<string, number>();
export function offsetAt(zone: string, ms: number): number {
  const key = `${zone}|${Math.floor(ms / QUARTER)}`;
  let v = known.get(key);
  if (v === undefined) {
    if (known.size > 4000) known.clear();
    v = zoneOffsetMinutes(zone, new Date(ms));
    known.set(key, v);
  }
  return v;
}
/** The same for this device. */
export const hereOffset = (ms: number): number => -new Date(ms).getTimezoneOffset();

/** The wall clock at an offset: which calendar day (a running number) and how many minutes into it. */
export function wall(ms: number, offset: number): { day: number; minutes: number } {
  const local = Math.floor(ms / MIN) + offset;
  const day = Math.floor(local / 1440);
  return { day, minutes: local - day * 1440 };
}

/** (two days: Kiritimati and Pago Pago are 25 hours apart) */
export function dayWord(delta: number): string {
  if (Math.abs(delta) > 1) return delta > 0 ? `In ${delta} days` : `${-delta} days ago`;
  return delta === 0 ? '' : delta > 0 ? 'Tomorrow' : 'Yesterday';
}

/** "+5 h 30 m", "−3 h", "Same time". */
export function diffLabel(minutes: number): string {
  if (!minutes) return 'Same time';
  const a = Math.abs(minutes);
  const parts = [a >= 60 && `${Math.floor(a / 60)} h`, a % 60 > 0 && `${a % 60} m`].filter(Boolean);
  return `${minutes > 0 ? '+' : '−'}${parts.join(' ')}`;
}

export type Phase = 'work' | 'day' | 'night';
/** Working hours may run past midnight (22 to 6). */
export function phaseAt(minutes: number, from: number, to: number): Phase {
  const h = minutes / 60;
  if (from < to ? h >= from && h < to : from > to && (h >= from || h < to)) return 'work';
  return h >= 7 && h < 22 ? 'day' : 'night';
}
export const isDaylight = (minutes: number): boolean => minutes >= 360 && minutes < 1080;

/** The local day `ms` falls in, midnight to midnight: 23 or 25 hours long when the clocks change. */
export type Axis = { start: number; end: number };
export function axisOf(ms: number): Axis {
  const d = new Date(ms);
  return { start: new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), end: new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() };
}
export const fractionOf = (ms: number, a: Axis): number => Math.min(1, Math.max(0, (ms - a.start) / (a.end - a.start)));
/** A point on the axis → the nearest quarter hour. */
export function momentAt(fraction: number, a: Axis): number {
  const f = Math.min(1, Math.max(0, fraction));
  return a.start + Math.round((f * (a.end - a.start)) / QUARTER) * QUARTER;
}

export type Run = { from: number; to: number; phase: Phase /** A new day begins here. */; midnight: boolean };
/** A city's day along our own: stretches of night, day and working hours, broken at its midnight. */
export function runsOf(zone: string, a: Axis, from: number, to: number): Run[] {
  const steps = Math.round((a.end - a.start) / QUARTER);
  const first = offsetAt(zone, a.start);
  const steady = first === offsetAt(zone, a.end);
  const out: Run[] = [];
  let day = Number.NaN;
  for (let i = 0; i < steps; i++) {
    const ms = a.start + i * QUARTER;
    const at = wall(ms, steady ? first : offsetAt(zone, ms));
    const phase = phaseAt(at.minutes, from, to);
    const last = out.at(-1);
    if (last && last.phase === phase && at.day === day) last.to = (i + 1) / steps;
    else out.push({ from: i / steps, to: (i + 1) / steps, phase, midnight: last !== undefined && at.day !== day });
    day = at.day;
  }
  return out;
}

const formats = new Map<string, Intl.DateTimeFormat>();
/** The time as the app writes it, with AM/PM apart so it can be set small. `zone` null = this device. */
export function timeParts(ms: number, zone: string | null, clock: ClockFormat, locale?: string): { time: string; period: string } {
  const key = `${zone}|${clock}|${locale}`;
  let f = formats.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(locale, {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: zone ?? undefined,
      // (`hour12: false` writes midnight as 24:00 in some locales)
      ...(clock === '12h' ? { hour12: true } : clock === '24h' ? { hourCycle: 'h23' as const } : {}),
    });
    if (zone) formats.set(key, f); // the device's own zone can change under an open tab
  }
  const parts = f.formatToParts(ms);
  const period = parts.find((p) => p.type === 'dayPeriod')?.value ?? '';
  const time = parts
    .filter((p) => p.type !== 'dayPeriod')
    .map((p) => p.value)
    .join('')
    .trim();
  return { time, period };
}

/** Hours to write under the axis, and where. Left out near `avoid` (the marker's own label), `room` being the axis' width in px. */
export function ticksOf(a: Axis, room: number, avoid: { from: number; to: number }): Array<{ hour: number; at: number }> {
  const d = new Date(a.start);
  const every = room >= 300 ? 3 : 6;
  const out: Array<{ hour: number; at: number }> = [];
  for (let hour = 0; hour < 24; hour += every) {
    const at = fractionOf(new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour).getTime(), a);
    const x = at * room;
    if (x + 22 < avoid.from || x - (hour ? 14 : 0) > avoid.to) out.push({ hour, at });
  }
  return out;
}
