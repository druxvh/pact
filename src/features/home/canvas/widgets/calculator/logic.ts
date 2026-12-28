import { evaluate, plainResult } from '@/features/tools/lib/calc';
import { decimalMark, latin, plainNumber, plainSum } from '../currency/number';

/** One finished calculation: what was typed and its value, both in the engine's own spelling. */
export type Entry = { e: string; v: string };
export type Tape = { tape: Entry[] };
export const MAX_TAPE = 60;
const MAX_LENGTH = 120;

/** `done`: `expr` is the result of `from`, and the next digit starts afresh. `note`: why there is no answer. */
export type Calc = { expr: string; from: string | null; note: string | null };
export const EMPTY: Calc = { expr: '', from: null, note: null };

export type Key = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '.' | '+' | '−' | '×' | '÷' | '%' | '(' | ')' | '()' | 'back' | 'clear' | '=';

export function cleanTape(raw: unknown): Tape {
  const list = raw && typeof raw === 'object' && Array.isArray((raw as { tape?: unknown }).tape) ? (raw as { tape: unknown[] }).tape : [];
  const tape = list.flatMap((x): Entry[] => {
    const { e, v } = (x && typeof x === 'object' ? x : {}) as { e?: unknown; v?: unknown };
    return typeof e === 'string' && e && e.length <= MAX_LENGTH * 2 && typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) ? [{ e, v }] : [];
  });
  return { tape: tape.slice(0, MAX_TAPE) };
}

const NUMBER_AT_END = /(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/;
const open = (s: string) => (s.match(/\(/g)?.length ?? 0) - (s.match(/\)/g)?.length ?? 0);

/** What can already be worked out while typing: brackets closed, an operator still waiting for its number left out. */
export function complete(expr: string): string {
  const s = expr.replace(/[+−×÷(]+$/, '');
  return s + ')'.repeat(Math.max(0, open(s)));
}

export type Outcome = { ok: true; value: number } | { ok: false; note: string };
export function work(expr: string): Outcome {
  const s = complete(expr);
  if (!s) return { ok: false, note: '' };
  const r = evaluate(s);
  if (!r.ok)
    return { ok: false, note: r.error === 'Division by zero' ? 'Can’t divide by zero' : r.error === 'Not a number' ? 'No answer to that' : 'Not a sum yet' };
  if (!Number.isFinite(r.value)) return { ok: false, note: 'Too big to work out' };
  return { ok: true, value: r.value };
}

/** Is there more here than a number, so that a result says something new? */
export const isSum = (expr: string): boolean => /[+−×÷%(]/.test(expr.replace(/^−/, ''));

/** A result spelt with this calculator's own minus, so it can be typed on. */
const spelt = (v: string) => v.replace(/^-/, '−');

function put(c: Calc, text: string): Calc {
  return c.expr.length + text.length > MAX_LENGTH ? { ...c, note: 'That’s as long as it gets' } : { expr: c.expr + text, from: null, note: null };
}

export function press(c: Calc, key: Key): Calc {
  const s = c.expr;
  const fresh: Calc = c.from === null ? c : EMPTY;
  if (/^\d$/.test(key)) {
    const f = fresh.expr;
    // "50%" and "(…)" followed by a number means times: the engine would read the first as a remainder
    if (/[%)]$/.test(f)) return put(fresh, `×${key}`);
    if (/(?:^|[^\d.])0$/.test(f)) return { expr: f.slice(0, -1) + key, from: null, note: null };
    return put(fresh, key);
  }
  switch (key) {
    case '.': {
      const last = NUMBER_AT_END.exec(fresh.expr)?.[0];
      if (last && /[.e]/.test(last)) return fresh;
      return put(fresh, last ? '.' : /[%)]$/.test(fresh.expr) ? '×0.' : '0.');
    }
    case '+':
    case '×':
    case '÷':
    case '−': {
      if (key === '−' && (s === '' || /[×÷(]$/.test(s))) return put({ ...c, from: null }, key);
      if (s === '' || s.endsWith('(')) return c;
      // another operator replaces the last one (and the sign that may stand after it)
      const base = s.replace(/[+−×÷]+$/, '');
      if (base === '' || base.endsWith('(')) return c;
      return put({ expr: base, from: null, note: null }, key);
    }
    case '%':
      return /[\d.)]$/.test(s) ? put({ ...c, from: null }, '%') : c;
    case '()':
      return press(c, c.from === null && open(s) > 0 && /[\d.)%]$/.test(s) ? ')' : '(');
    case '(':
      return put(fresh, /[\d.)%]$/.test(fresh.expr) ? '×(' : '(');
    case ')':
      return open(s) > 0 && /[\d.)%]$/.test(s) ? put(c, ')') : c;
    case 'clear':
      return EMPTY;
    case 'back': {
      // after "=" the way back is to the calculation, to correct it
      if (c.from !== null) return { expr: c.from, from: null, note: null };
      const last = NUMBER_AT_END.exec(s)?.[0];
      return { expr: s.slice(0, last?.includes('e') ? -last.length : -1), from: null, note: null };
    }
    default: {
      if (!s || c.from !== null) return c;
      const r = work(s);
      if (!r.ok) return { ...c, note: r.note || 'Not a sum yet' };
      return { expr: spelt(plainResult(r.value)), from: complete(s), note: null };
    }
  }
}

