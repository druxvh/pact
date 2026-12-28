import { afterEach, describe, expect, it } from 'vitest';
import { type Ask, resetRemote } from '../../remote';
import {
  bandOf,
  curve,
  type Day,
  daysFrom,
  deg,
  demoWeather,
  fromOpenMeteo,
  fromOpenWeather,
  GAP,
  hoursFrom,
  hoursOf,
  isWeather,
  kindOf,
  loadOpenMeteo,
  loadOpenWeather,
  NOW_H,
  outlook,
  type Point,
  planFor,
  speed,
  type Weather,
  wmoOf,
  wordsFor,
} from './logic';
import { parsePlace, searchPlaces, toPlace } from './place';
import { span, timesFor, zonedDay, zonedKey } from './zone';

const HOUR = 3_600_000;
const at = (s: string) => Date.parse(s);
const LISBON = { name: 'Lisbon', lat: 38.73, lon: -9.15, tz: 'Europe/Lisbon' };
afterEach(resetRemote);

const start = at('2026-03-10T00:00:00Z') / 1000;
const METEO = {
  current: { temperature_2m: 11.4, apparent_temperature: 9, relative_humidity_2m: 71, is_day: 0, weather_code: 61, wind_speed_10m: 20.5 },
  hourly: {
    time: [0, 1, 2, 3].map((h) => start + h * 3600),
    temperature_2m: [11, 10, null, 9],
    precipitation_probability: [80, null, 10, 140],
    weather_code: [61, 3, 3, 0],
    is_day: [0, 0, 0, 1],
  },
  daily: {
    time: [start, start + 86_400],
    temperature_2m_max: [15, 16],
    temperature_2m_min: [8, 7],
    precipitation_probability_max: [80, null],
    weather_code: [61, 2],
  },
};

describe('reading Open-Meteo', () => {
  it('takes what is there and bounds it', () => {
    const w = fromOpenMeteo(METEO, { current: { european_aqi: 43 } }) as Weather;
    expect(isWeather(w)).toBe(true);
    expect(w.now).toEqual({ c: 11.4, feels: 9, k: 61, day: false, wind: 20.5, damp: 71 });
    expect(w.hours.map((p) => [p.c, p.r, p.day])).toEqual([
      [11, 80, false],
      [10, 0, false],
      [9, 100, true],
    ]);
    expect(w.days).toHaveLength(2);
    expect(w.air).toEqual({ band: 2, index: 43 });
  });
  it('does without air quality', () => {
    expect(fromOpenMeteo(METEO, null)?.air).toBeNull();
    expect(fromOpenMeteo(METEO, { current: { european_aqi: null } })?.air).toBeNull();
  });
  it('junk is no weather', () => {
    for (const raw of [null, undefined, 'no', [], {}, { current: {} }, { ...METEO, hourly: { time: 'x' } }, { ...METEO, current: { temperature_2m: 'warm' } }])
      expect(isWeather(fromOpenMeteo(raw, null))).toBe(false);
    for (const v of [null, 1, {}, { source: 'x' }, { ...demoWeather(0), hours: [] }, { ...demoWeather(0), days: [{ t: 1 }] }]) expect(isWeather(v)).toBe(false);
  });
});

