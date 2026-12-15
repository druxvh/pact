import { useCallback, useMemo, useRef } from 'react';
import { refOfNote } from './describe';
import { buildEntries, type ListeningEntry, markSeen as markSeenIn, type NoteEntry, newTotal } from './entries';
import { useActivityStore, useMyId } from './hooks';
import { useListeningEntries } from './listening';
import { canonicalId, useResolvedOwners } from './people';
import { useActivitySeen } from './seen';
import { refKey } from './types';

/**
 * What the feed has to show, for the sheet and for Home's handle: the notes of other people and the people listening right now, with
 * everyone nobody can name left out (a stranger's profile isn't readable; no "Unknown" cards). Your own note is not in `notes`: it has a
 * place of its own at the top. `resolving` is true while the only thing standing between "nothing" and "something" is name lookups.
 */
export function useActivityEntries(): { notes: NoteEntry[]; listening: ListeningEntry[]; resolving: boolean } {
  const feed = useActivityStore((s) => s.feed);
  const live = useListeningEntries();
  const me = useMyId();
  const everyone = useMemo(() => buildEntries(feed, live), [feed, live]);
  const { known, pending } = useResolvedOwners(everyone.map((e) => e.ownerId));
  return useMemo(() => {
    const entries = everyone.filter((e) => known.has(e.ownerId));
    return {
      notes: entries.filter((e): e is NoteEntry => e.kind === 'note' && !(me !== null && canonicalId(e.ownerId) === me)),
      listening: entries.filter((e): e is ListeningEntry => e.kind === 'listening'),
      resolving: entries.length === 0 && everyone.length > 0 && pending,
    };
  }, [everyone, known, pending, me]);
}

/**
 * Home's handle: how much is new since the sheet was last open (notes of other people, and hearts and comments on your own note), who is
 * listening right now, and `markSeen` — called when the sheet opens and closes — which says everything shown so far has been seen.
 */
export function useActivityDigest(): { fresh: number; listening: ListeningEntry[]; markSeen: () => void } {
  const { notes, listening } = useActivityEntries();
  const mine = useActivityStore((s) => s.mine.note);
  const mineKey = mine ? refKey(refOfNote(mine)) : '';
  const engagement = useActivityStore((s) => (mineKey ? s.engagement[mineKey] : undefined));
  const seen = useActivitySeen((s) => s.seen);
  const fresh = useMemo(() => newTotal(notes, mine, engagement, seen), [notes, mine, engagement, seen]);
  // the latest of these for `markSeen`, which runs from event handlers and must not change identity with every heart
  const latest = useRef({ notes, mine, engagement });
  latest.current = { notes, mine, engagement };
  const markSeen = useCallback(() => {
    const { notes: n, mine: m, engagement: e } = latest.current;
    const store = useActivitySeen.getState();
    store.mark(markSeenIn(store.seen, n, m, e));
  }, []);
  return { fresh, listening, markSeen };
}
