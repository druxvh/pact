/**
 * The owner's moderation queue: what people reported (`admin_reports`), newest first, with a way to decide each one. Open reports wait
 * for a decision; "Dismiss" says nothing was wrong, "Mark actioned" says it was dealt with (the content removed, the person warned…).
 *
 * Every field is another person's text. It is cleaned again here and only ever rendered as text, never as markup or a link.
 */
import { Check, Flag, RefreshCw, TriangleAlert, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge, Button, EmptyState, Segmented, Skeleton } from '@/components/ui';
import { cleanText } from '@/features/nowplaying/track';
import { getSafetyApi } from '@/features/safety/hooks';
import {
  type AdminReport,
  DETAILS_MAX,
  KIND_WORD,
  type ReportAction,
  type ReportFilter,
  reasonLabel,
  SafetyError,
  type SafetyErrorCode,
} from '@/features/safety/types';
import { relativeTime } from '@/lib/format';
import { notify } from '@/lib/toast';

const FILTERS = [
  { value: 'open', label: 'Open' },
  { value: 'resolved', label: 'Resolved' },
] as const;

/** An id, shortened to something that can be read out and compared. */
export const shortId = (id: string | null | undefined): string => {
  const s = cleanText(id, 64);
  return s.length > 8 ? s.slice(0, 8) : s || '—';
};

const PROBLEM: Partial<Record<SafetyErrorCode, string>> = {
  network: 'Couldn’t reach the server. Check your connection and try again.',
  unavailable: 'Reports aren’t set up on this project. Apply the moderation SQL in the Supabase SQL editor, then reload.',
  not_admin: 'This account isn’t an admin, so it can’t read reports.',
  not_signed_in: 'Your session has ended. Sign in, then come back here.',
};
const problemText = (code: SafetyErrorCode | null) => (code && PROBLEM[code]) || 'Couldn’t load the reports. Try again.';

type Phase = 'loading' | 'ready' | 'error';

function useReports(filter: ReportFilter) {
  const [items, setItems] = useState<AdminReport[]>([]);
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState<SafetyErrorCode | null>(null);
  const [tick, setTick] = useState(0);
  const run = useRef(0);
  const shown = useRef<ReportFilter>(filter);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `tick` is the "reload" trigger
  useEffect(() => {
    const id = ++run.current;
    // another list than the one on screen: start from nothing (never show open reports under "Resolved"); a plain reload keeps what is there
    if (shown.current !== filter) {
      shown.current = filter;
      setItems([]);
      setPhase('loading');
    } else setPhase((p) => (p === 'ready' ? 'ready' : 'loading'));
    const api = getSafetyApi();
    if (!api) {
      setError('not_signed_in');
      setPhase('error');
      return;
    }
    api.reports(filter).then(
      (rows) => {
        if (run.current !== id) return;
        setItems(rows);
        setError(null);
        setPhase('ready');
      },
      (err) => {
        if (run.current !== id) return;
        setError(err instanceof SafetyError ? err.code : 'network');
        setPhase('error');
      },
    );
    return () => {
      run.current++;
    };
  }, [filter, tick]);

  return { items, setItems, phase, error, reload: useCallback(() => setTick((t) => t + 1), []) };
}

