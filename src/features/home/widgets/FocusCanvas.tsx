import { Flame, Pause, Play, Timer } from 'lucide-react';
import { useMemo } from 'react';
import { Button } from '@/components/ui';
import { useWidgetPlace } from '@/features/home/canvas/frame';
import { clamp, minuteParts, weekdayLetter } from '@/features/home/widgets/canvasLogic';
import { FitText } from '@/features/home/widgets/FitText';
import { useRoom } from '@/features/home/widgets/useRoom';
import { OpenLink, WidgetCard } from '@/features/home/widgets/WidgetCard';
import { lastDays, streak } from '@/features/timer/stats';
import { PHASE_LABEL, useTimerStore } from '@/features/timer/store';
import { useCountdown } from '@/features/timer/useCountdown';
import { cn } from '@/lib/cn';
import { dayKey } from '@/lib/dayClock';
import { formatClock, formatMinutes, pluralize } from '@/lib/format';
import { useDayKey } from '@/lib/useDayKey';

const DEMO_MINUTES = [50, 25, 75, 100, 50, 0, 25, 75, 100, 50, 125, 75, 100, 75];

type Day = { key: string; letter: string; minutes: number };

/** Focus per day; today's bar in full colour. */
function Bars({ days, w, h }: { days: Day[]; w: number; h: number }) {
  const labels = h >= 56;
  const room = h - (labels ? 20 : 0);
  const top = Math.max(60, ...days.map((d) => d.minutes));
  const total = days.reduce((n, d) => n + d.minutes, 0);
  return (
    <div
      role="img"
      aria-label={`${formatMinutes(total)} of focus in the last ${days.length} days`}
      className="flex shrink-0 items-end justify-between"
      style={{ width: w, height: h }}
    >
      {days.map((d, i) => {
        const now = i === days.length - 1;
        return (
          <span key={d.key} className="flex flex-col items-center" title={formatMinutes(d.minutes)}>
            <span
              className={cn('rounded-sm', now ? 'bg-brand' : d.minutes ? 'bg-brand/35' : 'bg-muted')}
              style={{ width: clamp(6, Math.round((w / days.length) * 0.56), 34), height: Math.max(3, Math.round((d.minutes / top) * room)) }}
            />
            {labels && <span className={cn('mt-1 text-[11px] leading-4', now ? 'font-semibold text-foreground' : 'text-subtle-foreground')}>{d.letter}</span>}
          </span>
        );
      })}
    </div>
  );
}

/** Start, pause and go on, with the session's progress round it. */
function RoundButton({
  size,
  active,
  running,
  progress,
  label,
  onClick,
}: {
  size: number;
  active: boolean;
  running: boolean;
  progress: number;
  label: string;
  onClick: () => void;
}) {
  const Icon = running ? Pause : Play;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="group/play relative grid shrink-0 place-items-center rounded-full outline-offset-2 transition-transform active:scale-95"
      style={{ width: size, height: size }}
    >
      {/* built from round boxes rather than drawn, so that a style with square corners gets a square one */}
      {active && (
        <>
          <span
            aria-hidden="true"
            className="absolute inset-0 rounded-full"
            style={{ background: `conic-gradient(var(--brand) ${progress}turn, color-mix(in oklab, var(--brand) 22%, transparent) 0)` }}
          />
          <span aria-hidden="true" className="absolute inset-[3px] rounded-full bg-card" />
        </>
      )}
      <span
        className={cn(
          'relative grid place-items-center rounded-full bg-brand text-brand-foreground transition-[filter] group-hover/play:brightness-110',
          active ? 'size-[74%]' : 'size-[88%]',
        )}
      >
        <Icon aria-hidden="true" className={cn('size-[46%] fill-current', !running && 'translate-x-[6%]')} strokeWidth={1.5} />
      </span>
    </button>
  );
}

