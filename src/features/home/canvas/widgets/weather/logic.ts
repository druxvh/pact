import type { Ask } from '../../remote';
import type { Place } from './place';
import { zonedDay, zonedKey } from './zone';

const HOUR = 3_600_000;

export type Kind = 'clear' | 'partly' | 'cloud' | 'fog' | 'drizzle' | 'rain' | 'snow' | 'storm';
/** Short keys: eight days of hours are kept on the device. */
export type Point = {
  /** ms */
  t: number;
  /** °C */
  c: number;
  /** Chance of rain or snow, %. */
  r: number;
  /** WMO weather code. */
  k: number;
  day: boolean;
};
export type Day = { t: number; lo: number; hi: number; r: number; k: number };
export type Weather = {
  source: 'open-meteo' | 'openweather';
  now: { c: number; feels: number; k: number; day: boolean /** km/h */; wind: number /** % */; damp: number };
  hours: Point[];
  days: Day[];
  /** `band` 0 good … 5 extremely poor; `index` is the European index when the service gives one. */
  air: { band: number; index: number | null } | null;
};

// ── reading the sky ──────────────────────────────────────────────────────────

export function kindOf(code: number): Kind {
  if (code <= 1) return 'clear';
  if (code === 2) return 'partly';
  if (code === 3) return 'cloud';
  if (code === 18 || code === 19) return 'storm';
  if (code < 50) return 'fog';
  if (code < 60) return 'drizzle';
  if (code < 68) return 'rain';
  if (code < 80) return 'snow';
  if (code < 83) return 'rain';
  return code < 95 ? 'snow' : 'storm';
}
const WORDS: Record<number, string> = {
  2: 'Partly cloudy',
  3: 'Overcast',
  5: 'Haze',
  18: 'Squalls',
  19: 'Tornado',
  45: 'Fog',
  48: 'Freezing fog',
  51: 'Light drizzle',
  53: 'Drizzle',
  55: 'Heavy drizzle',
  56: 'Freezing drizzle',
  57: 'Freezing drizzle',
  61: 'Light rain',
  63: 'Rain',
  65: 'Heavy rain',
  66: 'Freezing rain',
  67: 'Freezing rain',
  68: 'Sleet',
  71: 'Light snow',
  73: 'Snow',
  75: 'Heavy snow',
  77: 'Snow grains',
  80: 'Light showers',
  81: 'Showers',
  82: 'Heavy showers',
  85: 'Snow showers',
  86: 'Heavy snow showers',
  95: 'Thunderstorm',
  96: 'Storm with hail',
  99: 'Storm with hail',
};
export const wordsFor = (code: number, day: boolean): string =>
  code === 0 ? (day ? 'Sunny' : 'Clear') : code === 1 ? (day ? 'Mostly sunny' : 'Mostly clear') : (WORDS[code] ?? 'Cloudy');

/** What the chance is of. */
export const fallOf = (code: number): 'snow' | 'rain' => (kindOf(code) === 'snow' ? 'snow' : 'rain');

/** OpenWeather's condition ids in WMO codes. */
export function wmoOf(id: number): number {
  if (id >= 200 && id < 300) return 95;
  if (id >= 300 && id < 400) return id % 10 === 0 ? 51 : id % 10 === 1 ? 53 : 55;
  if (id === 500) return 61;
  if (id === 501) return 63;
  if (id === 511) return 66;
  if (id > 501 && id < 511) return 65;
  if (id === 520) return 80;
  if (id === 521) return 81;
  if (id > 521 && id < 600) return 82;
  if (id === 600) return 71;
  if (id === 601) return 73;
  if (id === 602) return 75;
  if (id > 610 && id < 620) return 68;
  if (id >= 620 && id < 700) return id === 622 ? 86 : 85;
  if (id === 701 || id === 741) return 45;
  if (id === 771) return 18;
  if (id === 781) return 19;
  if (id > 701 && id < 800) return 5;
  return id === 800 ? 0 : id === 801 ? 1 : id === 802 ? 2 : 3;
}

export const AIR = ['Good', 'Fair', 'Moderate', 'Poor', 'Very poor', 'Extremely poor'] as const;
/** Bands of the European air quality index. */
export const bandOf = (index: number): number => Math.min(5, Math.max(0, Math.floor(index / 20)));

// ── units ────────────────────────────────────────────────────────────────────

