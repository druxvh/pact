import { Shuffle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useMotionOff } from '@/components/omnibox/useMotionOff';
import { IconButton } from '@/components/ui';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { cn } from '@/lib/cn';
import { randomInt } from '@/lib/random';
import { useDayKey } from '@/lib/useDayKey';
import { useWidgetPlace } from '../../frame';
import { RemoteView } from '../../RemoteView';
import { useRemote } from '../../remote';
import type { WidgetProps } from '../../types';
import { useRoom } from '../weather/useRoom';
import { DEMO, DEMO_AT, type Entry, FOOT_H, feedUrl, isFeed, KINDS, type Kind, opening, planFor, readFeed, yearSize, yearsAgo, yearText } from './logic';
import { meta } from './meta';
import { Timeline } from './Timeline';

/** The day is in the key, so this only decides how often Wikipedia's corrections are picked up. */
const TTL = 12 * 3_600_000;
const LABEL: Record<Kind, string> = { events: 'Events', births: 'Births', deaths: 'Deaths' };
const CREDIT_W = 270;
const OUT = { target: '_blank', rel: 'noreferrer noopener' } as const;

export default function Widget({ id, config: { kind }, setConfig }: WidgetProps<{ kind: Kind }>) {
  const day = useDayKey();
  const remote = useRemote<Entry[]>({
    key: `onthisday:${kind}:${day.slice(5)}`,
    ttl: TTL,
    load: async (ask) => readFeed(await ask(feedUrl(kind, day)), kind),
    check: isFeed,
    demo: DEMO,
  });
  const late = Boolean(remote.problem && remote.at !== null && Date.now() - remote.at > TTL * 2);
  return (
    <WidgetCard icon={meta.icon} title={meta.label}>
      <RemoteView remote={remote} id={id} staleAfter={TTL * 2}>
        {/* another day or another list starts afresh */}
        {(list) => <Day key={`${kind}${day}`} list={list} day={day} kind={kind} setKind={(k) => setConfig({ kind: k })} late={late} />}
      </RemoteView>
    </WidgetCard>
  );
}

function Day({ list, day, kind, setKind, late }: { list: Entry[]; day: string; kind: Kind; setKind: (k: Kind) => void; late: boolean }) {
  const { w, h } = useRoom();
  const { preview } = useWidgetPlace();
  const [picked, setPicked] = useState(() => (preview ? DEMO_AT : opening(list, day)));
  const [dragging, setDragging] = useState(false);
  const at = Math.min(picked, list.length - 1);
  const entry = list[at] as Entry;
  const [broken, setBroken] = useState<string | null>(null);
  const img = entry.img && entry.img !== broken ? entry.img : null;
  const plan = planFor(w, h - (late ? 22 : 0), Boolean(img) || preview);
  const pick = (i: number, drag = false) => {
    setPicked(i);
    setDragging(drag);
  };
  const another = () => {
    if (list.length > 1) pick((at + 1 + randomInt(list.length - 1)) % list.length);
  };
  const shuffle = (
    <IconButton label="Another one" size="icon-xs" onClick={another} disabled={list.length < 2} className="focus-visible:-outline-offset-2">
      <Shuffle />
    </IconButton>
  );

  return (
    <div className="flex min-h-0 flex-1 gap-6">
      <div className="flex min-h-0 shrink-0 flex-col" style={{ width: plan.w }}>
        <Story
          entry={entry}
          plan={plan}
          img={img}
          sketch={preview}
          still={dragging}
          thisYear={Number(day.slice(0, 4))}
          onBroken={() => setBroken(img)}
          corner={plan.foot ? null : shuffle}
        />
        {plan.line && <Timeline list={list} at={at} w={plan.w} onPick={pick} />}
        {plan.list === 'below' && <All list={list} at={at} onPick={pick} className="mt-1 border-t border-foreground/10 pt-1" />}
        {plan.foot && (
          <div className="mt-auto flex shrink-0 items-end justify-between gap-1" style={{ height: FOOT_H }}>
            <div className="-ml-1.5 flex min-w-0">
              {KINDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={k === kind}
                  onClick={() => setKind(k)}
                  className={cn(
                    'h-6 rounded-sm px-1.5 text-xs transition-colors focus-visible:-outline-offset-2',
                    k === kind ? 'font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {LABEL[k]}
                </button>
              ))}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {plan.w >= CREDIT_W && (
                <a
                  href="https://en.wikipedia.org/wiki/Wikipedia:Text_of_the_Creative_Commons_Attribution-ShareAlike_4.0_International_License"
                  {...OUT}
                  title="Text from Wikipedia, under CC BY-SA 4.0"
                  className="text-[11px] text-subtle-foreground hover:text-foreground hover:underline"
                >
                  Wikipedia{plan.w >= 330 && ', CC BY-SA'}
                </a>
              )}
              {shuffle}
            </div>
          </div>
        )}
      </div>
      {plan.list === 'side' && <All list={list} at={at} onPick={pick} className="border-l border-foreground/10 pl-4" />}
    </div>
  );
}

