import { describe, expect, it } from 'vitest';
import { MAX_DATA } from '../../data';
import {
  addText,
  cleanList,
  columnsFor,
  type List,
  layoutFor,
  MAX_ENTRIES,
  MAX_TEXT,
  parseLine,
  progressOf,
  putBack,
  rename,
  sortBy,
  take,
  tidy,
} from './logic';
import { inOrder, moveTo, slotAt } from './sort';

const ids = () => {
  let n = 0;
  return () => `n${++n}`;
};
const list = (...t: string[]): List => ({ items: t.map((text) => ({ id: text, text, done: false })) });
const texts = (l: List) => l.items.map((i) => i.text);

describe('cleanList', () => {
  it('makes a list of anything', () => {
    for (const junk of [
      undefined,
      null,
      3,
      'x',
      [],
      {},
      { items: 'no' },
      { items: [null, 1, {}, { id: 'a' }, { id: '', text: 'x' }, { id: 'a b', text: 'x' }] },
    ])
      expect(cleanList(junk)).toEqual({ items: [] });
  });
  it('keeps what is good, once per id, and only true is done', () => {
    const raw = {
      items: [
        { id: 'a', text: ' A\nb ', done: 'yes' },
        { id: 'a', text: 'again' },
        { id: 'c', text: 'C', done: true, extra: 1 },
      ],
    };
    expect(cleanList(raw).items).toEqual([
      { id: 'a', text: 'A b', done: false },
      { id: 'c', text: 'C', done: true },
    ]);
  });
  it('is bounded, and the largest list fits what a widget may keep', () => {
    const full = cleanList({ items: Array.from({ length: 500 }, (_, i) => ({ id: `i_${i}`.padEnd(14, 'x'), text: '"'.repeat(900), done: true })) });
    expect(full.items).toHaveLength(MAX_ENTRIES);
    expect(full.items[0]?.text).toHaveLength(MAX_TEXT);
    expect(JSON.stringify(full).length).toBeLessThan(MAX_DATA);
  });
});

describe('adding', () => {
  it('takes one typed line as it is', () => {
    expect(texts(addText(list(), '  1. e4 ', ids()).list)).toEqual(['1. e4']);
    expect(addText(list('a'), '   ', ids())).toEqual({ list: list('a'), added: 0, left: 0 });
  });
  it('makes an item of every pasted line, without its bullet', () => {
    const r = addText(list('a'), '- milk\r\n* eggs\n\n2) bread\n[x] tea\n☐ jam\n- [ ] rice\n', ids());
    expect(texts(r.list)).toEqual(['a', 'milk', 'eggs', 'bread', 'tea', 'jam', 'rice']);
    expect(r.list.items.filter((i) => i.done).map((i) => i.text)).toEqual(['tea']);
    expect(new Set(r.list.items.map((i) => i.id)).size).toBe(7);
  });
  it('knows a tick box drawn as an emoji', () => {
    expect(parseLine('✔️ milk')).toEqual({ text: 'milk', done: true });
    expect(parseLine('☑️ eggs')).toEqual({ text: 'eggs', done: true });
  });
  it('stops at the limit and says how many were left', () => {
    const r = addText(list(...Array.from({ length: 199 }, (_, i) => `x${i}`)), 'a\nb\nc', ids());
    expect([r.list.items.length, r.added, r.left]).toEqual([MAX_ENTRIES, 1, 2]);
  });
  it('leaves words that only look like a bullet', () => {
    expect(parseLine('-5 degrees')?.text).toBe('-5 degrees');
    expect(parseLine('2024 taxes')?.text).toBe('2024 taxes');
    expect(parseLine('- [ ] ')).toBeNull();
  });
  it('never cuts an emoji in half', () => {
    expect(tidy(`${'a'.repeat(MAX_TEXT - 1)}😀`)).toBe('a'.repeat(MAX_TEXT - 1));
  });
});

describe('changing', () => {
  it('an empty name changes nothing', () => {
    expect(rename(list('a'), 'a', '  ')).toEqual(list('a'));
  });
  it('puts removed items back where they were, among what has changed since', () => {
    const { list: rest, taken } = take(list('a', 'b', 'c', 'd'), (e) => e.id === 'b' || e.id === 'd');
    expect(texts(rest)).toEqual(['a', 'c']);
    expect(texts(putBack(rest, taken))).toEqual(['a', 'b', 'c', 'd']);
    expect(texts(putBack(list(), taken))).toEqual(['b', 'd']);
    expect(texts(putBack(list('b'), taken))).toEqual(['b', 'd']); // undone twice
  });
  it('sorts by the new order; an item it does not know goes last', () => {
    expect(texts(sortBy(list('a', 'b', 'new', 'c'), ['c', 'a', 'b']))).toEqual(['c', 'a', 'b', 'new']);
  });
  it('knows an empty list is not a finished one', () => {
    expect(progressOf(list())).toEqual({ done: 0, total: 0, share: 0, all: false });
    expect(progressOf({ items: [{ id: 'a', text: 'a', done: true }] }).all).toBe(true);
  });
});

describe('layout', () => {
  it('follows the room', () => {
    expect(layoutFor(158, 73)).toBe('mini');
    expect(layoutFor(626, 84)).toBe('band');
    expect(layoutFor(234, 192)).toBe('plain');
    expect(layoutFor(458, 354)).toBe('hero');
    expect([columnsFor(100), columnsFor(526), columnsFor(5000)]).toEqual([1, 2, 4]);
  });
});

describe('sorting by hand', () => {
  it('moves within bounds', () => {
    expect(moveTo(['a', 'b', 'c'], 0, 9)).toEqual(['b', 'c', 'a']);
    expect(moveTo(['a', 'b', 'c'], 2, -4)).toEqual(['c', 'a', 'b']);
    expect(moveTo(['a'], 5, 0)).toEqual(['a']);
  });
  it('keeps rows that came or went during a drag', () => {
    expect(inOrder(['a', 'c', 'new'], ['c', 'b', 'a'])).toEqual(['c', 'a', 'new']);
  });
  it('in a column, passes a row at its middle and stays put after the swap, however tall the rows', () => {
    const before = [
      { x: 0, y: 0, w: 100, h: 20 },
      { x: 0, y: 20, w: 100, h: 80 },
    ];
    expect(slotAt(before, 0, 50, 59)).toBe(0);
    expect(slotAt(before, 0, 50, 61)).toBe(1);
    const after = [
      { x: 0, y: 0, w: 100, h: 80 },
      { x: 0, y: 80, w: 100, h: 20 },
    ];
    expect(slotAt(after, 1, 50, 61)).toBe(1);
  });
  it('in a grid, takes the nearest place', () => {
    const grid = [0, 1, 2, 3].map((i) => ({ x: (i % 2) * 50, y: Math.floor(i / 2) * 50, w: 50, h: 50 }));
    expect(slotAt(grid, 0, 80, 70)).toBe(3);
    expect(slotAt([], 0, 1, 1)).toBe(0);
  });
});
