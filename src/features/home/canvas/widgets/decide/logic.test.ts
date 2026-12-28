import { describe, expect, it } from 'vitest';
import { clean, easeSpin, fitText, indexAt, labels, landing, MODES, PIPS, pack, remember, toneOf, wedge, widthEm } from './logic';
import { cleanOptions, MAX_LENGTH, MAX_OPTIONS, parseLines } from './options';

describe('options', () => {
  it('takes any text or junk and leaves short, non-empty lines', () => {
    expect(parseLines('  Pizza \r\n\n  Tacos   al  pastor\n \t\n')).toEqual(['Pizza', 'Tacos al pastor']);
    expect(cleanOptions(null)).toEqual([]);
    expect(cleanOptions('Pizza')).toEqual([]);
    expect(cleanOptions([1, null, {}, 'a', ['b']])).toEqual(['a']);
    expect(cleanOptions(['twice', 'twice'])).toEqual(['twice', 'twice']);
    expect(cleanOptions(Array.from({ length: 900 }, (_, i) => `o${i}`))).toHaveLength(MAX_OPTIONS);
  });
  it('never cuts a character in half', () => {
    const [cut] = cleanOptions(['🍕'.repeat(60)]);
    expect([...(cut as string)]).toHaveLength(MAX_LENGTH);
    expect(cut).not.toContain('\uFFFD');
    expect((cut as string).isWellFormed()).toBe(true);
  });
});

describe('the wheel lands on what was drawn', () => {
  it('for every number of options, every option, from anywhere, at either rim', () => {
    for (let n = 1; n <= MAX_OPTIONS; n++)
      for (let i = 0; i < n; i++)
        for (const from of [0, 13.7, 359.9, 7201.2])
          for (const where of [0, 0.5, 1]) {
            const to = landing(from, i, n, 5, where);
            expect(indexAt(to, n)).toBe(i);
            expect(to - from).toBeGreaterThanOrEqual(5 * 360 - 1e-6);
            expect(to - from).toBeLessThan(6 * 360 + 1e-6);
          }
  });
  it('starts and ends exactly, and only slows down', () => {
    expect(easeSpin(0)).toBe(0);
    expect(easeSpin(1)).toBe(1);
    expect(easeSpin(4)).toBe(1);
    let last = 0;
    let step = 1;
    for (let t = 0.05; t <= 1.0001; t += 0.05) {
      const v = easeSpin(t);
      expect(v - last).toBeGreaterThan(-1e-9);
      expect(v - last).toBeLessThanOrEqual(step + 1e-9);
      step = v - last;
      last = v;
    }
  });
  it('has nothing under the pointer when there is nothing', () => {
    expect(indexAt(10, 0)).toBe(-1);
  });
  it('gives neighbours different fills, all the way round', () => {
    for (let n = 2; n <= MAX_OPTIONS; n++) for (let i = 0; i < n; i++) expect(toneOf(i, n), `${i} of ${n}`).not.toBe(toneOf((i + 1) % n, n));
  });
  it('draws one option as a whole disc and two as halves', () => {
    expect(wedge(0, 1, 50)).toMatch(/^M0 -50A50 50/);
    expect(wedge(0, 2, 50)).toBe('M0 0L0.00 -50.00A50 50 0 0 1 0.00 50.00Z');
  });
});

describe('labels', () => {
  it('are never under 11px, and are left out rather than unreadable', () => {
    for (const r of [45, 60, 120, 250])
      for (const n of [2, 6, 12, 24]) {
        const l = labels(
          Array.from({ length: n }, () => 'Something long to say'),
          r,
          r * 0.6,
        );
        if (l) for (const x of l) expect(x.size).toBeGreaterThanOrEqual(11);
      }
    expect(labels(Array(24).fill('x'), 45, 30)).toBeNull();
  });
  it('shrink before they are cut, and fit their room', () => {
    const [short, long] = labels(['Yes', 'Something rather longer'], 150, 90) ?? [];
    expect(short?.text).toBe('Yes');
    expect(long?.size).toBe(11);
    expect(long?.text.endsWith('…')).toBe(true);
    expect(widthEm(long?.text ?? '') * 11).toBeLessThanOrEqual(91);
    expect(fitText('W', 1, 20)).toBe('W…');
  });
  it('wide letters of any alphabet are taken for wide (as measured in the seven faces)', () => {
    for (const [text, em] of [
      ['ЩЩЩШШШЖЖЖЮЮЮ', 1],
      ['ÄÖÜÄÖÜÄÖÜ', 0.75],
      ['WWWWWWWWW', 1],
      ['🍕🍕🍕', 1.2],
    ] as const)
      expect(widthEm(text) / [...text].length, text).toBeGreaterThanOrEqual(em);
  });
});

describe('what is remembered', () => {
  it('survives nothing, junk and an older shape', () => {
    for (const raw of [undefined, null, 5, 'x', [], { mode: 'cards', sides: 7, count: Number.NaN, last: 'no' }]) {
      expect(clean(raw)).toEqual({ mode: 'wheel', sides: 6, count: 2, last: { wheel: [], dice: [], coin: [] } });
    }
    expect(clean({ count: 99, sides: 20, mode: 'coin', last: { coin: ['heads', 'edge', 3], dice: ['12', 'x'], wheel: ['', 'Pizza'] } })).toEqual({
      mode: 'coin',
      sides: 20,
      count: 6,
      last: { wheel: ['Pizza'], dice: ['12'], coin: ['heads'] },
    });
  });
  it('keeps the newest dozen per mode, and is stable under cleaning', () => {
    let d = clean(null);
    for (let i = 0; i < 40; i++) for (const m of MODES) d = remember(d, m, m === 'coin' ? 'tails' : String(i));
    expect(d.last.dice).toHaveLength(12);
    expect(d.last.dice[0]).toBe('39');
    expect(clean(JSON.parse(JSON.stringify(d)))).toEqual(d);
  });
});

describe('dice', () => {
  it('fit their tray, however many', () => {
    for (let n = 1; n <= 6; n++)
      for (const [w, h] of [
        [150, 60],
        [300, 300],
        [90, 400],
      ] as const) {
        const { cols, size } = pack(n, w, h, 10);
        expect(cols * size + (cols - 1) * 10).toBeLessThanOrEqual(w);
        const rows = Math.ceil(n / cols);
        expect(rows * size + (rows - 1) * 10).toBeLessThanOrEqual(h);
      }
    expect(pack(6, 10, 10, 10)).toEqual({ cols: 1, size: 0 });
  });
  it('have as many pips as they say', () => {
    for (let v = 1; v <= 6; v++) expect(PIPS[v]).toHaveLength(v);
  });
});
