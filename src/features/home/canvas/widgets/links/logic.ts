import { hostnameOf, normalizeUrl } from '@/lib/url';

export type Link = { id: string; title: string; url: string };
export type Folder = { links: Link[] };

export const MAX_LINKS = 30;
export const MAX_TITLE = 80;
const MAX_URL = 2000;

/** What a new tab may open: web pages, and the browser's own pages, as in Shortcuts. Never `javascript:`, `data:` or a file. */
const ALLOWED = new Set(['http:', 'https:', 'chrome:', 'edge:', 'brave:', 'about:']);

/** An address as it is stored, or null if it isn't one that may be opened. */
export function linkUrl(raw: string): string | null {
  const text = raw.trim();
  // "mailto:me@x.com" would otherwise be read as a web address with a user name in it; "localhost:3000" has a port there
  const scheme = /^([a-z][a-z0-9+.-]*:)(?!\d)/i.exec(text)?.[1]?.toLowerCase();
  if (scheme && !ALLOWED.has(scheme)) return null;
  const url = normalizeUrl(text);
  if (!url || url.length > MAX_URL) return null;
  return ALLOWED.has(new URL(url).protocol) ? url : null;
}

const words = (s: string): string =>
  s
    .replace(/[\p{Cc}\s]+/gu, ' ')
    .trim()
    .slice(0, MAX_TITLE)
    .replace(/[\ud800-\udbff]$/, '');

/** A name for a link that came without one: the site's own, else its address without the noise. */
export const titleFor = (title: string, url: string, brand?: string): string => words(title) || brand || words(hostnameOf(url)) || words(url);

export function cleanFolder(raw: unknown): Folder {
  const src = raw && typeof raw === 'object' && 'links' in raw && Array.isArray(raw.links) ? (raw.links as unknown[]) : [];
  const seen = new Set<string>();
  const links: Link[] = [];
  for (const v of src) {
    if (links.length >= MAX_LINKS) break;
    if (!v || typeof v !== 'object') continue;
    const { id, title, url } = v as Record<string, unknown>;
    if (typeof id !== 'string' || !id || id.length > 40 || /\s/.test(id) || seen.has(id) || typeof url !== 'string') continue;
    const good = linkUrl(url);
    if (!good) continue;
    seen.add(id);
    links.push({ id, title: titleFor(typeof title === 'string' ? title : '', good), url: good });
  }
  return { links };
}

export type Found = { title: string; url: string };

/** Adds what isn't in the folder yet, while there is room. */
export function addLinks(folder: Folder, found: readonly Found[], newId: () => string): { folder: Folder; added: Link[]; known: number; left: number } {
  const have = new Set(folder.links.map((l) => l.url));
  const added: Link[] = [];
  let known = 0;
  let left = 0;
  for (const f of found) {
    if (have.has(f.url)) known++;
    else if (folder.links.length + added.length >= MAX_LINKS) left++;
    else {
      have.add(f.url);
      added.push({ id: newId(), title: words(f.title) || titleFor('', f.url), url: f.url });
    }
  }
  return { folder: { links: [...folder.links, ...added] }, added, known, left };
}

export const editLink = (folder: Folder, id: string, to: Found): Folder => ({
  links: folder.links.map((l) => (l.id === id ? { id, title: titleFor(to.title, to.url), url: to.url } : l)),
});
export const dropLink = (folder: Folder, id: string): Folder => ({ links: folder.links.filter((l) => l.id !== id) });
export function putLink(folder: Folder, link: Link, at: number): Folder {
  if (folder.links.length >= MAX_LINKS || folder.links.some((l) => l.id === link.id)) return folder;
  const links = [...folder.links];
  links.splice(Math.min(at, links.length), 0, link);
  return { links };
}
export function sortLinks(folder: Folder, order: readonly string[]): Folder {
  const at = new Map(order.map((id, i) => [id, i]));
  return { links: [...folder.links].sort((a, b) => (at.get(a.id) ?? order.length) - (at.get(b.id) ?? order.length)) };
}

export const DROP_TYPES = ['text/uri-list', 'text/x-moz-url', 'text/plain'] as const;

/** The links in something dropped: from a page, the address bar, the bookmarks bar, or a line of text that is an address. */
export function linksFromDrop(read: (type: string) => string): Found[] {
  const out: Found[] = [];
  const put = (raw: string, title = '') => {
    const url = linkUrl(raw);
    if (url && !out.some((f) => f.url === url)) out.push({ url, title: words(title) });
  };
  // Firefox: address and title on alternate lines
  const moz = read('text/x-moz-url').split(/\r?\n/);
  for (let i = 0; i < moz.length; i += 2) if (moz[i]) put(moz[i] as string, moz[i + 1]);
  for (const line of read('text/uri-list').split(/\r?\n/)) if (line.trim() && !line.startsWith('#')) put(line);
  if (!out.length) {
    for (const line of read('text/plain').split(/\r?\n/))
      if (/^\s*https?:\/\/\S+\s*$/i.test(line) || /^\s*[^\s/]+\.[a-z]{2,}(?:\/\S*)?\s*$/i.test(line)) put(line);
  }
  // Chrome gives the words of the link as HTML. (Parsed as a document of its own: nothing in it loads or runs.)
  const html = out.length ? read('text/html') : '';
  if (html) {
    for (const a of new DOMParser().parseFromString(html, 'text/html').querySelectorAll('a[href]')) {
      const url = linkUrl(a.getAttribute('href') ?? '');
      const hit = out.find((f) => f.url === url);
      if (hit && !hit.title) hit.title = words(a.textContent ?? '');
    }
  }
  return out;
}

export const ASK_ABOVE = 5;

export type Tiles = { size: number; columns: number; label: boolean };
/** Icon tiles: as large as they can be with all of them (and the one that adds) in view, never so small that they are hard to hit. */
export function tilesFor(w: number, h: number, count: number): Tiles {
  const label = h >= 70 && w >= 120;
  const n = count + 1;
  const tile = (size: number) => ({ w: label ? Math.max(size + 20, 68) : size + 8, h: label ? size + 30 : size + 8 });
  for (let size = 56; size > 36; size -= 4) {
    const columns = Math.max(1, Math.floor(w / tile(size).w));
    if (Math.ceil(n / columns) * tile(size).h <= h) return { size, columns: Math.min(columns, Math.max(n, 3)), label };
  }
  return { size: 36, columns: Math.max(1, Math.floor(w / tile(36).w)), label };
}
/** Rows stay in one column, the easiest to read, until they no longer fit. */
export function listColumns(w: number, h: number, count: number): number {
  const most = Math.max(1, Math.min(4, Math.floor(w / 200)));
  for (let n = 1; n < most; n++) if (Math.ceil((count + 1) / n) * 32 <= h) return n;
  return most;
}
/** Too small for even a few rows: icons, whatever was chosen. */
export const mustBeIcons = (w: number, h: number): boolean => h < 64 || w < 110;
