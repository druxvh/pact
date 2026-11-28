/** The dashboard's tables as CSV files — straight from what is on screen (and, for "every event", from the server's per-day rows). */
import { downloadText } from '@/lib/download';
import { getAdminApi } from './api';
import { type Cell, toCsv } from './csv';
import { eventLabel, valueLabel } from './labels';
import type { Overview } from './types';

export type ExportKind = 'daily' | 'features' | 'values' | 'retention' | 'errors' | 'everything';

export const EXPORTS: ReadonlyArray<{ kind: ExportKind; label: string; hint: string }> = [
  { kind: 'daily', label: 'Daily totals', hint: 'People, sessions, events, new installs and sign-ups per day' },
  { kind: 'features', label: 'Feature usage', hint: 'People and events per kind of event' },
  { kind: 'values', label: 'Values', hint: 'Tools, styles, pages… with people and events' },
  { kind: 'retention', label: 'Retention cohorts', hint: 'New installs per day and who came back' },
  { kind: 'errors', label: 'Errors', hint: 'By error class and script' },
  { kind: 'everything', label: 'Every event, every day', hint: 'One row per day, event and value (from the server)' },
];

type Table = { name: string; header: string[]; rows: Cell[][] };

/** The CSV for one export, built from the overview (everything but `everything`, which needs the server). */
export function tableFor(kind: Exclude<ExportKind, 'everything'>, o: Overview): Table {
  switch (kind) {
    case 'daily':
      return {
        name: 'daily',
        header: ['day', 'people', 'signed_in', 'guests', 'weekly_people', 'monthly_people', 'installs', 'sessions', 'events', 'new_installs', 'new_signups'],
        rows: o.series.map((s) => [s.day, s.dau, s.accounts, s.guests, s.wau, s.mau, s.installs, s.sessions, s.events, s.newInstalls, s.newAccounts]),
      };
    case 'features':
      return {
        name: 'features',
        header: ['event', 'label', 'people', 'installs', 'events'],
        rows: o.features.map((f) => [f.name, eventLabel(f.name), f.users, f.installs, f.events]),
      };
    case 'values':
      return {
        name: 'values',
        header: ['event', 'value', 'label', 'people', 'installs', 'events'],
        rows: o.breakdown.map((b) => [b.name, b.key, valueLabel(b.name, b.key), b.users, b.installs, b.events]),
      };
    case 'retention':
      return {
        name: 'retention',
        header: ['cohort_day', 'new_installs', 'back_next_day', 'back_after_7_days', 'back_after_30_days'],
        rows: o.retention.map((r) => [r.day, r.size, r.d1, r.d7, r.d30]),
      };
    case 'errors':
      return {
        name: 'errors',
        header: ['error', 'script', 'times', 'installs', 'versions', 'last_seen'],
        rows: o.errors.map((e) => [e.kind, e.where, e.events, e.installs, e.versions.join(' '), e.lastDay]),
      };
  }
}

/** Save one table. Resolves with how many rows were written. */
export async function exportCsv(kind: ExportKind, o: Overview): Promise<number> {
  let table: Table;
  if (kind === 'everything') {
    const rows = await (await getAdminApi()).events({ from: o.range.from, to: o.range.to });
    table = {
      name: 'events',
      header: ['day', 'event', 'value', 'events', 'installs', 'people'],
      rows: rows.map((r) => [r.day, r.name, r.key, r.events, r.installs, r.users]),
    };
  } else {
    table = tableFor(kind, o);
  }
  downloadText(`pact-usage-${table.name}-${o.range.from}_${o.range.to}.csv`, toCsv(table.header, table.rows), 'text/csv;charset=utf-8');
  return table.rows.length;
}
