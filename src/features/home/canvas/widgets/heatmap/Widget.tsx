import { type KeyboardEvent, useMemo, useState } from 'react';
import { Button } from '@/components/ui';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { useKanbanStore } from '@/features/kanban/store';
import { useTimerStore } from '@/features/timer/store';
import { cn } from '@/lib/cn';
import { formatMinutes, pluralize } from '@/lib/format';
import { useDayKey } from '@/lib/useDayKey';
import { useNavStore } from '@/store/useNavStore';
import { useBody, useWidgetPlace } from '../../frame';
import type { WidgetProps } from '../../types';
import {
  byWeekday,
  columns,
  type Day,
  type Days,
  dateOf,
  daysFrom,
  demoDays,
  firstWeekday,
  layout,
  levelsFor,
  monthMarks,
  scoreOf,
  step,
  streaks,
  totals,
  type What,
} from './logic';
import { meta } from './meta';

/** Mixed with nothing rather than with the card, so the steps also hold on glass and straight on a wallpaper. */
const FILL = [
  'color-mix(in oklab, var(--foreground) 9%, transparent)',
  'color-mix(in oklab, var(--brand) 32%, transparent)',
  'color-mix(in oklab, var(--brand) 54%, transparent)',
  'color-mix(in oklab, var(--brand) 77%, transparent)',
  'var(--brand)',
] as const;

const month = new Intl.DateTimeFormat(undefined, { month: 'short' });
const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const full = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
/** 4 January 2026 is a Sunday. */
const weekdayName = (day: number) => weekday.format(new Date(2026, 0, 4 + day, 12));

function said(d: Day | undefined, what: What): string {
  const parts = [
    what !== 'tasks' && d?.minutes ? `${formatMinutes(d.minutes)} of focus` : '',
    what !== 'focus' && d?.tasks ? pluralize(d.tasks, 'task') : '',
  ].filter(Boolean);
  return parts.join(', ') || 'nothing';
}

export default function Widget({ config }: WidgetProps<{ what: What }>) {
  const { preview } = useWidgetPlace();
  const sessions = useTimerStore((s) => s.sessions);
  const tasks = useKanbanStore((s) => s.tasks);
  const today = useDayKey();
  const days = useMemo(() => (preview ? demoDays(today) : daysFrom(sessions, tasks)), [preview, today, sessions, tasks]);
  return (
    <WidgetCard icon={meta.icon} title={meta.label}>
      <ActivityMap days={days} what={config.what} today={today} />
    </WidgetCard>
  );
}

