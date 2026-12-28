import { createElement } from 'react';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { mount } from '@/test/render';
import { WidgetFrame } from '../../frame';
import { writeCache } from '../../remote';
import { demoLaunches, type Launch } from './logic';
import Widget from './Widget';

// a file of its own: formatters are kept, so the zone must be set before the first date is written
const zone = process.env.TZ;
process.env.TZ = 'America/Los_Angeles';
afterAll(() => {
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
});
afterEach(() => vi.useRealTimers());

it('a date without an hour is that date west of Greenwich too', async () => {
  const now = Date.parse('2027-01-10T08:00:00Z');
  vi.useFakeTimers({ now });
  expect(new Date('2027-01-29T00:00:00Z').getDate()).toBe(28);
  const [a, b, c] = demoLaunches(now) as [Launch, Launch, Launch];
  // as Launch Library writes them: midnight UTC
  const day: Launch = { ...b, sure: 'day', t: Date.parse('2027-01-29T00:00:00Z') };
  const month: Launch = { ...c, sure: 'month', t: Date.parse('2027-03-01T00:00:00Z') };
  writeCache('launches:next', [a, day, month], now);
  const place = { canvas: true, frame: 'card', title: true, preview: false, w: 680, h: 340 } as const;
  const m = await mount(createElement(WidgetFrame.Provider, { value: place }, createElement(Widget, { id: 'w1', config: {}, setConfig: () => {} })));
  const rows = [...m.container.querySelectorAll('li button')].map((r) => r.textContent);
  await m.unmount();
  expect(rows[0]).toContain('29');
  expect(rows[1]).toContain('Mar');
});
