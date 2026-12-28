import { Check, Play, Square } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useRef } from 'react';
import { useMotionOff } from '@/components/omnibox/useMotionOff';
import { Button, IconButton } from '@/components/ui';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { cn } from '@/lib/cn';
import { dayKey } from '@/lib/dayClock';
import { formatClock, pluralize } from '@/lib/format';
import { useDayKey } from '@/lib/useDayKey';
import { useWidgetData } from '../../data';
import { useWidgetPlace } from '../../frame';
import type { WidgetProps } from '../../types';
import './breathe.css';
import { useRoom } from '../habits/useRoom';
import { type Breathed, blobPath, clean, credit, LENGTHS, momentAt, PATTERN_IDS, PATTERNS, type PatternId, sessionSeconds, todayWords, WORDS } from './logic';
import { meta } from './meta';
import { useSession } from './useSession';

const DEMO: Breathed = { days: { [dayKey()]: 180 } };
const LAYERS = [
  { id: 'halo', seed: 0.4, from: 0.6, to: 0.93, wobble: 0.07 },
  { id: 'body', seed: 2.2, from: 0.5, to: 0.78, wobble: 0.06 },
  { id: 'core', seed: 4.1, from: 0.42, to: 0.62, wobble: 0.045 },
] as const;
/** The shape at rest: a nearly full breath, which also is what it stays at when animations are off. */
const REST = 0.88;
const HALF = 50;

const layerPath = (l: (typeof LAYERS)[number], air: number, t: number): string => blobPath(HALF * 0.93 * (l.from + (l.to - l.from) * air), t, l.seed, l.wobble);