export type Unit = 'c' | 'f';
/** Whole degrees; never "-0". */
export const degrees = (c: number, unit: Unit): number => Math.round(unit === 'f' ? c * 1.8 + 32 : c) + 0;
/** "8°", with a real minus sign. */
export const deg = (c: number, unit: Unit): string => `${degrees(c, unit)}°`.replace('-', '−');
export const speed = (kmh: number, unit: Unit): string => (unit === 'f' ? `${Math.round(kmh / 1.609344)} mph` : `${Math.round(kmh)} km/h`);

// ── fetching ─────────────────────────────────────────────────────────────────

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const at = (list: unknown, i: number): number | null => (Array.isArray(list) ? num(list[i]) : null);
const pct = (v: number | null) => Math.min(100, Math.max(0, Math.round(v ?? 0)));
const tenth = (n: number) => Math.round(n * 10) / 10;

type Lists = Record<string, unknown>;
export function fromOpenMeteo(raw: unknown, air: unknown): Weather | null {
  const r = raw as { current?: Lists; hourly?: Lists; daily?: Lists } | null;
  const [now, h, d] = [r?.current, r?.hourly, r?.daily];
  const [c, k] = [num(now?.temperature_2m), num(now?.weather_code)];
  if (c === null || k === null || !Array.isArray(h?.time) || !Array.isArray(d?.time)) return null;
  const hours = h.time.flatMap((_, i): Point[] => {
    const [t, temp] = [at(h.time, i), at(h.temperature_2m, i)];
    return t === null || temp === null
      ? []
      : [{ t: t * 1000, c: temp, r: pct(at(h.precipitation_probability, i)), k: at(h.weather_code, i) ?? k, day: at(h.is_day, i) !== 0 }];
  });
  const days = d.time.flatMap((_, i): Day[] => {
    const [t, lo, hi] = [at(d.time, i), at(d.temperature_2m_min, i), at(d.temperature_2m_max, i)];
    // noon of the day rather than its first instant: a label can then never fall on the day before
    return t === null || lo === null || hi === null
      ? []
      : [{ t: t * 1000 + 12 * HOUR, lo, hi, r: pct(at(d.precipitation_probability_max, i)), k: at(d.weather_code, i) ?? k }];
  });
  const index = num((air as { current?: Lists } | null)?.current?.european_aqi);
  return {
    source: 'open-meteo',
    now: {
      c,
      feels: num(now?.apparent_temperature) ?? c,
      k,
      day: num(now?.is_day) !== 0,
      wind: num(now?.wind_speed_10m) ?? 0,
      damp: pct(num(now?.relative_humidity_2m)),
    },
    hours,
    days,
    air: index === null ? null : { band: bandOf(index), index: Math.round(index) },
  };
}

