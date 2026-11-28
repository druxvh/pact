/** What the owner sees: the numbers of one `Overview`, laid out as headline tiles, charts, retention, feature usage, distributions, errors and the install base. */
import { AlertTriangle, Info } from 'lucide-react';
import type { ReactNode } from 'react';
import type { EventName } from '@/lib/analytics/events';
import { cn } from '@/lib/cn';
import { ChartCard, COLOR, ColumnChart, DataTable, RankedBars, type Series, Spark } from './charts';
import { compact, delta, distribution, full, groupBy, lastTwo, overallRetention, pct, percent, shortDate, stickiness, weeklyCohorts } from './derive';
import { eventGroup, eventLabel, FEATURE_GROUPS, tidy, valueLabel } from './labels';
import type { FeatureRow, Overview, SplitRow } from './types';

// ── the headline tiles ───────────────────────────────────────────────────────

function Tile({ label, value, note, spark, sparkLabel }: { label: string; value: number; note?: ReactNode; spark?: readonly number[]; sparkLabel?: string }) {
  return (
    <div className="flex min-w-0 flex-col justify-between gap-2 rounded-lg border bg-card p-4 shadow-xs">
      <p className="text-xs font-medium leading-snug text-muted-foreground">{label}</p>
      <div className="flex items-end justify-between gap-3">
        <p className="text-[28px] font-semibold leading-none tracking-tight">{full(value)}</p>
        {spark && <Spark values={spark} label={sparkLabel ?? `${label}, last ${spark.length} days`} className="mb-0.5 h-7 w-16 shrink-0" />}
      </div>
      {note && <p className="text-xs leading-snug text-muted-foreground">{note}</p>}
    </div>
  );
}

function Tiles({ o }: { o: Overview }) {
  const t = o.totals;
  const tail = (pick: (d: Overview['series'][number]) => number, n = 14) => o.series.slice(-n).map(pick);
  const yesterday = lastTwo(o.series, (d) => d.dau).prev;
  const d = delta(lastTwo(o.series, (x) => x.dau).cur, yesterday);
  const sticky = stickiness(t.dau, t.mau);
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      <Tile
        label="Active today"
        value={t.dau}
        spark={tail((x) => x.dau)}
        note={`Yesterday ${full(yesterday)}${d.pct !== null && d.abs !== 0 ? ` · ${d.abs > 0 ? '+' : ''}${full(d.abs)} so far today` : ''}`}
      />
      <Tile label="Active this week" value={t.wau} note="People in the last 7 days" />
      <Tile label="Active this month" value={t.mau} note={sticky === null ? 'People in the last 30 days' : `Daily is ${pct(sticky)} of monthly`} />
      <Tile
        label="Accounts"
        value={t.accounts}
        spark={tail((x) => x.newAccounts, 30)}
        sparkLabel="New accounts per day"
        note={`${full(t.newAccountsToday)} new today · ${full(t.activeAccounts30d)} active this month`}
      />
      <Tile
        label="New installs today"
        value={t.newInstallsToday}
        spark={tail((x) => x.newInstalls, 30)}
        sparkLabel="New installs per day"
        note={`${full(t.installsEver)} installs counted so far`}
      />
      <Tile
        label="Sessions today"
        value={t.sessionsToday}
        spark={tail((x) => x.sessions, 30)}
        sparkLabel="Sessions per day"
        note={`${full(t.eventsToday)} events`}
      />
    </div>
  );
}

// ── time charts ──────────────────────────────────────────────────────────────

