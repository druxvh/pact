/**
 * The server's documents, read defensively: whatever arrives is turned into the types the page expects — a missing field is zero or
 * empty, a wrong type is zero or empty, a long string is cut — so a newer or older server can never crash the page, and nothing in it
 * is ever rendered as markup (the page only ever shows these as text).
 */
import type { BreakdownRow, CohortRow, DayRow, ErrorRow, EventRow, FeatureRow, Overview, SplitRow, Totals } from './types';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
export const num = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : 0;
const nullableNum = (v: unknown): number | null => (v === null || v === undefined ? null : num(v));
export const text = (v: unknown, max = 60): string => (typeof v === 'string' ? v.slice(0, max) : '');
const day = (v: unknown): string => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : '');
const nums = (v: unknown, cap = 400): number[] => list(v).slice(0, cap).map(num);

const parseTotals = (v: unknown): Totals => {
  const t = isRecord(v) ? v : {};
  return {
    accounts: num(t.accounts),
    installsEver: num(t.installs_ever),
    dau: num(t.dau),
    wau: num(t.wau),
    mau: num(t.mau),
    eventsToday: num(t.events_today),
    sessionsToday: num(t.sessions_today),
    newInstallsToday: num(t.new_installs_today),
    newAccountsToday: num(t.new_accounts_today),
    activeAccounts30d: num(t.active_accounts_30d),
    activeGuests30d: num(t.active_guests_30d),
    storedEvents: num(t.stored_events),
    oldestEventDay: day(t.oldest_event_day) || null,
    rollupPending: num(t.rollup_pending),
  };
};

const parseDay = (v: unknown): DayRow => {
  const r = isRecord(v) ? v : {};
  return {
    day: day(r.day),
    dau: num(r.dau),
    wau: num(r.wau),
    mau: num(r.mau),
    installs: num(r.installs),
    accounts: num(r.accounts),
    guests: num(r.guests),
    sessions: num(r.sessions),
    events: num(r.events),
    newInstalls: num(r.new_installs),
    newAccounts: num(r.new_accounts),
  };
};

const parseCohort = (v: unknown): CohortRow => {
  const r = isRecord(v) ? v : {};
  return { day: day(r.day), size: num(r.size), d1: nullableNum(r.d1), d7: nullableNum(r.d7), d30: nullableNum(r.d30) };
};

const parseFeature = (v: unknown): FeatureRow => {
  const r = isRecord(v) ? v : {};
  return { name: text(r.name, 40), events: num(r.events), users: num(r.users), installs: num(r.installs), days: nums(r.days) };
};

const parseBreakdown = (v: unknown): BreakdownRow => {
  const r = isRecord(v) ? v : {};
  return { name: text(r.name, 40), key: text(r.key, 90), events: num(r.events), users: num(r.users), installs: num(r.installs), days: nums(r.days) };
};

const parseError = (v: unknown): ErrorRow => {
  const r = isRecord(v) ? v : {};
  return {
    kind: text(r.kind, 40),
    where: text(r.where, 40),
    events: num(r.events),
    installs: num(r.installs),
    lastDay: day(r.last_day),
    versions: list(r.versions)
      .slice(0, 12)
      .map((x) => text(x, 20))
      .filter(Boolean),
  };
};

const parseSplit = (v: unknown): SplitRow => {
  const r = isRecord(v) ? v : {};
  return { value: text(r.value, 40), installs: num(r.installs), events: num(r.events) };
};

export function parseOverview(v: unknown): Overview {
  const o = isRecord(v) ? v : {};
  const range = isRecord(o.range) ? o.range : {};
  return {
    generatedAt: typeof o.generated_at === 'string' ? o.generated_at.slice(0, 40) : '',
    range: { from: day(range.from), to: day(range.to), days: num(range.days) },
    totals: parseTotals(o.totals),
    series: list(o.series).slice(0, 120).map(parseDay),
    retention: list(o.retention).slice(0, 120).map(parseCohort),
    features: list(o.features).slice(0, 80).map(parseFeature),
    breakdown: list(o.breakdown).slice(0, 400).map(parseBreakdown),
    errors: list(o.errors).slice(0, 50).map(parseError),
    versions: list(o.versions).slice(0, 20).map(parseSplit),
    platforms: list(o.platforms).slice(0, 20).map(parseSplit),
    langs: list(o.langs).slice(0, 20).map(parseSplit),
    timezones: list(o.timezones).slice(0, 20).map(parseSplit),
  };
}

export function parseEventRows(v: unknown): EventRow[] {
  return list(v)
    .slice(0, 20_000)
    .map((x): EventRow => {
      const r = isRecord(x) ? x : {};
      return { day: day(r.day), name: text(r.name, 40), key: text(r.key, 90), events: num(r.events), installs: num(r.installs), users: num(r.users) };
    });
}
