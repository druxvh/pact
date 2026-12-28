import { describe, expect, it } from 'vitest';
import { cleanCities, MAX_CITIES, nameOf } from './cities';
import { axisOf, dayWord, diffLabel, fractionOf, momentAt, offsetAt, phaseAt, QUARTER, runsOf, timeParts, wall } from './logic';
import { allCities, searchCities } from './search';

const utc = (s: string) => Date.parse(`${s}Z`);

describe('cleanCities', () => {
  it('accepts zone names and objects, drops junk, keeps an empty list', () => {
    expect(cleanCities(['Europe/London', { zone: 'Asia/Tokyo', label: 'Mum' }, 'Mars/Base', 3, null, { zone: '' }])).toEqual([
      { zone: 'Europe/London', label: 'London' },
      { zone: 'Asia/Tokyo', label: 'Mum' },
    ]);
    expect(cleanCities([])).toEqual([]);
    expect(cleanCities('x')).toBeUndefined();
    expect(cleanCities(undefined)).toBeUndefined();
  });
  it('drops doubles and keeps at most eight', () => {
    expect(cleanCities(['Europe/London', 'Europe/London'])).toHaveLength(1);
    expect(cleanCities(Array.from({ length: 30 }, (_, i) => ({ zone: 'UTC', label: `c${i}` })))).toHaveLength(MAX_CITIES);
  });
  it('uses the names of today', () => {
    expect(nameOf('Asia/Calcutta')).toBe('Kolkata');
    expect(nameOf('America/Argentina/Buenos_Aires')).toBe('Buenos Aires');
  });
});

describe('time in a zone', () => {
  it('follows daylight saving', () => {
    expect(offsetAt('Europe/London', utc('2026-03-29T00:59'))).toBe(0);
    expect(offsetAt('Europe/London', utc('2026-03-29T01:00'))).toBe(60);
    expect(offsetAt('Asia/Kathmandu', utc('2026-06-01T00:00'))).toBe(345);
  });
  it('knows the day on the other side of midnight, month and year', () => {
    const at = utc('2026-12-31T20:00');
    expect(dayWord(wall(at, 540).day - wall(at, 0).day)).toBe('Tomorrow');
    expect(dayWord(wall(utc('2027-01-01T02:00'), -300).day - wall(utc('2027-01-01T02:00'), 0).day)).toBe('Yesterday');
    expect(wall(at, 540).minutes).toBe(300);
  });
  it('writes midnight as 00, never 24', () => {
    expect(timeParts(utc('2026-01-01T00:05'), 'UTC', '24h', 'en-US').time).toBe('00:05');
    expect(timeParts(utc('2026-01-01T00:05'), 'UTC', '12h', 'en-US')).toEqual({ time: '12:05', period: 'AM' });
  });
  it('writes differences', () => {
    expect([0, 330, -180, 45].map(diffLabel)).toEqual(['Same time', '+5 h 30 m', '−3 h', '+45 m']);
  });
});

describe('the day strip', () => {
  const day = { start: utc('2026-06-10T00:00'), end: utc('2026-06-11T00:00') };
  it('working hours may pass midnight', () => {
    expect([phaseAt(540, 9, 17), phaseAt(1020, 9, 17), phaseAt(60, 22, 6), phaseAt(720, 22, 6), phaseAt(60, 9, 17)]).toEqual([
      'work',
      'day',
      'work',
      'day',
      'night',
    ]);
  });
  it('covers the whole day without holes and breaks at the city’s midnight', () => {
    const runs = runsOf('Asia/Tokyo', day, 9, 17);
    expect(runs[0]?.from).toBe(0);
    expect(runs.at(-1)?.to).toBe(1);
    for (let i = 1; i < runs.length; i++) expect(runs[i]?.from).toBe(runs[i - 1]?.to);
    expect(runs.filter((r) => r.midnight).map((r) => r.from * 24)).toEqual([15]);
    expect(runs.find((r) => r.phase === 'work')).toMatchObject({ from: 0, to: 8 / 24 });
  });
  it('shifts within a day on which the clocks change', () => {
    const a = { start: utc('2026-03-29T00:00'), end: utc('2026-03-30T00:00') };
    expect(runsOf('Europe/London', a, 9, 17).find((r) => r.phase === 'work')?.from).toBeCloseTo(8 / 24);
  });
  it('a drag lands on quarter hours inside the day', () => {
    expect(momentAt(0.5, day) - day.start).toBe(12 * 3_600_000);
    expect((momentAt(0.3337, day) - day.start) % QUARTER).toBe(0);
    expect(momentAt(-3, day)).toBe(day.start);
    expect(momentAt(9, day)).toBe(day.end);
    expect(fractionOf(day.end + 5, day)).toBe(1);
    const a = axisOf(utc('2026-06-10T12:00'));
    expect((a.end - a.start) / 3_600_000).toBeGreaterThanOrEqual(23);
  });
});

describe('searchCities', () => {
  const from = allCities(['Asia/Tokyo', 'Europe/London', 'America/New_York', 'Asia/Calcutta', 'Etc/GMT+3']);
  const first = (q: string) => searchCities(q, 6, from)[0];
  it('finds big cities that have no zone of their own, accents or not', () => {
    expect(first('mumb')).toEqual({ zone: 'Asia/Kolkata', label: 'Mumbai' });
    expect(first('san fr')?.zone).toBe('America/Los_Angeles');
    expect(first('Beijing')?.zone).toBe('Asia/Shanghai');
    expect(first('malmo')?.label).toBe('Malmö');
    expect(first('york')?.label).toBe('New York');
  });
  it('knows abbreviations; nothing for nothing or nonsense', () => {
    expect(first('PST')).toEqual({ zone: 'America/Los_Angeles', label: 'PST' });
    expect(searchCities('  ', 6, from)).toEqual([]);
    expect(searchCities('qqqqzz', 6, from)).toEqual([]);
    expect(searchCities('a', 6, from).length).toBeLessThanOrEqual(6);
    expect(from.some((c) => c.zone.startsWith('Etc/'))).toBe(false);
  });
});

it('names a day two ahead or behind: Kiritimati and Pago Pago are 25 hours apart', () => {
  const at = utc('2026-06-10T10:30'); // 23:30 on the 9th in Pago Pago, 00:30 on the 11th in Kiritimati
  expect(dayWord(wall(at, 840).day - wall(at, -660).day)).toBe('In 2 days');
  expect(dayWord(wall(at, -660).day - wall(at, 840).day)).toBe('2 days ago');
});
it('finds a city typed in capitals, Ł too', () => {
  expect(searchCities('WROCŁAW')[0]?.label).toBe('Wrocław');
});