/** Puts a value from the tape (or the clipboard) where it makes sense: after an operator it goes on, otherwise it starts afresh. */
export function use(c: Calc, value: string): Calc {
  const base = c.from === null && /[+−×÷(]$/.test(c.expr) ? c : EMPTY;
  const v = spelt(value);
  // "8−−3" reads badly and "8×−3" is fine either way: brackets for both
  return put(base, v.startsWith('−') && base.expr ? `(${v})` : v);
}

/** Pasted text: a number in any convention, or a calculation. */
export function paste(c: Calc, text: string, decimal = decimalMark()): Calc {
  const own = text.trim().replace(/^[-–]/, '−');
  if (/^−?\d+(?:\.\d+)?e[+-]?\d+$/i.test(own) && Number.isFinite(Number(own.replace('−', '-')))) return use(c, own.toLowerCase());
  const n = plainNumber(text.trim().replace(/^[^\d٠-٩۰-۹０-９\-−–.,(]+|[^\d٠-٩۰-۹０-９)%]+$/g, ''), decimal);
  if (n !== null) return use(c, n);
  const keys = [...plainSum(text.replace(/=.*$/s, ''), decimal)]
    .map((ch) => keyFor(ch))
    .filter((k): k is Key => k !== null && k !== '=' && k !== 'clear' && k !== 'back');
  return keys.length && keys.length <= MAX_LENGTH && keys.some((k) => /\d/.test(k)) ? keys.reduce(press, EMPTY) : c;
}

const TYPED: Record<string, Key> = {
  ',': '.',
  '-': '−',
  '–': '−',
  '*': '×',
  x: '×',
  X: '×',
  '·': '×',
  '/': '÷',
  ':': '÷',
  Enter: '=',
  Backspace: 'back',
  Delete: 'clear',
  Escape: 'clear',
};
/** The calculator key for a key on the keyboard (or a character), or null. */
export function keyFor(char: string): Key | null {
  const typed = latin(char);
  if (Object.hasOwn(TYPED, typed)) return TYPED[typed] as Key;
  return /^[\d.+−×÷%()=]$/.test(typed) ? (typed as Key) : null;
}

/** The calculation as it should read: thousands grouped, the reader's decimal mark, air round the operators. */
export function pretty(expr: string, locale?: string): string {
  const group = new Intl.NumberFormat(locale, { maximumFractionDigits: 0, numberingSystem: 'latn' });
  const mark = decimalMark(locale);
  return expr
    .replace(/(\d+)(\.\d*)?(e[+-]?\d+)?/g, (_, whole: string, rest: string | undefined, exp: string | undefined) => {
      return `${group.format(BigInt(whole))}${(rest ?? '').replace('.', mark)}${(exp ?? '').replace('e+', 'e')}`;
    })
    .replace(/([\d.,%)])([+−×÷])/g, '$1 $2 ')
    .trimEnd();
}
export const shown = (value: number): string => pretty(spelt(plainResult(value)));

export type Layout = { pad: { w: number; h: number }; screen: number; gap: number; tape: 'side' | 'top' | null; tapeSize: number };
/** Keys first; the tape gets what they don't need, beside them in a wide box and above them in a tall one. */
export function layout(w: number, h: number): Layout {
  const gap = w < 190 || h < 230 ? 4 : w > 420 && h > 420 ? 8 : 6;
  const side = w >= 340 && w / h > 0.95;
  const padW = side ? Math.min(640, Math.max(200, Math.round(w * (w > 620 ? 0.56 : 0.6)))) : w;
  const screen = Math.round(Math.min(132, Math.max(42, Math.min(h * (h < 230 ? 0.21 : 0.24), padW * 0.42))));
  const most = Math.min(104, (padW / 4) * 0.95) * 5 + gap * 4;
  const spare = h - screen - gap - most;
  // magnified in a small box there may be no room for keys: no shorter than their figures, and the widget scrolls
  const least = 5 * 13 + gap * 4 + 2;
  if (side) return { pad: { w: padW, h: Math.max(least, h - screen - gap) }, screen, gap, tape: 'side', tapeSize: w - padW - 16 };
  // whole lines of the tape, and its margin
  const top = spare >= 68 ? Math.floor((spare - 12) / 28) * 28 + 12 : 0;
  return { pad: { w, h: Math.max(least, h - screen - gap - top) }, screen, gap, tape: top ? 'top' : null, tapeSize: top };
}

/** Type that fits its line, by a rough width of one figure. */
export const fitted = (text: string, width: number, max: number, min: number): number => Math.max(min, Math.min(max, width / Math.max(1, text.length * 0.63)));