type OwmItem = { dt?: unknown; main?: Lists; weather?: Array<{ id?: unknown }>; pop?: unknown; sys?: Lists; wind?: Lists };
/** OpenWeather's free plan: the present, and five days in steps of three hours. */
export function fromOpenWeather(current: unknown, forecast: unknown, air: unknown, tz: string): Weather | null {
  const now = current as OwmItem | null;
  const list = (forecast as { list?: unknown } | null)?.list;
  const [c, t0] = [num(now?.main?.temp), num(now?.dt)];
  if (!now || c === null || t0 === null || !Array.isArray(list)) return null;
  const k = wmoOf(num(now.weather?.[0]?.id) ?? 803);
  const [up, down] = [num(now.sys?.sunrise), num(now.sys?.sunset)];
  const day = up === null || down === null ? true : t0 >= up && t0 < down;
  const steps = (list as Array<OwmItem | null>).flatMap((x): Point[] => {
    const [t, temp] = [num(x?.dt), num(x?.main?.temp)];
    return t === null || temp === null
      ? []
      : [{ t: t * 1000, c: tenth(temp), r: pct((num(x?.pop) ?? 0) * 100), k: wmoOf(num(x?.weather?.[0]?.id) ?? 803), day: x?.sys?.pod !== 'n' }];
  });
  const hours = [{ t: t0 * 1000, c: tenth(c), r: steps[0]?.r ?? 0, k, day }, ...steps.filter((s) => s.t > t0 * 1000)];
  const by = new Map<string, Point[]>();
  for (const p of hours) {
    const key = zonedKey(p.t, tz);
    by.set(key, [...(by.get(key) ?? []), p]);
  }
  const days = [...by.values()].map((ps): Day => {
    const temps = ps.map((p) => p.c);
    // the day's picture is its daytime: a clear night doesn't make a rainy day sunny
    const lit = ps.filter((p) => p.day);
    const worst = (lit.length ? lit : ps).reduce((a, b) => (rank(b.k) > rank(a.k) ? b : a));
    return {
      t: zonedDay((ps[0] as Point).t, tz).start + 12 * HOUR,
      lo: Math.min(...temps),
      hi: Math.max(...temps),
      r: Math.max(...ps.map((p) => p.r)),
      k: worst.k,
    };
  });
  // five days of steps end in the middle of a day: without its afternoon, its "high" would be that of the night
  if (days.length > 1 && (hours[hours.length - 1] as Point).t < (days[days.length - 1] as Day).t) days.pop();
  const aqi = num((air as { list?: Array<{ main?: Lists }> } | null)?.list?.[0]?.main?.aqi);
  return {
    source: 'openweather',
    now: {
      c: tenth(c),
      feels: tenth(num(now.main?.feels_like) ?? c),
      k,
      day,
      wind: (num(now.wind?.speed) ?? 0) * 3.6,
      damp: pct(num(now.main?.humidity)),
    },
    hours,
    days,
    air: aqi === null || aqi < 1 ? null : { band: Math.min(5, Math.round(aqi) - 1), index: null },
  };
}
const ORDER: Kind[] = ['clear', 'partly', 'cloud', 'fog', 'drizzle', 'rain', 'snow', 'storm'];
const rank = (code: number) => ORDER.indexOf(kindOf(code));

