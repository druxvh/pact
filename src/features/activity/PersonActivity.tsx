import { Pencil, Plus } from 'lucide-react';
import { Button } from '@/components/ui';
import { ListeningRow } from '@/features/nowplaying/ListeningRow';
import { parseTrack, type Track } from '@/features/nowplaying/track';
import { useFlag } from '@/lib/flags';
import { ActivityCard } from './ActivityCard';
import { useCardMore } from './cardMore';
import { contextOfNote, contextOfSong, refOfListening, refOfNote } from './describe';
import { useMyId, useNote } from './hooks';
import { NoteContent, noteText, noteWhen } from './NoteView';
import { canonicalId } from './people';
import { trackKey } from './types';
import { openNoteComposer, useNow } from './ui';

/**
 * The activity part of a profile card, kept small: their note — a soft tile with its words (held to two lines), its song as one row, and a
 * slim line with the heart, the comments and how old it is and how long it has left — and the song they are listening to right now, as a
 * single row of its own with the heart at its end. Both are cards with the small Reply / Comment pill (`ActivityCard`).
 * On YOUR card it is your note with a way to change it (a small Edit at its corner), or a button to add one. Both only exist when there is
 * something to show; with nothing, this renders nothing.
 */
export function PersonActivity({ userId, name, listening }: { userId: string; name: string; listening: Track | null | undefined }) {
  const note = useNote(userId);
  // Switched off by the owner (lib/flags): no notes (`useNote` is null), no way to add one, and a song is just a row — no heart, no comments
  const on = useFlag('activity');
  const me = useMyId();
  const now = useNow(30_000);
  const mine = me !== null && canonicalId(userId) === me;
  const owner = canonicalId(userId) ?? userId;
  const live = parseTrack(listening);
  // the same song in their note and in "listening now" is one row, not two: the note's own song row says it is playing
  const dup = !!live && !!note?.track && trackKey(note.track) === trackKey(live);
  const more = useCardMore(owner, name);
  // the note's own menu reports the note; the song's reports the person
  const noteMore = useCardMore(owner, name, note ? { kind: 'note', target: note.id, snippet: noteText(note) } : undefined);

  return (
    <>
      {note && (
        <ActivityCard
          as="section"
          label={mine ? 'Your note' : `${name}’s note`}
          testId="note-row"
          tail
          more={noteMore}
          className="mt-4"
          meta={noteWhen(note, now)}
          subject={refOfNote(note)}
          context={contextOfNote(note)}
          ownerName={name}
          what={mine ? 'your note' : `${name}’s note`}
        >
          {mine && (
            <Button variant="ghost" size="xs" className="absolute right-1.5 top-1.5 z-[1]" onClick={openNoteComposer}>
              <Pencil aria-hidden="true" /> Edit<span className="sr-only"> note</span>
            </Button>
          )}
          <NoteContent note={note} live={dup && !mine} textClassName={mine ? 'pr-[3.25rem]' : undefined} />
        </ActivityCard>
      )}
      {on && mine && !note && (
        <Button variant="soft" size="sm" className="mt-3 w-full" onClick={openNoteComposer}>
          <Plus aria-hidden="true" /> Add a note
        </Button>
      )}
      {live && !dup && !mine && !on && <ListeningRow track={live} className="mt-3" />}
      {live && !dup && !mine && on && (
        <ActivityCard
          as="section"
          label={`${name} is listening to ${live.title}`}
          more={more}
          inline
          className={note ? 'mt-2.5' : 'mt-3.5'}
          subject={refOfListening(owner, live)}
          context={contextOfSong(live)}
          ownerName={name}
          what={`${name}’s song`}
        >
          <ListeningRow track={live} bare />
        </ActivityCard>
      )}
    </>
  );
}
