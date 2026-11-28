import { Flag } from 'lucide-react';
import { DropdownItem, IconButton } from '@/components/ui';
import { cleanText } from '@/features/nowplaying/track';
import { cn } from '@/lib/cn';
import { useCanReport } from './hooks';
import { openReport } from './reportStore';
import { KIND_WORD, type ReportTarget } from './types';

/** "Report message" — what the entry says, and what a screen reader hears ("Report message by Maya"). */
export function reportLabel(t: Pick<ReportTarget, 'kind'>): string {
  return `Report ${KIND_WORD[t.kind]}`;
}
const spokenLabel = (t: ReportTarget): string => {
  const who = cleanText(t.name, 40);
  return who ? `${reportLabel(t)} by ${who}` : reportLabel(t);
};

/**
 * The quiet "Report …" line of a "more" menu (put it inside a `DropdownContent`). Renders nothing for a guest, for your own things and
 * for anything that isn't real (a simulated demo friend), so a menu never offers what can't be done.
 */
export function ReportMenuItem({ report, label }: { report: ReportTarget; label?: string }) {
  const can = useCanReport(report);
  if (!can) return null;
  return (
    <DropdownItem icon={<Flag />} onClick={() => openReport(report)} aria-label={spokenLabel(report)}>
      {label ?? reportLabel(report)}
    </DropdownItem>
  );
}

/** A small flag button for places without a menu (a comment in a thread). Same rules as `ReportMenuItem`. */
export function ReportButton({ report, className }: { report: ReportTarget; className?: string }) {
  const can = useCanReport(report);
  if (!can) return null;
  return (
    <IconButton label={spokenLabel(report)} size="icon-xs" tooltip={false} className={cn(className)} onClick={() => openReport(report)}>
      <Flag />
    </IconButton>
  );
}