describe('reading OpenWeather', () => {
  const step = (iso: string, temp: number, id: number, pop: number, pod: string) => ({
    dt: at(iso) / 1000,
    main: { temp },
    weather: [{ id }],
    pop,
    sys: { pod },
  });
  const now = {
    dt: at('2026-07-01T15:10:00Z') / 1000,
    main: { temp: 24.04, feels_like: 25, humidity: 40 },
    weather: [{ id: 800 }],
    wind: { speed: 5 },
    sys: { sunrise: at('2026-07-01T05:14:00Z') / 1000, sunset: at('2026-07-01T20:05:00Z') / 1000 },
  };
  const forecast = {
    list: [
      step('2026-07-01T15:00:00Z', 30, 800, 0, 'd'), // already past
      step('2026-07-01T18:00:00Z', 26, 500, 0.4, 'd'),
      step('2026-07-01T21:00:00Z', 20, 800, 0, 'n'),
      step('2026-07-02T00:00:00Z', 17, 211, 0.9, 'n'),
      step('2026-07-02T12:00:00Z', 28, 802, 0.1, 'd'),
      null,
      { dt: 'x' },
    ],
  };
  it('becomes the same shape, in the units and days of the place', () => {
    const w = fromOpenWeather(now, forecast, { list: [{ main: { aqi: 2 } }] }, 'Europe/Lisbon') as Weather;
    expect(isWeather(w)).toBe(true);
    expect(w.now).toEqual({ c: 24, feels: 25, k: 0, day: true, wind: 18, damp: 40 });
    expect(w.hours.map((p) => p.c)).toEqual([24, 26, 20, 17, 28]);
    expect(w.air).toEqual({ band: 1, index: null });
    // midnight UTC is 1 AM in Lisbon: the storm belongs to July 2, whose daytime is partly cloudy
    expect(w.days.map((d) => [zonedKey(d.t, 'Europe/Lisbon'), d.lo, d.hi, d.r, d.k])).toEqual([
      ['2026-07-01', 20, 26, 40, 61],
      ['2026-07-02', 17, 28, 90, 2],
    ]);
  });
  it('junk is no weather', () => {
    for (const [a, b] of [
      [null, null],
      [now, {}],
      [{}, forecast],
      ['x', 1],
    ])
      expect(isWeather(fromOpenWeather(a, b, null, 'UTC'))).toBe(false);
  });
  it('a last day that ends before its afternoon is no day: its warmest hour is missing', () => {
    const more = { list: [...forecast.list, step('2026-07-02T23:00:00Z', 15, 800, 0, 'n'), step('2026-07-03T02:00:00Z', 14, 800, 0, 'n')] };
    const w = fromOpenWeather(now, more, null, 'Europe/Lisbon') as Weather;
    expect(w.days.map((d) => zonedKey(d.t, 'Europe/Lisbon'))).toEqual(['2026-07-01', '2026-07-02']);
    expect(w.hours).toHaveLength(7);
    // late in the evening today is short too, and stays
    const late = { ...now, dt: at('2026-07-01T22:50:00Z') / 1000 };
    expect(fromOpenWeather(late, forecast, null, 'Europe/Lisbon')?.days).toHaveLength(2);
  });
  it('a tornado is no haze', () => {
    expect([771, 781].map((id) => [kindOf(wmoOf(id)), wordsFor(wmoOf(id), true)])).toEqual([
      ['storm', 'Squalls'],
      ['storm', 'Tornado'],
    ]);
  });
  it('knows its condition ids', () => {
    expect([200, 301, 500, 501, 503, 511, 521, 600, 602, 611, 621, 701, 721, 800, 801, 802, 804].map((id) => kindOf(wmoOf(id)))).toEqual([
      ...['storm', 'drizzle', 'rain', 'rain', 'rain', 'rain', 'rain', 'snow', 'snow', 'snow', 'snow', 'fog', 'fog', 'clear', 'clear', 'partly', 'cloud'],
    ]);
  });
});

describe('asking', () => {
  it('Open-Meteo: a coarse place and nothing else; a missing air answer is no failure', async () => {
    const urls: string[] = [];
    const ask = (async (url: string) => {
      urls.push(url);
      if (url.includes('air-quality')) throw new Error('down');
      return METEO;
    }) as Ask;
    expect(isWeather(await loadOpenMeteo(ask, LISBON))).toBe(true);
    expect(urls.map((u) => new URL(u).host).sort()).toEqual(['air-quality-api.open-meteo.com', 'api.open-meteo.com']);
    expect(new URL(urls[0] as string).searchParams.get('timezone')).toBe('Europe/Lisbon');
  });
  it('OpenWeather: the key goes only to OpenWeather', async () => {
    const urls: string[] = [];
    await loadOpenWeather(
      (async (url: string) => {
        urls.push(url);
        return {};
      }) as Ask,
      LISBON,
      'a'.repeat(32),
    );
    expect(new Set(urls.map((u) => new URL(u).host))).toEqual(new Set(['api.openweathermap.org']));
    expect(urls.every((u) => u.includes(`appid=${'a'.repeat(32)}`))).toBe(true);
  });
});

