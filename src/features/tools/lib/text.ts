/** Text transformation + analysis helpers. Pure. */

/** Split into words for case conversion: handles spaces, -, _, camelCase boundaries and digits. Marks (accents, Indic vowel signs) belong to their word. */
function words(input: string): string[] {
  return input
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean);
}

const cap = (w: string) => (w ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w);

/**
 * A letter starts a word after the start, a space, a dash, a slash or an opening bracket or quote. An apostrophe *inside* a word is not a
 * quote (“don’t” → “Don’t”, not “Don'T”), and a letter that follows an accent mark or a digit is not a start (“3rd” stays “3rd”). Whole-word
 * O' and D' are names, so what follows them is capitalised too (“O'Brien”).
 */
const WORD_START = /(?<=^|[\s\-–—/([{"“‘]|(?<!\p{L})['’])\p{L}|(?<=(?<![\p{L}\p{M}\p{N}])[od]['’])\p{L}/gu;
const titleCase = (s: string) => s.toLowerCase().replace(WORD_START, (ch) => ch.toUpperCase());

export const CASES = {
  upper: (s: string) => s.toUpperCase(),
  lower: (s: string) => s.toLowerCase(),
  title: titleCase,
  sentence: (s: string) => s.toLowerCase().replace(/(^\s*|[.!?]\s+)(\p{L})/gu, (_m, pre: string, ch: string) => pre + ch.toUpperCase()),
  camel: (s: string) =>
    words(s)
      .map((w, i) => (i === 0 ? w.toLowerCase() : cap(w)))
      .join(''),
  pascal: (s: string) => words(s).map(cap).join(''),
  snake: (s: string) =>
    words(s)
      .map((w) => w.toLowerCase())
      .join('_'),
  kebab: (s: string) =>
    words(s)
      .map((w) => w.toLowerCase())
      .join('-'),
  constant: (s: string) =>
    words(s)
      .map((w) => w.toUpperCase())
      .join('_'),
  slug: (s: string) =>
    s
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, ''),
} as const;
export type CaseKind = keyof typeof CASES;

/** Grapheme-aware reverse (the old `split('')` tore emoji and combining marks apart). */
export function reverseText(s: string): string {
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: object) => { segment: (s: string) => Iterable<{ segment: string }> } }).Segmenter;
  if (!Seg) return Array.from(s).reverse().join('');
  return Array.from(new Seg(undefined, { granularity: 'grapheme' }).segment(s), (x) => x.segment)
    .reverse()
    .join('');
}

export const LINES = {
  sort: (s: string) =>
    s
      .split('\n')
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
      .join('\n'),
  reverse: (s: string) => s.split('\n').reverse().join('\n'),
  unique: (s: string) => [...new Set(s.split('\n'))].join('\n'),
  dropEmpty: (s: string) =>
    s
      .split('\n')
      .filter((l) => l.trim() !== '')
      .join('\n'),
  trim: (s: string) =>
    s
      .split('\n')
      .map((l) => l.trim())
      .join('\n'),
} as const;
export type LineKind = keyof typeof LINES;

/** Letters written right to left (Hebrew, Arabic and the scripts beside them). */
const RTL_LETTER = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;

/**
 * The `dir` for a field holding `s`: "auto", or for a very long text what "auto" would pick for it, from the first letter. The browser's own
 * "auto" takes time that grows with the square of the longest line: a million characters pasted on one line stopped the page for 7 seconds.
 */
const LONG_TEXT = 100_000;
export function textDir(s: string): 'auto' | 'ltr' | 'rtl' {
  if (s.length <= LONG_TEXT) return 'auto';
  return RTL_LETTER.test(/\p{L}/u.exec(s)?.[0] ?? '') ? 'rtl' : 'ltr';
}

/** For `onPaste` of such a field: the browser lays the text out before React hears of it, so the direction has to be there first. */
export function dirBeforePaste(e: { clipboardData: Pick<DataTransfer, 'getData'>; currentTarget: { dir: string } }): void {
  const pasted = e.clipboardData.getData('text');
  if (pasted.length > LONG_TEXT) e.currentTarget.dir = textDir(pasted);
}

export type TextStats = { chars: number; charsNoSpaces: number; words: number; lines: number; sentences: number; readingMinutes: number };

export function textStats(s: string): TextStats {
  const trimmed = s.trim();
  const wordCount = trimmed ? trimmed.split(/\s+/).length : 0;
  return {
    chars: Array.from(s).length,
    charsNoSpaces: Array.from(s.replace(/\s/g, '')).length,
    words: wordCount,
    lines: s ? s.split('\n').length : 0,
    // cut after each end mark (a match of whole sentences went back over the rest of the text from every letter: 40,000 letters without a full stop froze the page)
    sentences: trimmed ? trimmed.split(/(?<=[.!?])\s+/).length : 0,
    readingMinutes: wordCount / 230,
  };
}
