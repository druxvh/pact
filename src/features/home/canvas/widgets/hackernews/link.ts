/** An address from outside, only if it is one a link may have. */
export function webLink(v: unknown, max = 1000): string | null {
  if (typeof v !== 'string' || v.length > max) return null;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch {
    return null;
  }
}
/** A picture from outside: https, and from one of the service's own hosts (`.wikimedia.org` = any of them). */
export function pictureLink(v: unknown, hosts: readonly string[]): string | null {
  const url = webLink(v);
  if (!url?.startsWith('https:')) return null;
  const { hostname } = new URL(url);
  return hosts.some((h) => (h.startsWith('.') ? hostname.endsWith(h) : hostname === h)) ? url : null;
}
export const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** The first `max` characters, without half an emoji at the end. */
const first = (text: string, max: number): string => text.slice(0, max).replace(/[\uD800-\uDBFF]$/, '');
export const str = (v: unknown, max: number): string => (typeof v === 'string' ? first(v.replace(/\s+/g, ' ').trim(), max) : '');
export const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
/** Cut at a word, with an ellipsis. */
export function shorten(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = first(text, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${cut.slice(0, space > max * 0.6 ? space : max - 1).replace(/[\s,;:.–-]+$/, '')}…`;
}
/** 1234 → "1.2k": room is scarce, and nobody needs the last digit. */
export function brief(n: number): string {
  if (n < 1000) return String(n);
  const [v, unit] = n < 999_500 ? [n / 1000, 'k'] : [n / 1_000_000, 'M'];
  return `${v < 9.95 ? v.toFixed(1).replace(/\.0$/, '') : Math.round(v)}${unit}`;
}
export const countOf = (n: number, one: string): string => `${brief(n)} ${one}${n === 1 ? '' : 's'}`;