/** The number runs to its new value, as a counter does. */
function useRolling(to: number, still: boolean): number {
  const off = useMotionOff() || still;
  const [shown, setShown] = useState(to);
  const from = useRef(to);
  useEffect(() => {
    if (off || document.visibilityState === 'hidden') {
      from.current = to;
      setShown(to);
      return;
    }
    const start = from.current;
    const t0 = performance.now();
    let raf = requestAnimationFrame(function step(t) {
      const p = Math.min(1, Math.max(0, (t - t0) / 520));
      const v = Math.round(start + (to - start) * (1 - (1 - p) ** 4));
      from.current = v;
      setShown(v);
      if (p < 1) raf = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(raf);
  }, [to, off]);
  return off ? to : shown;
}

type StoryProps = {
  entry: Entry;
  plan: ReturnType<typeof planFor>;
  img: string | null;
  sketch: boolean;
  still: boolean;
  thisYear: number;
  onBroken: () => void;
  corner: React.ReactNode;
};
function Story({ entry: e, plan, img, sketch, still, thisYear, onBroken, corner }: StoryProps) {
  const year = useRolling(e.y, still);
  const picture = plan.pic && (
    <div aria-hidden="true" className="block shrink-0 overflow-hidden rounded-md bg-muted" style={{ width: plan.picW, height: plan.picH }}>
      {img ? (
        <img
          src={img}
          alt=""
          referrerPolicy="no-referrer"
          decoding="async"
          onError={onBroken}
          className="size-full object-cover"
          style={{ objectPosition: '50% 22%' }}
        />
      ) : (
        sketch && <MoonSketch />
      )}
    </div>
  );
  // the credit stands in the bottom row when there is room for it there, else beside the year
  const above = !(plan.foot && plan.w >= CREDIT_W);
  const credit = above && plan.year < 40;
  const size = yearSize(plan, e.y, (credit ? 53 : 0) + (corner ? 32 : 0));
  const ago = plan.year >= 40 && (
    <p className="h-5 truncate text-xs leading-4 text-muted-foreground">
      {yearsAgo(e.y, thisYear)}
      {above && ' · Wikipedia'}
    </p>
  );
  return (
    <article className={cn('flex min-h-0 shrink-0', plan.pic === 'top' ? 'flex-col gap-2.5' : 'gap-4')} style={{ height: plan.h }}>
      {plan.pic === 'top' && picture}
      <div className={cn('min-w-0 flex-1', plan.row && 'flex gap-5')}>
        <div className={cn('flex items-center justify-between gap-2', plan.row && 'shrink-0 flex-col items-start justify-start gap-0')}>
          <p data-display className="tabular whitespace-nowrap font-light leading-[1.02] tracking-tighter" style={{ fontSize: size }}>
            <span aria-hidden="true">{yearText(year)}</span>
            <span className="sr-only">{yearText(e.y)}</span>
          </p>
          {plan.row && ago}
          {(corner || credit) && (
            <span className="flex shrink-0 items-center gap-1 text-[11px] text-subtle-foreground">
              {credit && 'Wikipedia'}
              {corner}
            </span>
          )}
        </div>
        {!plan.row && ago}
        <a
          href={e.url}
          {...OUT}
          title={`${e.text} (${e.title}, Wikipedia)`}
          className="mt-0.5 line-clamp-3 text-pretty break-words leading-[1.4] hover:text-(--brand-text) focus-visible:-outline-offset-2"
          style={{ WebkitLineClamp: plan.lines, fontSize: plan.size }}
        >
          {e.text}
        </a>
        {plan.more > 0 && e.more && (
          <p className="mt-2.5 line-clamp-4 text-pretty text-xs leading-[18px] text-muted-foreground" style={{ WebkitLineClamp: plan.more }}>
            {e.more}
          </p>
        )}
      </div>
      {plan.pic === 'side' && picture}
    </article>
  );
}

function All({ list, at, onPick, className }: { list: Entry[]; at: number; onPick: (i: number) => void; className?: string }) {
  const box = useRef<HTMLOListElement>(null);
  // keeps the picked one in sight by moving this list alone (scrollIntoView would move the page too)
  useEffect(() => {
    const el = box.current;
    const row = el?.children[at] as HTMLElement | undefined;
    if (!el || !row) return;
    const top = row.offsetTop - el.offsetTop;
    if (top < el.scrollTop || top + row.offsetHeight > el.scrollTop + el.clientHeight) el.scrollTop = top - (el.clientHeight - row.offsetHeight) / 2;
  }, [at]);
  // "1200 BC" needs more than "1969"
  const yearW = `max(2.75rem, ${Math.max(...list.map((e) => yearText(e.y).length))}ch)`;
  return (
    <ol ref={box} aria-label="All of them" className={cn('min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden', className)}>
      {list.map((e, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the list never changes its order
        <li key={i}>
          <button
            type="button"
            aria-current={i === at || undefined}
            onClick={() => onPick(i)}
            className={cn(
              'flex w-full gap-3 rounded-sm px-2 py-1.5 text-left text-[13px] leading-[18px] transition-colors focus-visible:-outline-offset-2',
              i === at ? 'bg-accent' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <span className={cn('tabular shrink-0 whitespace-nowrap font-medium', i === at && 'text-brand-text')} style={{ width: yearW }}>
              {yearText(e.y)}
            </span>
            <span className="line-clamp-2 min-w-0 flex-1 break-words">{e.text}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

/** Stands in for the photograph in the gallery, which loads nothing. */
const MoonSketch = () => (
  <svg viewBox="0 0 200 200" preserveAspectRatio="xMidYMid slice" className="size-full" aria-hidden="true">
    <rect width="200" height="200" fill="#0b0e17" />
    {[
      [22, 30, 1],
      [58, 62, 1.4],
      [92, 24, 0.9],
      [128, 70, 1],
      [186, 76, 1.2],
      [34, 90, 0.9],
      [88, 100, 0.8],
    ].map(([x, y, r]) => (
      <circle key={x} cx={x} cy={y} r={r} fill="#fff" opacity=".8" />
    ))}
    <g transform="translate(-4 40)">
      <circle cx="146" cy="46" r="19" fill="#3f7fc4" />
      <path d="M130 38c8-8 17 0 14 7s8 8 17 3c-2 12-20 18-28 10-4-6-7-14-3-20Z" fill="#e9f1ee" opacity=".85" />
      <path d="M146 27a19 19 0 0 1 0 38 26 26 0 0 0 0-38Z" fill="#0b0e17" opacity=".55" />
    </g>
    <path d="M-10 134c40-22 170-26 220-2v90H-10Z" fill="#b9b4aa" />
    <path d="M-10 148c60-14 150-12 220 4v70H-10Z" fill="#9b968c" />
    <ellipse cx="58" cy="152" rx="15" ry="4" fill="#7d786f" />
    <ellipse cx="150" cy="170" rx="21" ry="5" fill="#7d786f" />
    <ellipse cx="100" cy="129" rx="7" ry="2" fill="#7d786f" />
  </svg>
);
