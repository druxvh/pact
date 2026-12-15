import { ChevronLeft, ChevronRight, Clock, Pencil, WifiOff } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Avatar, Button, Skeleton } from '@/components/ui';
import { useMotionOff } from '@/features/camera/useMotionOff';
import { ListeningRow } from '@/features/nowplaying/ListeningRow';
import { cn } from '@/lib/cn';
import { relativeTime } from '@/lib/format';
import { useOffline } from '@/lib/offlineHooks';
import { notify } from '@/lib/toast';
import { ActivityCard } from './ActivityCard';
import { ActivityHeader } from './ActivityHeader';
import { useCardMore } from './cardMore';
import { contextOfNote, contextOfSong, explainError, refOfListening, refOfNote } from './describe';
import { useActivityEntries } from './digest';
import { type ActivityFilter, type ListeningEntry, type NoteEntry, resolveFilter, sectionsFor } from './entries';
import { useActivityStore, useMyId } from './hooks';
import { NoteContent, noteText, noteWhen } from './NoteView';
import { canonicalId, usePerson } from './people';
import { openNoteComposer, useNow } from './ui';
import './activitySheet.css';

type Entries = ReturnType<typeof useActivityEntries>;

/** One note: who and when at its head (on yours, how long it has left, and Edit), what it says, its song — and at its foot the heart and the comments. */
function NoteCard({ entry, now, mine = false }: { entry: NoteEntry; now: number; mine?: boolean }) {
  const person = usePerson(entry.ownerId);
  const more = useCardMore(entry.ownerId, person.name, { kind: 'note', target: entry.note.id, snippet: noteText(entry.note) });
  return (
    <ActivityCard
      as="article"
      label={`${mine ? 'Your' : `${person.name}’s`} note`}
      more={more}
      subject={refOfNote(entry.note)}
      context={contextOfNote(entry.note)}
      ownerName={person.name}
      what={mine ? 'your note' : `${person.name}’s note`}
    >
      <ActivityHeader
        ownerId={entry.ownerId}
        line={mine ? noteWhen(entry.note, now) : relativeTime(entry.at, now)}
        trailing={
          mine ? (
            <Button variant="ghost" size="xs" className="-mr-1.5" onClick={openNoteComposer}>
              <Pencil aria-hidden="true" /> Edit
            </Button>
          ) : null
        }
      />
      <NoteContent note={entry.note} className="mt-1.5" />
    </ActivityCard>
  );
}

/** Someone's song right now, as a chip: who, then the song as one compact row with the heart at its end. */
function SongChip({ entry }: { entry: ListeningEntry }) {
  const person = usePerson(entry.ownerId);
  const more = useCardMore(entry.ownerId, person.name);
  return (
    <ActivityCard
      as="article"
      inline
      label={`${person.name} is listening to ${entry.track.title}`}
      more={more}
      subject={refOfListening(entry.ownerId, entry.track)}
      context={contextOfSong(entry.track)}
      ownerName={person.name}
      what={`${person.name}’s song`}
    >
      <ActivityHeader ownerId={entry.ownerId} />
      <ListeningRow track={entry.track} status={false} bare className="mt-1.5" />
    </ActivityCard>
  );
}

