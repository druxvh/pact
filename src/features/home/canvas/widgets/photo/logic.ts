import { WIDGET_ASSETS } from '@/lib/assets';

export type Every = 'tab' | '60' | 'day';
/** The pictures (ids in IndexedDB) in order, the one shown last, and the day it was shown. */
export type Album = { assets: string[]; last: string; day: string };

export const MAX_PICTURES = 30;

export function cleanAlbum(raw: unknown): Album {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const list = Array.isArray(r.assets) ? r.assets : [];
  const assets = [...new Set(list.filter((a): a is string => typeof a === 'string' && a.startsWith(WIDGET_ASSETS) && a.length <= 60))].slice(0, MAX_PICTURES);
  return {
    assets,
    last: typeof r.last === 'string' && assets.includes(r.last) ? r.last : '',
    day: typeof r.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.day) ? r.day : '',
  };
}

/** The picture `by` places on from `from`, round the end; '' only for an empty album. */
export function step(assets: readonly string[], from: string, by: number): string {
  const n = assets.length;
  if (!n) return '';
  const at = assets.indexOf(from);
  if (at < 0) return assets[by < 0 ? n - 1 : 0] as string;
  return assets[(((at + by) % n) + n) % n] as string;
}

/** Every minute: the clock decides, so that all tabs agree and a tab that slept is right again at once. */
export const minuteOf = (now: number): number => Math.floor(now / 60_000);

/** What a newly opened tab shows. */
export function firstOf({ assets, last, day }: Album, every: Every, today: string, now: number): string {
  if (every === '60') return assets.length ? (assets[minuteOf(now) % assets.length] as string) : '';
  if (every === 'day' && day === today && last) return last;
  return step(assets, last, 1);
}

/** Taken out of the album; what was on show moves to its neighbour. */
export function without(album: Album, id: string): Album {
  const next = step(album.assets, id, 1);
  return { ...album, assets: album.assets.filter((a) => a !== id), last: album.last === id && next !== id ? next : album.last === id ? '' : album.last };
}
export function backIn(album: Album, id: string, at: number): Album {
  if (album.assets.includes(id) || album.assets.length >= MAX_PICTURES) return album;
  const assets = [...album.assets];
  assets.splice(Math.min(at, assets.length), 0, id);
  return { ...album, assets, last: id };
}

export type FileLike = { type: string; name: string };
/** The pictures among what was picked, dropped or pasted. */
export const picturesIn = <T extends FileLike>(files: readonly T[]): T[] => files.filter((f) => f.type.startsWith('image/'));
