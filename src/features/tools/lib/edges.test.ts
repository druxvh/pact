// Inputs that used to give a wrong answer (or freeze the page) in the simple tools.
import { describe, expect, it } from 'vitest';
import { evaluate, formatResult } from './calc';
import { compositeOver, contrastRatio, parseColor, type RGB, suggestForeground, toHex, toOklchString } from './color';
import { base64Decode, formatJson } from './encode';
import { CASES, dirBeforePaste, textDir, textStats } from './text';
import { convert, formatUnit, parseNumber } from './units';

const calc = (s: string, angle: 'deg' | 'rad' = 'deg') => {
  const r = evaluate(s, angle);
  return r.ok ? r.value : r.error;
};
const colour = (s: string): RGB => {
  const c = parseColor(s);
  if (!c) throw new Error(`not a colour: ${s}`);
  return c;
};

describe('calculator', () => {
  it('tan has no value at 90° (it said 16,331,239,353,195,370)', () => {
    for (const x of ['tan(90)', 'tan(270)', 'tan(-90)', 'tan(450)']) expect(calc(x)).toMatch(/no value/);
    expect(calc('tan(π/2)', 'rad')).toMatch(/no value/);
    expect(calc('tan(45)')).toBeCloseTo(1, 12);
    expect(calc('tan(180)')).toBe(0);
  });
  it('whole turns leave no dust', () => {
    expect(calc('sin(360000)')).toBe(0);
    expect(calc('cos(36090)')).toBe(0);
    expect(calc('sin(-330)')).toBeCloseTo(0.5, 12);
  });
  it('rounding works on the number as shown', () => {
    expect(calc('floor(4.35*100)')).toBe(435); // 434.99999999999994 in a double
    expect(calc('trunc(0.29*100)')).toBe(29);
    expect(calc('ceil(1.1*3*10)')).toBe(33);
    expect(calc('round(1.005, 2)')).toBe(1.01);
    expect(calc('round(-2.5)')).toBe(-3);
    expect(calc('round(2.5)')).toBe(3);
    expect(calc('round(1234, -2)')).toBe(1200);
    expect(calc('round(1e300, 10)')).toBe(1e300);
    expect(calc('round(5, -400)')).toBe(0);
    expect(calc('round(5, 400)')).toBe(5);
    expect(calc('floor(9007199254740991)')).toBe(9007199254740991);
    expect(calc('floor(-0.5)')).toBe(-1);
  });
  it('names an emoji whole in an error', () => expect(calc('1😀2')).toBe('Unexpected “😀”'));
});

describe('units', () => {
  it('a knot is exactly 1.852 km/h', () => {
    expect(formatUnit(convert(1000, 'speed', 'kn', 'kmh'))).toBe(formatUnit(1852));
    expect(convert(1_000_000, 'speed', 'kn', 'kmh')).toBeCloseTo(1_852_000, 6);
  });
  it('reads Indian digit grouping, which is how en-IN prints numbers', () => {
    expect(parseNumber('12,34,567.5')).toBe(1_234_567.5);
    expect(parseNumber('1,00,000')).toBe(100_000);
    expect(parseNumber('-12,34,56,789')).toBe(-123_456_789);
    for (const n of [1e5, 1234567, 123456789.25]) expect(parseNumber(n.toLocaleString('en-IN'))).toBe(n);
    for (const bad of ['1,2,345', '123,45,678', '1,23,45']) expect(parseNumber(bad), bad).toBeNaN();
  });
});

describe('text', () => {
  it('counts a long text without a full stop at once (40,000 characters took seconds)', () => {
    const t0 = performance.now();
    expect(textStats('word '.repeat(60_000)).sentences).toBe(1);
    expect(performance.now() - t0).toBeLessThan(1000);
  });
  it('works out the direction of a very long text itself', () => {
    expect(textDir('abc')).toBe('auto');
    expect(textDir('a'.repeat(100_001))).toBe('ltr');
    expect(textDir(`12 ${'שלום '.repeat(30_000)}`)).toBe('rtl');
    expect(textDir('1 '.repeat(60_000))).toBe('ltr');
    const field = { dir: 'auto' };
    const paste = (s: string) => dirBeforePaste({ clipboardData: { getData: () => s }, currentTarget: field });
    paste('short');
    expect(field.dir).toBe('auto');
    paste('ש'.repeat(100_001));
    expect(field.dir).toBe('rtl');
  });
  it('counts the last sentence when it has no end mark', () => {
    expect(textStats('Hello. World').sentences).toBe(2);
    expect(textStats('3.14 is pi.').sentences).toBe(1);
    expect(textStats('Wait... what?!').sentences).toBe(2);
    expect(textStats('...').sentences).toBe(1);
    expect(textStats('   ').sentences).toBe(0);
  });
  it('keeps vowel signs and accents in their word', () => {
    expect(CASES.snake('नमस्ते दुनिया')).toBe('नमस्ते_दुनिया');
    expect(CASES.kebab('Cafe\u0301 Noir')).toBe('cafe\u0301-noir');
    expect(CASES.camel('ที่นี่ ดี')).toBe('ที่นี่ดี');
  });
});

describe('colour', () => {
  it('reads every hue unit, and a percentage over 100 is 100', () => {
    expect(toHex(colour('hsl(0.5turn 100% 50%)'))).toBe('#00ffff');
    expect(toHex(colour('hsl(200grad 100% 50%)'))).toBe('#00ffff');
    expect(toHex(colour('hsl(3.14159265rad 100% 50%)'))).toBe('#00ffff');
    expect(toHex(colour('hsl(180deg 100% 50%)'))).toBe('#00ffff');
    expect(toHex(colour('hsl(0 150% 50%)'))).toBe('#ff0000');
  });
  it('“Fix foreground” reaches 4.5:1 on every background (white was offered on mid greys)', () => {
    for (let r = 0; r < 256; r += 51)
      for (let g = 0; g < 256; g += 51)
        for (let b = 0; b < 256; b += 51) {
          const bg = { r, g, b, a: 1 };
          expect(contrastRatio(suggestForeground(bg, bg), bg), toHex(bg)).toBeGreaterThanOrEqual(4.5);
        }
  });
  it('a see-through colour is what it looks like on the background', () => {
    const white = colour('#fff');
    expect(toHex(compositeOver(colour('rgb(0 0 0 / 10%)'), white))).toBe('#e6e6e6');
    expect(compositeOver(white, white)).toBe(white);
    expect(toOklchString(colour('rgb(255 0 0 / 50%)'))).toMatch(/ \/ 0\.5\)$/);
  });
});

describe('error messages', () => {
  it('never show half an emoji', () => {
    for (const r of [base64Decode('ab😀c'), formatJson('[😀]'), formatJson('1 😀'), formatJson('"\\😀"')]) {
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toContain('😀');
    }
    expect(formatResult(Number.NaN)).toBe('Error');
  });
});
