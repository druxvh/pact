/** The character that separates the decimals where the reader lives. */
export function decimalMark(locale?: string): '.' | ',' {
  return new Intl.NumberFormat(locale).formatToParts(1.5).find((p) => p.type === 'decimal')?.value === ',' ? ',' : '.';
}

/** Arabic, Persian and full-width figures (and the Arabic marks) as the ones everybody's engine reads. */
export const latin = (text: string): string =>
  text
    .replace(/[٠-٩۰-۹０-９]/g, (d) => String(d.charCodeAt(0) & 15))
    .replace(/٫/g, '.')
    .replace(/٬/g, "'");

/** How many decimals show `figures` significant figures of a number between 0 and 1. */
export const decimalsFor = (abs: number, figures: number): number => Math.min(20, figures - 1 - Math.floor(Math.log10(abs)));

/**
 * What someone typed or pasted as a number, in either convention: "1,234.56", "1.234,56", "1 234,5", "1'234". With both marks the last one is the decimal
 * mark. A single one is what the reader's own language makes of it — except that "1,234" is only a thousand where the comma isn't the decimal mark.
 * Returns plain digits with a point ("1234.56"), or null.
 */
export function plainNumber(text: string, decimal: '.' | ',' = '.'): string | null {
  const t = latin(text)
    .replace(/[\s'’_]/g, '')
    .replace(/[−–]/g, '-');
  if (!/^-?[\d.,]*\d[\d.,]*$/.test(t)) return null;
  const marks = t.replace(/[^.,]/g, '');
  let point = -1;
  if (marks.includes('.') && marks.includes(',')) {
    point = Math.max(t.lastIndexOf('.'), t.lastIndexOf(','));
    // "1.2.3,4,5" is not a number in any convention
    if (t.split(t[point] as string).length > 2) return null;
  } else if (marks.length === 1) {
    const i = t.indexOf(marks);
    const thousands = marks !== decimal && /^-?[1-9]\d{0,2}$/.test(t.slice(0, i)) && t.length - i === 4;
    if (!thousands) point = i;
  }
  const whole = (point < 0 ? t : t.slice(0, point)).replace(/[.,]/g, '');
  const rest = point < 0 ? '' : t.slice(point + 1);
  const n = `${whole === '' || whole === '-' ? `${whole}0` : whole}${rest ? `.${rest}` : ''}`;
  return Number.isFinite(Number(n)) ? n : null;
}

/** A sum with each of its numbers read like that: "1.234,50 * 2" → "1234.50 * 2". */
export const plainSum = (text: string, decimal: '.' | ',' = '.'): string =>
  latin(text).replace(/[.,]?\d(?:[\d.,\s'’]*\d)?[.,]?/g, (n) => plainNumber(n, decimal) ?? n);
