/**
 * A small, safe expression evaluator (recursive descent) — no eval / Function.
 * (The old calculator used `Function()`, which MV3's CSP blocks, so it never worked in the real
 * extension — and it executed arbitrary code from the input box.)
 *
 * Supports: + − × ÷ * / % ^ ** ! ( ) , numbers (1.5e3), implicit multiplication (2(3+4), 2pi),
 * postfix percent (50%), constants (pi e tau phi), and common functions. Angles: deg | rad.
 *
 * Percent follows the pocket-calculator convention, which is also what the Home search box answers: on its own (or after × ÷) `50%` is
 * 0.5, but after + or − it is a percentage *of the left-hand side*, so `200 + 10%` is 220 and `200 − 10%` is 180, not 200.1.
 * `7 % 3` (a number follows) is still modulo.
 */
import { MAX_EXPRESSION_CHARS } from '../limits';

export type AngleMode = 'deg' | 'rad';
export type CalcResult = { ok: true; value: number } | { ok: false; error: string };

type Token = { t: 'num'; v: number } | { t: 'id'; v: string } | { t: 'op'; v: '+' | '-' | '*' | '/' | '%' | '^' | '!' } | { t: '(' } | { t: ')' } | { t: ',' };

const CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  e: Math.E,
  tau: Math.PI * 2,
  phi: (1 + Math.sqrt(5)) / 2,
};

class CalcError extends Error {}

/** Own-property lookup only — plain `in`/index lookups would resolve `__proto__`, `constructor`, `toString`… */
function own<T>(table: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined;
}

function tokenize(input: string): Token[] {
  const src = input.replace(/×/g, '*').replace(/÷/g, '/').replace(/[−–—]/g, '-').replace(/π/g, ' pi ').replace(/√/g, ' sqrt ').replace(/\*\*/g, '^');
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i] ?? '';
    if (/\s/.test(ch)) {
      i++;
    } else if (/[0-9.]/.test(ch)) {
      const m = /^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i.exec(src.slice(i));
      if (!m) throw new CalcError('Invalid number');
      out.push({ t: 'num', v: Number(m[0]) });
      i += m[0].length;
    } else if (/[a-z_]/i.test(ch)) {
      const m = /^[a-z_][a-z0-9_]*/i.exec(src.slice(i));
      const id = (m?.[0] ?? '').toLowerCase();
      out.push({ t: 'id', v: id });
      i += id.length;
    } else if ('+-*/%^!'.includes(ch)) {
      out.push({ t: 'op', v: ch as '+' });
      i++;
    } else if (ch === '(' || ch === ')' || ch === ',') {
      out.push({ t: ch });
      i++;
    } else {
      throw new CalcError(`Unexpected “${String.fromCodePoint(src.codePointAt(i) ?? 0)}”`);
    }
  }
  return out;
}

function factorial(n: number): number {
  if (!Number.isInteger(n) || n < 0) throw new CalcError('Factorial needs a whole number ≥ 0');
  if (n > 170) return Number.POSITIVE_INFINITY;
  let r = 1;
  for (let k = 2; k <= n; k++) r *= k;
  return r;
}

function makeFunctions(angle: AngleMode): Record<string, (...a: number[]) => number> {
  // whole turns are taken off first, in degrees, where that is exact: sin(360000°) is 0, not 2.7e-13
  const toRad = (x: number) => (angle === 'deg' ? ((x % 360) * Math.PI) / 180 : x);
  const fromRad = (x: number) => (angle === 'deg' ? (x * 180) / Math.PI : x);
  // Clean up float dust like sin(180°) = 1.2e-16.
  const clean = (x: number) => (Math.abs(x) < 1e-14 ? 0 : x);
  // The number as it is shown, before it is rounded: 4.35 × 100 is 434.99999999999994 in a double and reads 435, so floor() of it is 435.
  const settled = (x: number) => (Number.isInteger(x) || !Number.isFinite(x) ? x : Number(x.toPrecision(SIGNIFICANT)));
  return {
    sin: (x = 0) => clean(Math.sin(toRad(x))),
    cos: (x = 0) => clean(Math.cos(toRad(x))),
    tan: (x = 0) => {
      if (clean(Math.cos(toRad(x))) === 0) throw new CalcError('tan has no value at this angle');
      return clean(Math.tan(toRad(x)));
    },
    asin: (x = 0) => fromRad(Math.asin(x)),
    acos: (x = 0) => fromRad(Math.acos(x)),
    atan: (x = 0) => fromRad(Math.atan(x)),
    sinh: (x = 0) => Math.sinh(x),
    cosh: (x = 0) => Math.cosh(x),
    tanh: (x = 0) => Math.tanh(x),
    sqrt: (x = 0) => Math.sqrt(x),
    cbrt: (x = 0) => Math.cbrt(x),
    abs: (x = 0) => Math.abs(x),
    ln: (x = 0) => Math.log(x),
    log: (x = 0) => Math.log10(x),
    log2: (x = 0) => Math.log2(x),
    exp: (x = 0) => Math.exp(x),
    floor: (x = 0) => Math.floor(settled(x)),
    ceil: (x = 0) => Math.ceil(settled(x)),
    round: (x = 0, d = 0) => {
      const f = 10 ** d;
      const scaled = settled(Math.abs(x) * f);
      if (!Number.isFinite(scaled)) return x; // more decimals than the number has
      return f === 0 ? 0 : (Math.sign(x) * Math.round(scaled)) / f; // a half goes away from zero on both sides: 2.5 → 3, −2.5 → −3
    },
    trunc: (x = 0) => Math.trunc(settled(x)),
    sign: (x = 0) => Math.sign(x),
    fact: (x = 0) => factorial(x),
    pow: (a = 0, b = 1) => a ** b,
    min: (...a) => Math.min(...a),
    max: (...a) => Math.max(...a),
    hypot: (...a) => Math.hypot(...a),
  };
}

