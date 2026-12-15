/**
 * `#/admin` — the owner's usage dashboard.
 *
 * It is not in the sidebar. The route is reachable by URL, but for anyone it isn't for it is simply not there: a guest, a signed-in
 * account that isn't in `app_admins`, and the moment before we know all see the loading shape and are then sent Home — the same thing
 * an unknown route does. Nothing about the page (or why it left) is shown to them. The database makes the same decision again for every
 * call, so this gate is a courtesy, not the lock.
 */
import { ChartColumn, Download, RefreshCw, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button, buttonClass, DropdownContent, DropdownItem, DropdownMenu, DropdownTrigger, EmptyState, PageHeader, Segmented, Spinner } from '@/components/ui';
import { notify } from '@/lib/toast';
import { useAuthStore } from '@/store/useAuthStore';
import { useNavStore } from '@/store/useNavStore';
import { AdminSkeleton, DashboardSkeleton } from './AdminSkeleton';
import { Dashboard } from './Dashboard';
import { isEmptyOverview } from './derive';
import { EXPORTS, exportCsv } from './exportCsv';
import { FlagsPanel } from './FlagsPanel';
import { ReportsPanel } from './ReportsPanel';
import { useAdminStore } from './store';
import type { AdminErrorCode, Overview } from './types';
import { useOverview } from './useOverview';

type Range = '7' | '30' | '90';
const RANGES = [
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
] as const;

const PROBLEM: Record<AdminErrorCode, { title: string; body: string }> = {
  network: { title: 'Couldn’t reach the server', body: 'Check your connection and try again. Nothing was lost.' },
  unavailable: {
    title: 'Usage metrics aren’t set up on this project',
    body: 'Run supabase/pending-setup.sql (part 5, “metrics”) in the Supabase SQL editor, then reload this page. docs/METRICS.md has the steps.',
  },
  not_admin: { title: 'This account isn’t an admin', body: 'Only accounts listed in app_admins can read usage numbers.' },
  not_signed_in: { title: 'Sign in again', body: 'Your session has ended. Sign in, then come back here.' },
};

export function AdminView() {
  const authStatus = useAuthStore((s) => s.status);
  const admin = useAdminStore((s) => s.status);
  const failed = useAdminStore((s) => s.failed);
  const fresh = useAdminStore((s) => s.fresh);
  const go = useNavStore((s) => s.go);
  // This page asks on its own once. A failed ask puts the status back to what it was, so asking again whenever it looks unanswered
  // would retry in a tight loop with no connection: after the one try, "Try again" is the person's.
  const [asked, setAsked] = useState(false);

  // not for you: leave exactly as an unknown route does — once the server has said so. A "no" this browser remembered may date from
  // before the account was made an admin, so it is asked again first (with no connection to ask, what it remembers stands).
  useEffect(() => {
    if (authStatus === 'guest' || (authStatus === 'signedIn' && admin === 'no' && (fresh || asked))) go('home', null, { replace: true });
  }, [authStatus, admin, fresh, asked, go]);
  // …and ask the server itself (not the memory of an earlier answer) when it hasn't said yet
  useEffect(() => {
    if (authStatus !== 'signedIn' || asked) return;
    if (admin === 'unknown' || (admin === 'no' && !fresh)) {
      void useAdminStore.getState().check(true);
      setAsked(true);
    }
  }, [authStatus, admin, fresh, asked]);

  // no answer because there was no connection (and nothing remembered): say so, with a way to try again — loading for ever would be worse
  if (authStatus === 'signedIn' && admin === 'unknown' && failed && asked)
    return <Problem code="network" reload={() => void useAdminStore.getState().check(true)} />;
  if (authStatus !== 'signedIn' || admin !== 'yes') return <AdminSkeleton />;
  return <AdminPage />;
}