function ActivityMap({ days, what, today }: { days: Days; what: What; today: string }) {
  const { w, h } = useBody();
  const go = useNavStore((s) => s.go);
  const [hover, setHover] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);

  const foot = h < 104 ? 22 : 26;
  const box = layout(w, h, foot);
  const { pitch, weeks, labels, months } = box;
  const first = firstWeekday();
  const cols = useMemo(() => columns(today, weeks, first), [today, weeks, first]);
  const keys = useMemo(() => cols.flat(), [cols]);
  const from = keys[0] ?? today;
  const level = useMemo(() => levelsFor(keys.map((k) => scoreOf(k ? days.get(k) : undefined, what))), [keys, days, what]);
  const run = useMemo(() => streaks(days, what, today), [days, what, today]);
  const sum = useMemo(() => totals(days, keys, what), [days, keys, what]);
  const empty = !keys.some((k) => k && scoreOf(days.get(k), what) > 0);

  const at = cursor && cursor >= from && cursor <= today ? cursor : today;
  const shown = hover ?? (focused ? at : null);
  const gap = pitch >= 20 ? 4 : pitch >= 13 ? 3 : 2;
  const size = pitch - gap;
  const mapWidth = weeks * pitch - gap;
  const figures = box.spare >= 64;
  const narrow = mapWidth + labels < 330;
  const weekdays = box.spare >= (narrow ? 260 : 190);

  const onKeyDown = (e: KeyboardEvent) => {
    const next = step(at, e.key, from, today);
    if (!next) return;
    e.preventDefault();
    e.stopPropagation();
    setHover(null);
    setCursor(next);
  };

  const stats = [
    { label: 'Day streak', value: String(run.now) },
    { label: 'Best streak', value: String(run.best) },
    ...(what === 'tasks' ? [] : [{ label: 'Focused', value: formatMinutes(sum.minutes) }]),
    ...(what === 'focus' ? [] : [{ label: 'Finished', value: sum.tasks.toLocaleString() }]),
  ];
  const line = [
    run.now > 0 ? `${run.now}-day streak` : pluralize(sum.active, 'active day'),
    what !== 'tasks' && sum.minutes > 0 && formatMinutes(sum.minutes < 600 ? sum.minutes : Math.round(sum.minutes / 60) * 60),
    what !== 'focus' && sum.tasks > 0 && w >= 200 && pluralize(sum.tasks, 'task'),
  ].filter(Boolean);

  return (
    <div className={cn('flex min-h-0 flex-1 flex-col', figures && !empty ? 'justify-between' : 'justify-center')} style={{ gap: figures ? 14 : 0 }}>
      <div className="mx-auto shrink-0" style={{ width: mapWidth + labels }}>
        {months > 0 && (
          <div className="relative text-[11px] leading-none text-subtle-foreground" style={{ height: months, marginLeft: labels }} aria-hidden="true">
            {monthMarks(cols, Math.ceil(28 / pitch)).map((m) => (
              <span key={m.key} className="absolute top-0" style={{ left: m.col * pitch }}>
                {month.format(dateOf(m.key))}
              </span>
            ))}
          </div>
        )}
        <div className="flex">
          {labels > 0 && (
            <div className="shrink-0 text-[11px] text-subtle-foreground" style={{ width: labels }} aria-hidden="true">
              {Array.from({ length: 7 }, (_, d) => (
                // every other row: the names are taller than small squares
                <div key={weekdayName(d)} className="flex items-center leading-none" style={{ height: pitch, paddingBottom: gap }}>
                  {d % 2 === 1 ? weekdayName((first + d) % 7) : ''}
                </div>
              ))}
            </div>
          )}
          {/* One stop for Tab; the arrows walk through the days and the line below says what each one holds. */}
          <div
            role="slider"
            tabIndex={0}
            aria-label="Activity by day"
            aria-valuemin={0}
            aria-valuemax={keys.filter(Boolean).length - 1}
            aria-valuenow={Math.max(0, keys.indexOf(at))}
            aria-valuetext={`${full.format(dateOf(at))}: ${said(days.get(at), what)}`}
            onKeyDown={onKeyDown}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onPointerLeave={() => setHover(null)}
            onPointerMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              // by share of the box, not by px: the widget may be magnified
              const col = Math.floor(((e.clientX - r.left) / r.width) * weeks);
              const row = Math.floor(((e.clientY - r.top) / r.height) * 7);
              setHover(cols[col]?.[row] ?? null);
            }}
            onPointerDown={() => hover && setCursor(hover)}
            className="relative rounded-sm outline-offset-4"
            style={{ width: weeks * pitch, height: 7 * pitch }}
          >
            {cols.map((col, x) =>
              col.map((key, y) =>
                key === null ? null : (
                  <span
                    key={key}
                    data-day={key}
                    data-level={level(scoreOf(days.get(key), what))}
                    className="absolute"
                    style={{
                      left: x * pitch,
                      top: y * pitch,
                      width: size,
                      height: size,
                      borderRadius: 'min(var(--radius-sm), 24%)',
                      background: FILL[level(scoreOf(days.get(key), what))],
                      // an outline: styles that redraw shadows leave it alone
                      outline: key === shown ? '2px solid var(--foreground)' : key === today ? '1.5px solid var(--muted-foreground)' : undefined,
                    }}
                  />
                ),
              ),
            )}
          </div>
        </div>
        <div className="flex items-end justify-between gap-3 text-xs leading-none" style={{ height: foot - gap, marginLeft: labels }}>
          <p className="tabular min-w-0 truncate pt-1 leading-4">
            {shown ? (
              <>
                <span className="font-medium">{full.format(dateOf(shown))}</span>
                <span className="text-muted-foreground"> · {said(days.get(shown), what)}</span>
              </>
            ) : empty ? (
              <span className="text-muted-foreground">
                {what === 'tasks' ? 'Finish a task to light up today.' : w < 260 ? 'Finish a session to begin.' : 'Finish a focus session to light up today.'}
              </span>
            ) : (
              <span className="text-muted-foreground">{figures ? pluralize(sum.active, 'active day') : line.join(' · ')}</span>
            )}
          </p>
          {mapWidth >= 330 && (
            <span className="flex shrink-0 items-center gap-1 leading-4 text-subtle-foreground" aria-hidden="true">
              <span className="mr-0.5 text-[11px]">Less</span>
              {FILL.map((f) => (
                <span key={f} className="size-2.5" style={{ background: f, borderRadius: 'min(var(--radius-sm), 24%)' }} />
              ))}
              <span className="ml-0.5 text-[11px]">More</span>
            </span>
          )}
        </div>
      </div>
      {figures &&
        (empty ? (
          <div className="flex justify-center">
            <Button size="sm" variant="soft" onClick={() => go(what === 'tasks' ? 'kanban' : 'timer')}>
              {what === 'tasks' ? 'Open tasks' : 'Start a session'}
            </Button>
          </div>
        ) : (
          <Figures stats={stats} width={mapWidth + labels} room={box.spare} />
        ))}
      {weekdays && !empty && <Weekdays values={byWeekday(days, keys, what)} first={first} width={mapWidth + labels} room={box.spare} />}
    </div>
  );
}

