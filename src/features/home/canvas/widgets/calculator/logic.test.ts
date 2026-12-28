import { describe, expect, it } from 'vitest';
import { plainNumber } from '../currency/number';
import { type Calc, cleanTape, EMPTY, isSum, type Key, keyFor, layout, MAX_TAPE, paste, press, pretty, use, work } from './logic';

const type = (text: string, from: Calc = EMPTY): Calc =>
  [...text].reduce((c, ch) => {
    const k = keyFor(ch);
    return k ? press(c, k) : c;
  }, from);
const expr = (text: string) => type(text).expr;

describe('typing', () => {
  it('works things out', () => {
    expect(type('7*8+10%=')).toMatchObject({ expr: '61.6', from: '7×8+10%' });
    expect(type('0.1+0.2=').expr).toBe('0.3');
    expect(type('12*(3+4=').expr).toBe('84');
    expect(type('200-10%=').expr).toBe('180');
  });
  it('keeps the calculation well formed', () => {
    expect(expr('5+*3')).toBe('5×3');
    expect(expr('5*-3')).toBe('5×−3');
    expect(expr('5*-+3')).toBe('5+3');
    expect(expr('*5')).toBe('5');
    expect(expr('-5')).toBe('−5');
    expect(expr('007')).toBe('7');
    expect(expr('100')).toBe('100');
    expect(expr('1.2.3')).toBe('1.23');
    expect(expr('.5')).toBe('0.5');
    expect(expr('5+)')).toBe('5+');
    expect(expr('%')).toBe('');
  });
  it('multiplies after a percent or a bracket instead of taking a remainder', () => {
    expect(type('50%8=').expr).toBe('4');
    expect(type('(1+2)3=').expr).toBe('9');
    expect(type('2(3=').expr).toBe('6');
  });
  it('goes on from a result, or starts afresh', () => {
    const done = type('6*7=');
    expect(type('+1=', done).expr).toBe('43');
    expect(type('5', done).expr).toBe('5');
    expect(press(done, 'back')).toEqual({ expr: '6×7', from: null, note: null });
    expect(type('3-8=').expr).toBe('−5');
    expect(type('*2=', type('3-8=')).expr).toBe('−10');
  });
  it('chooses the bracket', () => {
    const tap = (...k: Key[]) => k.reduce(press, EMPTY).expr;
    expect(tap('()', '5', '()')).toBe('(5)');
    expect(tap('5', '()')).toBe('5×(');
  });
  it('takes a whole exponent back at once', () => {
    expect(press({ expr: '1e+21', from: null, note: null }, 'back').expr).toBe('');
  });
  it('stops at a sensible length', () => {
    const c = type('1'.repeat(400));
    expect(c.expr.length).toBeLessThanOrEqual(120);
    expect(c.note).toBeTruthy();
  });
});

describe('answers', () => {
  it('says in words what has no number', () => {
    for (const s of ['5/0', '0/0', '(1/0']) expect(type(`${s}=`).note).toBe('Can’t divide by zero');
    const c = press({ expr: '1e+300×1e+300', from: null, note: null }, '=');
    expect(c.note).toBe('Too big to work out');
    expect(c.expr).not.toMatch(/Infinity|NaN|∞/);
  });
  it('previews what is there so far', () => {
    expect(work('5+')).toEqual({ ok: true, value: 5 });
    expect(work('')).toEqual({ ok: false, note: '' });
    expect(isSum('−5')).toBe(false);
    expect(isSum('5%')).toBe(true);
  });
  it('reads in the reader’s convention', () => {
    expect(pretty('1234567.50+3', 'en-US')).toBe('1,234,567.50 + 3');
    expect(pretty('1234.5×−3', 'de-DE')).toBe('1.234,5 × −3');
    expect(pretty('−5', 'en-US')).toBe('−5');
    // the keys and the decimals are Latin figures: the thousands must be too
    expect(pretty('1234.5+3×2', 'ar-EG')).toBe('1,234.5 + 3 × 2');
    expect(pretty('9007199254740991', 'en-US')).toBe('9,007,199,254,740,991');
  });
});

