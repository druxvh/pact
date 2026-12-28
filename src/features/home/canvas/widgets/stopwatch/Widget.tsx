import { ArrowDown, ArrowUp, Check, Flag, Hourglass, Minus, Pause, Play, Plus, RotateCcw, Timer } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { useMotionOff } from '@/components/omnibox/useMotionOff';
import { Button, IconButton, Segmented } from '@/components/ui';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { cn } from '@/lib/cn';
import { isImeEvent } from '@/lib/hotkeys';
import { useAppearanceStore } from '@/store/useAppearanceStore';
import { useWidgetData } from '../../data';
import { useBody, useWidgetPlace } from '../../frame';
import type { WidgetProps } from '../../types';
import {
  addMinute,
  type Countdown,
  clean,
  type Data,
  DEMO,
  elapsed,
  lap,
  lapList,
  NEW_WATCH,
  PRESETS,
  parseLength,
  pauseTimer,
  pauseWatch,
  phaseOf,
  remaining,
  resetTimer,
  setLength,
  startTimer,
  startWatch,
  stepPreset,
  timerText,
  type Watch,
  watchText,
} from './logic';
import { meta } from './meta';
import { ringAt } from './ring';

/** The time while something runs and the page is visible: every frame, or (`every`) at each full step counted from `anchor`. */
function useTicking(on: boolean, every: number | null, anchor: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let frame = 0;
    let timer: number | undefined;
    const stop = () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
    const tick = () => {
      stop();
      const t = Date.now();
      setNow(t);
      if (!on || document.hidden) return;
      if (every === null) frame = requestAnimationFrame(tick);
      else timer = window.setTimeout(tick, every - ((((t - anchor) % every) + every) % every) + 8);
    };
    tick();
    document.addEventListener('visibilitychange', tick);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', tick);
    };
  }, [on, every, anchor]);
  return now;
}

function WatchDigits({ watch, size }: { watch: Watch; size: number }) {
  const still = useMotionOff();
  const on = watch.since !== null;
  // with animations off the hundredths rest until it is stopped
  const now = useTicking(on, still ? 1000 : null, (watch.since ?? 0) - watch.before);
  const [main, part] = watchText(elapsed(watch, now));
  const long = main.length > 5;
  const px = long ? size * 0.68 : size;
  return (
    <span
      role="timer"
      aria-label="Stopwatch"
      data-display
      className="tabular block whitespace-nowrap font-light leading-none tracking-tighter"
      style={{ fontSize: px }}
    >
      {main}
      {!(on && still) && (
        <span className="text-muted-foreground" style={{ fontSize: Math.max(12, px * 0.52), letterSpacing: 0 }}>
          .{part}
        </span>
      )}
    </span>
  );
}

function LapRow({ n, time, note, mark, words, wide }: { n: number; time: number; note: string; mark: 'best' | 'worst' | null; words: boolean; wide: boolean }) {
  const [main, part] = watchText(time);
  return (
    <li className="tabular flex h-6 items-center gap-2 text-xs">
      <span className="w-6 shrink-0 text-muted-foreground">{n}</span>
      <span className="font-medium">
        {main}.{part}
      </span>
      {mark && (
        <span className={cn('flex items-center gap-0.5 text-[11px] font-medium', mark === 'best' ? 'text-success-text' : 'text-destructive-text')}>
          {mark === 'best' ? <ArrowUp className="size-3" aria-hidden="true" /> : <ArrowDown className="size-3" aria-hidden="true" />}
          <span className={words ? undefined : 'sr-only'}>{mark === 'best' ? 'Fastest' : 'Slowest'}</span>
        </span>
      )}
      {wide && <span className="ml-auto text-muted-foreground">{note}</span>}
    </li>
  );
}

