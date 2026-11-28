/** What the owner's dashboard reads: the JSON documents `admin_metrics_overview` and `admin_metrics_events` return (see supabase/migrations/20261122000000_metrics.sql). */

export type Totals = {
  /** Everyone who has ever signed up (the `profiles` table). */
  accounts: number;
  /** Installs ever seen (summed from the daily rollups). */
  installsEver: number;
  dau: number;
  wau: number;
  mau: number;
  eventsToday: number;
  sessionsToday: number;
  newInstallsToday: number;
  newAccountsToday: number;
  /** Signed-in accounts and guest installs active in the last 30 days. */
  activeAccounts30d: number;
  activeGuests30d: number;
  /** Raw events held right now, and the oldest day they go back to. */
  storedEvents: number;
  oldestEventDay: string | null;
  /** Days still to roll up (a long backlog is caught up ten days per call); 0 = the numbers are current. */
  rollupPending: number;
};

export type DayRow = {
  day: string;
  dau: number;
  wau: number;
  mau: number;
  installs: number;
  accounts: number;
  guests: number;
  sessions: number;
  events: number;
  newInstalls: number;
  newAccounts: number;
};

/** A cohort: the installs first seen on `day`, and how many of them were active again 1 / 7 / 30 days later (null = that day isn't over yet). */
export type CohortRow = { day: string; size: number; d1: number | null; d7: number | null; d30: number | null };

export type FeatureRow = { name: string; events: number; users: number; installs: number; days: number[] };
export type BreakdownRow = { name: string; key: string; events: number; users: number; installs: number; days: number[] };
export type ErrorRow = { kind: string; where: string; events: number; installs: number; lastDay: string; versions: string[] };
export type SplitRow = { value: string; installs: number; events: number };

export type Overview = {
  generatedAt: string;
  range: { from: string; to: string; days: number };
  totals: Totals;
  series: DayRow[];
  retention: CohortRow[];
  features: FeatureRow[];
  breakdown: BreakdownRow[];
  errors: ErrorRow[];
  versions: SplitRow[];
  platforms: SplitRow[];
  langs: SplitRow[];
  timezones: SplitRow[];
};

/** One (day, event, value) line of the per-day table behind the dashboard. */
export type EventRow = { day: string; name: string; key: string; events: number; installs: number; users: number };

export type AdminErrorCode = 'not_admin' | 'not_signed_in' | 'unavailable' | 'network';

export class AdminError extends Error {
  constructor(
    readonly code: AdminErrorCode,
    message?: string,
  ) {
    super(message ?? code);
    this.name = 'AdminError';
  }
}