function ActivityCharts({ o, busy }: { o: Overview; busy: boolean }) {
  const days = o.series.map((s) => s.day);
  const people: Series[] = [
    { label: 'Signed in', color: COLOR.primary, values: o.series.map((s) => s.accounts) },
    { label: 'Guests', color: COLOR.neutral, values: o.series.map((s) => s.guests) },
  ];
  const installs: Series[] = [{ label: 'New installs', color: COLOR.primary, values: o.series.map((s) => s.newInstalls) }];
  const signups: Series[] = [{ label: 'New sign-ups', color: COLOR.primary, values: o.series.map((s) => s.newAccounts) }];
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <ChartCard
        className="lg:col-span-2"
        busy={busy}
        title="People active per day"
        description="Unique people each day: signed-in accounts, and guests (installs that never signed in). Someone who signs in later is counted as their account, including their guest days."
        legend={people}
        table={{
          columns: ['Day', 'People', 'Signed in', 'Guests', 'Week', 'Month'],
          rows: o.series.map((s) => [s.day, s.dau, s.accounts, s.guests, s.wau, s.mau]),
        }}
      >
        <ColumnChart days={days} series={people} noun="people" />
      </ChartCard>
      <ChartCard
        busy={busy}
        title="New installs per day"
        description="Browsers that sent their first event that day."
        table={{ columns: ['Day', 'New installs'], rows: o.series.map((s) => [s.day, s.newInstalls]) }}
      >
        <ColumnChart days={days} series={installs} noun="new installs" height={132} />
      </ChartCard>
      <ChartCard
        busy={busy}
        title="New sign-ups per day"
        description="Accounts created that day (from the accounts table, not from counts)."
        table={{ columns: ['Day', 'New sign-ups'], rows: o.series.map((s) => [s.day, s.newAccounts]) }}
      >
        <ColumnChart days={days} series={signups} noun="new sign-ups" height={132} />
      </ChartCard>
    </div>
  );
}

// ── retention ────────────────────────────────────────────────────────────────

function RateCell({ r }: { r: { got: number; of: number; pct: number | null } }) {
  if (r.pct === null) return <span className="text-subtle-foreground">—</span>;
  return (
    <span title={`${r.got} of ${r.of} installs`} className="tabular-nums">
      {pct(r.pct)}
      <span className="ml-1 text-[11px] text-subtle-foreground">
        {r.got}/{r.of}
      </span>
    </span>
  );
}

