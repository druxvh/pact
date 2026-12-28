import { ArrowUpRight, MessageSquare } from 'lucide-react';
import { type KeyboardEvent, useState } from 'react';
import { buttonClass } from '@/components/ui';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { cn } from '@/lib/cn';
import { pluralize, relativeTime } from '@/lib/format';
import { useWidgetData } from '../../data';
import { useWidgetPlace } from '../../frame';
import { RemoteView, WidgetNote } from '../../RemoteView';
import { useRemote } from '../../remote';
import type { WidgetProps } from '../../types';
import { useNow } from '../weather/useNow';
import { useRoom } from '../weather/useRoom';
import { brief, countOf } from './link';
import {
  batchFor,
  cleanRead,
  demoStories,
  GAP,
  isStories,
  LISTS,
  type List,
  listUrl,
  loadStories,
  markRead,
  type Plan,
  planFor,
  type Story,
  siteOf,
  talkUrl,
} from './logic';
import { meta } from './meta';

const TTL = 10 * 60_000;
const LABEL: Record<List, string> = { top: 'Top', new: 'New', best: 'Best', ask: 'Ask', show: 'Show' };
const DEMO_READ = { read: [2, 5] };
const OUT = { target: '_blank', rel: 'noreferrer noopener' } as const;

export default function Widget({ id, config: { list }, setConfig }: WidgetProps<{ list: List }>) {
  const { w, h } = useRoom();
  const plan = planFor(w, h);
  const n = batchFor(plan.fit);
  const [demo] = useState(() => demoStories(Date.now()));
  const remote = useRemote<Story[]>({ key: `hn:${list}:${n}`, ttl: TTL, load: (ask) => loadStories(ask, list, n), check: isStories, demo });
  const late = Boolean(remote.problem && remote.at !== null && Date.now() - remote.at > TTL * 6);
  return (
    <WidgetCard
      icon={meta.icon}
      title={meta.label}
      action={
        <div className="flex shrink-0 items-center gap-0.5">
          {w >= 380 &&
            LISTS.map((l) => (
              <button
                key={l}
                type="button"
                aria-pressed={l === list}
                onClick={() => setConfig({ list: l })}
                className={cn(
                  'h-6 rounded-sm px-2 text-xs font-medium transition-colors focus-visible:-outline-offset-2',
                  l === list ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {LABEL[l]}
              </button>
            ))}
          <a
            href={listUrl(list)}
            {...OUT}
            aria-label="Open Hacker News"
            title="Open Hacker News"
            className={buttonClass('ghost', 'icon-xs', 'focus-visible:-outline-offset-2')}
          >
            <ArrowUpRight />
          </a>
        </div>
      }
    >
      <RemoteView remote={remote} id={id} staleAfter={TTL * 6}>
        {(stories) =>
          stories.length ? <Page id={id} stories={stories} plan={late ? planFor(w, h - 22) : plan} /> : <WidgetNote>Nothing on this list right now.</WidgetNote>
        }
      </RemoteView>
    </WidgetCard>
  );
}

/** Up and down go from story to story, as in any list. */
function walk(e: KeyboardEvent<HTMLElement>) {
  const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
  if (!step || e.altKey || e.ctrlKey || e.metaKey) return;
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-story]')];
  const row = (e.target as HTMLElement).closest('li')?.querySelector<HTMLElement>('[data-story]');
  const to = all[(row ? all.indexOf(row) : -1) + step];
  e.preventDefault();
  to?.focus();
}

function Page({ id, stories, plan }: { id: string; stories: Story[]; plan: Plan }) {
  const { preview } = useWidgetPlace();
  const now = useNow(preview ? 0 : 60_000);
  const [{ read }, setData] = useWidgetData(id, cleanRead, DEMO_READ);
  const seen = (s: Story) => read.includes(s.id);
  const open = (s: Story) => setData((d) => markRead(d, s.id));
  const lead = plan.lead ? stories[0] : undefined;
  const rest = stories.slice(lead ? 1 : 0, plan.fit);
  const left = rest.slice(0, plan.rows[0]);
  const right = rest.slice(plan.rows[0]);
  const row = (s: Story) => <Row key={s.id} story={s} plan={plan} now={now} read={seen(s)} onOpen={() => open(s)} />;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the arrow keys only move between the links inside
    <div className="flex min-h-0 flex-1" style={{ gap: GAP }} onKeyDown={walk}>
      <ul aria-label="Stories" className="min-w-0 flex-1">
        {lead && <Lead story={lead} h={plan.lead} w={plan.colW} now={now} read={seen(lead)} onOpen={() => open(lead)} />}
        {left.map(row)}
      </ul>
      {plan.cols === 2 && (
        <ul aria-label="More stories" className="min-w-0 flex-1">
          {right.map(row)}
        </ul>
      )}
    </div>
  );
}