/**
 * A sum to as many decimals as its larger part can carry (15 digits). What lies beyond is float dust, which a difference of near numbers brings to the
 * front: 9.3 − 8.7 is 0.6000000000000014 otherwise.
 */
function settle(sum: number, largest: number): number {
  const decimals = 14 - Math.floor(Math.log10(largest));
  return Number.isFinite(sum) && decimals >= 0 && decimals <= 100 ? Number(sum.toFixed(decimals)) : sum;
}

export function evaluate(input: string, angle: AngleMode = 'deg'): CalcResult {
  if (!input.trim()) return { ok: false, error: '' };
  // evaluated on every keystroke: a pasted wall of text must not turn typing into a freeze
  if (input.length > MAX_EXPRESSION_CHARS) return { ok: false, error: `Too long — keep it under ${MAX_EXPRESSION_CHARS.toLocaleString()} characters` };
  try {
    // `15% of 1,200`: thousands separators, unless a function could be using the comma between its arguments
    const tokens = tokenize(/[a-z]\s*\(/i.test(input) ? input : input.replace(/(?<![\d.,])\d{1,3}(?:,\d{3})+(?![\d,])/g, (n) => n.replaceAll(',', '')));
    const fns = makeFunctions(angle);
    let pos = 0;
    const peek = () => tokens[pos];
    const next = () => tokens[pos++];

    const isOp = (tok: Token | undefined, ...ops: string[]) => tok?.t === 'op' && ops.includes(tok.v);
    /** Can this token begin a primary (used for implicit multiplication / modulo-vs-percent)? */
    const startsPrimary = (tok: Token | undefined) => tok?.t === 'num' || tok?.t === 'id' || tok?.t === '(';

    /** Set by `term()`: was the term just parsed nothing but a bare percentage (`10%`)? `expr()` reads it right after the call. */
    let lastTermWasPercent = false;

    function expr(): number {
      let v = term();
      // `10% + 5%` stays plain addition (0.15); the percent-of-the-left-hand-side rule is for `200 + 10%`
      let onlyPercents = lastTermWasPercent;
      while (isOp(peek(), '+', '-')) {
        const op = (next() as { v: string }).v;
        let r = term();
        if (lastTermWasPercent && !onlyPercents) r *= v;
        else if (!lastTermWasPercent) onlyPercents = false;
        v = settle(op === '+' ? v + r : v - r, Math.max(Math.abs(v), Math.abs(r)));
      }
      return v;
    }

    function term(): number {
      let v = unary();
      // what has been applied to the first factor so far: nothing, exactly one postfix percent, or anything else
      let applied: 'none' | 'percent' | 'other' = 'none';
      for (;;) {
        const tok = peek();
        if (isOp(tok, '*', '/')) {
          next();
          const r = unary();
          if (tok && (tok as { v: string }).v === '/') {
            if (r === 0) throw new CalcError('Division by zero');
            v /= r;
          } else v *= r;
          applied = 'other';
        } else if (isOp(tok, '%')) {
          // "7 % 3" → modulo; "50%" / "50% * 2" → percent
          if (startsPrimary(tokens[pos + 1])) {
            next();
            const r = unary();
            if (r === 0) throw new CalcError('Division by zero');
            v %= r;
            applied = 'other';
          } else {
            next();
            v /= 100;
            applied = applied === 'none' ? 'percent' : 'other';
          }
        } else if (tok?.t === '(' || tok?.t === 'id') {
          // implicit multiplication: 2(3+4), 2pi, (1+2)(3+4), 3sqrt(4)
          v *= unary();
          applied = 'other';
        } else {
          lastTermWasPercent = applied === 'percent';
          return v;
        }
      }
    }

    function unary(): number {
      if (isOp(peek(), '-')) {
        next();
        return -unary();
      }
      if (isOp(peek(), '+')) {
        next();
        return unary();
      }
      return power();
    }

    function power(): number {
      const base = postfix();
      if (isOp(peek(), '^')) {
        next();
        return base ** unary(); // right-associative, allows 2^-3
      }
      return base;
    }

    function postfix(): number {
      let v = primary();
      while (isOp(peek(), '!')) {
        next();
        v = factorial(v);
      }
      return v;
    }

    function primary(): number {
      const tok = next();
      if (!tok) throw new CalcError('Unexpected end');
      if (tok.t === 'num') return tok.v;
      if (tok.t === '(') {
        const v = expr();
        if (next()?.t !== ')') throw new CalcError('Missing )');
        return v;
      }
      if (tok.t === 'id') {
        if (peek()?.t === '(') {
          next();
          const args: number[] = [];
          if (peek()?.t !== ')') {
            do {
              args.push(expr());
            } while (peek()?.t === ',' && next());
          }
          if (next()?.t !== ')') throw new CalcError('Missing )');
          const fn = own(fns, tok.v);
          if (!fn) throw new CalcError(`Unknown function “${tok.v}”`);
          return fn(...args);
        }
        const constant = own(CONSTANTS, tok.v);
        if (constant !== undefined) return constant;
        // a bare function name followed by a number, e.g. "sqrt 16"
        const fn = own(fns, tok.v);
        if (fn && startsPrimary(peek())) return fn(unary());
        throw new CalcError(`Unknown name “${tok.v}”`);
      }
      throw new CalcError(`Unexpected “${tok.t === 'op' ? tok.v : tok.t}”`);
    }

    const value = expr();
    if (pos < tokens.length) throw new CalcError('Unexpected input');
    if (Number.isNaN(value)) return { ok: false, error: 'Not a number' };
    return { ok: true, value };
  } catch (e) {
    return { ok: false, error: e instanceof CalcError ? e.message : 'Invalid expression' };
  }
}

/** Significant digits kept: a double carries 15–17, and the 16th and 17th are where float dust (0.1 + 0.2 = 0.30000000000000004) lives. */
const SIGNIFICANT = 15;
/** Every whole number up to here is a double of its own: past it, neighbours start sharing one. */
const TWO_53 = 2 ** 53;

/**
 * The number as it should read: float dust removed (15 significant digits), but a whole number up to 2^53 is kept exactly — 2^40 is
 * 1,099,511,627,776, not …780. Anything bigger than that (or smaller than a nano-unit) is a magnitude, not a count, so it is rounded to
 * 15 digits and written with an exponent.
 */
function tidy(n: number): { kind: 'exact' | 'rounded' | 'exponent'; value: number } {
  const abs = Math.abs(n);
  if (abs > TWO_53) {
    const rounded = Number(n.toPrecision(SIGNIFICANT));
    return { kind: 'exponent', value: Number.isFinite(rounded) ? rounded : n }; // (15 digits of 1.797…e308 would overflow)
  }
  if (Number.isInteger(n)) return { kind: 'exact', value: n };
  const rounded = Number(n.toPrecision(SIGNIFICANT));
  if (Number.isInteger(rounded)) return { kind: 'exact', value: rounded };
  return { kind: abs < 1e-9 ? 'exponent' : 'rounded', value: rounded };
}

/** Display formatting: no float dust (0.1+0.2 → 0.3), exact whole numbers, grouping, and exponent notation at the extremes. */
export function formatResult(n: number): string {
  if (!Number.isFinite(n)) return n > 0 ? '∞' : n < 0 ? '−∞' : 'Error';
  if (n === 0) return '0';
  const t = tidy(n);
  if (t.kind === 'exponent') return t.value.toExponential().replace('e+', 'e');
  if (t.kind === 'exact') return t.value.toLocaleString(undefined, { maximumFractionDigits: 0 });
  return t.value.toLocaleString(undefined, { maximumSignificantDigits: SIGNIFICANT });
}

/** Plain (ungrouped) string for copy/paste and for feeding back into the expression: it parses back to the same number. */
export function plainResult(n: number): string {
  if (!Number.isFinite(n)) return '';
  if (n === 0) return '0';
  const t = tidy(n);
  return t.kind === 'exponent' ? t.value.toExponential() : String(t.value);
}