function Figures({ stats, width, room }: { stats: ReadonlyArray<{ label: string; value: string }>; width: number; room: number }) {
  const across = width < 330 && room >= 110 ? 2 : width < 330 ? Math.min(stats.length, 3) : stats.length;
  // two lines of figures: what is left of the room after the gaps and the labels
  const font = Math.min(72, Math.max(20, Math.min(width / across / 4.6, across === 2 ? (room - 58) / 2.5 : room / 4)));
  return (
    <dl
      className={cn('mx-auto grid w-full gap-x-3 gap-y-2', width < 330 && 'flex-1 content-evenly')}
      style={{ maxWidth: width, gridTemplateColumns: `repeat(${across}, minmax(0, 1fr))` }}
    >
      {stats.slice(0, across === 3 ? 3 : 4).map((s) => (
        <div key={s.label} className="flex min-w-0 flex-col-reverse">
          <dt className="truncate text-[11px] text-muted-foreground">{s.label}</dt>
          <dd data-display className="tabular truncate font-light leading-tight tracking-tighter" style={{ fontSize: font, textShadow: 'none' }}>
            {s.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Weekdays({ values, first, width, room }: { values: readonly number[]; first: number; width: number; room: number }) {
  const max = Math.max(...values, 1);
  const order = Array.from({ length: 7 }, (_, i) => (first + i) % 7);
  const best = values.indexOf(Math.max(...values));
  return (
    <div className="mx-auto w-full shrink-0" style={{ maxWidth: width }} role="img" aria-label={`By weekday. Strongest: ${weekdayName(best)}`}>
      <div className={cn('flex items-end', width < 300 ? 'gap-1' : 'gap-2')} style={{ height: Math.min(180, room - (width < 330 ? 165 : 120)) }}>
        {order.map((d) => (
          <div key={d} className="flex h-full min-w-0 flex-1 flex-col justify-end gap-1.5 text-center text-[11px] leading-none text-subtle-foreground">
            <div
              className="w-full"
              style={{ height: `${Math.max(3, ((values[d] ?? 0) / max) * 82)}%`, background: d === best ? FILL[4] : FILL[1], borderRadius: 'var(--radius-sm)' }}
            />
            <span className={cn('truncate', d === best && 'text-foreground')}>{weekdayName(d)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
