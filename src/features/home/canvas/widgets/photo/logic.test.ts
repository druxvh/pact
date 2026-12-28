import { describe, expect, it } from 'vitest';
import { type Album, backIn, cleanAlbum, firstOf, MAX_PICTURES, minuteOf, picturesIn, step, without } from './logic';

const [a, b, c] = ['widget-a', 'widget-b', 'widget-c'] as const;
const album = (over: Partial<Album> = {}): Album => ({ assets: [a, b, c], last: '', day: '', ...over });

describe('cleanAlbum', () => {
  it('takes only names of widget pictures, once each, thirty at most', () => {
    for (const junk of [undefined, null, 'x', [], { assets: 'x' }, { assets: [1, null, 'wallpaper', 'widget-'.padEnd(99, 'x')] }])
      expect(cleanAlbum(junk)).toEqual({ assets: [], last: '', day: '' });
    expect(cleanAlbum({ assets: [a, a, b], last: 'widget-gone', day: 'today' })).toEqual({ assets: [a, b], last: '', day: '' });
    expect(cleanAlbum({ assets: Array.from({ length: 50 }, (_, i) => `widget-${i}`) }).assets).toHaveLength(MAX_PICTURES);
  });
});
describe('whose turn it is', () => {
  it('goes round both ways', () => {
    expect([step([a, b, c], c, 1), step([a, b, c], a, -1), step([a, b, c], a, 7), step([a], a, 1), step([], a, 1)]).toEqual([a, c, b, a, '']);
    expect(step([a, b], 'widget-gone', 1)).toBe(a);
  });
  it('every new tab: the next one', () => {
    expect(firstOf(album(), 'tab', '2026-01-01', 0)).toBe(a);
    expect(firstOf(album({ last: c }), 'tab', '2026-01-01', 0)).toBe(a);
  });
  it('every day: the same until the date changes', () => {
    const seen = album({ last: b, day: '2026-02-28' });
    expect(firstOf(seen, 'day', '2026-02-28', 0)).toBe(b);
    expect(firstOf(seen, 'day', '2026-03-01', 0)).toBe(c);
  });
  it('every minute: by the clock, the same in every tab', () => {
    expect(minuteOf(59_999)).toBe(0);
    expect([0, 60_000, 180_000].map((t) => firstOf(album({ last: b }), '60', '', t))).toEqual([a, b, a]);
    expect(firstOf(album({ assets: [] }), '60', '', 1)).toBe('');
  });
});
describe('removing', () => {
  it('moves on to the neighbour, and back again on undo', () => {
    const less = without(album({ last: b }), b);
    expect(less).toEqual(album({ assets: [a, c], last: c }));
    expect(backIn(less, b, 1)).toEqual(album({ last: b }));
    expect(backIn(album(), b, 0)).toEqual(album());
    expect(without(album({ assets: [a], last: a }), a)).toEqual({ assets: [], last: '', day: '' });
  });
});
it('keeps the pictures of a drop', () => {
  expect(
    picturesIn([
      { type: 'image/png', name: 'a' },
      { type: 'text/html', name: 'b' },
      { type: '', name: 'c.jpg' },
    ]).map((f) => f.name),
  ).toEqual(['a']);
});