describe('places', () => {
  it('parse keeps good ones, coarsens them and refuses the rest', () => {
    expect(toPlace({ name: ' Lisbon ', admin: '', country: 'Portugal', lat: 38.72509, lon: -9.1498, tz: 'Europe/Lisbon', extra: 1 })).toEqual({
      name: 'Lisbon',
      country: 'Portugal',
      lat: 38.73,
      lon: -9.15,
      tz: 'Europe/Lisbon',
    });
    expect(parsePlace(null)).toBeNull();
    for (const v of [
      undefined,
      'Lisbon',
      3,
      [],
      {},
      { ...LISBON, tz: 'Mars/Base' },
      { ...LISBON, lat: 91 },
      { ...LISBON, lon: Number.NaN },
      { ...LISBON, name: ' ' },
    ])
      expect(parsePlace(v as never)).toBeUndefined();
    expect(toPlace({ ...LISBON, name: 'x'.repeat(500) })?.name).toHaveLength(80);
  });
  it('search escapes what is typed and skips broken results', async () => {
    let url = '';
    const found = await searchPlaces(
      (async (u: string) => {
        url = u;
        return {
          results: [
            { name: 'São Paulo', latitude: -23.5, longitude: -46.6, timezone: 'America/Sao_Paulo', admin1: 'São Paulo', country: 'Brazil' },
            null,
            { name: 'No zone', latitude: 1, longitude: 1 },
          ],
        };
      }) as Ask,
      'são & paulo',
      'pt-BR',
    );
    expect(url).toContain('name=s%C3%A3o%20%26%20paulo');
    expect(url).toContain('language=pt');
    expect(found.map((p) => p.name)).toEqual(['São Paulo']);
    expect(await searchPlaces((async () => ({})) as unknown as Ask, 'zzz', '')).toEqual([]);
  });
});

describe('time in another place', () => {
  it('days of 23, 24 and 25 hours, month ends, leap days, and zones that skip midnight', () => {
    const len = (iso: string, tz: string) => {
      const d = zonedDay(at(iso), tz);
      return [zonedKey(d.start, tz), (d.end - d.start) / HOUR];
    };
    expect(len('2026-03-29T12:00:00Z', 'Europe/Lisbon')).toEqual(['2026-03-29', 23]);
    expect(len('2026-10-25T12:00:00Z', 'Europe/Lisbon')).toEqual(['2026-10-25', 25]);
    expect(len('2024-02-29T23:30:00Z', 'UTC')).toEqual(['2024-02-29', 24]);
    expect(len('2025-12-31T20:00:00Z', 'Asia/Tokyo')).toEqual(['2026-01-01', 24]);
    // Beirut's clocks jump from midnight to one
    expect(len('2024-03-31T12:00:00Z', 'Asia/Beirut')).toEqual(['2024-03-31', 23]);
    expect(zonedDay(at('2026-01-01T00:00:00Z'), 'Asia/Kathmandu').start).toBe(at('2025-12-31T18:15:00Z'));
  });
  it('writes times the way the person reads them', () => {
    const t = at('2026-01-01T00:05:00Z');
    expect(timesFor('24h', 'en-US').time(t, 'UTC')).toMatch(/^0?0:05$/);
    expect(timesFor('12h', 'en-US').time(t, 'UTC')).toMatch(/^12:05\sAM$/);
    expect(timesFor('auto', 'en-US').hour(t + 16 * HOUR, 'UTC')).toMatch(/^4\sPM$/);
    expect(timesFor('auto', 'de-DE').hour(at('2026-01-01T16:00:00Z'), 'UTC')).toBe('16:00');
    expect([span(0), span(59 * 60_000), span(65 * 60_000), span(-5)]).toEqual(['0m', '59m', '1h 05m', '0m']);
  });
});

