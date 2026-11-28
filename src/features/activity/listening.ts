import { useEffect, useMemo } from 'react';
import { useNowPlayingStore } from '@/features/nowplaying/hooks';
import { TTL_MS } from '@/features/nowplaying/store';
import type { ListeningEntry } from './entries';
import { useActivityStore } from './hooks';

/** How many of the people in my communities are followed for "listening now" at a time (the Now playing store allows 100 in all). */
const LISTENING_WATCH = 50;
export const LISTENING_SHOWN = 20;

/**
 * Who is listening to something right now, among the people in my communities. The Now playing store does the work (it fetches and follows
 * only the people somebody is looking at); this registers interest in the first fifty, so Home's handle and the sheet, which both ask,
 * cost one set of watches between them.
 */
export function useListeningEntries(): ListeningEntry[] {
  const peers = useActivityStore((s) => s.peers);
  const rows = useNowPlayingStore((s) => s.rows);
  useEffect(() => {
    const stops = peers.slice(0, LISTENING_WATCH).map((id) => useNowPlayingStore.getState().watch(id));
    return () => {
      for (const stop of stops) stop();
    };
  }, [peers]);
  return useMemo(() => {
    const t = Date.now();
    const out: ListeningEntry[] = [];
    for (const id of peers) {
      const row = rows[id];
      if (!row || row.expiresAt <= t) continue;
      out.push({ kind: 'listening', key: `${id}|listening`, at: new Date(row.expiresAt - TTL_MS).toISOString(), ownerId: id, track: row.track });
    }
    // a stable order (by person), so the list doesn't shuffle every time someone's player reports again
    return out.sort((a, b) => a.ownerId.localeCompare(b.ownerId)).slice(0, LISTENING_SHOWN);
  }, [peers, rows]);
}
