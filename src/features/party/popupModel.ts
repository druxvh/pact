/**
 * What the toolbar popup needs to know about the tab it is open over. Pure, so every case is testable.
 *
 * The popup reads the active tab's address and title through the extension's existing `www.youtube.com` host permission (without
 * it a tab's address isn't readable at all), so it can tell "this is a YouTube video" without a new permission — and learns nothing
 * about any other tab: for those `url` is simply missing.
 */
import { cleanVideoId } from './vibeparty/sanitize';

export type ActiveTab = { kind: 'watch'; videoId: string } | { kind: 'other' };

/** A video's own page on www.youtube.com — the only place VibeParty's panel and sync run. (Shorts, embeds and YouTube Music aren't targeted.) */
export function parseActiveTab(url: string | undefined): ActiveTab {
  try {
    const u = new URL(url ?? '');
    if (u.protocol !== 'https:' || u.hostname !== 'www.youtube.com' || u.pathname !== '/watch') return { kind: 'other' };
    const videoId = cleanVideoId(u.searchParams.get('v'));
    return videoId ? { kind: 'watch', videoId } : { kind: 'other' };
  } catch {
    return { kind: 'other' };
  }
}

const TITLE_SUFFIX = /\s*-\s*YouTube\s*$/i;
const NOTIFICATION_PREFIX = /^\(\d+\)\s*/; // "(3) " — YouTube's unseen-notifications count

/** `(3) Big Buck Bunny - YouTube` → `Big Buck Bunny`; `YouTube` (or nothing) → ''. */
export function cleanTabTitle(title: string | undefined): string {
  const t = (title ?? '').replace(NOTIFICATION_PREFIX, '').replace(TITLE_SUFFIX, '').trim();
  return t.toLowerCase() === 'youtube' ? '' : t;
}

/** Wait for `promise` for at most `ms`; after that, `fallback`. (The popup shouldn't hold up its first paint on a slow answer.) */
export function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      },
    );
  });
}
