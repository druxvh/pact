import {
  BookPlus,
  CircleDot,
  Eye,
  GitBranch,
  GitCommitHorizontal,
  GitFork,
  GitMerge,
  GitPullRequest,
  type LucideIcon,
  MessageSquare,
  Star,
  Tag,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { WidgetCard } from '@/features/home/widgets/WidgetCard';
import { cn } from '@/lib/cn';
import { CONSENT } from '@/lib/dataConsent';
import { hueFrom, initials, pluralize, relativeTime } from '@/lib/format';
import { useDayKey } from '@/lib/useDayKey';
import { useWidgetPlace } from '../../frame';
import { useApiKey } from '../../keys';
import { NeedsSetup, RemoteView } from '../../RemoteView';
import { useRemote } from '../../remote';
import type { WidgetProps } from '../../types';
import { brief, countOf } from '../hackernews/link';
import { useNow } from '../weather/useNow';
import { useRoom } from '../weather/useRoom';
import {
  type Act,
  busyDays,
  cleanUser,
  type DayBar,
  demoProfile,
  isProfile,
  type Kind,
  langColour,
  loadProfile,
  type Plan,
  type Profile,
  planFor,
  type Repo,
  repoUrl,
  userUrl,
} from './logic';
import { meta } from './meta';

type Tab = 'activity' | 'repos';
const TTL = 30 * 60_000;
const OUT = { target: '_blank', rel: 'noreferrer noopener' } as const;

/** The name as it stands once the typing pauses: the settings save every letter, and each would be a question. */
function useSettled(text: string): string {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const t = setTimeout(() => setSettled(text), 800);
    return () => clearTimeout(t);
  }, [text]);
  return settled;
}

export default function Widget({ id, config: { user: typed, first } }: WidgetProps<{ user: string; first: Tab }>) {
  const { preview } = useWidgetPlace();
  const key = useApiKey('github');
  const text = useSettled(typed);
  const user = cleanUser(text);
  const [demo] = useState(() => demoProfile(Date.now()));
  // a name that can't be one is not asked about; no name at all means "me", which only a key can say
  const ready = preview || user !== null || (key !== null && text.trim() === '');
  const consent = key ? CONSENT.widgetKey : CONSENT.widgetProfile;
  const remote = useRemote<Profile>({
    key: ready ? `github:${user?.toLowerCase() ?? `me:${key?.slice(-4)}`}` : null,
    ttl: TTL,
    load: (ask) => loadProfile(ask, user, key),
    check: isProfile,
    demo,
    consent,
  });
  const late = Boolean(remote.problem && remote.at !== null && Date.now() - remote.at > TTL * 4);
  return (
    <WidgetCard icon={meta.icon} title={meta.label}>
      {ready ? (
        <RemoteView remote={remote} id={id} provider={key ? 'github' : undefined} consent={consent} staleAfter={TTL * 4}>
          {(p) => <Person person={p} first={first} late={late} />}
        </RemoteView>
      ) : (
        <NeedsSetup id={id} button="Choose a username">
          {text.trim() ? 'That isn’t a GitHub username.' : 'Follow your own work, or anyone’s.'}
        </NeedsSetup>
      )}
    </WidgetCard>
  );
}

