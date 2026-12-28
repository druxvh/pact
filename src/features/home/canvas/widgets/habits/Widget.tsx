import { ChevronDown, Flame, Plus } from 'lucide-react';
import { type KeyboardEvent, type ReactNode, useMemo, useState } from 'react';
import { IconButton, Popover, PopoverContent, PopoverTrigger } from '@/components/ui';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { cn } from '@/lib/cn';
import { dayKey } from '@/lib/dayClock';
import { pluralize } from '@/lib/format';
import { useDayKey } from '@/lib/useDayKey';
import { useWidgetData } from '../../data';
import { useWidgetPlace } from '../../frame';
import type { WidgetProps } from '../../types';
import { AddHabit } from './AddHabit';
import { dayLetter, dayNum, keyOf, localWeekStart, longDay, weekdayOf } from './days';
import { HabitForm, type Save } from './HabitForm';
import './habits.css';
import { ICONS } from './icons';
import { clean, demoHabits, dueOn, type Habit, type Habits, MAX_HABITS, rate, shareOf, streaks, tiles, toggle } from './logic';
import { meta } from './meta';
import { useRoom } from './useRoom';
import { WeekGrid, weekGridSize } from './WeekGrid';

const DEMO = demoHabits(dayKey());
const CELL = 24;
const plural = (n: number) => pluralize(n, 'day');

type Row = { habit: Habit; done: boolean; due: boolean; now: number; best: number };

