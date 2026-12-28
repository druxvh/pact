import { type ReactNode, useCallback, useMemo, useState } from 'react';
import { Input } from '@/components/ui';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { cn } from '@/lib/cn';
import { dayKey } from '@/lib/dayClock';
import { pluralize } from '@/lib/format';
import { notify } from '@/lib/toast';
import { useDayKey } from '@/lib/useDayKey';
import { useWidgetData } from '../../data';
import type { WidgetProps } from '../../types';
import { dayLetter, dayNum, keyOf, localWeekStart, longDay, monthOf, sayDay } from '../habits/days';
import { useRoom } from '../habits/useRoom';
import { WeekGrid, weekGridSize } from '../habits/WeekGrid';
import { Face } from './Face';
import { clean, clearDay, demoMoods, MAX_NOTE, MOOD_NAME, MOODS, type MoodId, type Moods, monthGrid, type Summary, setMood, setNote, summary } from './logic';
import { meta } from './meta';
import './mood.css';

const DEMO = demoMoods(dayKey());
const lower = (m: MoodId) => MOOD_NAME[m].toLowerCase();

export default function Widget({ id }: WidgetProps) {
  const [data, save] = useWidgetData(id, clean, DEMO);
  const { w, h } = useRoom();
  const key = useDayKey();
  const today = dayNum(key);
  /** The day the faces answer for: today, or an earlier one picked in the month. */
  const [picked, setPicked] = useState<string | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [hop, setHop] = useState<{ mood: MoodId; n: number } | null>(null);
  const month = monthOf(today);
  const day = picked && picked < key && picked.startsWith(month) ? picked : key;
  const isToday = day === key;
  const entry = data.days[day];
  const sum = useMemo(() => summary(data, month), [data, month]);

  const choose = (mood: MoodId) => {
    // a press right after midnight is about the new day, whatever was drawn last
    const on = isToday ? dayKey() : day;
    if (entry?.mood === mood) {
      save((s) => clearDay(s, on));
      setHop(null);
      if (entry.note) notify.undo('Mood and note removed', () => save((s) => (s.days[on] ? s : setNote(setMood(s, on, mood), on, entry.note))));
      return;
    }
    setHop((x) => ({ mood, n: (x?.n ?? 0) + 1 }));
    save((s) => setMood(s, on, mood));
  };

  // ── parts ──────────────────────────────────────────────────────────────────
  const when = isToday ? 'today' : sayDay(dayNum(day), { weekday: 'short', day: 'numeric', month: 'short' });
  const headline = (
    <p className="flex h-5 shrink-0 items-baseline justify-between gap-2 text-[13px] leading-5">
      <span className="truncate font-medium">{entry ? `${MOOD_NAME[entry.mood]} ${when}` : isToday ? 'How is today?' : `How was ${when}?`}</span>
      {!isToday && (
        <button type="button" onClick={() => setPicked(null)} className="shrink-0 rounded-sm text-xs text-brand-text hover:underline">
          Back to today
        </button>
      )}
    </p>
  );
  const faces = (size: number, width: number, names: boolean) => (
    <fieldset className="flex shrink-0 justify-between" style={{ width }} aria-label={isToday ? 'Today’s mood' : `Mood on ${longDay(dayNum(day))}`}>
      {MOODS.map((m) => {
        const on = entry?.mood === m;
        return (
          <button
            key={m}
            type="button"
            aria-label={MOOD_NAME[m]}
            aria-pressed={on}
            title={names ? undefined : MOOD_NAME[m]}
            onClick={() => choose(m)}
            className="group flex flex-col items-center gap-1 rounded-md"
          >
            <span
              key={hop?.mood === m ? hop.n : 0}
              data-mood-hop={hop?.mood === m && on ? '' : undefined}
              className={cn(
                'block transition-[transform,translate,scale,opacity] duration-200',
                entry && !on && 'opacity-45 group-hover:opacity-100',
                on ? 'scale-100' : 'scale-[0.88] group-hover:scale-[0.96]',
              )}
            >
              <Face mood={m} size={size} />
            </span>
            {names && (
              <span className={cn('text-[11px] leading-none', on ? 'font-semibold text-foreground' : 'text-muted-foreground')} aria-hidden="true">
                {MOOD_NAME[m]}
              </span>
            )}
          </button>
        );
      })}
    </fieldset>
  );
  const note = entry ? (
    <Input
      key={day}
      aria-label={isToday ? 'A line about today' : `A line about ${longDay(dayNum(day))}`}
      dir="auto"
      placeholder="Add a line about it"
      maxLength={MAX_NOTE}
      value={entry.note}
      onChange={(e) => save((s) => setNote(s, day, e.target.value))}
      className="h-8 shrink-0 px-2.5 text-[13px]"
    />
  ) : (
    <p className="flex h-8 shrink-0 items-center text-xs text-muted-foreground">Tap a face, then add a line if you like.</p>
  );

  const paint = useCallback(
    (n: number) => {
      const e = data.days[keyOf(n)];
      return e ? { fill: `var(--mood-${e.mood})` } : null;
    },
    [data],
  );
  const year = (width: number) => {
    const seen = hovered === null ? null : data.days[keyOf(hovered)];
    const { weeks } = weekGridSize(width);
    return (
      <div className="shrink-0">
        <p className="mb-1 h-[18px] truncate text-xs text-muted-foreground">
          {hovered === null ? (
            <>
              <span className="font-medium text-foreground">{weeks > 50 ? 'Your year' : `Your last ${weeks} weeks`}</span>, a square a day
            </>
          ) : (
            <>
              <span className="font-medium text-foreground">{sayDay(hovered, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
              {seen ? ` · ${MOOD_NAME[seen.mood]}${seen.note ? ` · ${seen.note}` : ''}` : ' · Nothing noted'}
            </>
          )}
        </p>
        <WeekGrid
          width={width}
          today={today}
          weekStart={localWeekStart()}
          paint={paint}
          onDay={setHovered}
          label={`Your moods over the last ${pluralize(weeks, 'week')}, one square a day. ${sum.most && sum.total > 2 ? `This month mostly ${lower(sum.most)}.` : ''}`}
        />
      </div>
    );
  };

  // ── what fits ──────────────────────────────────────────────────────────────
  let body: ReactNode;
  if (h < 128) {
    const side = w >= 440;
    const left = side ? Math.min(280, w * 0.44) : w;
    const withNote = h >= 116;
    const headed = h >= 56; // (the faces are the last to go)
    const size = Math.floor(Math.max(16, Math.min((left - 24) / 5, h - (headed ? 28 : 2) - (withNote ? 38 : 0), 54)));
    const across = Math.min(left, size * 5 + 4 * 16);
    body = (
      <div className={cn('my-auto flex items-center gap-8', !side && 'justify-center')}>
        <div className="flex flex-col gap-1.5" style={{ width: side ? across : left }}>
          {headed && headline}
          {faces(size, side ? across : left, false)}
          {withNote && note}
        </div>
        {side && <Trail data={data} today={today} width={w - across - 32} height={Math.min(h - 2, 96)} />}
      </div>
    );
  } else {
    const split = w >= 560 && h >= 170;
    const left = split ? Math.min(330, w * 0.5) : w;
    const names = h >= 160 && left >= 144;
    const size = Math.floor(Math.min((left - (names ? 32 : 8)) / 5, h * 0.3, 64));
    const across = Math.min(left, size * 5 + 4 * 34);
    const used = 20 + 8 + size + (names ? 15 : 0) + 10 + 32;
    const rest = h - used - 14;
    const grid = weekGridSize(w);
    const weeks = monthGrid(today, localWeekStart());
    const monthly = 24 + 18 + weeks.length * 26;
    // the month in words goes under the calendar when there is room for both
    const words = w < 210 ? 98 : 78; // (its counts take two lines in a narrow box)
    const both = rest >= monthly + words;
    const spare = rest - grid.height - 24 - 14;
    const below: ReactNode =
      w >= 420 && rest >= grid.height + 24 ? (
        <>
          {!split && rest >= grid.height + 24 + 76 && <Month sum={sum} today={today} />}
          {split && spare >= 44 && <Trail data={data} today={today} width={w} height={Math.min(spare, 96)} />}
          {year(w)}
        </>
      ) : rest >= monthly ? (
        <>
          <Calendar
            data={data}
            today={today}
            weeks={weeks}
            day={day}
            onPick={(d) => setPicked(d === key ? null : d)}
            cell={Math.min(40, Math.floor((rest - 42 - (both ? words : 0)) / weeks.length))}
            width={Math.min(w, 380)}
          />
          {both && <Month sum={sum} today={today} />}
        </>
      ) : rest >= grid.height + 24 && w >= 200 ? (
        year(w)
      ) : rest >= 30 ? (
        <Trail data={data} today={today} width={w} height={Math.min(rest, 84)} />
      ) : null;
    body = (
      <div className={cn('flex min-h-full flex-col gap-3.5', below ? 'justify-between' : 'justify-center')}>
        <div className="flex shrink-0 items-stretch gap-8">
          <div className="flex min-w-0 flex-col gap-2" style={{ width: left }}>
            {headline}
            {faces(size, across, names)}
            <div style={{ width: split ? across : undefined }}>{note}</div>
          </div>
          {split && (
            <div className="flex min-w-0 flex-1 flex-col justify-center">
              <Month sum={sum} today={today} tall />
            </div>
          )}
        </div>
        {below}
      </div>
    );
  }

  return (
    <WidgetCard icon={meta.icon} title={meta.label}>
      <div data-mood="" className="flex min-h-full flex-1 flex-col">
        {body}
      </div>
    </WidgetCard>
  );
}

/** The last days as dots, higher for better: the shape of a fortnight at a glance. */
function Trail({ data, today, width, height }: { data: Moods; today: number; width: number; height: number }) {
  const count = Math.max(7, Math.min(60, Math.floor(width / 14)));
  const step = width / count;
  const r = Math.min(4.5, step * 0.34, height / 8);
  const y = (m: number) => r + 1 + ((5 - m) / 4) * (height - 2 * r - 2);
  const days = Array.from({ length: count }, (_, i) => today - count + 1 + i);
  const known = days.filter((n) => data.days[keyOf(n)]).length;
  return (
    <svg role="img" aria-label={`The last ${count} days, higher is better: ${known} noted.`} width={width} height={height} className="block shrink-0">
      {[5, 3, 1].map((m) => (
        <line key={m} x1={0} x2={width} y1={y(m)} y2={y(m)} stroke="var(--border)" strokeDasharray={m === 3 ? undefined : '2 4'} />
      ))}
      {days.map((n, i) => {
        const e = data.days[keyOf(n)];
        const x = i * step + step / 2;
        if (!e) return <circle key={n} cx={x} cy={y(3)} r={1.5} fill="var(--subtle-foreground)" />;
        return (
          <circle key={n} cx={x} cy={y(e.mood)} r={n === today ? r + 1 : r} fill={`var(--mood-${e.mood})`} stroke={`var(--mood-edge-${e.mood})`}>
            <title>{`${longDay(n)}: ${MOOD_NAME[e.mood]}${e.note ? `. ${e.note}` : ''}`}</title>
          </circle>
        );
      })}
    </svg>
  );
}

/** This month in a sentence and a bar. */
function Month({ sum, today, tall }: { sum: Summary; today: number; tall?: boolean }) {
  const name = sayDay(today, { month: 'long' });
  return (
    <div className="shrink-0">
      <p className={cn('truncate font-medium', tall ? 'text-base tracking-tight' : 'text-[13px]')}>
        {!sum.most
          ? `Nothing noted in ${name} yet`
          : sum.total < 3
            ? `${pluralize(sum.total, 'day')} noted in ${name}`
            : `Mostly ${lower(sum.most)} in ${name}`}
      </p>
      <div className={cn('mt-2 flex gap-0.5 overflow-hidden rounded-sm bg-muted', tall ? 'h-3' : 'h-2')} aria-hidden="true">
        {MOODS.filter((m) => sum.counts[m]).map((m) => (
          <span key={m} className="h-full" style={{ flexGrow: sum.counts[m], background: `var(--mood-${m})` }} />
        ))}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
        {MOODS.filter((m) => sum.counts[m]).map((m) => (
          <li key={m} className="flex items-center gap-1">
            <Face mood={m} size={14} />
            {tall && MOOD_NAME[m]}
            {!tall && <span className="sr-only">{MOOD_NAME[m]}</span>}
            <span className="tabular font-medium text-foreground">{sum.counts[m]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** This month's days as buttons: an earlier one can be filled in or corrected. */
function Calendar({
  data,
  today,
  weeks,
  day,
  onPick,
  cell,
  width,
}: {
  data: Moods;
  today: number;
  weeks: Array<Array<number | null>>;
  day: string;
  onPick: (day: string) => void;
  cell: number;
  width: number;
}) {
  const first = localWeekStart();
  return (
    <div className="mx-auto shrink-0" style={{ width }}>
      <p className="mb-1 h-5 text-[13px] font-medium leading-5">{sayDay(today, { month: 'long', year: 'numeric' })}</p>
      <div className="grid grid-cols-7">
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <span key={i} aria-hidden="true" className="h-[18px] text-center text-[11px] text-muted-foreground">
            {dayLetter((first + i) % 7)}
          </span>
        ))}
        {weeks.flat().map((n, i) => {
          // biome-ignore lint/suspicious/noArrayIndexKey: an empty corner of the month has nothing but its place
          if (n === null) return <span key={`x${i}`} style={{ height: cell }} />;
          const k = keyOf(n);
          const e = data.days[k];
          const said = `${longDay(n)}: ${e ? MOOD_NAME[e.mood] : 'nothing noted'}`;
          return (
            <button
              key={k}
              type="button"
              disabled={n > today}
              aria-pressed={k === day}
              aria-label={said}
              title={e?.note || undefined}
              onClick={() => onPick(k)}
              className="grid place-items-center disabled:cursor-default"
              style={{ height: cell }}
            >
              <span
                className={cn(
                  'tabular grid place-items-center rounded-sm text-[11px] leading-none',
                  !e && (n > today ? 'text-subtle-foreground' : 'bg-foreground/8 text-muted-foreground hover:bg-foreground/15'),
                  k === day && 'outline-2 outline-foreground outline-offset-1',
                )}
                style={{
                  width: Math.min(cell - 4, 32, Math.floor(width / 7) - 3),
                  height: cell - 4,
                  ...(e && { background: `var(--mood-${e.mood})`, color: `var(--mood-ink-${e.mood})` }),
                }}
              >
                {Number(k.slice(8))}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