function Person({ person: p, first, late }: { person: Profile; first: Tab; late: boolean }) {
  const { w, h } = useRoom();
  const { preview } = useWidgetPlace();
  const plan = planFor(w, h - (late ? 22 : 0));
  const now = useNow(preview ? 0 : 60_000);
  const day = useDayKey();
  const [tab, setTab] = useState<Tab | null>(null);
  const shown = tab ?? first;
  // `day` is what makes a tab left open draw the new day
  const bars = busyDays(p, plan.days, day ? new Date(now) : new Date());
  const acts = <Acts key="a" acts={p.acts} plan={plan} now={now} />;
  const repos = <Repos key="r" repos={p.repos} login={p.login} plan={plan} now={now} />;
  const order: Tab[] = first === 'repos' ? ['repos', 'activity'] : ['activity', 'repos'];
  const label = { activity: 'Activity', repos: 'Repositories' };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="mb-2.5 flex shrink-0 items-center gap-3" style={{ height: plan.avatar }}>
        <Face person={p} size={plan.avatar} />
        <div className="min-w-0 flex-1">
          <a
            href={userUrl(p.login)}
            {...OUT}
            dir="auto"
            className="block truncate font-semibold leading-tight tracking-tight hover:text-(--brand-text) focus-visible:-outline-offset-2"
            style={{ fontSize: plan.avatar >= 48 ? 18 : plan.avatar >= 38 ? 15 : 13 }}
          >
            {p.name}
          </a>
          <p className="tabular mt-0.5 truncate text-xs leading-4 text-muted-foreground">
            {plan.avatar >= 48 && `${p.login} · `}
            {countOf(p.followers, 'follower')}
            {w >= 260 && !plan.spark && ` · ${countOf(p.repoCount, 'repo')}`}
          </p>
        </div>
        {plan.spark > 0 && <Bars bars={bars} w={Math.round(plan.spark)} h={plan.avatar - 4} />}
      </header>
      {plan.chart > 0 && (
        <div className="mb-3.5 shrink-0">
          <Bars bars={bars} w={w} h={plan.chart} captions />
        </div>
      )}
      <div className="flex min-h-0 flex-1 gap-7">
        {(plan.cols === 2 ? order : [shown]).map((t) => (
          <section key={t} aria-label={label[t]} className="min-w-0 flex-1">
            {plan.heads && (
              <div className="-ml-1.5 mb-0.5 flex h-6">
                {plan.cols === 2 ? (
                  <h3 className="px-1.5 text-xs font-semibold leading-6">{label[t]}</h3>
                ) : (
                  order.map((o) => (
                    <button
                      key={o}
                      type="button"
                      aria-pressed={o === t}
                      onClick={() => setTab(o)}
                      className={cn(
                        'h-6 rounded-sm px-1.5 text-xs transition-colors focus-visible:-outline-offset-2',
                        o === t ? 'font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {label[o]}
                    </button>
                  ))
                )}
              </div>
            )}
            {t === 'activity' ? acts : repos}
          </section>
        ))}
      </div>
    </div>
  );
}

function Face({ person: p, size }: { person: Profile; size: number }) {
  const [broken, setBroken] = useState(false);
  if (p.avatar && !broken) {
    return (
      <img
        src={p.avatar}
        alt=""
        width={size}
        height={size}
        referrerPolicy="no-referrer"
        decoding="async"
        onError={() => setBroken(true)}
        className="shrink-0 rounded-full bg-muted object-cover"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="flex shrink-0 items-center justify-center rounded-full font-semibold text-white"
      style={{ width: size, height: size, fontSize: size * 0.36, background: `oklch(0.5 0.12 ${hueFrom(p.login)})` }}
    >
      {initials(p.name)}
    </span>
  );
}

const dayName = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

/** Public events a day. Point at a bar to read its day. */
function Bars({ bars, w, h, captions = false }: { bars: DayBar[]; w: number; h: number; captions?: boolean }) {
  const [over, setOver] = useState<number | null>(null);
  const top = Math.max(4, ...bars.map((b) => b.n));
  const total = bars.reduce((s, b) => s + b.n, 0);
  const slot = w / Math.max(1, bars.length);
  const bw = Math.max(2, Math.min(18, slot - Math.max(2, slot * 0.28)));
  const area = captions ? h - 20 : h;
  const label = `Public activity: ${pluralize(total, 'event')} in ${pluralize(bars.length, 'day')}`;
  const at = over === null ? undefined : bars[over];
  return (
    <div style={{ width: w }}>
      <svg
        role="img"
        aria-label={label}
        width={w}
        height={area}
        className="block"
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          if (box.width) setOver(Math.min(bars.length - 1, Math.max(0, Math.floor(((e.clientX - box.left) / box.width) * bars.length))));
        }}
        onPointerLeave={() => setOver(null)}
      >
        {!captions && at && <title>{`${dayName.format(at.date)}: ${pluralize(at.n, 'event')}`}</title>}
        <rect width={w} height={area} fill="transparent" />
        {bars.map((b, i) => {
          const bh = b.n ? Math.max(4, (b.n / top) * (area - 2)) : 2;
          return (
            <rect
              key={b.key}
              x={i * slot + (slot - bw) / 2}
              y={area - bh}
              width={bw}
              height={bh}
              rx={Math.min(2, bw / 2)}
              fill={b.n ? 'var(--brand)' : 'var(--foreground)'}
              opacity={b.n ? (over === null || over === i ? 1 : 0.45) : 0.2}
              style={{ transition: 'opacity .15s' }}
            />
          );
        })}
      </svg>
      {captions && (
        <p className="tabular mt-1 flex h-4 justify-between text-[11px] leading-4 text-muted-foreground" aria-hidden="true">
          <span>{at ? dayName.format(at.date) : bars[0] && dayName.format(bars[0].date)}</span>
          <span className={cn(at && 'text-foreground')}>{at ? pluralize(at.n, 'event') : w >= 260 && pluralize(total, 'public event')}</span>
          <span>{!at && 'Today'}</span>
        </p>
      )}
    </div>
  );
}

