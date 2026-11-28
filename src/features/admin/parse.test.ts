import { describe, expect, it } from 'vitest';
import { num, parseEventRows, parseOverview, text } from './parse';

describe('reading the server’s document', () => {
  it('turns anything into the page’s types: nothing missing, nothing of the wrong type', () => {
    for (const junk of [null, undefined, 5, 'x', [], {}, { totals: 'x', series: 'x', features: 5 }]) {
      const o = parseOverview(junk);
      expect(o.series).toEqual([]);
      expect(o.features).toEqual([]);
      expect(o.totals.dau).toBe(0);
      expect(o.totals.oldestEventDay).toBeNull();
      expect(o.range).toEqual({ from: '', to: '', days: 0 });
    }
  });

  it('reads a real document: snake_case in, camelCase out, numbers as numbers', () => {
    const o = parseOverview({
      generated_at: '2026-11-19T12:00:00Z',
      range: { from: '2026-11-13', to: '2026-11-19', days: 7 },
      totals: {
        accounts: 12,
        installs_ever: 30,
        dau: 4,
        wau: 9,
        mau: 12,
        events_today: 88,
        sessions_today: 9,
        new_installs_today: 2,
        new_accounts_today: 1,
        active_accounts_30d: 7,
        active_guests_30d: 5,
        stored_events: 1234,
        oldest_event_day: '2026-10-01',
        rollup_pending: 0,
      },
      series: [{ day: '2026-11-19', dau: 4, wau: 9, mau: 12, installs: 5, accounts: 3, guests: 1, sessions: 9, events: 88, new_installs: 2, new_accounts: 1 }],
      retention: [{ day: '2026-11-12', size: 5, d1: 2, d7: null, d30: null }],
      features: [{ name: 'app_open', events: 10, users: 4, installs: 4, days: [1, 2, 3] }],
      breakdown: [{ name: 'tool_used', key: 'qr', events: 3, users: 2, installs: 2, days: [0, 3] }],
      errors: [{ kind: 'TypeError', where: 'app.js', events: 2, installs: 1, last_day: '2026-11-18', versions: ['0.1.0'] }],
      versions: [{ value: '0.1.0', installs: 5, events: 50 }],
    });
    expect(o.totals).toMatchObject({ accounts: 12, installsEver: 30, dau: 4, newInstallsToday: 2, activeGuests30d: 5, oldestEventDay: '2026-10-01' });
    expect(o.series[0]).toMatchObject({ day: '2026-11-19', newInstalls: 2, newAccounts: 1 });
    expect(o.retention[0]).toEqual({ day: '2026-11-12', size: 5, d1: 2, d7: null, d30: null });
    expect(o.errors[0]).toMatchObject({ lastDay: '2026-11-18', versions: ['0.1.0'] });
    expect(o.breakdown[0]?.days).toEqual([0, 3]);
  });

  it('coerces wrong types and cuts long strings and long lists', () => {
    expect(num('7')).toBe(7);
    expect(num('abc')).toBe(0);
    expect(num(Number.POSITIVE_INFINITY)).toBe(0);
    expect(num(null)).toBe(0);
    expect(text('x'.repeat(500), 40)).toHaveLength(40);
    expect(text(5)).toBe('');
    const o = parseOverview({
      features: Array.from({ length: 500 }, () => ({ name: 'n'.repeat(200), events: '5', days: Array.from({ length: 1000 }, () => 1) })),
    });
    expect(o.features).toHaveLength(80);
    expect(o.features[0]?.name).toHaveLength(40);
    expect(o.features[0]?.events).toBe(5);
    expect(o.features[0]?.days).toHaveLength(400);
  });

  it('reads the per-day event rows the same way', () => {
    expect(parseEventRows([{ day: '2026-11-19T00:00:00', name: 'app_open', key: '', events: 3, installs: 2, users: 2 }, 'junk', null])).toEqual([
      { day: '2026-11-19', name: 'app_open', key: '', events: 3, installs: 2, users: 2 },
      { day: '', name: '', key: '', events: 0, installs: 0, users: 0 },
      { day: '', name: '', key: '', events: 0, installs: 0, users: 0 },
    ]);
    expect(parseEventRows('x')).toEqual([]);
  });
});
