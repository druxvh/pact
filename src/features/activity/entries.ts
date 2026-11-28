/**
 * What the Activity sheet lists, as pure functions over what the store holds: the notes of other people, who is listening right now,
 * the filter between them, and what is new since the sheet was last looked at. No React, no stores — so every rule is tested on plain data.
 */
import type { Track } from '@/features/nowplaying/track';
import { type Engagement, type FeedItem, type Note, trackKey } from './types';

export type NoteEntry = { kind: 'note'; key: string; at: string; ownerId: string; note: Note };
export type ListeningEntry = { kind: 'listening'; key: string; at: string; ownerId: string; track: Track };
export type Entry = NoteEntry | ListeningEntry;

/** The notes in the feed (the feed also carries listening items; the live ones come from the Now playing store instead). */
export function noteEntries(feed: readonly FeedItem[]): NoteEntry[] {
  return feed.flatMap((i): NoteEntry[] =>
    i.kind === 'note' ? [{ kind: 'note', key: `${i.ref.ownerId}|${i.ref.key}`, at: i.at, ownerId: i.ref.ownerId, note: i.note }] : [],
  );
}

/** Someone whose note already shows the song they are playing doesn't also get a "listening now" entry for it. */
export function withoutRepeatedSongs(live: readonly ListeningEntry[], notes: readonly NoteEntry[]): ListeningEntry[] {
  const noteSong = new Map(notes.flatMap((n) => (n.note.track ? [[n.ownerId, trackKey(n.note.track)] as const] : [])));
  return live.filter((l) => noteSong.get(l.ownerId) !== trackKey(l.track));
}

/** Everything the feed has to show, before the people nobody can name are left out. */
export function buildEntries(feed: readonly FeedItem[], live: readonly ListeningEntry[]): Entry[] {
  const notes = noteEntries(feed);
  return [...withoutRepeatedSongs(live, notes), ...notes];
}

// ── the filter ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

export type ActivityFilter = 'all' | 'notes' | 'listening';
export type KindCounts = { notes: number; listening: number };

export const FILTER_OPTIONS: ReadonlyArray<{ value: ActivityFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'notes', label: 'Notes' },
  { value: 'listening', label: 'Listening' },
];

/** The filter earns its place only when there is something to choose between: notes AND people listening. With one kind it would do nothing. */
export const filterEarnsItsPlace = (c: KindCounts): boolean => c.notes > 0 && c.listening > 0;

/** The filter in force: what was chosen, unless it has nothing left to show (everyone stopped listening) or there is nothing to choose between. */
export function resolveFilter(chosen: ActivityFilter, c: KindCounts): ActivityFilter {
  if (!filterEarnsItsPlace(c)) return 'all';
  if (chosen === 'notes' && c.notes === 0) return 'all';
  if (chosen === 'listening' && c.listening === 0) return 'all';
  return chosen;
}

/** Which parts of the sheet's body show under a filter. */
export function sectionsFor(filter: ActivityFilter): { listening: boolean; notes: boolean } {
  return { listening: filter !== 'notes', notes: filter !== 'listening' };
}

// ── what is new ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** What had been looked at the last time the sheet was open: the newest note shown (ms), and the hearts and comments on my note then. */
export type Seen = { notesAt: number; mine: { id: string; likes: number; comments: number } | null };
export const NOTHING_SEEN: Seen = { notesAt: 0, mine: null };

const time = (iso: string): number => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : t;
};

/** Notes of other people posted after the newest one seen. */
export const newNoteCount = (notes: readonly NoteEntry[], seen: Seen): number => notes.reduce((n, e) => (time(e.at) > seen.notesAt ? n + 1 : n), 0);

/** Hearts and comments my note has got since it was last looked at (all of them, when it is a different note — a new one starts from nothing). */
export function newOnMine(note: Pick<Note, 'id'> | null, e: Engagement | undefined, seen: Seen): { likes: number; comments: number } {
  if (!note || !e) return { likes: 0, comments: 0 };
  const before = seen.mine?.id === note.id ? seen.mine : null;
  return { likes: Math.max(0, e.likes - (before?.likes ?? 0)), comments: Math.max(0, e.comments - (before?.comments ?? 0)) };
}

export const newTotal = (notes: readonly NoteEntry[], mine: Pick<Note, 'id'> | null, e: Engagement | undefined, seen: Seen): number => {
  const m = newOnMine(mine, e, seen);
  return newNoteCount(notes, seen) + m.likes + m.comments;
};

/** Everything shown right now counts as seen. (Never goes backwards: the newest note seen only grows.) */
export function markSeen(prev: Seen, notes: readonly NoteEntry[], mine: Pick<Note, 'id'> | null, e: Engagement | undefined): Seen {
  const newest = notes.reduce((m, n) => Math.max(m, time(n.at)), prev.notesAt);
  const keepMine = mine && e ? { id: mine.id, likes: e.likes, comments: e.comments } : mine ? prev.mine : null;
  return { notesAt: newest, mine: keepMine };
}

/** A count for a badge: "9+" past nine. */
export const badgeText = (n: number): string => (n > 9 ? '9+' : String(n));