export default function Widget({ id }: WidgetProps) {
  const [data, save] = useWidgetData(id, clean, DEMO);
  const place = useWidgetPlace();
  const { w, h } = useRoom();
  const key = useDayKey();
  const today = dayNum(key);
  const [fresh, setFresh] = useState<string | null>(null);
  const [looked, setLooked] = useState<string | null>(null);

  const rows = useMemo<Row[]>(
    () =>
      data.habits.map((habit) => {
        const s = streaks(habit, today);
        return { habit, done: habit.marks.includes(key), due: dueOn(habit, today), now: s.now, best: s.best };
      }),
    [data, today, key],
  );
  const wanted = rows.filter((r) => r.due || r.done);
  const done = wanted.filter((r) => r.done).length;
  const all = wanted.length > 0 && done === wanted.length;

  const flip = (habit: Habit, day: string) => {
    setFresh(habit.marks.includes(day) ? null : `${habit.id} ${day}`);
    save((s) => toggle(s, habit.id, day));
  };
  const tick = (r: Row, size: number, face: 'mark' | 'icon') => (
    <Tick row={r} size={size} face={face} fresh={fresh === `${r.habit.id} ${key}`} onFlip={() => flip(r.habit, key)} />
  );
  const edit = (r: Row, className: string, children: ReactNode) => (
    <EditPopover row={r} all={data} save={save} today={today} className={className}>
      {children}
    </EditPopover>
  );

  const n = rows.length;
  const action =
    n > 0 ? (
      <span className="flex items-center gap-1">
        <span className={cn('tabular whitespace-nowrap text-xs', all ? 'font-medium text-brand-text' : 'text-muted-foreground')}>
          {wanted.length === 0 ? 'Day off' : all ? 'All done' : `${done} of ${wanted.length}`}
        </span>
        {n < MAX_HABITS && (
          <Popover>
            <PopoverTrigger
              render={
                <IconButton label="Add a habit" size="icon-xs" tooltip={false}>
                  <Plus />
                </IconButton>
              }
            />
            <PopoverContent align="end" aria-label="Add a habit" className="w-72 p-3">
              <AddHabit all={data} save={save} ideas={4} />
            </PopoverContent>
          </Popover>
        )}
      </span>
    ) : undefined;

  let body: ReactNode;
  if (n === 0) {
    body = (
      <div className={cn('mx-auto my-auto w-full max-w-sm space-y-2', h >= 90 && 'py-1')}>
        {h >= 90 && <p className="text-[13px] leading-snug text-muted-foreground">What do you want to do every day?</p>}
        <AddHabit all={data} save={save} ideas={w >= 300 && h >= 130 ? 4 : h >= (w >= 200 ? 160 : 190) ? 3 : 0} />
      </div>
    );
  } else if (h < 112 || (h < 150 && w >= 420 && h < 18 + n * 32)) {
    const lines = Math.max(1, Math.floor((h + 6) / 40));
    const cols = Math.ceil(n / lines);
    const chip = (w - 12 * (cols - 1)) / cols;
    if (chip >= 118) {
      body = (
        <ul className="my-auto grid gap-x-3 gap-y-1.5" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {rows.map((r) => (
            <li key={r.habit.id} className="flex min-w-0 items-center gap-2">
              {tick(r, 34, 'mark')}
              {edit(
                r,
                'flex min-w-0 flex-1 flex-col items-start justify-center',
                <>
                  <span title={r.habit.name} dir="auto" className="w-full truncate text-[13px] font-medium leading-tight">
                    {r.habit.name}
                  </span>
                  <Streak row={r} />
                </>,
              )}
              {chip >= 250 && <Days habit={r.habit} today={today} count={Math.min(7, Math.floor((chip - 160) / 13))} />}
            </li>
          ))}
        </ul>
      );
    } else {
      const { size, cols: across } = tiles(n, w - 2, h - 2); // (the badge of a done one reaches 2px past its corner)
      body = (
        <ul className="m-auto grid justify-center gap-1.5" style={{ gridTemplateColumns: `repeat(${across}, ${size}px)` }}>
          {rows.map((r) => (
            <li key={r.habit.id}>{tick(r, size, 'icon')}</li>
          ))}
        </ul>
      );
    }
  } else {
    const stacked = w < 300;
    const grid = weekGridSize(w);
    const least = stacked ? 58 : 32;
    const extra = place.title || n === MAX_HABITS ? 0 : 38;
    const letters = stacked ? 0 : 18;
    // the year goes underneath when the list leaves room for it, or when the box is large enough for both
    const year = h - n * least - letters - extra >= grid.height + 34 || (h >= 270 && w >= 420);
    const room = h - letters - extra - (year ? grid.height + 34 : 0);
    const rowH = Math.min(stacked ? 72 : 46, Math.max(least, Math.floor(room / n)));
    const columns = Math.min(31, Math.max(7, Math.floor((w - 40 - Math.max(130, w * 0.26) - 52) / CELL)));
    const subject = rows.find((r) => r.habit.id === looked) ?? null;
    body = (
      <>
        {!stacked && (
          <div aria-hidden="true" className="flex h-[18px] shrink-0 justify-end text-[11px] leading-none text-muted-foreground">
            {span(columns).map((back) => (
              <span key={back} className={cn('text-center', back === 0 && 'font-semibold text-brand-text')} style={{ width: CELL }}>
                {dayLetter(weekdayOf(today - back))}
              </span>
            ))}
          </div>
        )}
        <ul className="min-h-0 shrink overflow-y-auto overflow-x-hidden">
          {rows.map((r) => (
            <li
              key={r.habit.id}
              className="flex items-center gap-2.5"
              style={{ height: rowH }}
              onPointerEnter={() => setLooked(r.habit.id)}
              onPointerLeave={() => setLooked(null)}
              onFocus={() => setLooked(r.habit.id)}
              onBlur={() => setLooked(null)}
            >
              {tick(r, stacked ? 36 : 28, 'mark')}
              {stacked ? (
                <div className="min-w-0 flex-1">
                  {edit(
                    r,
                    'flex h-6 w-full min-w-0 items-center justify-between gap-2',
                    <>
                      <span title={r.habit.name} dir="auto" className="truncate text-[13px] font-medium">
                        {r.habit.name}
                      </span>
                      <Streak row={r} />
                    </>,
                  )}
                  <Cells
                    habit={r.habit}
                    today={today}
                    count={7}
                    width={Math.min(28, Math.floor((w - 42) / 7))}
                    className="-ml-1.5"
                    fresh={fresh}
                    onFlip={(d) => flip(r.habit, d)}
                  />
                </div>
              ) : (
                <>
                  {edit(
                    r,
                    'flex h-7 min-w-0 flex-1 items-center gap-2',
                    <>
                      <span title={r.habit.name} dir="auto" className="min-w-0 flex-1 truncate text-[13px] font-medium">
                        {r.habit.name}
                      </span>
                      <Streak row={r} />
                    </>,
                  )}
                  <Cells habit={r.habit} today={today} count={columns} width={CELL} fresh={fresh} onFlip={(d) => flip(r.habit, d)} />
                </>
              )}
            </li>
          ))}
        </ul>
        {extra > 0 && (
          <div className="mt-1.5 shrink-0">
            <AddHabit all={data} save={save} />
          </div>
        )}
        {year && <Year rows={rows} subject={subject} today={today} width={w} />}
      </>
    );
  }

  return (
    <WidgetCard icon={meta.icon} title={meta.label} action={action}>
      {body}
      <span className="sr-only" role="status">
        {all && fresh ? 'All of today’s habits are done.' : ''}
      </span>
    </WidgetCard>
  );
}

const span = (count: number): number[] => Array.from({ length: count }, (_, i) => count - 1 - i);

