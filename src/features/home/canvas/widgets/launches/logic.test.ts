import { describe, expect, it } from 'vitest';
import type { Ask } from '../../remote';
import {
  ahead,
  countTo,
  demoLaunches,
  isLaunches,
  type Launch,
  launchPlan,
  loadLaunches,
  shapeOf,
  spoken,
  stateText,
  toLaunch,
  URL_NEXT,
  webLink,
} from './logic';

/** One entry as Launch Library 2.3.0 sends it (mode=detailed), cut down to what is read. */
const RAW = {
  id: '912a8aee',
  name: 'Vega-C | IRIDE 1',
  status: { id: 1, abbrev: 'Go' },
  net: '2026-12-28T09:44:25Z',
  net_precision: { id: 0, abbrev: 'SEC' },
  launch_service_provider: { name: 'Avio S.p.A', abbrev: 'Avio' },
  rocket: { configuration: { name: 'Vega-C' } },
  mission: { name: 'IRIDE 1', description: 'Six  satellites.\n\nMore.', orbit: { name: 'Low Earth Orbit' } },
  pad: { name: 'ELV', location: { name: 'Guiana Space Centre, French Guiana' } },
  vid_urls: [
    { priority: 1, url: 'https://www.youtube.com/watch?v=restream', type: { name: 'Unofficial Re-stream' } },
    { priority: 10, url: 'https://www.youtube.com/watch?v=official', type: { name: 'Official Webcast' } },
  ],
  info_urls: [{ url: 'https://api.avio.it/kit.pdf', type: { name: 'Official Press Kit' } }],
};
const NOW = Date.parse('2026-12-28T08:00:00Z');
const ask = (v: unknown): Ask => (async () => v) as unknown as Ask;

describe('reading a launch', () => {
  it('takes the parts it shows, and the official webcast', () => {
    expect(toLaunch(RAW)).toEqual({
      id: '912a8aee',
      t: Date.parse('2026-12-28T09:44:25Z'),
      sure: 'exact',
      state: 'go',
      mission: 'IRIDE 1',
      rocket: 'Vega-C',
      provider: 'Avio S.p.A',
      pad: 'ELV',
      site: 'Guiana Space Centre, French Guiana',
      orbit: 'Low Earth Orbit',
      about: 'Six satellites. More.',
      link: { url: 'https://www.youtube.com/watch?v=official', watch: true },
    });
  });
  it('gets by with little', () => {
    const l = toLaunch({ id: 'x', name: 'Electron | Night Owl', net: RAW.net }) as Launch;
    expect(l).toMatchObject({ mission: 'Night Owl', rocket: 'Electron', provider: '', state: 'unsure', link: null });
    expect(l.sure).toBe('month'); // no precision given: promise nothing
    expect(toLaunch({ ...RAW, launch_service_provider: { name: 'China Aerospace Science and Technology Corporation', abbrev: 'CASC' } })?.provider).toBe(
      'CASC',
    );
    for (const junk of [null, 1, 'x', [], {}, { id: 'x', name: 'A' }, { id: 'x', net: RAW.net }, { ...RAW, net: 'soon' }]) expect(toLaunch(junk)).toBeNull();
  });
  it('a long description ends at a word, and says that it goes on', () => {
    const about = (description: string) => toLaunch({ ...RAW, mission: { name: 'x', description } })?.about as string;
    const long = about('satellite '.repeat(80));
    expect(long.length).toBeLessThanOrEqual(400);
    expect(long).toMatch(/^(satellite )*satellite…$/);
    expect(about('x'.repeat(900))).toHaveLength(400);
    expect(about('Short.')).toBe('Short.');
  });
  it('links only to web pages', () => {
    expect(webLink('javascript:alert(1)')).toBeNull();
    expect(webLink('data:text/html,x')).toBeNull();
    expect(webLink(undefined)).toBeNull();
    expect(toLaunch({ ...RAW, vid_urls: [{ url: 'javascript:alert(1)' }], info_urls: [{ url: 'https://www.spacex.com/x' }] })?.link).toEqual({
      url: 'https://www.spacex.com/x',
      watch: false,
    });
  });
  it('one request, sorted, checked', async () => {
    let n = 0;
    const list = await loadLaunches((async (url: string) => {
      n++;
      expect(url).toBe(URL_NEXT);
      return { results: [{ ...RAW, id: 'b', net: '2026-12-30T00:00:00Z' }, null, RAW] };
    }) as Ask);
    expect(n).toBe(1);
    expect(list.map((l) => l.id)).toEqual(['912a8aee', 'b']);
    expect(isLaunches(list)).toBe(true);
    expect(isLaunches(await loadLaunches(ask({ detail: 'throttled' })))).toBe(false);
    expect(isLaunches(await loadLaunches(ask({ results: [] })))).toBe(true);
    for (const v of [null, {}, [null], [{ ...(list[0] as Launch), t: 'x' }], [{ ...(list[0] as Launch), link: { url: 'javascript:1', watch: true } }]])
      expect(isLaunches(v)).toBe(false);
  });
});

