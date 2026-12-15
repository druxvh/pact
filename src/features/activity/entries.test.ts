import { describe, expect, it } from 'vitest';
import type { Track } from '@/features/nowplaying/track';
import {
  badgeText,
  buildEntries,
  filterEarnsItsPlace,
  type ListeningEntry,
  markSeen,
  NOTHING_SEEN,
  type NoteEntry,
  newNoteCount,
  newOnMine,
  newTotal,
  noteEntries,
  resolveFilter,
  type Seen,
  sectionsFor,
  withoutRepeatedSongs,
} from './entries';
import { sanitizeSeen } from './seen';
import { type FeedItem, NO_ENGAGEMENT, type Note, refKey } from './types';

const song = (title: string, artist = 'Artist'): Track => ({ title, artist, album: '', artworkUrl: null, trackUrl: null, source: 'spotify' });
const note = (id: string, owner: string, at: string, text = 'hi', track: Track | null = null): Note => ({
  id,
  ownerId: owner,
  text,
  track,
  createdAt: at,
  expiresAt: '2026-11-21T22:00:00.000Z',
});
const noteItem = (n: Note): FeedItem => ({
  kind: 'note',
  ref: { ownerId: n.ownerId, kind: 'note', key: n.id },
  at: n.createdAt,
  note: n,
  engagement: NO_ENGAGEMENT,
});
const listening = (owner: string, track: Track): ListeningEntry => ({
  kind: 'listening',
  key: `${owner}|listening`,
  at: '2026-11-20T10:00:00.000Z',
  ownerId: owner,
  track,
});

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const at = (h: number, m = 0) => `2026-11-20T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00.000Z`;

describe('what the feed lists', () => {
  it('keeps the notes of the feed (listening items come from the live store instead)', () => {
    const n = note('1', A, at(10));
    const items: FeedItem[] = [
      noteItem(n),
      { kind: 'listening', ref: { ownerId: B, kind: 'listening', key: 'k' }, at: at(11), track: song('X'), engagement: NO_ENGAGEMENT },
    ];
    expect(noteEntries(items)).toEqual([{ kind: 'note', key: `${A}|1`, at: at(10), ownerId: A, note: n }]);
  });

  it('someone whose note already shows the song they are playing does not also get a "listening now" entry for it', () => {
    const notes = noteEntries([noteItem(note('1', A, at(10), 'hi', song('Same')))]);
    const live = [listening(A, song('Same')), listening(A, song('Different')), listening(B, song('Same'))];
    expect(withoutRepeatedSongs(live.slice(0, 1), notes)).toEqual([]);
    expect(withoutRepeatedSongs(live.slice(1), notes).map((l) => l.ownerId)).toEqual([A, B]); // another song of theirs, and someone else's song
  });

  it('puts who is listening first, then the notes', () => {
    const all = buildEntries([noteItem(note('1', A, at(10)))], [listening(B, song('X'))]);
    expect(all.map((e) => e.kind)).toEqual(['listening', 'note']);
  });
});

describe('the filter', () => {
  it('earns its place only when there are notes AND people listening to choose between', () => {
    expect(filterEarnsItsPlace({ notes: 3, listening: 2 })).toBe(true);
    expect(filterEarnsItsPlace({ notes: 3, listening: 0 })).toBe(false);
    expect(filterEarnsItsPlace({ notes: 0, listening: 2 })).toBe(false);
    expect(filterEarnsItsPlace({ notes: 0, listening: 0 })).toBe(false);
  });

  it('what is chosen holds while it has something to show', () => {
    expect(resolveFilter('notes', { notes: 3, listening: 2 })).toBe('notes');
    expect(resolveFilter('listening', { notes: 3, listening: 2 })).toBe('listening');
    expect(resolveFilter('all', { notes: 3, listening: 2 })).toBe('all');
  });

  it('falls back to All when the chosen kind has gone (everyone stopped listening), or there is nothing to choose between', () => {
    expect(resolveFilter('listening', { notes: 3, listening: 0 })).toBe('all');
    expect(resolveFilter('notes', { notes: 0, listening: 2 })).toBe('all');
    expect(resolveFilter('notes', { notes: 3, listening: 0 })).toBe('all');
  });

  it('says which parts of the sheet show', () => {
    expect(sectionsFor('all')).toEqual({ listening: true, notes: true });
    expect(sectionsFor('notes')).toEqual({ listening: false, notes: true });
    expect(sectionsFor('listening')).toEqual({ listening: true, notes: false });
  });
});