/** Today's button: outlined with the habit's icon, then filled with a drawn tick. */
function Tick({ row, size, face, fresh, onFlip }: { row: Row; size: number; face: 'mark' | 'icon'; fresh: boolean; onFlip: () => void }) {
  const { habit, done, due, now } = row;
  const { icon: Icon } = ICONS[habit.icon];
  const inner = Math.round(size * 0.52);
  const mark = (px: number) => (
    <svg
      viewBox="0 0 24 24"
      width={px}
      height={px}
      fill="none"
      stroke="currentColor"
      strokeWidth={3}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path data-habit-mark d="M5 12.5 10 17.5 19.5 7" pathLength={1} strokeDasharray={1} />
    </svg>
  );
  const button = (
    <button
      type="button"
      aria-pressed={done}
      aria-label={`${habit.name}, today${due ? '' : ', a day off'}`}
      title={face === 'icon' ? `${habit.name}${now ? ` · ${plural(now)}` : ''}` : undefined}
      data-habit-fresh={fresh && done ? '' : undefined}
      onClick={onFlip}
      className={cn(
        'relative grid shrink-0 place-items-center rounded-md border transition-colors duration-150',
        done
          ? 'border-brand bg-brand text-brand-foreground'
          : due
            ? 'border-input text-muted-foreground hover:border-brand hover:bg-brand-soft hover:text-brand-text'
            : 'border-dashed border-border text-subtle-foreground hover:border-input hover:text-foreground',
      )}
      style={{ width: size, height: size }}
    >
      {done && face === 'mark' ? mark(inner + 2) : <Icon style={{ width: inner, height: inner }} strokeWidth={size > 40 ? 1.75 : 2} aria-hidden="true" />}
      {done && face === 'icon' && (
        <span className="absolute -right-0.5 -bottom-0.5 grid size-4 place-items-center rounded-full border border-brand bg-card text-card-foreground">
          {mark(10)}
        </span>
      )}
    </button>
  );
  return button;
}

function Streak({ row }: { row: Row }) {
  const { now, due, done } = row;
  if (!now) return <span className="shrink-0 whitespace-nowrap text-xs text-subtle-foreground">{due || done ? '' : 'Day off'}</span>;
  return (
    <span className="flex shrink-0 items-center gap-0.5 whitespace-nowrap text-xs text-muted-foreground">
      <Flame className={cn('size-3.5', done ? 'text-brand-text' : 'text-subtle-foreground')} aria-hidden="true" />
      <span className="tabular">{now}</span>
      <span className="sr-only">{now === 1 ? 'day' : 'days'} in a row</span>
    </span>
  );
}

/** The last days as buttons; the arrow keys walk along them, so a row is one stop for Tab. */
function Cells({
  habit,
  today,
  count,
  width,
  className,
  fresh,
  onFlip,
}: {
  habit: Habit;
  today: number;
  count: number;
  width: number;
  className?: string;
  fresh: string | null;
  onFlip: (day: string) => void;
}) {
  const marks = useMemo(() => new Set(habit.marks), [habit.marks]);
  const walk = (e: KeyboardEvent<HTMLButtonElement>) => {
    const step = e.key === 'ArrowLeft' ? 'previousElementSibling' : e.key === 'ArrowRight' ? 'nextElementSibling' : null;
    const next = step && e.currentTarget[step];
    if (!(next instanceof HTMLElement)) return;
    e.preventDefault();
    next.focus();
  };
  return (
    <fieldset className={cn('flex shrink-0', className)} aria-label={`${habit.name}, the last ${count} days`}>
      {span(count).map((back) => {
        const n = today - back;
        const day = keyOf(n);
        const done = marks.has(day);
        const due = dueOn(habit, n);
        return (
          <button
            key={day}
            type="button"
            tabIndex={back === 0 ? 0 : -1}
            aria-pressed={done}
            aria-label={`${longDay(n)}${due ? '' : ', a day off'}`}
            onKeyDown={walk}
            onClick={() => onFlip(day)}
            className="group grid h-6 place-items-center"
            style={{ width }}
          >
            <span
              data-habit-fresh={done && back > 0 && fresh === `${habit.id} ${day}` ? '' : undefined}
              className={cn(
                'relative block transition-colors',
                done
                  ? 'size-4 rounded-sm bg-brand'
                  : due
                    ? 'size-4 rounded-sm border border-input group-hover:border-brand group-hover:bg-brand-soft'
                    : 'size-1.5 rounded-full bg-foreground/20 group-hover:bg-brand',
              )}
            />
          </button>
        );
      })}
    </fieldset>
  );
}

