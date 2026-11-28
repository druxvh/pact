import { useEffect } from 'react';
import { pluralize } from '@/lib/format';
import { notify } from '@/lib/toast';
import { ReportDialogHost } from './ReportDialog';

/** One-shot note, in `sessionStorage`, that the account was deleted: the page reloads to start clean, and the toast follows it. Holds only a number. */
export const DELETED_NOTICE_KEY = 'pact-account-deleted';

/** Leave the note for the next page load (how many files couldn't be removed). */
export function leaveDeletedNotice(filesFailed: number): void {
  try {
    sessionStorage.setItem(DELETED_NOTICE_KEY, String(Math.max(0, Math.trunc(filesFailed) || 0)));
  } catch {
    /* private mode: the page just reloads without the toast */
  }
}

/** Read and remove the note. Returns the number of files that couldn't be removed, or null when there is no note. */
export function takeDeletedNotice(): number | null {
  try {
    const v = sessionStorage.getItem(DELETED_NOTICE_KEY);
    if (v === null) return null;
    sessionStorage.removeItem(DELETED_NOTICE_KEY);
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.min(n, 1_000_000) : 0;
  } catch {
    return null;
  }
}

/** Says "Your account was deleted" once, on the page that follows the deletion. */
function AccountDeletedNotice() {
  useEffect(() => {
    const failed = takeDeletedNotice();
    if (failed === null) return;
    notify.success('Your account was deleted', failed > 0 ? `${pluralize(failed, 'uploaded file')} couldn’t be removed from storage.` : undefined);
  }, []);
  return null;
}

/** Everything safety that lives once in the app shell: the report dialog, and the note after an account was deleted. */
export function SafetyHost() {
  return (
    <>
      <ReportDialogHost />
      <AccountDeletedNotice />
    </>
  );
}