function ReportRow({ report, onDecide, busy }: { report: AdminReport; onDecide?: (action: ReportAction) => void; busy: boolean }) {
  const kind = report.kind === 'other' ? 'item' : KIND_WORD[report.kind];
  const details = cleanText(report.details, DETAILS_MAX);
  return (
    <li className="space-y-1.5 py-3" data-report-id={report.id}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Badge tone="destructive">{reasonLabel(report.reason)}</Badge>
        <Badge tone="outline">{kind}</Badge>
        {report.status !== 'open' && (
          <Badge tone={report.status === 'actioned' ? 'success' : 'neutral'}>{report.status === 'actioned' ? 'Actioned' : 'Dismissed'}</Badge>
        )}
        <time dateTime={report.createdAt} className="ml-auto text-[11px] text-subtle-foreground">
          {relativeTime(report.createdAt)}
        </time>
      </div>
      {report.snapshot ? (
        <blockquote className="line-clamp-4 break-words rounded-lg border bg-muted/30 px-3 py-2 text-[13px] leading-snug" dir="auto">
          {report.snapshot}
        </blockquote>
      ) : (
        <p className="text-xs italic text-subtle-foreground">Nothing was saved of what was reported.</p>
      )}
      {details && (
        <p className="break-words text-[13px] leading-snug text-muted-foreground" dir="auto">
          “{details}”
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <p className="min-w-0 flex-1 basis-56 text-[11px] leading-snug text-subtle-foreground">
          Reported by <span className="font-mono">{shortId(report.reporterId)}</span> · {kind} <span className="font-mono">{shortId(report.target)}</span>
          {report.targetOwnerId && (
            <>
              {' '}
              · by <span className="font-mono">{shortId(report.targetOwnerId)}</span>
            </>
          )}
        </p>
        {onDecide && (
          <div className="flex items-center gap-1.5">
            <Button variant="outline" size="xs" disabled={busy} onClick={() => onDecide('dismiss')}>
              <X /> Dismiss
            </Button>
            <Button variant="outline" size="xs" disabled={busy} onClick={() => onDecide('actioned')}>
              <Check /> Mark actioned
            </Button>
          </div>
        )}
      </div>
    </li>
  );
}

/** The reports section of the owner's dashboard. */
export function ReportsPanel() {
  const [filter, setFilter] = useState<ReportFilter>('open');
  const { items, setItems, phase, error, reload } = useReports(filter);
  const [deciding, setDeciding] = useState<string | null>(null);

  const decide = async (report: AdminReport, action: ReportAction) => {
    const api = getSafetyApi();
    if (!api || deciding) return;
    setDeciding(report.id);
    try {
      await api.resolveReport(report.id, action);
      setItems((rows) => rows.filter((r) => r.id !== report.id));
      notify.success(action === 'dismiss' ? 'Report dismissed' : 'Marked as actioned');
    } catch (err) {
      const code = err instanceof SafetyError ? err.code : 'network';
      if (code === 'already_resolved' || code === 'not_found') {
        // decided elsewhere (the first decision stands) or gone: take it off the list and say so
        setItems((rows) => rows.filter((r) => r.id !== report.id));
        notify.info(
          code === 'already_resolved' ? 'Already decided' : 'That report is gone',
          code === 'already_resolved' ? 'The first decision stands.' : undefined,
        );
      } else notify.error('Couldn’t update that report', problemText(code));
    } finally {
      setDeciding(null);
    }
  };

  return (
    <section aria-labelledby="reports-title" className="space-y-3" data-admin-reports>
      <header className="flex flex-wrap items-center gap-2">
        <Flag className="size-3.5 shrink-0 text-brand-text" aria-hidden="true" />
        <h2 id="reports-title" className="text-[13px] font-semibold tracking-tight">
          Reports
        </h2>
        <p className="min-w-0 flex-1 text-xs text-muted-foreground">What people reported in messages, notes, comments, profiles and communities.</p>
        <Segmented aria-label="Show reports" size="sm" value={filter} onValueChange={setFilter} options={FILTERS} />
        <Button variant="outline" size="sm" onClick={reload} disabled={phase === 'loading'}>
          <RefreshCw className={phase === 'loading' ? 'animate-spin' : undefined} /> Refresh
        </Button>
      </header>

      <div className="rounded-lg border bg-card px-4 shadow-xs">
        {phase === 'loading' && items.length === 0 ? (
          <div className="space-y-3 py-4" role="status" aria-label="Loading reports">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : phase === 'error' && items.length === 0 ? (
          <div role="alert" className="flex flex-wrap items-center gap-3 py-4 text-[13px] text-destructive-text">
            <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1">{problemText(error)}</span>
            {error !== 'not_admin' && (
              <Button variant="outline" size="xs" onClick={reload}>
                Try again
              </Button>
            )}
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            className="my-4 border-0 p-4"
            icon={Flag}
            title={filter === 'open' ? 'No open reports' : 'Nothing resolved yet'}
            description={filter === 'open' ? 'When someone reports something, it shows up here.' : 'Reports you dismiss or mark as actioned are kept here.'}
          />
        ) : (
          <>
            {phase === 'error' && (
              <p role="alert" className="flex items-center gap-2 pt-3 text-xs text-destructive-text">
                <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" /> {problemText(error)} This is the list from before.
              </p>
            )}
            <ul aria-label={filter === 'open' ? 'Open reports' : 'Resolved reports'} className="divide-y divide-border/70">
              {items.map((r) => (
                <ReportRow key={r.id} report={r} busy={deciding === r.id} onDecide={filter === 'open' ? (action) => void decide(r, action) : undefined} />
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
