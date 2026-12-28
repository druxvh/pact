import { describe, expect, it } from 'vitest';
import { COLORS, cleanNote, colorOf, fitType, MAX_NOTE, MIN_TYPE, maxType, merge, nextColor } from './logic';

describe('a note', () => {
  it('is text, whatever was stored', () => {
    for (const junk of [undefined, null, 4, 'x', [], {}, { text: 5 }]) expect(cleanNote(junk)).toEqual({ text: '' });
    expect(cleanNote({ text: ' keeps\n its space ' }).text).toBe(' keeps\n its space ');
  });
  it('is bounded, without half an emoji', () => {
    expect(cleanNote({ text: `${'a'.repeat(MAX_NOTE - 1)}😀` }).text).toHaveLength(MAX_NOTE - 1);
  });
});
describe('two tabs in one note', () => {
  it('keep what both wrote', () => {
    expect(merge('a', 'a b', 'a')).toBe('a b');
    expect(merge('a', 'a', 'x a')).toBe('x a');
    expect(merge('one two', 'one two!', '> one two')).toBe('> one two!');
    expect(merge('x', 'x[mine]', 'x[theirs]')).toBe('x[theirs][mine]');
    expect(merge('', 'mine', 'theirs')).toBe('theirsmine');
  });
  it('and take away what either took away', () => {
    expect(merge('one two three', 'one three', 'one two three four')).toBe('one three four');
    expect(merge('one two three', '', 'one two three four')).toBe(' four');
    expect(merge('one two', '', '')).toBe('');
    expect(merge('aa', 'a', 'aaa')).toBe('aa');
  });
  it('without cutting an emoji in half', () => {
    expect(merge('😀', '😁', '😀 hi')).toBe('😁 hi');
  });
});
describe('paper', () => {
  it('turns through every colour and back', () => {
    let c = COLORS[0] as (typeof COLORS)[number];
    const seen = COLORS.map(() => {
      c = nextColor(c);
      return c;
    });
    expect(new Set(seen).size).toBe(COLORS.length);
    expect(c).toBe(COLORS[0]);
    expect([colorOf('pink'), colorOf('beige'), colorOf(null)]).toEqual(['pink', null, null]);
  });
});
describe('type size', () => {
  it('is the largest that fits', () => {
    expect(fitType(44, (px) => px <= 27)).toBe(27);
    expect(fitType(44, () => true)).toBe(44);
    expect(fitType(44, () => false)).toBe(MIN_TYPE); // then it scrolls
    expect(fitType(0, () => true)).toBe(MIN_TYPE);
  });
  it('grows with the note, within reason', () => {
    expect(maxType(84, 53)).toBeGreaterThanOrEqual(MIN_TYPE);
    expect(maxType(348, 252)).toBe(44);
    expect(maxType(2000, 60)).toBe(20);
  });
});