describe('what to show', () => {
  const now = at('2026-03-10T10:20:00Z');
  const w = demoWeather(now);
  it('the demo is weather', () => expect(isWeather(w)).toBe(true));
  it('hours begin with the present and skip one that is only minutes away', () => {
    const p = hoursFrom(w, now, 6 * HOUR);
    expect(p[0]).toMatchObject({ t: now, c: w.now.c });
    expect(p[1]?.t).toBe(at('2026-03-10T11:00:00Z'));
    expect(hoursFrom(w, now + 25 * 60_000, 6 * HOUR)[1]?.t).toBe(at('2026-03-10T12:00:00Z'));
    // an answer so old that nothing is left of it
    expect(hoursFrom(w, now + 30 * 24 * HOUR, 6 * HOUR)).toHaveLength(1);
  });
  it('an answer kept past midnight drops yesterday', () => {
    expect(daysFrom(w, now, 'Europe/Lisbon')).toHaveLength(8);
    expect(daysFrom(w, now + 14 * HOUR, 'Europe/Lisbon')).toHaveLength(7);
    expect(hoursOf(w, w.days[1] as Day, 'Europe/Lisbon')).toHaveLength(24);
  });
  it('says the one thing worth knowing', () => {
    const p = (h: number, k: number, r: number): Point => ({ t: h, c: 1, k, r, day: true });
    const hour = (t: number) => `${t}:00`;
    expect(outlook([p(1, 0, 0), p(2, 61, 20), p(3, 61, 60)], hour)).toBe('Rain likely around 3:00');
    expect(outlook([p(1, 0, 0), p(2, 73, 60)], hour)).toBe('Snow likely around 2:00');
    expect(outlook([p(1, 61, 90), p(2, 61, 90), p(3, 3, 10)], hour)).toBe('Rain until about 3:00');
    expect(outlook([p(1, 95, 90), p(2, 61, 90)], hour)).toBe('Storms for hours yet');
    expect(outlook([p(1, 0, 0), p(2, 0, 0)], hour)).toBe('Dry for the next hours');
    expect(outlook([], hour)).toBe('');
  });
  it('degrees, wind and words', () => {
    expect([deg(-0.4, 'c'), deg(-3.6, 'c'), deg(0, 'f'), deg(-40, 'f')]).toEqual(['0°', '−4°', '32°', '−40°']);
    expect([speed(100, 'c'), speed(100, 'f')]).toEqual(['100 km/h', '62 mph']);
    expect([wordsFor(0, true), wordsFor(0, false), wordsFor(1234, true)]).toEqual(['Sunny', 'Clear', 'Cloudy']);
    expect([0, 19, 20, 99, 100, 900, -4].map(bandOf)).toEqual([0, 0, 1, 4, 5, 5, 0]);
  });
  it('the curve goes through its points and never above the highest', () => {
    const d = curve([
      [0, 10],
      [10, 2],
      [20, 2],
      [30, 9],
    ]);
    const n = d.match(/-?[\d.]+/g)?.map(Number) as number[];
    const ys = n.filter((_, i) => i % 2);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(2);
    expect(Math.max(...ys)).toBeLessThanOrEqual(10);
    expect(d.endsWith('30 9')).toBe(true);
    expect([curve([]), curve([[1, 2]])]).toEqual(['', 'M1 2']);
  });
});

it('columns of days are as wide as what is written in them', () => {
  const count = (chars?: number) => planFor(344, 236, 7, chars);
  expect(count()).toMatchObject({ days: 'cols', dayCount: 7 });
  expect(count(6).dayCount).toBe(7);
  expect(count(7).dayCount).toBe(6); // 104° 77°
  expect(count(8).dayCount).toBe(5); // 118° −40°
});

it('the plan never hands out more than the box, at any size', () => {
  for (let w = 126; w < 1400; w += 19)
    for (let h = 68; h < 800; h += 13)
      for (const days of [1, 5, 8]) {
        const p = planFor(w, h, days);
        const name = `${w}×${h} ${JSON.stringify(p)}`;
        const credit = p.credit ? 6 + GAP : 0;
        const rows = p.days === 'rows' ? p.dayCount * p.rowH : p.days === 'cols' ? 62 : 0;
        if (p.shape === 'strip' || !p.curveH) {
          expect(Math.max(p.curveH, NOW_H[p.now]), name).toBeLessThanOrEqual(h);
          continue;
        }
        const parts = [NOW_H[p.now], p.curveH, p.stats ? 38 : 0, p.outlook ? 18 : 0, ...(p.shape === 'side' ? [] : [rows])].filter(Boolean);
        expect(parts.reduce((a, b) => a + b, 0) + (parts.length - 1) * GAP + credit, name).toBeLessThanOrEqual(h);
        if (p.shape === 'side') expect(rows + credit, name).toBeLessThanOrEqual(h);
        expect(p.dayCount, name).toBeLessThanOrEqual(7);
      }
});