function AdminPage() {
  const [range, setRange] = useState<Range>('30');
  const { data, phase, error, reload } = useOverview(Number(range));
  const busy = phase === 'refreshing' || phase === 'loading';
  const pending = data?.totals.rollupPending ?? 0;

  return (
    <div className="space-y-4">
      <PageHeader icon={ChartColumn} title="Usage metrics" description="Anonymous counts from every install — only admins can open this page" />

      {/* the remote kill switches: a one-line summary until opened, so a paused feature is never out of sight */}
      <FlagsPanel />

      {/* one row, above everything it scopes */}
      <div className="flex flex-wrap items-center gap-2" data-admin-filters>
        <Segmented aria-label="Range" size="sm" value={range} onValueChange={setRange} options={RANGES} />
        <Button variant="outline" size="sm" onClick={reload} disabled={phase === 'loading'}>
          <RefreshCw className={busy ? 'animate-spin' : undefined} /> Refresh
        </Button>
        <ExportMenu data={data && !isEmptyOverview(data) ? data : null} />
        <p role="status" className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground">
          {pending > 0 ? (
            <>
              <Spinner className="size-3" /> Catching up on older days ({pending} to go)…
            </>
          ) : data ? (
            <>Updated {updatedAt(data)} · days are UTC</>
          ) : null}
        </p>
      </div>

      <Body data={data} phase={phase} error={error} reload={reload} busy={busy} />
      <ReportsPanel />
    </div>
  );
}

function updatedAt(o: Overview): string {
  const t = new Date(o.generatedAt);
  return Number.isNaN(t.getTime()) ? 'just now' : t.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function Body({ data, phase, error, reload, busy }: { data: Overview | null; phase: string; error: AdminErrorCode | null; reload: () => void; busy: boolean }) {
  if (!data) {
    if (phase === 'error' && error) return <Problem code={error} reload={reload} />;
    return <DashboardSkeleton />;
  }
  return (
    <>
      {phase === 'error' && error && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/30 bg-destructive-soft px-3 py-2 text-[13px] text-destructive-text"
        >
          <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
          <span className="flex-1">{PROBLEM[error].title}. These are the numbers from before.</span>
          <Button variant="outline" size="xs" onClick={reload}>
            Try again
          </Button>
        </div>
      )}
      {isEmptyOverview(data) ? <Empty reload={reload} /> : <Dashboard overview={data} busy={busy} />}
    </>
  );
}

function Problem({ code, reload }: { code: AdminErrorCode; reload: () => void }) {
  const p = PROBLEM[code];
  return (
    <EmptyState
      icon={TriangleAlert}
      title={p.title}
      description={p.body}
      action={
        code === 'network' || code === 'unavailable' ? (
          <Button variant="outline" size="sm" onClick={reload}>
            <RefreshCw /> Try again
          </Button>
        ) : undefined
      }
    />
  );
}

function Empty({ reload }: { reload: () => void }) {
  return (
    <EmptyState
      icon={ChartColumn}
      title="Nothing has been counted yet"
      description="Events show up about a minute after someone uses pact. If you have just applied the SQL, open a few pages in a normal (built) copy of the extension — development builds never count — and refresh."
      action={
        <Button variant="outline" size="sm" onClick={reload}>
          <RefreshCw /> Refresh
        </Button>
      }
    />
  );
}

function ExportMenu({ data }: { data: Overview | null }) {
  const [saving, setSaving] = useState(false);
  const save = async (kind: (typeof EXPORTS)[number]['kind']) => {
    if (!data || saving) return;
    setSaving(true);
    try {
      const rows = await exportCsv(kind, data);
      notify.success('CSV saved', `${rows} row${rows === 1 ? '' : 's'}.`);
    } catch {
      notify.error('Couldn’t save that', 'Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };
  return (
    <DropdownMenu>
      <DropdownTrigger disabled={!data} className={buttonClass('outline', 'sm')}>
        <Download /> Export CSV
      </DropdownTrigger>
      <DropdownContent align="start" className="w-72">
        {EXPORTS.map((e) => (
          <DropdownItem key={e.kind} onClick={() => void save(e.kind)}>
            <span className="flex flex-col">
              <span>{e.label}</span>
              <span className="text-xs text-muted-foreground">{e.hint}</span>
            </span>
          </DropdownItem>
        ))}
      </DropdownContent>
    </DropdownMenu>
  );
}