/** The chosen length, which is also where another one is typed. */
function LengthInput({
  total,
  size,
  start,
  onSet,
  onStart,
}: {
  total: number;
  size: number;
  start: boolean;
  onSet: (ms: number) => void;
  onStart: (ms: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? timerText(total);
  const wrong = draft !== null && draft.trim() !== '' && parseLength(draft) === null;
  /** Enter and Escape leave the box themselves; the blur that follows must not save a second time. */
  const settled = useRef(false);
  const leave = (el: HTMLInputElement) => {
    settled.current = true;
    setDraft(null);
    el.blur();
  };
  return (
    <input
      aria-label="Length, minutes and seconds"
      aria-invalid={wrong || undefined}
      title="Type a length, such as 7 or 2:30"
      inputMode="text"
      autoComplete="off"
      data-display
      maxLength={8}
      value={text}
      onFocus={(e) => {
        settled.current = false;
        e.currentTarget.select();
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        const ms = !settled.current && draft !== null ? parseLength(draft) : null;
        if (ms) onSet(ms);
        setDraft(null);
      }}
      onKeyDown={(e) => {
        if (isImeEvent(e.nativeEvent)) return;
        if (e.key === 'Enter') {
          const ms = draft === null ? total : parseLength(draft);
          if (!ms) return;
          leave(e.currentTarget);
          onStart(ms);
        } else if (e.key === 'Escape') {
          e.stopPropagation();
          leave(e.currentTarget);
        }
      }}
      className={cn(
        'tabular block rounded-md border-0 bg-transparent p-0 font-light leading-none tracking-tighter outline-none transition-colors hover:bg-accent focus:bg-accent',
        !start && 'text-center',
        wrong && 'text-destructive-text',
      )}
      style={{ fontSize: text.length > 5 ? size * 0.7 : size, height: size * 1.12, width: `min(100%, ${size * 3.3}px)` }}
    />
  );
}

function TimerDigits({ timer, size, bar, start, onEnd }: { timer: Countdown; size: number; bar: boolean; start: boolean; onEnd: () => void }) {
  const running = timer.ends !== null;
  const now = useTicking(running && Date.now() < (timer.ends ?? 0), 1000, timer.ends ?? 0);
  const phase = phaseOf(timer, now);
  const left = remaining(timer, now);
  const done = phase === 'done';
  const text = done ? 'Time’s up' : timerText(left);
  // (timers stand still while a computer sleeps: these digits may notice the end long before the timeout set for it)
  useEffect(() => {
    if (done) onEnd();
  }, [done, onEnd]);
  return (
    <div className={cn('flex w-full flex-col gap-2', !start && 'items-center')}>
      <span
        role="timer"
        aria-label="Time left"
        // (a display face of dots or stencils can't be read this small as words)
        data-display={done && size < 54 ? undefined : ''}
        className={cn(
          'tabular block whitespace-nowrap font-light leading-none tracking-tighter',
          phase === 'done' && 'motion-safe:animate-pulse text-brand-text',
          phase === 'paused' && 'text-muted-foreground',
        )}
        style={{ fontSize: done ? Math.max(18, size * 0.55) : text.length > 5 ? size * 0.7 : size }}
      >
        {text}
      </span>
      {bar && (
        <span
          aria-hidden="true"
          className="block h-1.5 w-full max-w-80 overflow-hidden rounded-full"
          style={{ background: 'color-mix(in oklab, var(--foreground) 14%, transparent)' }}
        >
          <span
            className={cn('block h-full origin-left rounded-full bg-brand', phase === 'running' && 'transition-transform duration-1000 ease-linear')}
            style={{ transform: `scaleX(${phase === 'done' ? 1 : Math.min(1, left / timer.span)})` }}
          />
        </span>
      )}
    </div>
  );
}

const MODES = { watch: 'Stopwatch', timer: 'Timer' } as const;

export default function Widget({ id }: WidgetProps) {
  const { preview } = useWidgetPlace();
  const grind = useAppearanceStore((s) => s.style === 'grind'); // its capitals are wider
  const body = useBody();
  // (Grind's border is a pixel thicker on every side than the frame reckons with)
  const [w, h] = [body.w - 2, body.h - 2];
  const [data, setData] = useWidgetData<Data>(id, clean, DEMO);
  const { mode, watch, timer } = data;
  const onWatch = (f: (x: Watch, now: number) => Watch) => setData((d) => ({ ...d, watch: f(d.watch, Date.now()) }));
  const onTimer = (f: (x: Countdown, now: number) => Countdown) => setData((d) => ({ ...d, timer: f(d.timer, Date.now()) }));

  // the end of a countdown changes the buttons, in every tab and whichever side is showing
  const { ends } = timer;
  const [, ended] = useState(0);
  const again = useCallback(() => ended((n) => n + 1), []);
  const phase = phaseOf(timer, Date.now());
  const over = phase === 'done';
  // biome-ignore lint/correctness/useExhaustiveDependencies: `over` rings at once when the end is noticed before the timers are (ringAt rings only once)
  useEffect(() => {
    if (ends === null || preview) return;
    const timeout = window.setTimeout(again, Math.min(2 ** 31 - 1, Math.max(0, ends - Date.now()) + 10));
    document.addEventListener('visibilitychange', again);
    const cancel = ringAt(id, ends);
    return () => {
      window.clearTimeout(timeout);
      document.removeEventListener('visibilitychange', again);
      cancel();
    };
  }, [ends, id, preview, again, over]);

  const laps = mode === 'watch' && watch.laps.length > 0;
  // three shapes: digits over a row of icons; everything in one line; or the full thing, with the laps under it or beside it
  const small = h < 130 || (w < 200 && h < 170);
  const flat = small && w >= 330;
  const beside = !small && w >= 460 && laps;
  const main = beside ? w - 250 : w;
  const chips = mode === 'timer' && phase === 'ready' && (flat ? w >= 480 : !small && h >= 150 && main >= 190);
  const bar = mode === 'timer' && phase !== 'ready' && (flat ? h >= 70 : !small || h >= 84);
  const tabs = small ? 0 : 38;
  const buttons = small ? 28 : 32;
  const room = flat ? h - (bar ? 14 : 0) : h - tabs - buttons - 10 - (chips ? 34 : 0) - (bar ? 14 : 0);
  // the digits give way to the laps once there is room for a few
  const lapsH = !small && laps && !beside ? (room >= 128 ? Math.max(82, room * 0.58) : room >= 72 ? 32 : 0) : 0;
  const size = Math.round(
    Math.max(Math.min(22, main * 0.215), Math.min(flat ? w * 0.11 : main * (mode === 'watch' ? 0.215 : 0.3), (room - lapsH) * 0.86, 120)),
  );
  const flatLaps = flat && laps ? w - size * 3.9 - 100 - 40 : 0;

  const swap = (to: Data['mode']) => setData((d) => ({ ...d, mode: to }));
  const other = mode === 'watch' ? 'timer' : 'watch';
  const running = mode === 'watch' ? watch.since !== null : phase === 'running';

  /** An icon where there is little room, words where there is some. */
  const icons = small || main < (mode === 'timer' ? 250 : 190) * (grind ? 1.16 : 1); // (a running timer has three buttons, a stopwatch two at most)
  /** The main button is the same one whatever it does next, so it keeps the focus. */
  const act = (label: string, icon: ReactNode, onClick: () => void, primary = false, word = label) =>
    icons ? (
      <IconButton key={primary ? 'main' : label} size="icon-sm" tooltip={false} variant={primary ? 'primary' : 'secondary'} label={label} onClick={onClick}>
        {icon}
      </IconButton>
    ) : (
      <Button key={primary ? 'main' : label} size="md" variant={primary ? 'primary' : 'secondary'} aria-label={label} onClick={onClick}>
        {icon}
        {word}
      </Button>
    );

  const controls =
    mode === 'watch' ? (
      <>
        {running
          ? act('Pause', <Pause />, () => onWatch(pauseWatch), true)
          : act(watch.before > 0 ? 'Resume' : 'Start', <Play />, () => onWatch(startWatch), true)}
        {running ? act('Lap', <Flag />, () => onWatch(lap)) : watch.before > 0 ? act('Reset', <RotateCcw />, () => onWatch(() => NEW_WATCH)) : null}
      </>
    ) : phase === 'ready' ? (
      <>
        {small && (
          <IconButton size="icon-sm" tooltip={false} variant="secondary" label="Shorter" onClick={() => onTimer((t) => setLength(t, stepPreset(t.total, -1)))}>
            <Minus />
          </IconButton>
        )}
        {act('Start', <Play />, () => onTimer(startTimer), true)}
        {small && (
          <IconButton size="icon-sm" tooltip={false} variant="secondary" label="Longer" onClick={() => onTimer((t) => setLength(t, stepPreset(t.total, 1)))}>
            <Plus />
          </IconButton>
        )}
      </>
    ) : (
      <>
        {phase === 'running' && act('Pause', <Pause />, () => onTimer(pauseTimer), true)}
        {phase === 'paused' && act('Resume', <Play />, () => onTimer(startTimer), true)}
        {phase === 'done' && act('Done', <Check />, () => onTimer(resetTimer), true)}
        {phase !== 'done' && act('Reset', <RotateCcw />, () => onTimer(resetTimer))}
        {phase !== 'paused' && act('Add a minute', <Plus />, () => onTimer(addMinute), false, '1 min')}
      </>
    );

  const digits =
    mode === 'watch' ? (
      <WatchDigits watch={watch} size={size} />
    ) : phase === 'ready' ? (
      <LengthInput
        total={timer.total}
        size={size}
        start={flat}
        onSet={(ms) => onTimer((t) => setLength(t, ms))}
        onStart={(ms) => onTimer((t, now) => startTimer(setLength(t, ms), now))}
      />
    ) : (
      <TimerDigits timer={timer} size={size} bar={bar} start={flat} onEnd={again} />
    );

  const presets = (
    <fieldset className="flex shrink-0 items-center justify-center gap-1" style={{ height: 26 }}>
      <legend className="sr-only">Minutes</legend>
      {PRESETS.map((m) => (
        <button
          key={m}
          type="button"
          aria-label={`${m} ${m === 1 ? 'minute' : 'minutes'}`}
          aria-pressed={timer.total === m * 60_000}
          onClick={() => onTimer((t) => setLength(t, m * 60_000))}
          className={cn(
            'tabular h-6 min-w-8 rounded-md px-1.5 text-xs font-medium transition-colors',
            timer.total === m * 60_000
              ? 'bg-brand-soft text-brand-text ring-1 ring-brand/50 ring-inset'
              : 'text-muted-foreground hover:bg-accent hover:text-foreground',
          )}
        >
          {m}m
        </button>
      ))}
    </fieldset>
  );

  const all = lapList(watch.laps);
  const lapRoom = flat ? flatLaps - 17 : beside ? w - main - 45 : w;
  /** The longest time in the list: the last lap's total. */
  const digitsW = watchText(all[0]?.total ?? 0).join('.').length * 6.8;
  const list = (height: number) => (
    // (a list that scrolls can be reached and scrolled with the keyboard)
    <ul aria-label="Laps" tabIndex={all.length * 24 > height ? 0 : undefined} className="overflow-y-auto" style={{ height }}>
      {all.map((l) => (
        <LapRow
          key={l.n}
          n={l.n}
          time={l.time}
          mark={l.mark}
          note={watchText(l.total).join('.')}
          words={lapRoom >= 98 + digitsW}
          wide={lapRoom >= 106 + 2 * digitsW}
        />
      ))}
    </ul>
  );
  const done = mode === 'timer' && phase === 'done';
  const swapButton = (
    <IconButton size="icon-sm" tooltip={false} label={`Switch to ${MODES[other].toLowerCase()}`} onClick={() => swap(other)}>
      {other === 'timer' ? <Hourglass /> : <Timer />}
    </IconButton>
  );

  return (
    <WidgetCard icon={meta.icon} title={meta.label}>
      <span className="sr-only" role="status">
        {done ? 'Time is up' : ''}
      </span>
      {flat ? (
        // (clipped: a font's box is taller than its digits, and would let the card scroll by a few empty pixels)
        <div className="flex h-full items-center justify-between gap-4 overflow-clip">
          <div className="min-w-0" style={{ width: size * 3.9 }}>
            {digits}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {chips && presets}
            {controls}
            {swapButton}
          </div>
          {flatLaps >= 150 && (
            <div className="border-l pl-4" style={{ width: flatLaps }}>
              {list(Math.floor(h / 24) * 24)}
            </div>
          )}
        </div>
      ) : (
        <div className="flex h-full gap-6">
          <div className="flex h-full min-w-0 flex-col items-center" style={{ width: main }}>
            {!small && (
              <div className="flex w-full shrink-0 items-start justify-center" style={{ height: tabs }}>
                <Segmented
                  size="sm"
                  aria-label="Mode"
                  value={mode}
                  onValueChange={swap}
                  options={[
                    { value: 'watch', label: main < 190 ? <Timer /> : MODES.watch, ariaLabel: MODES.watch },
                    { value: 'timer', label: main < 190 ? <Hourglass /> : MODES.timer, ariaLabel: MODES.timer },
                  ]}
                />
              </div>
            )}
            <div className="flex min-h-0 w-full flex-1 flex-col items-center justify-center">
              <div
                className="flex w-full min-h-0 items-center justify-center"
                style={small ? { flex: 1 } : { height: Math.min(room - lapsH, size * 1.5) + (bar ? 14 : 0) + 10 }}
              >
                {digits}
              </div>
              {chips && <div className="mb-2">{presets}</div>}
              {/* (up to four icons with the switch, else three; a small box with large text has no room for them at full size) */}
              <div className="flex shrink-0 items-center justify-center gap-1.5" style={{ height: buttons, zoom: Math.min(1, w / (small ? 130 : 96)) }}>
                {controls}
                {small && swapButton}
              </div>
              {lapsH > 0 && (
                <div className="mt-2 w-full shrink-0 border-t pt-1" style={{ height: lapsH - 8 }}>
                  {list(lapsH - 13)}
                </div>
              )}
            </div>
          </div>
          {beside && <div className="min-w-0 flex-1 border-l pl-5">{list(h)}</div>}
        </div>
      )}
    </WidgetCard>
  );
}