const ICON: Record<Kind, LucideIcon> = {
  push: GitCommitHorizontal,
  pr: GitPullRequest,
  merge: GitMerge,
  issue: CircleDot,
  review: Eye,
  comment: MessageSquare,
  star: Star,
  fork: GitFork,
  create: BookPlus,
  release: Tag,
  delete: Trash2,
  other: GitBranch,
};
const ago = (at: number, now: number) => relativeTime(Math.min(at, now), now);
const ROW = 'group flex items-center gap-2.5 rounded-sm text-[13px] leading-[17px] focus-visible:-outline-offset-2';

function Acts({ acts, plan, now }: { acts: Act[]; plan: Plan; now: number }) {
  if (!acts.length) return <p className="py-1 text-[13px] text-muted-foreground">Nothing public in the last weeks.</p>;
  return (
    <ul>
      {acts.slice(0, plan.rows).map((a) => {
        const Icon = ICON[a.kind];
        const times = a.n > 1 ? ` · ${a.n} times` : '';
        return (
          <li key={`${a.at}${a.url}${a.verb}`}>
            <a href={a.url} {...OUT} title={`${a.verb} ${a.repo}`} className={ROW} style={{ height: plan.rowH }}>
              <Icon className="size-3.5 shrink-0 text-brand-text" aria-hidden="true" />
              {plan.tall ? (
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium group-hover:text-(--brand-text)">{shortRepo(a.repo, plan.colW)}</span>
                  <span className="tabular block truncate text-[11px] leading-[15px] text-muted-foreground">
                    {a.verb.replace(/ (?:in|to|of)$|:$/, '')}
                    {times} · {ago(a.at, now)}
                  </span>
                </span>
              ) : (
                <>
                  <span className="min-w-0 flex-1 truncate">
                    <span className="text-muted-foreground">{a.verb} </span>
                    <span className="font-medium group-hover:text-(--brand-text)">{shortRepo(a.repo, plan.colW)}</span>
                    {plan.colW >= 300 && <span className="text-muted-foreground">{times}</span>}
                  </span>
                  <span className="tabular shrink-0 text-[11px] text-muted-foreground">{ago(a.at, now)}</span>
                </>
              )}
            </a>
          </li>
        );
      })}
    </ul>
  );
}
/** The owner's name is the first to go when it gets tight. */
const shortRepo = (repo: string, w: number) => (w >= 330 ? repo : (repo.split('/')[1] ?? repo));

function Repos({ repos, login, plan, now }: { repos: Repo[]; login: string; plan: Plan; now: number }) {
  if (!repos.length) return <p className="py-1 text-[13px] text-muted-foreground">No public repositories yet.</p>;
  return (
    <ul>
      {repos.slice(0, plan.rows).map((r) => (
        <li key={r.name}>
          <a href={repoUrl(login, r.name)} {...OUT} title={r.about || r.name} className={ROW} style={{ height: plan.rowH }}>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium group-hover:text-(--brand-text)">{r.name}</span>
              {plan.tall && (
                <span dir="auto" className="block truncate text-[11px] leading-[15px] text-muted-foreground">
                  {r.about || `Pushed ${ago(r.at, now)}`}
                </span>
              )}
            </span>
            {r.lang && plan.colW >= 220 && (
              <span className="flex max-w-28 shrink-0 items-center gap-1.5 text-[11px] text-muted-foreground">
                <span className="size-2 shrink-0 rounded-full" style={{ background: langColour(r.lang) }} aria-hidden="true" />
                <span className="truncate">{r.lang}</span>
              </span>
            )}
            <span className="tabular flex w-11 shrink-0 items-center gap-1 text-[11px] text-muted-foreground">
              <Star className="size-3 shrink-0" aria-hidden="true" />
              {brief(r.stars)}
              <span className="sr-only"> stars</span>
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}
