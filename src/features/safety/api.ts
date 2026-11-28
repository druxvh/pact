import type { AdminReport, ReportAction, ReportFilter, ReportInput, StorageFile } from './types';

/**
 * What the app needs from a backend for safety. `supabaseApi` is the real thing (the `report_content`, `admin_reports`,
 * `admin_resolve_report`, `my_storage_paths` and `delete_my_account` functions); `memoryApi` is an in-memory stand-in for tests and the
 * dev harness. Every rule (who may report what, how often, who may delete) is in the database; this only shapes the calls.
 */
export interface SafetyApi {
  /** The signed-in user's id. */
  readonly me: string;
  /**
   * Send a report. Rejects: `not_allowed` (the thing can't be seen), `rate_limited` (20 a day), `duplicate` (one open report per
   * target), `invalid`, `unavailable` (the migration isn't applied), `network`.
   */
  report(input: ReportInput): Promise<void>;

  /** Moderators only (`not_admin` otherwise): reports waiting (`open`) or decided (`resolved`), newest first. */
  reports(filter: ReportFilter, limit?: number): Promise<AdminReport[]>;
  /** Moderators only: decide a report. */
  resolveReport(id: string, action: ReportAction): Promise<void>;

  /** Every file in Storage that belongs to me (my picture and what I uploaded to communities). */
  storagePaths(): Promise<StorageFile[]>;
  /** Remove files from Storage. Never throws for one bad file: returns how many could NOT be removed. */
  removeFiles(files: StorageFile[]): Promise<number>;
  /**
   * Delete my account and everything of mine in the database. Rejects: `confirm_mismatch` (the typed username is wrong),
   * `must_transfer` (communities to hand over first, in `.communities`), `network`, `unavailable`.
   */
  deleteAccount(confirmUsername: string): Promise<void>;
}