function Retention({ o, busy }: { o: Overview; busy: boolean }) {
  const all = overallRetention(o.retention);
  const weeks = weeklyCohorts(o.retention);
  const headline = [
    { k: 'Next day', r: all.d1 },
    { k: 'After 7 days', r: all.d7 },
    { k: 'After 30 days', r: all.d30 },
  ];
  return (
    <ChartCard
      busy={busy}
      title="Do people come back?"
      description="Of the installs first seen in a week, the share that was active again 1, 7 and 30 days later. A day counts only once it is over; “—” means no install is old enough yet."
    >
      {o.retention.length === 0 ? (
        <p className="py-6 text-center text-[13px] text-muted-foreground">No installs in this range yet.</p>
      ) : (
        <div className="space-y-4">
          <dl className="grid grid-cols-3 gap-3">
            {headline.map(({ k, r }) => (
              <div key={k} className="rounded-lg bg-muted/50 px-3 py-2">
                <dt className="text-xs text-muted-foreground">{k}</dt>
                <dd className="mt-0.5 text-xl font-semibold leading-tight tracking-tight">{pct(r.pct)}</dd>
                <dd className="text-[11px] text-subtle-foreground">{r.pct === null ? 'not enough history' : `${r.got} of ${r.of} installs`}</dd>
              </div>
            ))}
          </dl>
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full min-w-[28rem] border-collapse text-left text-xs">
              <thead className="text-muted-foreground">
                <tr>
                  <th scope="col" className="border-b px-3 py-1.5 font-medium">
                    Week starting
                  </th>
                  <th scope="col" className="border-b px-3 py-1.5 text-right font-medium">
                    New installs
                  </th>
                  <th scope="col" className="border-b px-3 py-1.5 text-right font-medium">
                    Next day
                  </th>
                  <th scope="col" className="border-b px-3 py-1.5 text-right font-medium">
                    7 days
                  </th>
                  <th scope="col" className="border-b px-3 py-1.5 text-right font-medium">
                    30 days
                  </th>
                </tr>
              </thead>
              <tbody>
                {weeks.map((w) => (
                  <tr key={w.week} className="border-b border-border/60 last:border-0">
                    <th scope="row" className="px-3 py-1.5 font-normal">
                      {shortDate(w.week)}
                    </th>
                    <td className="px-3 py-1.5 text-right tabular-nums">{full(w.size)}</td>
                    <td className="px-3 py-1.5 text-right">
                      <RateCell r={w.d1} />
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      <RateCell r={w.d7} />
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      <RateCell r={w.d30} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </ChartCard>
  );
}

// ── what people use ──────────────────────────────────────────────────────────

function Features({ o, busy }: { o: Overview; busy: boolean }) {
  const groups = groupBy(o.features, eventGroup, FEATURE_GROUPS);
  if (groups.length === 0) {
    return (
      <ChartCard busy={busy} title="What people use" description="Every kind of event, with how many people did it and how often.">
        <p className="py-6 text-center text-[13px] text-muted-foreground">Nothing has been counted in this range.</p>
      </ChartCard>
    );
  }
  return (
    <ChartCard
      busy={busy}
      title="What people use"
      description="People = distinct people who did it at least once in the range; events = how many times. The trend is events per day."
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[32rem] border-collapse text-left text-[13px]">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="border-b px-2 py-1.5 font-medium">
                Feature
              </th>
              <th scope="col" className="border-b px-2 py-1.5 text-right font-medium">
                People
              </th>
              <th scope="col" className="border-b px-2 py-1.5 text-right font-medium">
                Events
              </th>
              <th scope="col" className="border-b px-2 py-1.5 font-medium">
                <span className="sr-only">Trend</span>
              </th>
            </tr>
          </thead>
          {groups.map(({ group, rows }) => (
            <tbody key={group}>
              <tr>
                <th colSpan={4} scope="colgroup" className="px-2 pb-1 pt-4 text-left text-[11px] font-semibold uppercase tracking-wide text-subtle-foreground">
                  {group}
                </th>
              </tr>
              {rows.map((f) => (
                <FeatureLine key={f.name} f={f} />
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </ChartCard>
  );
}

function FeatureLine({ f }: { f: FeatureRow }) {
  return (
    <tr className="border-b border-border/60 last:border-0">
      <th scope="row" className="px-2 py-1.5 font-normal">
        {eventLabel(f.name)}
        <span className="ml-2 font-mono text-[11px] text-subtle-foreground">{f.name}</span>
      </th>
      <td className="px-2 py-1.5 text-right tabular-nums">{full(f.users)}</td>
      <td className="px-2 py-1.5 text-right tabular-nums">{compact(f.events)}</td>
      <td className="w-28 px-2 py-1.5">
        <Spark values={f.days} label={`${eventLabel(f.name)}, events per day`} className="h-5 w-24" />
      </td>
    </tr>
  );
}

/** The values behind an event, ranked: which tools, which styles, which pages. */
const DISTRIBUTIONS: Array<{ name: EventName; title: string; note?: string }> = [
  { name: 'section_view', title: 'Pages viewed' },
  { name: 'tool_used', title: 'Tools opened' },
  { name: 'omnibox_action', title: 'Search results used', note: 'Which kind of result was chosen — never what was typed.' },
  { name: 'style_changed', title: 'Styles chosen' },
  { name: 'theme_changed', title: 'Light / dark chosen' },
  { name: 'effect_changed', title: 'Search bar effects chosen' },
  { name: 'roundness_changed', title: 'Roundness chosen' },
  { name: 'wallpaper_changed', title: 'Wallpapers chosen' },
  { name: 'home_layout_changed', title: 'Home layouts chosen' },
  { name: 'focus_completed', title: 'Focus sessions completed, by length' },
  { name: 'quick_capture_saved', title: 'Quick captures saved' },
  { name: 'sign_in', title: 'Sign-ins, by provider' },
  { name: 'message_sent', title: 'Messages sent, by where' },
  { name: 'heart_sent', title: 'Hearts sent, by what' },
];

function Distributions({ o, busy }: { o: Overview; busy: boolean }) {
  const cards = DISTRIBUTIONS.map((d) => ({ ...d, rows: distribution(o.breakdown, d.name) })).filter((d) => d.rows.length > 0);
  if (cards.length === 0) return null;
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {cards.map((c) => (
        <ChartCard key={c.name} busy={busy} title={c.title} description={c.note}>
          <RankedBars
            rows={c.rows.slice(0, 8).map((r) => ({ label: valueLabel(c.name, r.key), value: r.events, note: `${r.share.toFixed(0)}%` }))}
            valueLabel={(r) => `${full(r.value)} · ${r.note ?? ''}`}
          />
        </ChartCard>
      ))}
    </div>
  );
}

/** The four things that depend on other people, each as the steps someone goes through (people at each step, against the first). */
const FUNNELS: Array<{ title: string; steps: EventName[] }> = [
  { title: 'Now playing', steps: ['nowplaying_enabled', 'nowplaying_shared'] },
  { title: 'Activity', steps: ['note_posted', 'heart_sent', 'comment_sent', 'reply_sent'] },
  { title: 'Communities', steps: ['community_created', 'community_joined', 'message_sent'] },
  { title: 'VibeParty', steps: ['vibeparty_created', 'vibeparty_joined'] },
];

function Funnels({ o, busy }: { o: Overview; busy: boolean }) {
  const by = new Map(o.features.map((f) => [f.name, f]));
  return (
    <ChartCard busy={busy} title="Social features" description="People who did each step at least once in the range, and how many times.">
      <div className="grid gap-x-8 gap-y-5 md:grid-cols-2">
        {FUNNELS.map((f) => {
          const rows = f.steps.map((s) => ({ s, row: by.get(s) }));
          const top = Math.max(1, ...rows.map((r) => r.row?.users ?? 0));
          return (
            <div key={f.title}>
              <h4 className="mb-2 text-xs font-semibold text-foreground">{f.title}</h4>
              <ul className="space-y-2">
                {rows.map(({ s, row }) => (
                  <li key={s} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-x-3 text-xs">
                    <span className="truncate text-muted-foreground" title={eventLabel(s)}>
                      {eventLabel(s)}
                    </span>
                    <span className="h-2 rounded-[4px] bg-muted" aria-hidden="true">
                      <span
                        className="block h-full rounded-[4px]"
                        style={{ width: `${(row?.users ?? 0) > 0 ? Math.max(2, ((row?.users ?? 0) / top) * 100) : 0}%`, background: COLOR.primary }}
                      />
                    </span>
                    <span className="min-w-20 text-right tabular-nums text-muted-foreground">
                      {full(row?.users ?? 0)} <span className="text-subtle-foreground">/ {full(row?.events ?? 0)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
      <p className="mt-3 text-[11px] text-subtle-foreground">Each figure is people / events.</p>
    </ChartCard>
  );
}

// ── trouble ──────────────────────────────────────────────────────────────────

function Errors({ o, busy }: { o: Overview; busy: boolean }) {
  return (
    <ChartCard busy={busy} title="Errors" description="What broke, by error class and the script it came from — never the message or what was on screen.">
      {o.errors.length === 0 ? (
        <p className="py-4 text-center text-[13px] text-muted-foreground">No errors reported in this range.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[32rem] border-collapse text-left text-xs">
            <thead className="text-muted-foreground">
              <tr>
                {['Error', 'Script', 'Times', 'Installs', 'Versions', 'Last seen'].map((h, i) => (
                  <th key={h} scope="col" className={cn('border-b px-2 py-1.5 font-medium', i >= 2 && i <= 3 && 'text-right')}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {o.errors.map((e) => (
                <tr key={`${e.kind}|${e.where}`} className="border-b border-border/60 last:border-0">
                  <td className="px-2 py-1.5 font-medium text-destructive-text">
                    <AlertTriangle className="mr-1 inline size-3 align-[-1px]" aria-hidden="true" />
                    {e.kind}
                  </td>
                  <td className="px-2 py-1.5 font-mono text-[11px]">{e.where}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{full(e.events)}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{full(e.installs)}</td>
                  <td className="px-2 py-1.5 text-muted-foreground">{e.versions.join(', ') || '—'}</td>
                  <td className="px-2 py-1.5 text-muted-foreground">{e.lastDay ? shortDate(e.lastDay) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </ChartCard>
  );
}

// ── who has it ───────────────────────────────────────────────────────────────

function Splits({ o, busy }: { o: Overview; busy: boolean }) {
  const total = (rows: readonly SplitRow[]) => rows.reduce((n, r) => n + r.installs, 0);
  const card = (title: string, rows: readonly SplitRow[], label: (v: string) => string, note?: string) =>
    rows.length === 0 ? null : (
      <ChartCard key={title} busy={busy} title={title} description={note}>
        <RankedBars
          rows={rows.slice(0, 8).map((r) => ({ label: label(r.value), value: r.installs, note: `${(percent(r.installs, total(rows)) ?? 0).toFixed(0)}%` }))}
          valueLabel={(r) => `${full(r.value)} · ${r.note ?? ''}`}
        />
      </ChartCard>
    );
  const cards = [
    card('Versions', o.versions, (v) => v, 'Installs active in the range, by the latest version they reported.'),
    card(
      'Browsers',
      o.platforms,
      (v) => (v === 'chrome' ? 'Chromium browsers' : v === 'firefox' ? 'Firefox' : tidy(v)),
      'Chrome, Edge, Brave and the like count as Chromium.',
    ),
    card('Languages', o.langs, (v) => v.toUpperCase()),
    card('Time zones', o.timezones, (v) => v.replace(/_/g, ' ')),
  ].filter(Boolean);
  if (cards.length === 0) return null;
  return <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">{cards}</div>;
}

// ── the whole page ───────────────────────────────────────────────────────────

function Heading({ children, description }: { children: ReactNode; description?: string }) {
  return (
    <div className="mb-2 mt-2 px-1">
      <h2 className="text-[13px] font-semibold tracking-tight">{children}</h2>
      {description && <p className="text-xs text-muted-foreground">{description}</p>}
    </div>
  );
}

export function Dashboard({ overview: o, busy }: { overview: Overview; busy: boolean }) {
  return (
    <div className="space-y-4">
      <Tiles o={o} />
      <div>
        <Heading>Over time</Heading>
        <ActivityCharts o={o} busy={busy} />
      </div>
      <Retention o={o} busy={busy} />
      <div>
        <Heading description="Every kind of thing pact counts, and who is on which style, tool and setting.">Usage</Heading>
        <div className="space-y-3">
          <Features o={o} busy={busy} />
          <Distributions o={o} busy={busy} />
          <Funnels o={o} busy={busy} />
        </div>
      </div>
      <div>
        <Heading>Health</Heading>
        <Errors o={o} busy={busy} />
      </div>
      <div>
        <Heading>The install base</Heading>
        <Splits o={o} busy={busy} />
      </div>
      <Notes o={o} />
    </div>
  );
}

function Notes({ o }: { o: Overview }) {
  const t = o.totals;
  return (
    <aside className="flex gap-2.5 rounded-lg border border-dashed p-3 text-xs leading-relaxed text-muted-foreground">
      <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
      <div className="space-y-1">
        <p>
          <strong className="font-medium text-foreground">How to read this.</strong> A person is one signed-in account, or one guest install — an install that
          has ever been signed in counts as that account. Days are UTC. Today is still in progress. Retention is per install (a browser), not per person.
        </p>
        <p>
          Numbers come from anonymous events anyone holding the app’s public key could also send, within rate limits — treat them as a good estimate, not an
          audit. Holding {full(t.storedEvents)} raw events{t.oldestEventDay ? ` back to ${shortDate(t.oldestEventDay)}` : ''}; raw events are deleted after 90
          days, the daily totals are kept.
        </p>
      </div>
    </aside>
  );
}

export { DataTable };
