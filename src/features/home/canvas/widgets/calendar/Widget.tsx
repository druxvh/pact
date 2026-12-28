import { Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Button, IconButton, Input } from '@/components/ui';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { type Task, useKanbanStore } from '@/features/kanban/store';
import { cn } from '@/lib/cn';
import { isImeEvent } from '@/lib/hotkeys';
import { useDayKey } from '@/lib/useDayKey';
import { useBody, useWidgetPlace } from '../../frame';
import type { WidgetProps } from '../../types';
import { addDays, addMonths, distance, dueByDay, keyTo, monthGrid, monthOf, rowWeek, toUtc, upcoming, weekday, weekOf } from './logic';
import { meta } from './meta';

type Config = { start: string; weeks: boolean; tasks: boolean };

const formats = new Map<string, Intl.DateTimeFormat>();
const say = (key: string, opts: Intl.DateTimeFormatOptions): string => {
  const id = JSON.stringify(opts);
  let f = formats.get(id);
  if (!f) {
    f = new Intl.DateTimeFormat(undefined, { ...opts, timeZone: 'UTC' });
    formats.set(id, f);
  }
  return f.format(toUtc(key));
};
const LONG = { weekday: 'long', day: 'numeric', month: 'long' } as const;

const NO_TASKS: Task[] = [];
/** What the gallery shows: nobody's real tasks. */
const sample = (today: string): Task[] =>
  (
    [
      [0, 'Send the invoice', 'high'],
      [0, 'Call the dentist', 'none'],
      [2, 'Slides for Thursday', 'medium'],
      [6, 'Book the train', 'none'],
      [-5, 'Water the plants', 'none'],
    ] as const
  ).map(([days, title, priority], i) => ({
    id: `sample-${i}`,
    boardId: '',
    columnId: 'todo',
    number: i,
    title,
    description: '',
    assigneeId: null,
    priority,
    due: addDays(today, days),
    order: i,
    createdAt: '',
    updatedAt: '',
    completedAt: null,
  }));

function Dots({ tasks, late, onBrand }: { tasks: readonly Task[]; late: boolean; onBrand: boolean }) {
  if (!tasks.length) return null;
  return (
    <span aria-hidden="true" className="flex justify-center gap-0.5">
      {tasks.slice(0, 3).map((t) => (
        <span key={t.id} className={cn('size-1 rounded-full', onBrand ? 'bg-brand-foreground' : late ? 'bg-destructive' : 'bg-brand')} />
      ))}
    </span>
  );
}

