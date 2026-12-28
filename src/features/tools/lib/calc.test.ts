import { describe, expect, it } from 'vitest';
import { evaluate, formatResult, plainResult } from '@/features/tools/lib/calc';

const val = (expr: string, angle: 'deg' | 'rad' = 'deg') => {
  const r = evaluate(expr, angle);
  if (!r.ok) throw new Error(`"${expr}" failed: ${r.error}`);
  return r.value;
};
const err = (expr: string) => {
  const r = evaluate(expr);
  return r.ok ? null : r.error;
};

describe('calculator', () => {
  it('does arithmetic with correct precedence', () => {
    expect(val('1+2*3')).toBe(7);
    expect(val('(1+2)*3')).toBe(9);
    expect(val('10-4-3')).toBe(3);
    expect(val('2*3+4*5')).toBe(26);
    expect(val('10/4')).toBe(2.5);
  });

  it('handles unary minus and right-associative powers like a calculator', () => {
    expect(val('-2^2')).toBe(-4);
    expect(val('2^3^2')).toBe(512); // 2^(3^2)
    expect(val('2^-3')).toBe(0.125);
    expect(val('--5')).toBe(5);
    expect(val('3*-2')).toBe(-6);
  });

  it('supports implicit multiplication', () => {
    expect(val('2(3+4)')).toBe(14);
    expect(val('2(3+4)^2/7')).toBe(14);
    expect(val('(1+2)(3+4)')).toBe(21);
    expect(val('2pi')).toBeCloseTo(Math.PI * 2);
    expect(val('3sqrt(16)')).toBe(12);
  });

  it('distinguishes modulo from percent', () => {
    expect(val('7%3')).toBe(1);
    expect(val('50%')).toBe(0.5);
    expect(val('200*50%')).toBe(100);
    expect(val('sqrt(16)+50%*200')).toBe(104);
  });

  it('treats a percent after + or − as a percentage of the left-hand side (the pocket-calculator rule)', () => {
    expect(val('200+10%')).toBe(220);
    expect(val('200-10%')).toBe(180);
    expect(val('200 + 10%')).toBe(220);
    expect(val('1+2*3+10%')).toBeCloseTo(7.7); // the whole left-hand side, not just the 3
    expect(val('200+10%+5%')).toBeCloseTo(231); // each step builds on the running total
    expect(val('sqrt(100+10%)')).toBeCloseTo(Math.sqrt(110));
    // everywhere else a percent is just a hundredth
    expect(val('200*10%')).toBe(20);
    expect(val('10%')).toBe(0.1);
    expect(val('10%+5%')).toBeCloseTo(0.15); // two bare percentages are added as numbers
    expect(val('10%+200')).toBeCloseTo(200.1);
    expect(val('200+10%*2')).toBeCloseTo(200.2); // "10% × 2" is a number, not a percentage of anything
    expect(val('7%3')).toBe(1); // modulo is untouched
  });

  it('evaluates functions and constants', () => {
    expect(val('sqrt(144)')).toBe(12);
    expect(val('max(1,100,7)')).toBe(100);
    expect(val('min(4,2)')).toBe(2);
    expect(val('abs(-3.5)')).toBe(3.5);
    expect(val('round(2.567,2)')).toBe(2.57);
    expect(val('log(1000)')).toBeCloseTo(3);
    expect(val('ln(e)')).toBeCloseTo(1);
    expect(val('5!')).toBe(120);
    expect(val('pi')).toBeCloseTo(Math.PI);
    expect(val('sqrt 16')).toBe(4);
  });

  it('respects the angle mode and cleans up float dust', () => {
    expect(val('sin(30)', 'deg')).toBeCloseTo(0.5);
    expect(val('sin(180)', 'deg')).toBe(0); // not 1.2e-16
    expect(val('cos(90)', 'deg')).toBe(0);
    expect(val('sin(pi/2)', 'rad')).toBeCloseTo(1);
    expect(val('asin(1)', 'deg')).toBeCloseTo(90);
  });

  it('accepts typographic operators', () => {
    expect(val('6×7')).toBe(42);
    expect(val('20÷4')).toBe(5);
    expect(val('9−4')).toBe(5);
    expect(val('2**10')).toBe(1024);
    expect(val('√9')).toBe(3);
    expect(val('2π')).toBeCloseTo(Math.PI * 2);
  });

  it('reports errors instead of throwing', () => {
    expect(err('1+')).toBeTruthy();
    expect(err('(1+2')).toBe('Missing )');
    expect(err('10/0')).toBe('Division by zero');
    expect(err('foo(2)')).toMatch(/Unknown function/);
    expect(err('banana')).toMatch(/Unknown name/);
    expect(err('2 $ 3')).toMatch(/Unexpected/);
    expect(err('(-1)!')).toMatch(/Factorial/);
  });

  it('never executes code — the old Function() eval hole is gone', () => {
    expect(err('process.exit()')).toBeTruthy();
    expect(err('constructor.constructor("return 1")()')).toBeTruthy();
    expect(err('alert(1)')).toBeTruthy();
    expect(err('globalThis')).toBeTruthy();
    expect(err('__proto__')).toBeTruthy();
    // prototype keys must not resolve as functions/constants
    expect(err('toString(1)')).toBeTruthy();
    expect(err('hasOwnProperty')).toBeTruthy();
  });

  it('returns an empty (non-error) state for blank input', () => {
    const r = evaluate('   ');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe('');
  });
});