export async function loadOpenMeteo(ask: Ask, { lat, lon, tz }: Place): Promise<Weather> {
  const where = `latitude=${lat}&longitude=${lon}&timezone=${encodeURIComponent(tz)}`;
  const [forecast, air] = await Promise.all([
    ask<unknown>(
      `https://api.open-meteo.com/v1/forecast?${where}&timeformat=unixtime&forecast_days=8` +
        '&current=temperature_2m,apparent_temperature,relative_humidity_2m,is_day,weather_code,wind_speed_10m' +
        '&hourly=temperature_2m,precipitation_probability,weather_code,is_day' +
        '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    ),
    // nice to have: without it the forecast still stands
    ask<unknown>(`https://air-quality-api.open-meteo.com/v1/air-quality?${where}&current=european_aqi`).catch(() => null),
  ]);
  return fromOpenMeteo(forecast, air) as Weather; // null is refused by `isWeather`
}
/** OpenWeather only takes its key in the address. */
export async function loadOpenWeather(ask: Ask, { lat, lon, tz }: Place, key: string): Promise<Weather> {
  const url = (path: string) => `https://api.openweathermap.org/data/2.5/${path}?lat=${lat}&lon=${lon}&units=metric&appid=${encodeURIComponent(key)}`;
  const [now, forecast, air] = await Promise.all([
    ask<unknown>(url('weather')),
    ask<unknown>(url('forecast')),
    ask<unknown>(url('air_pollution')).catch(() => null),
  ]);
  return fromOpenWeather(now, forecast, air, tz) as Weather;
}

const all = (o: unknown, ...keys: string[]): boolean => Boolean(o) && typeof o === 'object' && keys.every((k) => Number.isFinite((o as Lists)[k]));
export function isWeather(v: unknown): v is Weather {
  const w = v as Weather | null;
  return (
    Boolean(w) &&
    typeof w === 'object' &&
    (w?.source === 'open-meteo' || w?.source === 'openweather') &&
    all(w.now, 'c', 'feels', 'k', 'wind', 'damp') &&
    Array.isArray(w.hours) &&
    w.hours.length > 1 &&
    w.hours.length < 400 &&
    w.hours.every((p) => all(p, 't', 'c', 'r', 'k')) &&
    Array.isArray(w.days) &&
    w.days.length > 0 &&
    w.days.length < 20 &&
    w.days.every((d) => all(d, 't', 'lo', 'hi', 'r', 'k')) &&
    (w.air === null || all(w.air, 'band'))
  );
}

// ── what to show ─────────────────────────────────────────────────────────────

/** Today and later (an answer kept overnight still starts with yesterday). */
export const daysFrom = (w: Weather, now: number, tz: string): Day[] => {
  const today = zonedKey(now, tz);
  return w.days.filter((d) => zonedKey(d.t, tz) >= today);
};
/** The next `span` ms, beginning with the present. */
export function hoursFrom(w: Weather, now: number, span: number): Point[] {
  // a forecast hour a few minutes away would put a cliff between what is measured and what was foretold
  const next = w.hours.filter((p) => p.t > now + HOUR / 2 && p.t <= now + span + HOUR / 2);
  return [{ t: now, c: w.now.c, r: next[0]?.r ?? 0, k: w.now.k, day: w.now.day }, ...next];
}
/** One whole day. */
export const hoursOf = (w: Weather, day: Day, tz: string): Point[] => {
  const key = zonedKey(day.t, tz);
  return w.hours.filter((p) => zonedKey(p.t, tz) === key);
};

const wet = (p: Point) => ['drizzle', 'rain', 'snow', 'storm'].includes(kindOf(p.k)) && p.r >= 40;
const wetWord = (k: number) => ({ snow: 'Snow', storm: 'Storms' })[kindOf(k) as string] ?? 'Rain';
/** The one thing worth knowing about the next twelve hours. */
export function outlook(points: readonly Point[], hour: (t: number) => string): string {
  const [now, ...next] = points;
  if (!now || !next.length) return '';
  const falling = ['drizzle', 'rain', 'snow', 'storm'].includes(kindOf(now.k));
  if (falling) {
    const dry = next.find((p) => !wet(p));
    return dry ? `${wetWord(now.k)} until about ${hour(dry.t)}` : `${wetWord(now.k)} for hours yet`;
  }
  const rain = next.find(wet);
  return rain ? `${wetWord(rain.k)} likely around ${hour(rain.t)}` : 'Dry for the next hours';
}

/** A curve through every point that never overshoots them (monotone cubic), as an SVG path. */
export function curve(pts: ReadonlyArray<readonly [number, number]>): string {
  const n = pts.length;
  if (!n) return '';
  const x = (i: number) => (pts[i] as readonly [number, number])[0];
  const y = (i: number) => (pts[i] as readonly [number, number])[1];
  const f = (v: number) => String(Math.round(v * 10) / 10);
  let d = `M${f(x(0))} ${f(y(0))}`;
  const slope = (i: number) => (y(i + 1) - y(i)) / (x(i + 1) - x(i) || 1);
  const m = (i: number) => {
    if (i === 0) return slope(0);
    if (i === n - 1) return slope(n - 2);
    const [a, b] = [slope(i - 1), slope(i)];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  };
  for (let i = 0; i < n - 1; i++) {
    const third = (x(i + 1) - x(i)) / 3;
    d += `C${f(x(i) + third)} ${f(y(i) + m(i) * third)} ${f(x(i + 1) - third)} ${f(y(i + 1) - m(i + 1) * third)} ${f(x(i + 1))} ${f(y(i + 1))}`;
  }
  return d;
}

// ── what fits ────────────────────────────────────────────────────────────────

export type Plan = {
  /** `strip`: the present on the left, the curve beside it. `side`: the days in a column of their own. */
  shape: 'stack' | 'strip' | 'side';
  /** `tall`: too narrow for words beside the number, so they go under it. */
  now: 'xs' | 'sm' | 'md' | 'tall' | 'lg';
  nowH: number;
  /** 0 = not shown. */
  curveH: number;
  days: 'none' | 'cols' | 'rows';
  dayCount: number;
  rowH: number;
  stats: boolean;
  outlook: boolean;
  credit: boolean;
};
export const GAP = 10;
export const NOW_H = { xs: 40, sm: 58, md: 58, tall: 92, lg: 82 } as const;
const [COLS_H, STATS_H, LINE_H, CREDIT_H, CURVE_H] = [62, 38, 18, 16, 58];

/** `chars`: the longest "20° 12°" of the days, without its space. */
export function planFor(w: number, h: number, days: number, chars = 6): Plan {
  const none: Plan = { shape: 'stack', now: 'xs', nowH: NOW_H.xs, curveH: 0, days: 'none', dayCount: 0, rowH: 0, stats: false, outlook: false, credit: false };
  if (h < 122 && w >= 340) return { ...none, shape: 'strip', now: h >= 58 ? 'sm' : 'xs', nowH: h, curveH: Math.min(h, 110) };
  if (h < 122) return { ...none, now: h >= 58 ? 'sm' : 'xs', nowH: h };

  const side = w >= 500 && h >= 170;
  const credit = h >= 180;
  const now = w < 200 ? (h >= 170 ? 'tall' : 'md') : h >= 270 ? 'lg' : 'md';
  let left = h - NOW_H[now] - (credit ? CREDIT_H : 0);
  const p: Plan = { ...none, shape: side ? 'side' : 'stack', now, nowH: NOW_H[now], credit, curveH: CURVE_H };
  left -= CURVE_H + GAP;
  const take = (n: number) => {
    if (left < n + GAP) return false;
    left -= n + GAP;
    return true;
  };
  if (side) {
    p.days = 'rows';
    p.dayCount = Math.min(days, 7, Math.floor((h - (credit ? CREDIT_H : 0)) / 26));
    p.rowH = Math.min(60, Math.floor((h - (credit ? CREDIT_H : 0)) / Math.max(1, p.dayCount)));
  } else {
    const rows = Math.min(days, 7, Math.floor((left - GAP) / 27));
    // rows with their range bars are the nicer drawing, once most of the week fits; columns do with little height
    if (rows >= Math.min(5, days) || (w < 230 && rows >= 3)) {
      p.days = 'rows';
      p.dayCount = rows;
      p.rowH = 27;
      take(rows * 27);
    } else if (w >= 230 && take(COLS_H)) {
      p.days = 'cols';
      p.dayCount = Math.min(days, 7, Math.floor(w / (46 + 7 * Math.max(0, chars - 6))));
    }
  }
  // the curve is the picture: it gets a decent height before anything else moves in
  const ease = Math.max(0, Math.min(left, 26));
  p.curveH += ease;
  left -= ease;
  p.stats = w >= 230 && take(STATS_H);
  p.outlook = w >= 200 && take(LINE_H);
  const more = Math.max(0, Math.min(left, Math.round(w * (side ? 0.3 : 0.4)) - p.curveH));
  p.curveH += more;
  left -= more;
  if (!side && p.days === 'rows' && left > 0) p.rowH = Math.min(48, 27 + Math.floor(left / p.dayCount));
  return p;
}

// ── the gallery ──────────────────────────────────────────────────────────────

export const DEMO_PLACE: Place = { name: 'Lisbon', admin: 'Lisbon District', country: 'Portugal', lat: 38.73, lon: -9.15, tz: 'Europe/Lisbon' };
/** A spring day with a shower in the evening, around any moment. */
export function demoWeather(now: number): Weather {
  const { start } = zonedDay(now, DEMO_PLACE.tz);
  const CODES = [1, 80, 2, 0, 0, 61, 3, 1];
  const RAIN = [55, 70, 15, 0, 5, 80, 20, 5];
  const LOW = [12, 11, 10, 11, 13, 12, 11, 12];
  const HIGH = [20, 17, 18, 21, 23, 18, 17, 19];
  const hours = Array.from({ length: 192 }, (_, i): Point => {
    const [d, h] = [Math.floor(i / 24), i % 24];
    // the night belongs to the coming day, so nothing jumps at midnight
    const [lo, hi] = [LOW[Math.min(7, h >= 15 ? d + 1 : d)] as number, HIGH[Math.max(0, h < 3 ? d - 1 : d)] as number];
    const warmth = (1 + Math.cos(((h - 15) / 24) * 2 * Math.PI)) / 2;
    const shower = Math.max(0, 1 - Math.abs(i - (Math.floor((now - start) / HOUR) + 5)) / 3);
    return {
      t: start + i * HOUR,
      c: tenth(lo + (hi - lo) * warmth),
      r: Math.round(shower * 70),
      k: shower > 0.5 ? 80 : (CODES[d] as number) > 50 ? 3 : (CODES[d] as number),
      day: h > 6 && h < 20,
    };
  });
  const here = hours[Math.floor((now - start) / HOUR)] as Point;
  return {
    source: 'open-meteo',
    now: { c: here.c, feels: here.c - 0.8, k: 1, day: here.day, wind: 14, damp: 62 },
    hours,
    days: CODES.map((k, i) => ({ t: start + (i * 24 + 12) * HOUR, k, r: RAIN[i] as number, lo: LOW[i] as number, hi: HIGH[i] as number })),
    air: { band: 0, index: 18 },
  };
}
