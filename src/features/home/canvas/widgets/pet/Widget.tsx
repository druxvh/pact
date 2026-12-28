import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMotionOff } from '@/components/omnibox/useMotionOff';
import { Button } from '@/components/ui';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { useKanbanStore } from '@/features/kanban/store';
import { useTimerStore } from '@/features/timer/store';
import { cn } from '@/lib/cn';
import { useDayKey } from '@/lib/useDayKey';
import { useWidgetData } from '../../data';
import { useBody, useWidgetPlace } from '../../frame';
import type { WidgetProps } from '../../types';
import { bondOf, clean, countOn, DEMO, earn, feed, finishedDays, isNight, line, MOOD_LABEL, moodOf, nameOf, pat, pixelSize, poseOf } from './logic';
import { meta } from './meta';
import { Room } from './Room';
import { Sprite } from './Sprite';
import { compose, H, HEART, type Kind, TREAT, W } from './sprites';
import './pet.css';

type Config = { kind: Kind; name: string; talks: boolean };

/** Runs `fn` every `ms` while the page is looked at, and when it is looked at again after longer than that. */
function useWhileVisible(fn: () => void, ms: number, on: boolean) {
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => {
    if (!on) return;
    let t: ReturnType<typeof setInterval> | undefined;
    let last = Date.now();
    const go = () => {
      last = Date.now();
      latest.current();
    };
    const sync = () => {
      clearInterval(t);
      t = document.hidden ? undefined : setInterval(go, ms);
      if (t && Date.now() - last >= ms) go();
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [ms, on]);
}

/** Tail positions in turn; a dog has fewer thoughts between wags. */
const WAGS: Record<Kind, readonly (0 | 1 | 2)[]> = {
  cat: [0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 2, 2, 0, 0],
  dog: [0, 1, 0, 2, 0, 1, 0, 2, 0, 0, 0, 0, 0, 0],
  blob: [0],
};

export default function Widget({ id, config }: WidgetProps<Config>) {
  const { kind, talks } = config;
  const { preview } = useWidgetPlace();
  const body = useBody();
  const [w, h] = [body.w - 2, body.h - 2]; // Grind's frame is 2px thick
  const still = useMotionOff();
  const [data, setData] = useWidgetData(id, clean, DEMO);

  // ── what it knows about the day ──
  const today = useDayKey();
  const sessions = useTimerStore((s) => s.sessions);
  const focusing = useTimerStore((s) => s.status === 'running' && s.phase === 'focus');
  const tasks = useKanbanStore((s) => s.tasks);
  const days = useMemo(() => finishedDays(sessions, tasks), [sessions, tasks]);
  const [now, setNow] = useState(Date.now);
  useWhileVisible(() => setNow(Date.now()), 60_000, !preview);
  const done = preview ? 1 : countOn(days, today);

  // ── what it is doing ──
  const [act, setAct] = useState<{ what: 'pat' | 'eat'; n: number } | null>(null);
  const [says, setSays] = useState<string | null>(null);
  const [awake, setAwake] = useState(false);
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const later = useCallback((key: string, fn: () => void, ms: number) => {
    clearTimeout(timers.current[key]);
    timers.current[key] = setTimeout(fn, ms);
  }, []);
  useEffect(() => () => Object.values(timers.current).forEach(clearTimeout), []);
  const say = useCallback(
    (text: string, ms = 5000) => {
      setSays(text);
      later('says', () => setSays(null), ms);
    },
    [later],
  );

  const hour = preview ? 14 : new Date(now).getHours();
  const night = isNight(hour);
  const mood = moodOf({ hour, focusing: !preview && focusing, done, ate: data.ate, now });
  const asleep = mood === 'sleepy' && !awake;
  const pose = asleep && !act ? 'sleep' : poseOf(mood === 'sleepy' ? 'content' : mood, act?.what ?? null);

  const jar = useRef(data.jar);
  useEffect(() => {
    if (preview) return;
    const next = earn(data, days, today);
    if (next !== data) setData((d) => earn(d, days, today));
    if (next.jar > jar.current && data.day && talks) say(line(kind, 'treat', 0), 7000);
    jar.current = next.jar;
  }, [data, days, today, preview, setData, talks, kind, say]);

  const topic = done === 0 && mood === 'happy' ? 'content' : mood; // happy from a treat alone: there is nothing to praise
  // it says hello, and a word now and then; at night and while you concentrate it keeps quiet
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, on arrival
  useEffect(() => {
    if (!preview && talks && !asleep && mood !== 'focused') say(line(kind, topic, new Date().getDate() + new Date().getHours()), 6000);
  }, []);
  useWhileVisible(() => !asleep && mood !== 'focused' && !says && say(line(kind, topic, Math.random() * 97), 6000), 240_000, talks && !preview);

  // ── small movements ──
  const [beat, setBeat] = useState(0);
  useWhileVisible(() => setBeat((b) => b + 1), act ? 160 : 280, !still && pose !== 'sleep');
  const wag = still ? 0 : (WAGS[kind][Math.floor(beat / (mood === 'content' && !act ? 2 : 1)) % WAGS[kind].length] ?? 0);
  const blink = !still && beat % 17 === 11;
  const [look, setLook] = useState<-1 | 0 | 1>(0);
  const box = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (preview) return;
    // it follows the pointer over the whole page; React only hears of it when the eyes really turn
    let raf = 0;
    const move = (e: PointerEvent) => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const r = box.current?.getBoundingClientRect();
        if (!r) return;
        const dx = e.clientX - (r.left + r.width / 2);
        setLook(Math.abs(dx) < Math.max(30, r.width * 0.3) ? 0 : dx < 0 ? -1 : 1);
      });
    };
    window.addEventListener('pointermove', move, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', move);
    };
  }, [preview]);

  const wake = () => {
    if (mood !== 'sleepy') return;
    setAwake(true);
    later('awake', () => setAwake(false), 9000);
  };
  const doPat = () => {
    if (preview) return;
    wake();
    setAct((a) => ({ what: 'pat', n: (a?.n ?? 0) + 1 }));
    later('act', () => setAct(null), 1300);
    if (talks) say(line(kind, 'pat', data.fondness), 2600);
    setData(pat);
  };
  const doFeed = () => {
    if (preview) return;
    if (data.jar < 1) return say(line(kind, 'empty', 0), 5000);
    wake();
    setAct((a) => ({ what: 'eat', n: (a?.n ?? 0) + 1 }));
    later('act', () => setAct(null), 1700);
    if (talks) say(line(kind, 'eat', data.fondness), 3200);
    setNow(Date.now());
    setData((d) => feed(d, Date.now()));
  };

  // ── drawing ──
  const FOOT = 34;
  // a wide, low box puts the name beside the room instead of under it
  const aside = w >= 320 && w > h * 2.4;
  const stageH = Math.max(30, aside ? h : h - FOOT - 6);
  const stageW = aside ? w - 156 : w;
  const bubble = stageH >= 100 && w >= 110;
  // with some width to spare it leaves room for its furniture
  const px = Math.min(16, pixelSize(stageW >= 260 ? stageW * 0.52 : stageW * 0.94, stageH - (bubble && !aside ? 32 : 4), W, H));
  const grid = useMemo(() => compose(kind, { look, blink, wag, pose, chew: beat % 2 === 0 }), [kind, look, blink, wag, pose, beat]);
  const name = nameOf(config.name, kind);
  const words = preview ? 'Hello, you' : says;
  const state = asleep ? MOOD_LABEL.sleepy : mood === 'sleepy' ? 'Half awake' : MOOD_LABEL[mood];
  const petW = W * px;
  const petH = H * px;
  const heart = Math.max(2, Math.round(px * 0.5));

  return (
    <WidgetCard icon={meta.icon} title={name}>
      <div className={cn('flex min-h-0 flex-1', aside ? 'items-center gap-4' : 'flex-col')}>
        <div className="pet-room relative shrink-0" style={{ height: stageH, width: stageW }}>
          <Room w={stageW} h={stageH} px={px} night={night} />
          <div className="absolute bottom-0 left-1/2 -translate-x-1/2" style={{ width: petW, height: petH }}>
            <span
              aria-hidden="true"
              className="absolute rounded-full bg-foreground/10"
              style={{ left: px * 2.5, right: px * 1.5, bottom: 0, height: Math.max(3, px * 1.5) }}
            />
            <button
              ref={box}
              type="button"
              onClick={doPat}
              aria-label={`Pat ${name}, ${kind === 'blob' ? 'a blob' : `a ${kind}`}. ${state}`}
              data-pet={pose}
              className="absolute inset-0 rounded-lg focus-visible:-outline-offset-2"
              style={{ bottom: Math.round(px * 0.6) }}
            >
              <span key={act?.n ?? 0} className="pet-breathe block" data-pose={pose}>
                <Sprite grid={grid} px={px} />
              </span>
            </button>
            {act?.what === 'pat' &&
              [0.22, 0.5, 0.76].map((x, i) => (
                <span
                  key={`${act.n}-${x}`}
                  aria-hidden="true"
                  className="pet-heart pointer-events-none absolute text-brand-text"
                  style={
                    {
                      left: `${x * 100}%`,
                      top: px * 2,
                      animationDelay: `${i * 0.12}s`,
                      opacity: still ? 1 : undefined,
                      '--drift': `${(i - 1) * 10}px`,
                    } as React.CSSProperties
                  }
                >
                  <Icon grid={HEART} px={heart} />
                </span>
              ))}
            {act?.what === 'eat' && (
              <span key={act.n} aria-hidden="true" className="pet-treat pointer-events-none absolute text-[#c98a4b]" style={{ left: px * 5.5, bottom: px * 5 }}>
                <Icon grid={TREAT} px={Math.max(2, px * 0.9)} />
              </span>
            )}
            {asleep &&
              !act &&
              [0, 1].map((i) => (
                <span
                  key={i}
                  aria-hidden="true"
                  data-display
                  className="pet-z absolute font-semibold leading-none text-muted-foreground"
                  style={{ left: px * (10 + i * 2.6), top: px * (3.6 - i * 2.4), fontSize: Math.max(11, px * (2 + i * 0.8)), animationDelay: `${i * -1.7}s` }}
                >
                  z
                </span>
              ))}
          </div>
          {bubble && words && (
            <p
              key={words}
              className="pet-says absolute max-w-full truncate rounded-md border bg-popover px-2 py-1 text-xs leading-4 text-popover-foreground"
              style={aside ? { right: (stageW + petW) / 2 - px, top: 6 } : { left: '50%', translate: '-50%', top: Math.max(0, stageH - petH - 34) }}
            >
              {words}
            </p>
          )}
        </div>
        <div
          className={cn('flex shrink-0 gap-2', aside ? 'w-[136px] flex-col items-start' : 'mt-1.5 items-center')}
          style={aside ? undefined : { height: FOOT }}
        >
          <div className={cn('min-w-0 leading-tight', aside ? 'w-full' : 'flex-1')}>
            <p dir="auto" className="truncate text-[13px] font-semibold">
              {name}
            </p>
            <p className="truncate text-xs text-muted-foreground" data-state>
              {!bubble && words ? words : w >= 236 && !aside ? `${state}, ${bondOf(data.fondness).toLowerCase()}` : state}
            </p>
          </div>
          <Button
            size="xs"
            variant={data.jar > 0 ? 'soft' : 'ghost'}
            onClick={doFeed}
            aria-label={`Give a treat, ${data.jar} in the jar`}
            title="Finish a task or a focus session to earn one"
            className={cn('tabular', w < 120 && 'px-1.5')}
            data-treat
          >
            <Icon grid={TREAT} px={2} />
            {data.jar}
          </Button>
        </div>
      </div>
    </WidgetCard>
  );
}

/** A one-colour pixel sign in the colour of the text round it. */
function Icon({ grid, px }: { grid: readonly string[]; px: number }) {
  const cols = grid[0]?.length ?? 0;
  return (
    <svg
      style={{ width: cols * px, height: grid.length * px }}
      viewBox={`0 0 ${cols} ${grid.length}`}
      fill="currentColor"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      {grid.flatMap((row, y) =>
        // biome-ignore lint/suspicious/noArrayIndexKey: a pixel is its place
        [...row].map((c, x) => (c === '.' ? null : <rect key={`${x},${y}`} x={x} y={y} width={1} height={1} />)),
      )}
    </svg>
  );
}