/** The same days too small to press, where a chip has a little room left. */
function Days({ habit, today, count }: { habit: Habit; today: number; count: number }) {
  return (
    <span aria-hidden="true" className="flex shrink-0 items-center gap-[3px]">
      {span(count).map((back) => {
        const n = today - back;
        const done = habit.marks.includes(keyOf(n));
        return (
          <span key={back} className={cn('size-2.5 rounded-xs', done ? 'bg-brand' : dueOn(habit, n) ? 'border border-input' : 'scale-50 bg-foreground/20')} />
        );
      })}
    </span>
  );
}

function Year({ rows, subject, today, width }: { rows: Row[]; subject: Row | null; today: number; width: number }) {
  const { weeks } = weekGridSize(width);
  const list = useMemo(() => (subject ? [subject.habit] : rows.map((r) => r.habit)), [subject, rows]);
  const paint = useMemo(() => {
    const share = shareOf(list);
    return (n: number) => {
      const s = share(n);
      return s ? { fill: 'var(--brand)', opacity: 0.25 + 0.75 * s } : null;
    };
  }, [list]);
  const r = subject && rate(subject.habit, today);
  const span = weeks > 50 ? 'the last year' : `the last ${weeks} weeks`;
  return (
    <div className="mt-auto shrink-0 pt-3">
      <p className="mb-1 flex h-[18px] items-center justify-between gap-3 text-xs text-muted-foreground">
        <span className="truncate">
          <span className="font-medium text-foreground">{subject ? subject.habit.name : 'All habits'}</span>, {span}
        </span>
        {subject && r && width >= 300 && (
          <span className="tabular shrink-0">
            Best {plural(subject.best)}
            {r.due > 0 && width >= 420 && ` · ${Math.round((r.done / r.due) * 100)}% in 30 days`}
          </span>
        )}
      </p>
      <WeekGrid
        width={width}
        today={today}
        weekStart={localWeekStart()}
        paint={paint}
        label={`${subject ? subject.habit.name : 'All habits'}, ${span}: the stronger the colour, the more was done that day`}
      />
    </div>
  );
}

function EditPopover({
  row,
  all,
  save,
  today,
  className,
  children,
}: {
  row: Row;
  all: Habits;
  save: Save;
  today: number;
  className: string;
  children: ReactNode;
}) {
  return (
    <Popover>
      <PopoverTrigger className={cn('rounded-sm text-left hover:text-brand-text', className)}>
        {children}
        <span className="sr-only">Edit</span>
      </PopoverTrigger>
      <PopoverContent align="start" aria-label={row.habit.name} className="w-72 p-3">
        <HabitForm habit={row.habit} all={all} save={save}>
          <Facts row={row} today={today} />
        </HabitForm>
      </PopoverContent>
    </Popover>
  );
}

function Facts({ row, today }: { row: Row; today: number }) {
  const { done, due } = rate(row.habit, today);
  const facts = [
    ['Now', plural(row.now)],
    ['Best', plural(row.best)],
    ['30 days', due ? `${Math.round((done / due) * 100)}%` : 'None yet'],
  ];
  return (
    <dl className="grid grid-cols-3 rounded-md border">
      {facts.map(([k, v]) => (
        <div key={k} className="px-2 py-1.5 not-first:border-l">
          <dt className="text-[11px] text-muted-foreground">{k}</dt>
          <dd className="tabular truncate text-[13px] font-medium">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The whole list, one habit open at a time. */
export function Settings({ id }: WidgetProps) {
  const [data, save] = useWidgetData(id, clean, DEMO);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      {data.habits.length > 0 && (
        <ul className="divide-y rounded-md border">
          {data.habits.map((habit) => {
            const { icon: Icon } = ICONS[habit.icon];
            const on = open === habit.id;
            return (
              <li key={habit.id}>
                <button
                  type="button"
                  aria-expanded={on}
                  onClick={() => setOpen(on ? null : habit.id)}
                  className="flex h-9 w-full items-center gap-2 px-2.5 text-left text-[13px] hover:bg-accent"
                >
                  <Icon className="size-4 shrink-0 text-brand-text" aria-hidden="true" />
                  <span dir="auto" className="min-w-0 flex-1 truncate font-medium">
                    {habit.name}
                  </span>
                  <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform', on && 'rotate-180')} aria-hidden="true" />
                </button>
                {on && (
                  <div className="p-2.5 pt-1">
                    <HabitForm habit={habit} all={data} save={save} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <AddHabit all={data} save={save} ideas={data.habits.length ? 0 : 4} />
    </div>
  );
}
