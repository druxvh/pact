/**
 * "Feature switches" on the owner's dashboard: one switch per risky feature (lib/flags). Turning one off pauses it for everyone — clients
 * pick the change up within about 10 minutes, without a store update. The page shows the switch the moment it is pressed and puts it back
 * (with the reason, in place) if the server says no; nothing here ever toasts.
 */
import { ChevronDown, CirclePause, RefreshCw, TriangleAlert } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Skeleton, Switch } from '@/components/ui';
import { cn } from '@/lib/cn';
import { FLAG_DEFAULTS, FLAG_INFO, FLAG_KEYS, type FlagKey, type Flags } from '@/lib/flags/keys';
import { useFlagsStore } from '@/lib/flags/store';
import { getFlagsAdminApi } from './flagsApi';
import { AdminError, type AdminErrorCode } from './types';

type Phase = 'loading' | 'ready' | 'error';
type Change = { by: string | null; at: string };

/** What the owner is told when a read or a change fails. */
export const FLAGS_PROBLEM: Record<AdminErrorCode, string> = {
  network: 'Couldn’t reach the server. Nothing was changed.',
  unavailable: 'The switches aren’t set up on this project yet — run the feature-switches SQL (supabase/pending-setup.sql), then try again.',
  not_admin: 'Only an admin can change these.',
  not_signed_in: 'Your session has ended. Sign in again.',
};

const codeOf = (e: unknown): AdminErrorCode => (e instanceof AdminError ? e.code : 'network');

const whenText = (c: Change): string => {
  const t = new Date(c.at);
  const when = Number.isNaN(t.getTime()) ? 'just now' : t.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  return c.by ? `Changed by ${c.by}, ${when}` : `Changed ${when}`;
};

export function FlagsPanel({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const [phase, setPhase] = useState<Phase>('loading');
  const [problem, setProblem] = useState<AdminErrorCode | null>(null);
  const [flags, setFlags] = useState<Flags>({ ...FLAG_DEFAULTS });
  const [pending, setPending] = useState<ReadonlySet<FlagKey>>(new Set());
  const [rowError, setRowError] = useState<Partial<Record<FlagKey, AdminErrorCode>>>({});
  const [changes, setChanges] = useState<Partial<Record<FlagKey, Change>>>({});
  /** What the server last confirmed, so a refused change goes back to it (and a second change sends the latest of the others). */
  const confirmed = useRef<Flags>({ ...FLAG_DEFAULTS });
  const run = useRef(0);

  const load = useCallback(async () => {
    const id = ++run.current;
    setPhase((p) => (p === 'ready' ? p : 'loading'));
    try {
      const next = await (await getFlagsAdminApi()).read();
      if (run.current !== id) return;
      confirmed.current = next;
      setFlags(next);
      setProblem(null);
      setPhase('ready');
    } catch (e) {
      if (run.current !== id) return;
      setProblem(codeOf(e));
      setPhase((p) => (p === 'ready' ? p : 'error'));
    }
  }, []);

  useEffect(() => {
    void load();
    return () => {
      run.current++;
    };
  }, [load]);

  const toggle = async (key: FlagKey, enabled: boolean) => {
    if (pending.has(key)) return;
    const before = confirmed.current[key];
    setFlags((f) => ({ ...f, [key]: enabled })); // shown at once
    setPending((p) => new Set(p).add(key));
    setRowError(({ [key]: _gone, ...rest }) => rest);
    try {
      const done = await (await getFlagsAdminApi()).set(key, enabled);
      confirmed.current = { ...confirmed.current, [key]: enabled };
      setChanges((c) => ({ ...c, [key]: { by: done.by, at: done.at ?? new Date().toISOString() } }));
      // this very tab: the page's own copy follows at once instead of waiting for its next read
      useFlagsStore.getState().apply(confirmed.current);
    } catch (e) {
      setFlags((f) => ({ ...f, [key]: before })); // …and put back
      setRowError((r) => ({ ...r, [key]: codeOf(e) }));
    } finally {
      setPending((p) => {
        const n = new Set(p);
        n.delete(key);
        return n;
      });
    }
  };

  const paused = FLAG_KEYS.filter((k) => !flags[k]);
  const summary =
    phase === 'ready' ? (paused.length === 0 ? 'Everything is on' : `${paused.length} paused: ${paused.map((k) => FLAG_INFO[k].label).join(', ')}`) : null;

  return (
    <section aria-label="Feature switches" data-flags-panel className="rounded-lg border bg-card text-card-foreground shadow-xs">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="flags-body"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-3 rounded-lg px-4 py-3 text-left outline-offset-[-2px]"
      >
        <span
          className={cn(
            'grid size-8 shrink-0 place-items-center rounded-lg',
            paused.length ? 'bg-warning-soft text-warning-text' : 'bg-brand-soft text-brand-text',
          )}
        >
          <CirclePause className="size-4" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold tracking-tight">Feature switches</span>
          <span className="block truncate text-xs text-muted-foreground">{summary ?? (phase === 'error' ? 'Couldn’t load' : 'Loading…')}</span>
        </span>
        <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} aria-hidden="true" />
      </button>

      {open && (
        <div id="flags-body" className="border-t px-4 pb-3 pt-2">
          <p className="pb-2 text-xs leading-snug text-muted-foreground">
            Turning a switch off pauses that feature for everyone, without a store update. Clients pick a change up within about 10 minutes (a page that is
            already open, the next time it asks).
          </p>

          {phase === 'loading' && (
            <div className="space-y-2" aria-hidden="true">
              {FLAG_KEYS.map((k) => (
                <Skeleton key={k} className="h-10 w-full" />
              ))}
            </div>
          )}

          {phase === 'error' && problem && (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/30 bg-destructive-soft px-3 py-2 text-[13px] text-destructive-text"
            >
              <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
              <span className="flex-1">{FLAGS_PROBLEM[problem]}</span>
              <Button variant="outline" size="xs" onClick={() => void load()}>
                <RefreshCw /> Try again
              </Button>
            </div>
          )}

          {phase === 'ready' && (
            <>
              {problem && (
                <p role="alert" className="pb-2 text-xs text-destructive-text">
                  {FLAGS_PROBLEM[problem]} These are the switches from before.
                </p>
              )}
              <ul className="divide-y">
                {FLAG_KEYS.map((key) => {
                  const on = flags[key];
                  const err = rowError[key];
                  const change = changes[key];
                  const id = `flag-${key}`;
                  return (
                    <li key={key} data-flag={key} className="flex items-start justify-between gap-3 py-2.5">
                      <label htmlFor={id} className="min-w-0 flex-1">
                        <span className="flex items-center gap-2 text-[13px] font-medium">
                          {FLAG_INFO[key].label}
                          <span
                            className={cn(
                              'rounded-sm px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide',
                              on ? 'bg-success-soft text-success-text' : 'bg-warning-soft text-warning-text',
                            )}
                          >
                            {on ? 'On' : 'Paused'}
                          </span>
                        </span>
                        <span className="block text-xs leading-snug text-muted-foreground">{FLAG_INFO[key].description}</span>
                        {change && <span className="block text-xs text-subtle-foreground">{whenText(change)}</span>}
                        {err && (
                          <span role="alert" className="mt-0.5 block text-xs text-destructive-text">
                            {FLAGS_PROBLEM[err]}
                          </span>
                        )}
                      </label>
                      <Switch id={id} checked={on} disabled={pending.has(key)} onCheckedChange={(v) => void toggle(key, v)} aria-label={FLAG_INFO[key].label} />
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      )}
    </section>
  );
}
