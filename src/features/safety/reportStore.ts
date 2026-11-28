import { create } from 'zustand';
import { canReport } from './hooks';
import type { ReportTarget } from './types';

/**
 * What the report dialog (mounted once in the app shell) is about, or null when it is closed. In memory only: nothing about a report in
 * progress is kept, and a reload forgets it.
 */
export const useReportDialog = create<{ target: ReportTarget | null }>(() => ({ target: null }));

/**
 * Open the report dialog for a message, note, comment, person or community. Does nothing for a guest, for your own things, or for
 * something that isn't a real item (so no entry point can offer what the server would refuse).
 */
export function openReport(target: ReportTarget): boolean {
  if (!canReport(target)) return false;
  useReportDialog.setState({ target: { ...target } });
  return true;
}

export const closeReport = () => useReportDialog.setState({ target: null });