function Agenda({ day, today, tasks, room, preview }: { day: string; today: string; tasks: readonly Task[]; room: number; preview: boolean }) {
  const updateTask = useKanbanStore((s) => s.updateTask);
  const addTask = useKanbanStore((s) => s.addTask);
  const [draft, setDraft] = useState('');
  const add = () => {
    const title = draft.trim();
    if (!title || preview) return;
    if (addTask(useKanbanStore.getState().activeBoardId, 'todo', title, { due: day })) setDraft('');
  };
  return (
    <section aria-label={`Due ${say(day, LONG)}`} className="flex min-h-0 flex-col" style={{ height: room }}>
      <p className="flex h-7 shrink-0 items-center gap-2 text-[13px]">
        <span className="truncate font-semibold">{say(day, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
        <span className={cn('truncate text-xs', day === today ? 'font-medium text-brand-text' : 'text-muted-foreground')}>{distance(today, day)}</span>
      </p>
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {tasks.map((t) => (
          <li key={t.id} className="flex min-h-7 items-center gap-2">
            <button
              type="button"
              aria-label={`Mark “${t.title}” as done`}
              onClick={() => !preview && updateTask(t.id, { columnId: 'done' })}
              className="group relative grid size-4 shrink-0 place-items-center rounded-sm border border-input transition-colors after:absolute after:-inset-1 after:content-[''] hover:border-brand hover:bg-brand-soft"
            >
              <Check className="size-3 text-brand-text opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />
            </button>
            <span dir="auto" className="min-w-0 flex-1 truncate text-[13px]" title={t.title}>
              {t.title}
            </span>
            {day < today && <span className="shrink-0 text-[11px] font-medium text-destructive-text">Overdue</span>}
          </li>
        ))}
        {tasks.length === 0 && <li className="flex h-7 items-center text-[13px] text-muted-foreground">Nothing due.</li>}
      </ul>
      {room >= 120 && (
        <Input
          dir="auto"
          aria-label={`Add a task due ${say(day, LONG)}`}
          placeholder="Add a task"
          value={draft}
          maxLength={120}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !isImeEvent(e.nativeEvent) && add()}
          className="mt-1.5 h-7 shrink-0 px-2 text-[13px]"
        />
      )}
    </section>
  );
}

const HEAD = 30;
const NAMES = 20;

export default function Widget({ config }: WidgetProps<Config>) {
  const { preview } = useWidgetPlace();
  const body = useBody();
  // (Grind's border is a pixel thicker on every side than the frame reckons with)
  const [w, h] = [body.w - 2, body.h - 2];
  const today = useDayKey();
  const start = Number(config.start);
  const stored = useKanbanStore((s) => (config.tasks && !preview ? s.tasks : NO_TASKS));
  const due = useMemo(() => dueByDay(preview && config.tasks ? sample(today) : stored), [stored, preview, config.tasks, today]);

  /** The chosen day (null = today, also after midnight) and the page being looked at (null = the chosen day's). */
  const [picked, setPicked] = useState<string | null>(null);
  const [page, setPage] = useState<string | null>(null);
  const day = picked ?? today;
  const at = page ?? day;
  const refocus = useRef(false);
  const grid = useRef<HTMLTableElement>(null);
  const focusDay = (key: string) => grid.current?.querySelector<HTMLElement>(`[data-day="${key}"]`)?.focus();
  // the focus follows the day an arrow key led to, once its page is drawn
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    focusDay(day);
  });

  const choose = (key: string) => {
    setPicked(key === today ? null : key);
    setPage(null);
  };
  const mode = w < 170 || h < 60 ? 'day' : h < HEAD + NAMES + 6 * 24 ? 'week' : 'month';

  if (mode === 'day') {
    const n = due.get(today)?.length ?? 0;
    const side = h < 96 && w >= 96;
    const tiny = !side && h < 66; // a small box with large text: the number alone
    const size = side ? Math.min(h * 0.95, w * 0.44, 72) : Math.min(w * 0.62, h * (tiny ? 0.95 : 0.5), 120);
    const roomy = side ? h >= 50 : h >= 118;
    const list = !side && config.tasks && h >= 230;
    const next = list ? upcoming(due, today, Math.floor((h - size - 74) / 38)) : [];
    return (
      <WidgetCard icon={meta.icon} title={meta.label}>
        {/* (clipped: a font's box is taller than its digits, and would let the card scroll by a few empty pixels) */}
        <div className="flex h-full flex-col overflow-clip">
          <div
            role="img"
            aria-label={`${say(today, { ...LONG, year: 'numeric' })}${n ? `, ${n} due` : ''}`}
            className={cn('flex', !list && 'h-full', side ? 'items-center gap-2.5' : 'flex-col justify-center gap-1')}
          >
            {!side && !tiny && <span className="truncate text-xs font-semibold text-brand-text">{say(today, { weekday: 'long' })}</span>}
            <span data-display className="tabular font-light tracking-tighter" style={{ fontSize: size, lineHeight: 0.95 }}>
              {Number(today.slice(8))}
            </span>
            <span className={cn('min-w-0 text-xs leading-4', tiny && 'hidden')}>
              {side && <span className="block truncate font-semibold text-brand-text">{say(today, { weekday: w < 150 ? 'short' : 'long' })}</span>}
              <span className="block truncate text-muted-foreground">{say(today, { month: side && w < 150 ? 'short' : 'long' })}</span>
              {roomy && !list && n > 0 && <span className="block truncate text-foreground">{n} due</span>}
            </span>
          </div>
          {list && (
            <ul aria-label="Coming up" className="mt-3 border-t pt-2">
              {next.map((t) => (
                <li key={t.id} className="flex h-[38px] flex-col justify-center text-xs leading-4">
                  <span dir="auto" className="truncate font-medium" title={t.title}>
                    {t.title}
                  </span>
                  <span className={cn('truncate', t.due && t.due < today ? 'text-destructive-text' : 'text-muted-foreground')}>
                    {distance(today, t.due ?? today)}
                  </span>
                </li>
              ))}
              {next.length === 0 && <li className="py-1 text-xs text-muted-foreground">Nothing coming up.</li>}
            </ul>
          )}
        </div>
      </WidgetCard>
    );
  }

  const step = (n: number) => setPage(mode === 'week' ? addDays(at, n * 7) : addMonths(`${monthOf(at)}-01`, n));
  const what = mode === 'week' ? 'week' : 'month';
  const beside = mode === 'month' && w >= 440;
  const gridW = beside ? Math.min(w - 200, Math.max(230, (h - HEAD - NAMES) * 1.35)) : w;
  // below the month: a list if a decent grid leaves room for one, else one line about the day
  const spare = h - HEAD - NAMES;
  const under =
    beside || !config.tasks || mode === 'week'
      ? 0
      : spare >= 6 * 26 + 100
        ? Math.max(100, Math.min(spare - 6 * 30, spare * 0.42))
        : spare >= 6 * 24 + 26
          ? 26
          : 0;
  const rows = mode === 'week' ? [weekOf(at, start)] : monthGrid(at, start);
  const cellH = mode === 'week' ? spare : (spare - under) / 6;
  const numbers = config.weeks && gridW >= 220 ? 26 : 0;
  const cellW = (gridW - numbers) / 7;
  const mark = Math.min(cellW - 2, cellH - 2, 52);
  const font = Math.round(Math.max(12, Math.min(20, mark * 0.44)));
  const shown = rows.flat();
  const inPage = (d: string) => mode === 'week' || monthOf(d) === monthOf(at);
  // one stop for Tab: the chosen day if it is on this page, else today, else the first
  const stop = [day, today].find((d) => shown.includes(d) && inPage(d)) ?? shown.find(inPage);
  const first = shown[0] ?? today;
  const last = shown[6] ?? today;
  const title =
    mode === 'week' && monthOf(first) !== monthOf(last)
      ? `${say(first, { month: 'short' })} – ${say(last, { month: 'short', year: 'numeric' })}`
      : say(at, { month: config.weeks && numbers === 0 ? 'short' : 'long', year: 'numeric' });
  const tasks = due.get(day) ?? NO_TASKS;

  const onKey = (e: KeyboardEvent) => {
    const from = (e.target as HTMLElement).dataset.day;
    const to = from && !e.metaKey && !e.ctrlKey && !e.altKey ? keyTo(e.key, from, start) : null;
    if (!to) return;
    e.preventDefault();
    e.stopPropagation();
    // the chosen day on the page it is on: nothing will be drawn anew
    if (to === day && page === null) return focusDay(to);
    refocus.current = true;
    choose(to);
  };

  return (
    <WidgetCard icon={meta.icon} title={meta.label}>
      <div className={cn('flex', beside ? 'gap-6' : 'flex-col')}>
        <div style={{ width: gridW }}>
          <div className="flex items-center gap-0.5" style={{ height: HEAD, paddingBottom: 4 }}>
            <Button
              variant="ghost"
              size="xs"
              aria-label={`${title}. Go to today`}
              onClick={() => choose(today)}
              className="mr-auto min-w-0 shrink px-1 text-sm font-semibold tracking-tight text-foreground"
              style={{ marginLeft: -4 }}
            >
              <span className="truncate">{title}</span>
              {numbers === 0 && config.weeks && <span className="font-normal text-muted-foreground">W{rowWeek(weekOf(at, start))}</span>}
            </Button>
            <IconButton size="icon-xs" tooltip={false} label={`Previous ${what}`} onClick={() => step(-1)}>
              <ChevronLeft />
            </IconButton>
            <IconButton size="icon-xs" tooltip={false} label={`Next ${what}`} onClick={() => step(1)}>
              <ChevronRight />
            </IconButton>
          </div>
          {/* (one stop for Tab; arrow keys move from day to day) */}
          <table ref={grid} aria-label={title} className="table-fixed border-collapse" style={{ width: gridW }}>
            <thead>
              <tr style={{ height: NAMES }}>
                {numbers > 0 && <th scope="col" aria-label="Week" className="p-0" style={{ width: numbers }} />}
                {shown.slice(0, 7).map((d) => (
                  <th key={d} scope="col" aria-label={say(d, { weekday: 'long' })} className="p-0 text-center text-[11px] font-medium text-muted-foreground">
                    {say(d, { weekday: cellW >= 40 ? 'short' : 'narrow' })}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row[0]} style={{ height: cellH }}>
                  {numbers > 0 && (
                    <th scope="row" aria-label={`Week ${rowWeek(row)}`} className="tabular p-0 text-left text-[11px] font-normal text-muted-foreground">
                      {rowWeek(row)}
                    </th>
                  )}
                  {row.map((d) => {
                    const list = due.get(d) ?? NO_TASKS;
                    const isToday = d === today;
                    const out = !inPage(d);
                    const weekend = weekday(d) === 0 || weekday(d) === 6;
                    return (
                      <td key={d} className="p-0">
                        <button
                          type="button"
                          data-day={d}
                          tabIndex={d === stop ? 0 : -1}
                          aria-current={isToday ? 'date' : undefined}
                          aria-pressed={d === day}
                          onKeyDown={onKey}
                          aria-label={`${say(d, LONG)}${list.length ? `, ${list.length} due` : ''}`}
                          title={
                            list
                              .map((t) => t.title)
                              .join('\n')
                              .slice(0, 300) || undefined
                          }
                          onClick={() => choose(d)}
                          className={cn(
                            'tabular relative mx-auto grid place-items-center rounded-full leading-none transition-colors duration-150 after:absolute after:-inset-px',
                            isToday ? 'bg-brand font-semibold text-brand-foreground' : 'hover:bg-accent',
                            !isToday && (out ? 'text-subtle-foreground opacity-65' : weekend ? 'text-muted-foreground' : 'text-foreground'),
                            d === day && picked && 'ring-[1.5px] ring-foreground ring-inset',
                          )}
                          style={{ width: mark, height: mark, fontSize: font }}
                        >
                          <span className={cn(list.length > 0 && mark < 30 && '-translate-y-0.5')}>{Number(d.slice(8))}</span>
                          <span className="absolute inset-x-0" style={{ bottom: Math.max(2, mark * 0.12) }}>
                            <Dots tasks={list} late={d < today} onBrand={isToday} />
                          </span>
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {beside && config.tasks && (
          <div className="min-w-0 flex-1 border-l pl-6">
            <Agenda day={day} today={today} tasks={tasks} room={h} preview={preview} />
          </div>
        )}
        {under >= 100 && (
          <div className="border-t pt-2">
            <Agenda day={day} today={today} tasks={tasks} room={under - 9} preview={preview} />
          </div>
        )}
        {under === 26 && (
          <p className="flex items-end gap-1.5 text-xs leading-4" style={{ height: under }}>
            <span className="shrink-0 font-medium">{day === today ? 'Today' : say(day, { day: 'numeric', month: 'short' })}</span>
            <span dir="auto" className="min-w-0 truncate text-muted-foreground">
              {tasks[0]?.title ?? 'Nothing due'}
            </span>
            {tasks.length > 1 && <span className="shrink-0 text-muted-foreground">+{tasks.length - 1}</span>}
          </p>
        )}
      </div>
    </WidgetCard>
  );
}