type StoryProps = { story: Story; now: number; read: boolean; onOpen: () => void };

function TitleLink({ story: s, read, onOpen, className, lines, size }: StoryProps & { className?: string; lines: number; size?: number }) {
  return (
    <a
      data-story
      href={s.url ?? talkUrl(s.id)}
      {...OUT}
      onClick={onOpen}
      onAuxClick={(e) => e.button === 1 && onOpen()}
      title={s.title}
      className={cn(
        'line-clamp-2 text-pretty break-words tracking-tight transition-colors hover:text-(--brand-text) focus-visible:-outline-offset-2',
        // read is lighter in weight as well as in colour
        read ? 'font-normal text-muted-foreground' : 'font-medium',
        className,
      )}
      style={{ WebkitLineClamp: lines, fontSize: size }}
    >
      {s.title}
      {read && <span className="sr-only"> (read)</span>}
    </a>
  );
}

function Talk({ story: s, onOpen }: { story: Story; onOpen: () => void }) {
  return (
    <a
      href={talkUrl(s.id)}
      {...OUT}
      onClick={onOpen}
      aria-label={`${pluralize(s.comments, 'comment')} on ${s.title}`}
      className="tabular inline-flex h-6 min-w-[52px] shrink-0 items-center gap-1 rounded-sm px-1.5 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:-outline-offset-2"
    >
      <MessageSquare className="size-3" aria-hidden="true" />
      {brief(s.comments)}
    </a>
  );
}

const Up = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 10 7" className={className} aria-hidden="true">
    <path d="M5 0.5 9.5 6.5H0.5Z" fill="currentColor" />
  </svg>
);
const age = (s: Story, now: number) => relativeTime(Math.min(s.at, now), now);

function Row({ plan, ...p }: StoryProps & { plan: Plan }) {
  const { story: s, now } = p;
  return (
    <li className="flex items-center gap-2.5" style={{ height: plan.rowH }}>
      {plan.points && (
        <span className="tabular flex w-8 shrink-0 flex-col items-center gap-1 text-xs leading-none text-muted-foreground">
          <Up className="w-2.5 text-brand-text" />
          {brief(s.points)}
          <span className="sr-only">{s.points === 1 ? 'point' : 'points'}</span>
        </span>
      )}
      <div className="min-w-0 flex-1">
        <TitleLink {...p} lines={plan.lines} className="text-[13px] leading-[17px]" />
        <p className="tabular mt-0.5 truncate text-[11px] leading-[15px] text-muted-foreground">
          {!plan.points && `${countOf(s.points, 'point')} · `}
          {s.url && plan.points && `${siteOf(s.url)} · `}
          {age(s, now)}
        </p>
      </div>
      <Talk story={s} onOpen={p.onOpen} />
    </li>
  );
}

function Lead({ h, w, ...p }: StoryProps & { h: number; w: number }) {
  const { story: s, now } = p;
  // a short headline is set larger, so that it fills the space a long one needs
  const size = Math.round(Math.max(20, Math.min(48, w / 7, Math.sqrt((w * (h - 62)) / (s.title.length * 0.98)))));
  const line = size * 1.15;
  const lines = Math.max(1, Math.min(4, Math.floor((h - 62) / line)));
  return (
    <li className="flex flex-col justify-between pb-4" style={{ height: h }}>
      <TitleLink {...p} lines={lines} size={size} className="text-balance leading-[1.15]" />
      <div className="flex h-7 items-center gap-2.5 border-b border-foreground/10 pb-3 pt-1 text-xs text-muted-foreground">
        <span className="tabular flex items-center gap-1.5 font-medium text-foreground">
          <Up className="w-2.5 text-brand-text" />
          {brief(s.points)}
          <span className="sr-only">{s.points === 1 ? 'point' : 'points'}</span>
        </span>
        <span className="min-w-0 flex-1 truncate">
          {s.url && `${siteOf(s.url)} · `}
          {age(s, now)}
        </span>
        <Talk story={s} onOpen={p.onOpen} />
      </div>
    </li>
  );
}