export default function Widget({ id, config, setConfig }: WidgetProps<{ pattern: PatternId; minutes: string }>) {
  const { pattern, minutes } = config;
  const { preview } = useWidgetPlace();
  const { w, h } = useRoom();
  const still = useMotionOff();
  const today = useDayKey();
  const [data, save] = useWidgetData(id, clean, DEMO);
  const total = sessionSeconds(pattern, Number(minutes));
  const paths = useRef<Array<SVGPathElement | null>>([]);

  const draw = useCallback((air: number, t: number) => {
    LAYERS.forEach((l, i) => {
      paths.current[i]?.setAttribute('d', layerPath(l, air, t));
    });
  }, []);
  const { status, t, start, stop, pause, resume } = useSession(
    total,
    still,
    (now) => draw(momentAt(pattern, now).air, now),
    (seconds) => save((s) => credit(s, dayKey(), seconds)),
  );
  useEffect(() => {
    if (status === 'idle' || status === 'done' || still) draw(REST, 0);
  }, [status, still, draw]);
  // another pattern or length is another session
  // biome-ignore lint/correctness/useExhaustiveDependencies: it is the change of either that ends the old one
  useEffect(() => {
    if (status !== 'idle') stop();
  }, [pattern, total]);

  const active = status === 'running' || status === 'paused';
  const moment = momentAt(pattern, t);
  const { name, count } = PATTERNS[pattern];
  const said = pluralize(Number(minutes), 'minute');
  const breathed = todayWords(data.days[today] ?? 0);

  // ── the shape, which is also the main button ───────────────────────────────
  const shape = (size: number, inside: ReactNode) => {
    const r = HALF - 1.5;
    const round = 2 * Math.PI * r;
    return (
      <button
        type="button"
        data-breath=""
        data-air={active ? moment.kind : undefined}
        aria-label={
          status === 'running'
            ? 'Pause'
            : status === 'paused'
              ? 'Go on'
              : `${status === 'done' ? 'Again' : 'Start'}: ${said} of ${name.toLowerCase()} breathing`
        }
        onClick={() => (preview ? undefined : status === 'running' ? pause() : status === 'paused' ? resume() : start())}
        className="relative grid shrink-0 place-items-center rounded-full"
        style={{ width: size, height: size }}
      >
        <svg viewBox="-50 -50 100 100" width={size} height={size} className="absolute inset-0 block" aria-hidden="true">
          {LAYERS.map((l, i) => (
            <path
              key={l.id}
              ref={(el) => {
                paths.current[i] = el;
              }}
              data-breath-layer={l.id}
              vectorEffect="non-scaling-stroke"
              d={INITIAL[i]}
            />
          ))}
          {active && (
            <>
              <circle r={r} fill="none" stroke="var(--border)" strokeWidth={1.2} />
              <circle
                data-breath-ring=""
                r={r}
                fill="none"
                stroke="var(--brand-text)"
                strokeWidth={1.6}
                strokeLinecap="round"
                strokeDasharray={round}
                strokeDashoffset={round * (1 - Math.min(1, t / total))}
                transform="rotate(-90)"
              />
            </>
          )}
        </svg>
        <span data-breath-text="" className="relative flex flex-col items-center text-foreground">
          {inside}
        </span>
      </button>
    );
  };
  /** The seconds of this phase as pegs, for when nothing moves (and a second way to read the count when it does). */
  const pegs = (width: number) => (
    <span aria-hidden="true" className={cn('flex', width < 80 ? 'gap-0.5' : 'gap-1')} style={{ width }}>
      {Array.from({ length: moment.seconds }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the pegs are their positions
        <span key={i} className={cn('h-1 flex-1 rounded-full', i <= moment.seconds - moment.left ? 'bg-current' : 'bg-current opacity-25')} />
      ))}
    </span>
  );
  const word = status === 'paused' ? 'Paused' : WORDS[moment.kind];
  const digit = (size: number) =>
    status === 'paused' ? (
      <Play className="fill-current" style={{ width: size * 0.62, height: size }} aria-hidden="true" />
    ) : (
      <span data-display="" className="tabular font-light leading-none tracking-tighter" style={{ fontSize: size }}>
        {moment.left}
      </span>
    );
  /** Inside the shape: only the count while it breathes, since a word would stick out of it on every out-breath. */
  const core = (size: number, withPegs: boolean): ReactNode => {
    const text = { fontSize: Math.max(12, Math.min(20, size * 0.085)) };
    if (active)
      return (
        <>
          {digit(Math.max(20, Math.min(84, size * 0.25)))}
          {still && withPegs && status === 'running' && <span className="mt-1.5">{pegs(Math.min(90, size * 0.36))}</span>}
        </>
      );
    const Icon = status === 'done' ? Check : Play;
    const glyph = Math.min(32, Math.max(14, size * 0.17));
    return (
      <>
        <Icon className={status === 'done' ? '' : 'fill-current'} style={{ width: glyph, height: glyph }} aria-hidden="true" />
        {size >= 76 && (
          <span className="mt-1 whitespace-nowrap font-medium leading-tight" style={text}>
            {status === 'done' ? 'Again' : 'Start'}
          </span>
        )}
      </>
    );
  };

  // ── what stands beside or under it ─────────────────────────────────────────
  const lengths = (room: number) => (
    <fieldset className="flex items-center gap-0.5" aria-label="Minutes">
      {LENGTHS.map((m) => (
        <button
          key={m}
          type="button"
          aria-pressed={m === minutes}
          aria-label={pluralize(Number(m), 'minute')}
          onClick={() => {
            setConfig({ minutes: m });
            if (status === 'done') stop();
          }}
          className={cn(
            'tabular h-7 rounded-md text-[13px] transition-colors',
            room < 126 ? 'min-w-6' : 'min-w-7 px-1.5',
            m === minutes ? 'bg-brand-soft font-semibold text-brand-text' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
          )}
        >
          {m}
        </button>
      ))}
      {room >= 156 && (
        <span aria-hidden="true" className="pl-1 text-xs text-muted-foreground">
          min
        </span>
      )}
    </fieldset>
  );
  /** Time left and Stop; the phase takes the place of the time where it has no line of its own. */
  const running = (named: boolean) => (
    <div className="flex items-center gap-2">
      {named ? (
        <span className="tabular whitespace-nowrap text-xs text-muted-foreground">{formatClock(Math.ceil(total - t))} left</span>
      ) : (
        <span className="min-w-20 whitespace-nowrap text-right text-sm font-medium">{word}</span>
      )}
      <Button size="sm" variant="secondary" onClick={stop}>
        <Square className="fill-current" />
        Stop
      </Button>
    </div>
  );
  const swap = (
    <button
      type="button"
      title="Another pattern"
      onClick={() => {
        setConfig({ pattern: PATTERN_IDS[(PATTERN_IDS.indexOf(pattern) + 1) % PATTERN_IDS.length] as PatternId });
      }}
      className="min-h-6 max-w-full truncate rounded-sm px-1 text-xs text-muted-foreground hover:text-foreground"
    >
      <span className="sr-only">Pattern: </span>
      <span className="font-medium text-foreground">{name}</span> {count}
    </button>
  );

  let body: ReactNode;
  if (w >= 250 && w > h * 1.45) {
    const size = Math.min(h - 2, 340, w * 0.5, w - 24 - 146); // (the words need 146px)
    const beside = Math.min(250, w - size - 24);
    const low = h < 104;
    const title = Math.max(18, Math.min(36, h * 0.16, beside / 7));
    body = (
      <div className="m-auto flex w-full max-w-[640px] items-center justify-center gap-6">
        {shape(size, core(size, false))}
        <div className={cn('flex min-w-0 flex-col items-start', low ? 'gap-1.5' : 'gap-3')} style={{ width: beside }}>
          {active && h < 68 ? (
            running(false)
          ) : active ? (
            <>
              <p className="whitespace-nowrap font-medium leading-tight tracking-tight" style={{ fontSize: title }}>
                {word}
              </p>
              <span className="text-brand-text">{pegs(Math.min(170, w - size - 30))}</span>
              {running(true)}
            </>
          ) : (
            <>
              <div className="w-full min-w-0">
                {h >= 84 && (
                  <p className="truncate font-medium leading-tight tracking-tight" style={{ fontSize: title }}>
                    {status === 'done' ? 'Well breathed' : 'Take a moment'}
                  </p>
                )}
                {h >= 60 && <div className="-ml-1">{swap}</div>}
              </div>
              {lengths(beside)}
            </>
          )}
        </div>
      </div>
    );
  } else {
    const foot = h >= 146;
    const head = h >= 210;
    const size = Math.floor(Math.min(w, h - (foot ? 38 : active ? 20 : 0) - (head ? 30 : 0), 420));
    body = (
      <div className="relative m-auto flex w-full flex-col items-center">
        {head && (
          <div className="mb-1.5 flex h-6 max-w-full items-center justify-center gap-1 text-xs text-muted-foreground">
            {active ? <span className="text-base font-medium text-foreground">{word}</span> : status === 'done' ? <span>Well breathed. {breathed}</span> : swap}
          </div>
        )}
        {shape(size, core(size, true))}
        {foot && <div className="mt-2.5 flex h-7 items-center">{active ? running(head) : w >= 104 && lengths(w)}</div>}
        {!foot && active && <p className="mt-0.5 h-[18px] whitespace-nowrap text-[13px] font-medium leading-[18px]">{word}</p>}
        {!foot && active && (
          <span className="absolute right-0 bottom-0">
            <IconButton label="Stop" size="icon-xs" variant="secondary" tooltip={false} onClick={stop}>
              <Square className="fill-current" />
            </IconButton>
          </span>
        )}
      </div>
    );
  }

  return (
    <WidgetCard
      icon={meta.icon}
      title={meta.label}
      action={breathed && w >= 170 ? <span className="tabular whitespace-nowrap text-xs text-muted-foreground">{breathed}</span> : undefined}
    >
      {body}
      <span className="sr-only" role="status">
        {status === 'running' ? `${WORDS[moment.kind]}, ${moment.seconds}` : status === 'paused' ? 'Paused' : status === 'done' ? `Done. ${said}.` : ''}
      </span>
    </WidgetCard>
  );
}
const INITIAL = LAYERS.map((l) => layerPath(l, REST, 0));