describe('time', () => {
  it('counts down to zero and up after it', () => {
    const t = NOW;
    expect(countTo(t, t - 1)).toEqual({ sign: '-', d: 0, h: 0, m: 0, s: 1 });
    expect(countTo(t, t)).toEqual({ sign: '+', d: 0, h: 0, m: 0, s: 0 });
    expect(countTo(t, t + 61_500)).toEqual({ sign: '+', d: 0, h: 0, m: 1, s: 1 });
    expect(countTo(t, t - 86_400_000)).toEqual({ sign: '-', d: 1, h: 0, m: 0, s: 0 });
    expect(countTo(t, t - (400 * 86_400 + 3 * 3600 + 5 * 60 + 7) * 1000)).toEqual({ sign: '-', d: 400, h: 3, m: 5, s: 7 });
    expect([spoken(countTo(t, t - 90_000_000)), spoken(countTo(t, t - 7_260_000)), spoken(countTo(t, t - 5000)), spoken(countTo(t, t + 120_000))]).toEqual([
      'in 1 day, 1 hour',
      'in 2 hours, 1 minute',
      'in less than a minute',
      '2 minutes ago',
    ]);
  });
  it('a launch stays two hours after its moment, a flown one not at all', () => {
    const [a, b] = demoLaunches(NOW) as [Launch, Launch];
    const ids = (now: number, l = [a, b]) => ahead(l, now).map((x) => x.id);
    expect(ids(a.t + 1000)).toEqual(['1', '2']);
    expect(ids(a.t + 2 * 3_600_000 + 1)).toEqual(['2']);
    expect(ids(NOW, [{ ...a, state: 'done' }, b])).toEqual(['2']);
    expect(ahead([], NOW)).toEqual([]);
    expect([stateText(a, NOW), stateText(a, a.t), stateText({ ...a, state: 'hold' }, a.t)]).toEqual(['Go for launch', 'Lift-off time reached', 'On hold']);
  });
});

it('silhouettes', () => {
  expect(
    ['Falcon 9', 'Falcon Heavy', 'Starship V3', 'Atlas V N22', 'Atlas V 551', 'H3-30', 'Electron', 'Ariane 62', 'Long March 5B', 'Long March 12'].map(shapeOf),
  ).toEqual([...['slim', 'boosters', 'stout', 'boosters', 'boosters', 'boosters', 'slim', 'boosters', 'boosters', 'slim']]);
});

it('the plan never hands out more than the box', () => {
  for (let w = 154; w < 1400; w += 17)
    for (let h = 68; h < 800; h += 13)
      for (const n of [1, 3, 6]) {
        const p = launchPlan(w, h, n);
        const name = `${w}×${h} ${n} ${JSON.stringify(p)}`;
        const main = 22 + (p.lines - 1) * 18 + p.about * 18 + p.digits + 14 + (p.foot ? 26 : 0);
        expect(main + (p.side || !p.more ? 0 : p.more * p.rowH + 10), name).toBeLessThanOrEqual(h);
        if (p.side) expect(p.more * p.rowH, name).toBeLessThanOrEqual(h);
        expect(p.more, name).toBeLessThan(n);
        expect(p.digits, name).toBeGreaterThanOrEqual(20);
      }
});