describe('formatting', () => {
  it('removes floating point dust', () => {
    expect(plainResult(0.1 + 0.2)).toBe('0.3');
    expect(plainResult(1 / 3)).toBe('0.333333333333333'); // 15 significant digits
    expect(plainResult(4.35 * 100)).toBe('435');
    expect(formatResult(0.1 + 0.2)).toBe('0.3');
    expect(formatResult(1.1 * 3)).toBe('3.3');
  });
  it('keeps whole numbers exact up to 2^53 (2^40 is …776, not …780)', () => {
    const p40 = val('2^40');
    expect(plainResult(p40)).toBe('1099511627776');
    expect(formatResult(p40)).toBe('1,099,511,627,776');
    expect(plainResult(val('2^53'))).toBe('9007199254740992');
    expect(plainResult(Number.MAX_SAFE_INTEGER)).toBe('9007199254740991');
    expect(formatResult(-(2 ** 40))).toBe('−1,099,511,627,776'.replace('−', '-'));
    // …so pressing "=" and carrying on does not drift
    expect(val(`${plainResult(p40)}+1`)).toBe(2 ** 40 + 1);
    expect(plainResult(val('999999999999999+1'))).toBe('1000000000000000');
  });
  it('writes numbers past 2^53 as a rounded magnitude that still parses', () => {
    const big = val('2^60');
    expect(formatResult(big)).toBe('1.15292150460685e18');
    expect(plainResult(big)).toBe('1.15292150460685e+18');
    expect(val(plainResult(big))).toBeCloseTo(big, -4);
    expect(formatResult(1e21)).toBe('1e21');
    expect(formatResult(1.7976931348623157e308)).toMatch(/e308$/); // 15 digits of it would overflow
  });
  it('uses an exponent for the very small too, and a plain decimal otherwise', () => {
    expect(formatResult(1e-10)).toBe('1e-10');
    expect(plainResult(1e-10)).toBe('1e-10');
    expect(formatResult(0.000001234)).toBe('0.000001234');
    expect(formatResult(-0)).toBe('0');
  });
  it('handles extremes and non-finite values', () => {
    expect(formatResult(Number.POSITIVE_INFINITY)).toBe('∞');
    expect(formatResult(0)).toBe('0');
    expect(formatResult(1e20)).toMatch(/e/);
    expect(plainResult(Number.NaN)).toBe('');
  });

  it('a difference of near numbers has no float dust', () => {
    const value = (x: string) => {
      const r = evaluate(x);
      return r.ok ? r.value : r;
    };
    expect(value('9.3-8.7')).toBe(0.6);
    expect(value('100.1-100')).toBe(0.1);
    expect(value('0.1+0.2-0.3')).toBe(0);
    expect(value('1e20+1')).toBe(1e20);
    expect(value('1e-20+1e-21')).toBeCloseTo(1.1e-20, 30);
    expect(value('9007199254740991-1')).toBe(9007199254740990);
  });

  it('reads thousands separators, but leaves a function its arguments', () => {
    const value = (x: string) => {
      const r = evaluate(x);
      return r.ok ? r.value : r.error;
    };
    expect(value('1,000 + 5')).toBe(1005);
    expect(value('1,234,567.5 * 2')).toBe(2469135);
    expect(value('max(1,200)')).toBe(200);
    expect(evaluate('1,00').ok).toBe(false);
    expect(evaluate('1,0000').ok).toBe(false);
  });
});