describe('what is new since the sheet was last open', () => {
  const entries = (...times: string[]): NoteEntry[] => noteEntries(times.map((t, i) => noteItem(note(String(i), A, t))));
  const seenAt = (iso: string, mine: Seen['mine'] = null): Seen => ({ notesAt: Date.parse(iso), mine });

  it('counts the notes of other people newer than the newest one seen — and with nothing seen, all of them', () => {
    expect(newNoteCount(entries(at(9), at(10), at(11)), seenAt(at(10)))).toBe(1);
    expect(newNoteCount(entries(at(9), at(10), at(11)), seenAt(at(8)))).toBe(3);
    expect(newNoteCount(entries(at(9)), NOTHING_SEEN)).toBe(1);
    expect(newNoteCount(entries(at(9)), seenAt(at(9)))).toBe(0);
    expect(newNoteCount([], NOTHING_SEEN)).toBe(0);
  });

  it('counts the hearts and comments that came on my note since — and all of them on a note that is new', () => {
    const mine = { id: 'n1' };
    const seen = seenAt(at(9), { id: 'n1', likes: 2, comments: 1 });
    expect(newOnMine(mine, { likes: 5, comments: 1, likedByMe: false }, seen)).toEqual({ likes: 3, comments: 0 });
    expect(newOnMine(mine, { likes: 2, comments: 4, likedByMe: false }, seen)).toEqual({ likes: 0, comments: 3 });
    expect(newOnMine({ id: 'n2' }, { likes: 1, comments: 1, likedByMe: false }, seen)).toEqual({ likes: 1, comments: 1 });
    expect(newOnMine(mine, { likes: 0, comments: 0, likedByMe: false }, seen)).toEqual({ likes: 0, comments: 0 }); // a heart taken back is not "new"
    expect(newOnMine(null, { likes: 9, comments: 9, likedByMe: false }, seen)).toEqual({ likes: 0, comments: 0 });
    expect(newOnMine(mine, undefined, seen)).toEqual({ likes: 0, comments: 0 });
  });

  it('adds them up for the badge', () => {
    const seen = seenAt(at(9), { id: 'n1', likes: 0, comments: 0 });
    expect(newTotal(entries(at(10), at(11)), { id: 'n1' }, { likes: 1, comments: 2, likedByMe: false }, seen)).toBe(5);
    expect(newTotal([], null, undefined, NOTHING_SEEN)).toBe(0);
  });

  it('looking marks everything shown as seen, and the newest note seen only ever moves forward', () => {
    const first = markSeen(NOTHING_SEEN, entries(at(9), at(11)), { id: 'n1' }, { likes: 3, comments: 1, likedByMe: false });
    expect(first).toEqual({ notesAt: Date.parse(at(11)), mine: { id: 'n1', likes: 3, comments: 1 } });
    expect(newTotal(entries(at(9), at(11)), { id: 'n1' }, { likes: 3, comments: 1, likedByMe: false }, first)).toBe(0);
    // a later look with fewer notes (some expired) does not go back in time
    expect(markSeen(first, entries(at(9)), { id: 'n1' }, { likes: 3, comments: 1, likedByMe: false }).notesAt).toBe(Date.parse(at(11)));
    // a note I don't have any more clears the snapshot; counts not loaded yet keep the old one
    expect(markSeen(first, [], null, undefined).mine).toBeNull();
    expect(markSeen(first, [], { id: 'n1' }, undefined).mine).toEqual(first.mine);
  });

  it('is skew-proof: it compares the server’s times with the server’s times', () => {
    const e = entries('2026-11-20T10:00:00+00:00', '2026-11-20T11:30:00Z');
    expect(newNoteCount(e, { notesAt: Date.parse('2026-11-20T11:00:00Z'), mine: null })).toBe(1);
  });
});

describe('a badge', () => {
  it('shows the number up to nine, then 9+', () => {
    expect([1, 9, 10, 250].map(badgeText)).toEqual(['1', '9', '9+', '9+']);
  });
});

describe('what is remembered between visits', () => {
  it('a damaged or hand-edited value is nothing seen, never an error', () => {
    for (const bad of [null, undefined, 'x', 7, [], { notesAt: 'soon' }, { notesAt: -5 }, { notesAt: Number.NaN }]) {
      expect(sanitizeSeen(bad)).toEqual(NOTHING_SEEN);
    }
  });
  it('keeps what is sound and clamps what is not', () => {
    expect(sanitizeSeen({ notesAt: 123, mine: { id: 'n', likes: 2.9, comments: -1 } })).toEqual({ notesAt: 123, mine: { id: 'n', likes: 2, comments: 0 } });
    expect(sanitizeSeen({ notesAt: 5, mine: { id: '', likes: 1, comments: 1 } }).mine).toBeNull();
    expect(sanitizeSeen({ notesAt: 5, mine: { id: 'x'.repeat(500), likes: 1, comments: 1 } }).mine?.id).toHaveLength(100);
    expect(refKey({ ownerId: A, kind: 'note', key: 'k' })).toContain('|'); // (the shape the feed's keys take)
  });
});