describe('pasting and the tape', () => {
  it('takes numbers in either convention, and sums', () => {
    expect(paste(EMPTY, ' $1,234.50 ', '.').expr).toBe('1234.50');
    expect(paste(EMPTY, '1.234,50 €', ',').expr).toBe('1234.50');
    expect(paste(type('5+'), '-3', '.').expr).toBe('5+(−3)');
    expect(paste(EMPTY, '12 * 3 = 36', '.').expr).toBe('12×3');
    expect(paste(type('5'), 'hello', '.').expr).toBe('5');
  });
  it('reads each number of a pasted sum in the reader’s convention', () => {
    expect(paste(EMPTY, '1,234 * 2', '.').expr).toBe('1234×2');
    expect(paste(EMPTY, '1.234,50*2', ',').expr).toBe('1234.50×2');
    expect(paste(EMPTY, 'It was 5.00.', '.').expr).toBe('5.00');
  });
  it('takes back its own copied results, however large or small', () => {
    expect(paste(EMPTY, '1e+21', '.').expr).toBe('1e+21');
    expect(paste(EMPTY, '-1.5e-10', '.').expr).toBe('−1.5e-10');
  });
  it('knows the figures of Arabic, Persian and full-width keyboards', () => {
    expect(plainNumber('١٢٣٫٥', '.')).toBe('123.5');
    expect(plainNumber('۱٬۲۳۴', '.')).toBe('1234');
    expect(plainNumber('１００', '.')).toBe('100');
    expect(expr('٧×۸')).toBe('7×8');
  });
  it('reads ambiguous marks by the language', () => {
    expect(plainNumber('1,234', '.')).toBe('1234');
    expect(plainNumber('1,234', ',')).toBe('1.234');
    expect(plainNumber('1,5', '.')).toBe('1.5');
    expect(plainNumber('1.234.567', '.')).toBe('1234567');
    expect(plainNumber("1'234.5", '.')).toBe('1234.5');
    expect(plainNumber('1.2.3,4,5', '.')).toBeNull();
    expect(plainNumber('abc', '.')).toBeNull();
  });
  it('uses a value where it makes sense', () => {
    expect(use(type('5+'), '3').expr).toBe('5+3');
    expect(use(type('5'), '3').expr).toBe('3');
  });
  it('survives junk in storage', () => {
    for (const raw of [null, 5, 'x', [], { tape: 'x' }, { tape: [null, { e: 1, v: '2' }, { e: '1+1', v: 'NaN' }, { e: '1', v: '' }] }])
      expect(cleanTape(raw)).toEqual({ tape: [] });
    expect(cleanTape({ tape: Array.from({ length: 500 }, () => ({ e: '1+1', v: '2' })) }).tape).toHaveLength(MAX_TAPE);
  });
});

it('keeps the keys usable, and scrolls, where magnifying leaves no room for them', () => {
  for (const [w, h] of [
    [74, 91],
    [340, 83],
    [366, 60],
  ] as const) {
    const l = layout(w, h);
    expect((l.pad.h - 2 - l.gap * 4) / 5).toBeGreaterThanOrEqual(13);
  }
});

it('gives the keys at least 24px and never more room than there is', () => {
  for (let w = 156; w < 1300; w += 41)
    for (let h = 186; h < 900; h += 37) {
      const l = layout(w, h);
      expect(l.pad.w).toBeLessThanOrEqual(w);
      expect((l.pad.h - 2 - l.gap * 4) / 5).toBeGreaterThanOrEqual(24);
      expect(l.screen + l.gap + l.pad.h + (l.tape === 'top' ? l.tapeSize : 0)).toBeLessThanOrEqual(h + 1);
    }
});