function Skeletons() {
  return (
    <div className="space-y-5" role="status" aria-label="Loading activity">
      <div>
        <Skeleton className="mb-2 h-3 w-24" />
        <div className="flex gap-2.5 overflow-hidden py-1">
          {[0, 1, 2].map((i) => (
            <div key={i === 0 ? 'a' : i === 1 ? 'b' : 'c'} className="soft-surface w-[17rem] shrink-0 px-3 py-2.5">
              <div className="flex items-center gap-2">
                <Skeleton className="size-7" />
                <Skeleton className="h-3 w-24" />
              </div>
              <div className="mt-1.5 flex items-center gap-2.5">
                <Skeleton className="size-9" />
                <div className="flex-1 space-y-1.5">
                  <Skeleton className="h-3 w-28" />
                  <Skeleton className="h-2.5 w-16" />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="space-y-2">
        {[0, 1, 2].map((i) => (
          <div key={i === 0 ? 'a' : i === 1 ? 'b' : 'c'} className="soft-surface px-3 py-2.5">
            <div className="flex items-center gap-2">
              <Skeleton className="size-7" />
              <Skeleton className="h-3 w-28" />
            </div>
            <Skeleton className="mt-2 h-3.5 w-2/3" />
            {i !== 1 && <Skeleton className="mt-2 h-9 w-56 max-w-full" />}
            <Skeleton className="mt-1.5 h-6 w-16" />
          </div>
        ))}
      </div>
    </div>
  );
}

// ── yours ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Your own note, first. With none: a quiet row that reads like the field it opens — "What’s on your mind?" and how long a note lasts.
 * With one: the note itself, as every other note is shown, with how long it has left, Edit, and the hearts and comments it has got.
 */
function MyNote({ now }: { now: number }) {
  const me = useMyId();
  const mine = useActivityStore((s) => s.mine);
  const person = usePerson(me);
  // The app reads it when it starts; if that hasn't happened (or didn't finish), read it now — once: `loaded` is set even by a failed read.
  useEffect(() => {
    if (!mine.loaded) void useActivityStore.getState().loadMine();
  }, [mine.loaded]);
  if (!mine.loaded) return <Skeleton className="h-11 w-full" />;
  if (mine.note && me) {
    const note = mine.note;
    return <NoteCard mine now={now} entry={{ kind: 'note', key: `${me}|${note.id}`, at: note.createdAt, ownerId: me, note }} />;
  }
  return (
    <button type="button" onClick={openNoteComposer} data-lift="" className="soft-surface flex h-11 w-full items-center gap-2 px-3 text-left outline-offset-2">
      <Avatar name={person.name} src={person.avatarUrl} size="md" className="size-7 text-[11px]" />
      <span className="min-w-0 flex-1 truncate text-[14px] text-muted-foreground">What’s on your mind?</span>
      <span className="inline-flex shrink-0 items-center gap-1 text-[11.5px] text-subtle-foreground">
        <Clock className="size-3" aria-hidden="true" />
        Lasts 24 hours
      </span>
    </button>
  );
}

// ── listening now ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The prev / next controls of a strip that scrolls sideways: only there when it overflows, and disabled at its ends. `count` is what is in it. */
function useStrip(count: number) {
  const ref = useRef<HTMLUListElement>(null);
  const motionOff = useMotionOff();
  const [edge, setEdge] = useState({ overflow: false, start: true, end: true });
  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const overflow = el.scrollWidth > el.clientWidth + 1;
    setEdge((cur) => {
      const next = { overflow, start: el.scrollLeft <= 1, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 1 };
      return cur.overflow === next.overflow && cur.start === next.start && cur.end === next.end ? cur : next;
    });
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `count` is the trigger — chips came or went, so what overflows is measured again
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    measure();
    el.addEventListener('scroll', measure, { passive: true });
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    ro?.observe(el);
    for (const child of Array.from(el.children)) ro?.observe(child);
    return () => {
      el.removeEventListener('scroll', measure);
      ro?.disconnect();
    };
  }, [count, measure]);
  const by = (dir: 1 | -1) =>
    ref.current?.scrollBy({ left: dir * Math.max(160, (ref.current?.clientWidth ?? 0) * 0.8), behavior: motionOff ? 'auto' : 'smooth' });
  return { ref, edge, by };
}

function SectionHeading({ id, title, count, children }: { id: string; title: string; count?: number; children?: ReactNode }) {
  return (
    <div className="mb-2 flex min-h-6 items-center gap-1.5 px-0.5">
      <h3 id={id} className="text-xs font-medium text-muted-foreground">
        {title}
      </h3>
      {count !== undefined && count > 0 && <span className="text-[11px] tabular-nums text-subtle-foreground">{count}</span>}
      <span className="ml-auto flex items-center gap-0.5">{children}</span>
    </div>
  );
}

/** "Listening now": a strip of chips that scrolls sideways, or — under the Listening filter — all of them as a grid. */
function Listening({ entries, grid }: { entries: ListeningEntry[]; grid: boolean }) {
  const strip = useStrip(entries.length);
  return (
    <section aria-labelledby="act-listening">
      <SectionHeading id="act-listening" title="Listening now" count={entries.length}>
        {!grid && strip.edge.overflow && (
          <>
            <Button variant="ghost" size="icon-xs" aria-label="Show earlier" disabled={strip.edge.start} onClick={() => strip.by(-1)}>
              <ChevronLeft />
            </Button>
            <Button variant="ghost" size="icon-xs" aria-label="Show more" disabled={strip.edge.end} onClick={() => strip.by(1)}>
              <ChevronRight />
            </Button>
          </>
        )}
      </SectionHeading>
      <ul
        ref={strip.ref}
        className={cn(grid ? 'grid gap-x-2.5 gap-y-5 pt-1 sm:grid-cols-2' : 'act-strip -mx-4 flex gap-2.5 overflow-x-auto px-4 py-1')}
        aria-label="People listening now"
      >
        {entries.map((e) => (
          <li key={e.key} className={cn(grid ? 'min-w-0' : 'w-[17rem] shrink-0')}>
            <SongChip entry={e} />
          </li>
        ))}
      </ul>
    </section>
  );
}

// ── the rest ────────────────────────────────────────────────────────────────────────────────────────────────────────────────

function Quiet({ children, className, title }: { children: ReactNode; className?: string; title?: string }) {
  return (
    <div role="status" data-empty="" className={cn('rounded-lg border border-dashed px-5 py-6 text-center', className)}>
      {title && <p className="text-sm font-medium">{title}</p>}
      <div className={cn('mx-auto max-w-sm text-[13px] text-muted-foreground', title && 'mt-1')}>{children}</div>
    </div>
  );
}

/**
 * The inside of the Activity sheet: your own note, who is listening right now, and the notes of the people in your communities — newest
 * first, forty at a time, live. It reads only what the database lets this person see, and says plainly when it can't load (no connection,
 * a server without the feature) instead of failing loudly. The sheet hands it what it has already worked out (`entries`) and the filter it
 * owns; `ActivityFeed` is this with everything shown, working that out itself.
 */
export function ActivityFeedBody({ entries, filter = 'all', className }: { entries: Entries; filter?: ActivityFilter; className?: string }) {
  const { notes, listening, resolving } = entries;
  const status = useActivityStore((s) => s.feedStatus);
  const hasMore = useActivityStore((s) => s.hasMore);
  const loadingMore = useActivityStore((s) => s.loadingMore);
  const mine = useActivityStore((s) => s.mine);
  const me = useMyId();
  const offline = useOffline();
  const now = useNow(60_000);

  // `status` is "idle" on arrival and again after an account change (the store forgets everything): either way, load.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `me` is the trigger, not a value the effect reads
  useEffect(() => {
    if (status === 'idle') void useActivityStore.getState().ensureFeed();
  }, [status, me]);

  const unavailable = status === 'unavailable' || mine.unavailable;
  const nothing = notes.length === 0 && listening.length === 0;
  const loading = ((status === 'idle' || status === 'loading') && nothing) || resolving;
  const show = sectionsFor(resolveFilter(filter, { notes: notes.length, listening: listening.length }));
  const onlyListening = show.listening && !show.notes;

  return (
    <div data-activity-feed="" className={cn('mx-auto w-full max-w-3xl px-4 pb-8 pt-3', className)}>
      {unavailable ? (
        <Quiet>Notes, hearts and comments aren’t available on this server yet.</Quiet>
      ) : (
        <div className="space-y-5">
          {offline && !nothing && (
            <p role="status" className="flex items-center gap-2 px-0.5 text-xs text-muted-foreground">
              <WifiOff className="size-3.5 shrink-0" aria-hidden="true" />
              You’re offline — this is what was loaded. New notes show up when you’re back.
            </p>
          )}
          <MyNote now={now} />
          {loading ? (
            <Skeletons />
          ) : nothing && offline ? (
            <Quiet title="You’re offline">Notes and music from your communities will be here when you’re back.</Quiet>
          ) : nothing && status === 'error' ? (
            <Quiet title="Couldn’t load activity">
              <p>Check your connection and try again.</p>
              <Button variant="outline" size="sm" className="mt-3" onClick={() => void useActivityStore.getState().refreshFeed()}>
                Try again
              </Button>
            </Quiet>
          ) : nothing ? (
            <Quiet title="Nothing here yet">When people in your communities share a note or play a song, it shows up here for 24 hours.</Quiet>
          ) : (
            <>
              {show.listening && listening.length > 0 && <Listening entries={listening} grid={onlyListening} />}
              {show.notes && notes.length > 0 && (
                <section aria-labelledby="act-notes">
                  {show.listening && listening.length > 0 ? (
                    <SectionHeading id="act-notes" title="Notes" count={notes.length} />
                  ) : (
                    <h3 id="act-notes" className="sr-only">
                      Notes
                    </h3>
                  )}
                  <div className="space-y-2">
                    {notes.map((e) => (
                      <NoteCard key={e.key} entry={e} now={now} mine={me !== null && canonicalId(e.ownerId) === me} />
                    ))}
                  </div>
                  {hasMore && (
                    <div className="flex justify-center pt-3">
                      <Button
                        variant="outline"
                        size="sm"
                        loading={loadingMore}
                        onClick={() =>
                          void useActivityStore
                            .getState()
                            .loadMoreFeed()
                            .catch((err) => notify.error('Couldn’t load more', explainError(err)))
                        }
                      >
                        Load more
                      </Button>
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** The feed on its own, with everything shown (the dev harness, the tests): it works out what there is to list itself. */
export function ActivityFeed({ filter, className }: { filter?: ActivityFilter; className?: string }) {
  const entries = useActivityEntries();
  return <ActivityFeedBody entries={entries} filter={filter} className={className} />;
}
