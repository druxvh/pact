import { Pin } from 'lucide-react';
import type { CSSProperties } from 'react';
import { Button } from '@/components/ui';
import { useWidgetPlace } from '@/features/home/canvas/frame';
import { excerpt, preview as firstLine } from '@/features/home/widgets/noteText';
import { openNote } from '@/features/home/widgets/openNote';
import { useRoom } from '@/features/home/widgets/useRoom';
import { OpenLink, WidgetCard } from '@/features/home/widgets/WidgetCard';
import { useNotesStore } from '@/features/notes/store';
import { cn } from '@/lib/cn';
import { relativeTime } from '@/lib/format';
import { useNavStore } from '@/store/useNavStore';

type Card = { id: string; notebookId: string; title: string; body: string; when: string };
const note = (title: string, when: string, body: string): Card => ({ id: title, notebookId: '', title, body, when });
const DEMO: readonly Card[] = [
  note('Lisbon trip', '2 hr. ago', 'Flight at 9:40, gate opens at 9\nBook a table for Saturday\nTram 28 early, before the crowds\nAsk Ana about the coast'),
  note('Talk outline', 'yesterday', 'Open with the story about the lift\nThree ideas, one slide each\nLeave ten minutes for questions'),
  note('Books to read', '3 days ago', 'The Left Hand of Darkness\nPiranesi\nThe Summer Book'),
  note('Flat', '5 days ago', 'Meter readings on the 1st\nPaint for the hall: warm white\nCall about the boiler'),
];

const ROW = 40;
const GAP = 8;

/** Pinned notes on the custom Home: one line each in a small box, cards with their first lines in a larger one. */
export function PinnedNotesCanvas() {
  const { preview, title: titled } = useWidgetPlace();
  const { w, h } = useRoom();
  const notes = useNotesStore((s) => s.notes);
  const go = useNavStore((s) => s.go);
  const all: readonly Card[] = preview
    ? DEMO
    : notes
        .filter((n) => n.pinned)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map((n) => ({ id: n.id, notebookId: n.notebookId, title: n.title.trim() || 'Untitled', body: n.body, when: relativeTime(n.updatedAt) }));

  if (all.length === 0) {
    const roomy = h >= 76;
    return (
      <WidgetCard icon={Pin} title="Pinned notes">
        <div className={cn('flex flex-1 items-center justify-center gap-2.5', roomy ? 'flex-col text-center' : 'justify-between')}>
          <p className="min-w-0 text-balance text-[13px] leading-snug text-muted-foreground">
            {roomy ? 'Pin a note and it will wait for you here.' : w < 220 ? 'Nothing pinned' : 'Pin a note to keep it here.'}
          </p>
          <Button variant="soft" size={roomy ? 'sm' : 'xs'} onClick={() => go('notes')}>
            {roomy && w >= 124 ? 'Open notes' : 'Notes'}
          </Button>
        </div>
      </WidgetCard>
    );
  }

  const count = all.length;
  const widest = Math.max(1, Math.min(count, Math.floor((w + GAP) / (w >= 700 ? 230 : 190))));
  const columns = h >= 230 ? Math.min(widest, Math.ceil(Math.sqrt(count))) : widest; // (four notes in a high box are two rows of two, not three and one)
  // cards need width for a line and height for two; otherwise rows
  const cards = h >= 66 && (w >= 360 || h >= 230);
  const cardRows = Math.max(1, Math.min(Math.ceil(count / columns), Math.floor((h + GAP) / (columns === 1 ? 92 : 110))));
  const rows = Math.max(1, Math.min(Math.ceil(count / columns), Math.floor(h / ROW)));
  const rowH = Math.min(46, Math.floor(h / rows));
  const shown = all.slice(0, (cards ? cardRows : rows) * columns);
  const cardH = Math.min(300, Math.floor((h - GAP * (cardRows - 1)) / cardRows));
  const lines = Math.floor((cardH - (cardH < 84 ? 16 : 24) - 20) / 17); // what is left under the title
  const alone = h < ROW && !cards;

  return (
    <WidgetCard icon={Pin} title="Pinned notes" action={titled && w >= 190 ? <OpenLink to="notes" label="Notes" /> : undefined}>
      {cards ? (
        <ul className="grid flex-1 content-start" style={{ gap: GAP, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
          {shown.map((n) => (
            <li key={n.id} className="min-w-0">
              <button
                type="button"
                onClick={() => openNote(n)}
                className={cn(
                  'flex w-full flex-col overflow-clip rounded-md border bg-muted/50 px-3 text-left transition-colors hover:border-brand/50 hover:bg-brand-soft',
                  cardH < 84 ? 'py-1.5' : 'py-2.5',
                )}
                style={{ height: cardH }}
              >
                <span className="flex h-5 w-full shrink-0 items-center justify-between gap-2">
                  <span dir="auto" className="truncate text-[13px] font-semibold">
                    {n.title}
                  </span>
                  <span className="shrink-0 text-[11px] text-subtle-foreground">{n.when}</span>
                </span>
                {lines > 0 && (
                  <span
                    dir="auto"
                    className="line-clamp-(--lines) w-full whitespace-pre-line break-words text-xs leading-[17px] text-muted-foreground"
                    style={{ '--lines': lines } as CSSProperties}
                  >
                    {excerpt(n.body)}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="-ml-1.5 grid flex-1 content-center gap-x-3" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
          {shown.map((n) => (
            <li key={n.id} className="min-w-0">
              <button
                type="button"
                onClick={() => openNote(n)}
                className="flex w-full flex-col justify-center rounded-md px-1.5 text-left transition-colors hover:bg-accent/60"
                style={{ height: rowH }}
              >
                <span className="flex w-full items-baseline justify-between gap-2">
                  <span dir="auto" className="truncate text-[13px] font-medium leading-5">
                    {n.title}
                  </span>
                  {w >= 220 && <span className="shrink-0 text-[11px] text-subtle-foreground">{n.when}</span>}
                </span>
                {firstLine(n.body) && (
                  <span dir="auto" className={cn('w-full truncate text-muted-foreground', alone ? 'text-[11px] leading-4' : 'text-xs leading-4')}>
                    {firstLine(n.body)}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </WidgetCard>
  );
}
