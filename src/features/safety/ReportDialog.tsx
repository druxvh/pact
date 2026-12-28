import { Flag } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { Button, Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Textarea } from '@/components/ui';
import { cleanText } from '@/features/nowplaying/track';
import { cn } from '@/lib/cn';
import { useOffline } from '@/lib/offlineHooks';
import { notify } from '@/lib/toast';
import { selectSignedIn, useAuthStore } from '@/store/useAuthStore';
import { requireSafetyApi } from './hooks';
import { closeReport, useReportDialog } from './reportStore';
import { DETAILS_MAX, explainReportError, KIND_WORD, REPORT_REASONS, type ReportReason, type ReportTarget } from './types';

/** "Report Maya’s note", "Report this message": the dialog's title, from what is known about the thing. */
export function reportTitle(t: Pick<ReportTarget, 'kind' | 'name'>): string {
  const word = KIND_WORD[t.kind];
  const who = cleanText(t.name, 40);
  if (t.kind === 'profile') return who ? `Report ${who}` : 'Report this profile';
  if (t.kind === 'community') return who ? `Report ${who}` : 'Report this community';
  return who ? `Report ${who}’s ${word}` : `Report this ${word}`;
}

function ReportForm({ target }: { target: ReportTarget }) {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const offline = useOffline();
  const detailsId = useId();
  const groupId = useId();
  const snippet = cleanText(target.snippet, 160);

  const send = async () => {
    if (!reason || busy || offline) return;
    setBusy(true);
    setProblem(null);
    try {
      await requireSafetyApi().report({ kind: target.kind, target: target.target, reason, details });
      if (useReportDialog.getState().target === target) closeReport(); // (not another one opened while this was being sent)
      notify.success('Report sent', 'A moderator will take a look. Thank you.');
    } catch (err) {
      setProblem(explainReportError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <DialogBody className="space-y-4">
        {snippet && (
          <blockquote className="line-clamp-3 break-words rounded-lg border bg-muted/30 px-3 py-2 text-[13px] leading-snug text-muted-foreground" dir="auto">
            {snippet}
          </blockquote>
        )}

        <fieldset className="m-0 min-w-0 border-0 p-0" aria-labelledby={groupId}>
          <legend id={groupId} className="mb-1.5 text-xs font-medium text-muted-foreground">
            What’s wrong?
          </legend>
          <div className="grid gap-1">
            {REPORT_REASONS.map((r) => {
              const selected = reason === r.id;
              return (
                <label
                  key={r.id}
                  className={cn(
                    'flex cursor-pointer items-center gap-2.5 rounded-md border px-2.5 py-1.5 text-[13px] transition-colors',
                    'focus-within:ring-4 focus-within:ring-ring/15',
                    selected ? 'border-brand/60 bg-brand-soft' : 'hover:border-foreground/25 hover:bg-accent/50',
                  )}
                >
                  <input type="radio" name="report-reason" value={r.id} checked={selected} onChange={() => setReason(r.id)} className="sr-only" />
                  <span
                    aria-hidden="true"
                    className={cn('grid size-3.5 shrink-0 place-items-center rounded-full border', selected ? 'border-brand bg-brand' : 'border-input')}
                  >
                    {selected && <span className="size-1 rounded-full bg-brand-foreground" />}
                  </span>
                  {r.label}
                </label>
              );
            })}
          </div>
        </fieldset>

        <div>
          <div className="mb-1.5 flex items-baseline justify-between">
            <label htmlFor={detailsId} className="text-xs font-medium text-muted-foreground">
              Anything to add? (optional)
            </label>
            <span className={cn('text-[11px] tabular-nums', details.length >= DETAILS_MAX ? 'text-warning-text' : 'text-subtle-foreground')} aria-live="polite">
              {details.length}/{DETAILS_MAX}
            </span>
          </div>
          <Textarea
            id={detailsId}
            value={details}
            maxLength={DETAILS_MAX}
            rows={3}
            placeholder="What happened, in a sentence or two"
            onChange={(e) => setDetails(e.target.value.slice(0, DETAILS_MAX))}
            className="min-h-16"
          />
        </div>

        <p className="text-xs leading-relaxed text-subtle-foreground">A moderator of pact will look at it. The person isn’t told who reported.</p>

        {offline && (
          <p role="status" className="rounded-md bg-warning-soft px-3 py-2 text-[13px] text-warning-text">
            Reporting needs a connection. Connect to the internet to send this.
          </p>
        )}
        {problem && (
          <p role="alert" className="rounded-md bg-destructive-soft px-3 py-2 text-[13px] text-destructive-text">
            {problem}
          </p>
        )}
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" onClick={closeReport}>
          Cancel
        </Button>
        <Button variant="primary" loading={busy} disabled={!reason || offline} onClick={() => void send()}>
          <Flag /> Send report
        </Button>
      </DialogFooter>
    </>
  );
}

/** The report dialog, mounted once in the app shell. Opened by `openReport`; closes itself when you sign out. */
export function ReportDialogHost() {
  const target = useReportDialog((s) => s.target);
  const signedIn = useAuthStore(selectSignedIn);
  useEffect(() => {
    if (!signedIn && target) closeReport();
  }, [signedIn, target]);
  return (
    <Dialog open={target !== null && signedIn} onOpenChange={(o) => !o && closeReport()}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{target ? reportTitle(target) : 'Report'}</DialogTitle>
          <DialogDescription>Tell us what’s wrong. Reports are for things that break the community guidelines.</DialogDescription>
        </DialogHeader>
        {/* remounted for each thing reported, so it always starts empty */}
        {target && <ReportForm key={`${target.kind}:${target.target}`} target={target} />}
      </DialogContent>
    </Dialog>
  );
}