/** Focus on the custom Home: today's minutes, or the session that is running, which can be started and paused right here. */
export function FocusCanvas() {
  const { preview, title: titled } = useWidgetPlace();
  const { w, h } = useRoom();
  const today = useDayKey(); // today's bar becomes yesterday's at midnight
  const sessions = useTimerStore((s) => s.sessions);
  const start = useTimerStore((s) => s.start);
  const pause = useTimerStore((s) => s.pause);
  const intent = useTimerStore((s) => s.intent);
  const timer = useCountdown();
  const status = preview ? 'idle' : timer.status;
  const active = status !== 'idle';
  const running = status === 'running';

  // a year of sessions is worth going through when there is a new one, not with every second that is counted down
  // biome-ignore lint/correctness/useExhaustiveDependencies: the day decides which days are the last ones
  const { fortnight, count, days } = useMemo(() => {
    const last = lastDays(preview ? [] : sessions, DEMO_MINUTES.length);
    return {
      fortnight: last.map((d, i): Day => {
        const key = dayKey(d.date);
        return { key, letter: weekdayLetter(key), minutes: preview ? (DEMO_MINUTES[i] ?? 0) : d.minutes };
      }),
      count: preview ? 3 : (last.at(-1)?.sessions ?? 0),
      days: preview ? 5 : streak(sessions),
    };
  }, [preview, sessions, today]);
  const history = (n: number): Day[] => fortnight.slice(-n);
  const minutes = fortnight.at(-1)?.minutes ?? 0;

  const length = Math.round(timer.totalMs / 60_000);
  const phase = timer.phase;
  const label = running ? 'Pause' : active ? 'Continue' : phase === 'focus' || preview ? `Start ${preview ? 25 : length} min` : 'Start break';
  const press = () => {
    if (!preview) (running ? pause : start)();
  };

  const parts = minuteParts(minutes);
  const number = (nw: number, nh: number, max: number) => {
    const fit = active ? formatClock(timer.seconds) : parts.map((p) => p.join('')).join(' ');
    return (
      // measured by its shape, not its digits: the size stays put while the seconds run
      <FitText
        line
        display
        fit={fit.replace(/\d/g, '0')}
        w={nw}
        h={nh}
        min={w < 120 ? 12 : 16}
        max={max}
        leading={1}
        className={active && !running ? 'text-muted-foreground' : undefined}
      >
        {active
          ? fit
          : parts.map(([n, unit], i) => (
              <span key={unit} className={i > 0 ? 'ml-[0.16em]' : undefined}>
                {n}
                <span className="text-[0.55em] text-muted-foreground">{unit}</span>
              </span>
            ))}
      </FitText>
    );
  };
  const said = active
    ? status === 'paused'
      ? 'Paused'
      : phase === 'focus'
        ? intent.trim() || PHASE_LABEL.focus
        : PHASE_LABEL[phase]
    : count > 0
      ? `${pluralize(count, 'session')} today`
      : 'No sessions yet today';
  const flame = (short: boolean) => (
    <span
      className="inline-flex min-w-0 max-w-full items-center gap-1.5 text-[13px] text-muted-foreground"
      title={days > 0 ? `${pluralize(days, 'day')} in a row` : undefined}
    >
      <Flame className={cn('size-4 shrink-0', days > 0 && 'text-brand-text')} aria-hidden="true" />
      <span className="truncate">{days > 0 ? (short ? days : `${pluralize(days, 'day')} in a row`) : 'Start a streak'}</span>
    </span>
  );
  const link = <OpenLink to="timer" label="Timer" />;

  if (h < 104) {
    const round = clamp(34, Math.min(h - 4, w * 0.27), 64);
    const wide = w >= 420;
    const showWords = w >= 250;
    const bars = wide ? Math.min(260, Math.round(w * 0.34)) : 0;
    const nw = w - round - 12 - (showWords ? 130 : 0) - (bars ? bars + 24 : 0);
    return (
      <WidgetCard icon={Timer} title="Focus" action={link}>
        <div className="flex flex-1 items-center gap-3">
          <RoundButton size={round} active={active} running={running} progress={timer.progress} label={label} onClick={press} />
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {number(nw, Math.min(h, 60), 60)}
            {showWords && (
              <div className="min-w-0 flex-1 leading-tight">
                <p className="truncate text-[13px] text-muted-foreground" title={said}>
                  {said}
                </p>
                {h >= 40 && <div className="mt-0.5">{flame(false)}</div>}
              </div>
            )}
          </div>
          {bars > 0 && <Bars days={history(wide && w >= 560 ? 14 : 7)} w={bars} h={h} />}
        </div>
      </WidgetCard>
    );
  }

  const small = w < 160; // the button alone fills the last line
  const side = w >= 280 && w > h * 0.9;
  const left = side ? Math.round(w * (w >= 480 ? 0.44 : 0.5)) : w;
  const body = h - 28 - 14; // above the button
  const bars = side ? { w: w - left - 16, h: Math.min(body, 340) } : h >= 210 ? { w, h: Math.min(Math.round(h * 0.36), 220) } : null;
  const numberH = side ? body - 24 : body - 24 - (bars ? bars.h + 14 : 0);
  return (
    <WidgetCard icon={Timer} title="Focus" action={link}>
      <div className="flex flex-1 flex-col justify-between">
        <div className={cn('flex', side ? 'items-end justify-between' : 'flex-1 flex-col justify-between pb-3.5')} style={side ? { height: body } : undefined}>
          <div className={side ? 'self-start' : undefined} style={{ width: left }}>
            {number(left, numberH, 200)}
            <p className="mt-1 truncate text-[13px] leading-5 text-muted-foreground" title={said}>
              {said}
            </p>
          </div>
          {bars && <Bars days={history(bars.w >= 300 ? 14 : 7)} w={bars.w} h={bars.h} />}
        </div>
        <div className="flex h-7 items-center justify-between gap-2">
          {small ? null : active ? (
            <span
              role="progressbar"
              aria-label="Session"
              aria-valuenow={Math.round(timer.progress * 100)}
              className="h-1.5 min-w-8 flex-1 overflow-hidden rounded-full bg-brand/20"
            >
              <span className="block h-full rounded-full bg-brand" style={{ width: `${timer.progress * 100}%` }} />
            </span>
          ) : (
            <span className="min-w-0">{(days > 0 || w >= 260) && flame(w < 260)}</span>
          )}
          <span className={cn('flex items-center gap-1', small && 'w-full')}>
            {!titled && w >= 200 && link}
            <Button variant={running ? 'soft' : 'primary'} size="sm" onClick={press} aria-label={label} className={small ? 'w-full px-1' : undefined}>
              {w >= 110 && (running ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />)}
              {small && !active ? 'Start' : label}
            </Button>
          </span>
        </div>
      </div>
    </WidgetCard>
  );
}
