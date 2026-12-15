/**
 * An in-memory "server" + per-user API that follows the contract's rules: a report needs a kind, a reason and a target someone can see;
 * details are cleaned and held to 500 characters; at most 20 reports a day; one open report per person and target (a repeat is a
 * silent success that stores nothing but still counts); only admins read or
 * decide reports; deleting an account needs the typed username and refuses while the person administers a community that still has
 * other members. Used by tests and the dev harness — never a real account.
 */
import { cleanText } from '@/features/nowplaying/track';
import type { SafetyApi } from './api';
import {
  type AdminReport,
  DETAILS_MAX,
  isReportKind,
  isReportReason,
  REPORTS_PER_DAY,
  type ReportInput,
  SafetyError,
  type StorageFile,
  type TransferCommunity,
} from './types';

export type MemoryReportMode = 'demo' | 'empty' | 'error' | 'offline';

export type StoredReport = AdminReport;

export class MemorySafetyServer {
  /** Set false to see how the app behaves when the migration isn't applied. */
  available = true;
  /** `error`: every call fails as the server would; `offline`: as a dropped connection would. */
  mode: MemoryReportMode = 'demo';
  /** Who may read and decide reports. */
  admins = new Set<string>();
  /** Everything reported so far. */
  reports: StoredReport[] = [];
  /** Which targets a viewer may report (`not_allowed` otherwise). Default: all. */
  canSee: (viewer: string, kind: string, target: string) => boolean = () => true;
  /** When set, the next write rejects with this (to exercise failure messages). */
  failNext: SafetyError | null = null;
  /** Usernames, for the typed confirmation. */
  usernames = new Map<string, string>();
  /** Communities each person administers that still have other members. */
  transfers = new Map<string, TransferCommunity[]>();
  /** Files each person has in Storage. */
  files = new Map<string, StorageFile[]>();
  /** Files that can't be removed (to exercise "N files couldn't be removed"). */
  stuckFiles = new Set<string>();
  /** Accounts that have been deleted. */
  deleted = new Set<string>();
  /** Every report call that counted toward the daily limit (a repeat counts, though it stores nothing). */
  private sent: Array<{ by: string; at: number }> = [];
  /** What was done, in order — for tests. */
  log: string[] = [];
  /** The clock. */
  now = () => Date.now();
  private seq = 0;

  /** Add a report without going through the API (seed data). */
  seed(r: Partial<StoredReport> & { reporterId: string }): StoredReport {
    const report: StoredReport = {
      id: r.id ?? `r${++this.seq}`,
      kind: r.kind ?? 'message',
      target: r.target ?? `t${this.seq}`,
      reason: r.reason ?? 'spam',
      details: r.details ?? '',
      snapshot: r.snapshot ?? '',
      reporterId: r.reporterId,
      targetOwnerId: r.targetOwnerId ?? null,
      status: r.status ?? 'open',
      createdAt: r.createdAt ?? new Date(this.now()).toISOString(),
    };
    this.reports.push(report);
    return report;
  }

  api(me: string): SafetyApi {
    const need = () => {
      if (!this.available) throw new SafetyError('unavailable');
      if (this.mode === 'offline') throw new SafetyError('network');
      if (this.mode === 'error') throw new SafetyError('unavailable', 'The server said no.');
    };
    const write = () => {
      need();
      const f = this.failNext;
      if (f) {
        this.failNext = null;
        throw f;
      }
    };
    const admin = () => {
      need();
      if (!this.admins.has(me)) throw new SafetyError('not_admin');
    };

    return {
      me,

      report: async (input: ReportInput) => {
        write();
        if (!isReportKind(input.kind) || !isReportReason(input.reason) || !input.target) throw new SafetyError('invalid');
        if (!this.canSee(me, input.kind, input.target)) throw new SafetyError('not_allowed');
        const dayAgo = this.now() - 86_400_000;
        this.sent = this.sent.filter((s) => s.at > dayAgo);
        if (this.sent.filter((s) => s.by === me).length >= REPORTS_PER_DAY) throw new SafetyError('rate_limited');
        this.sent.push({ by: me, at: this.now() }); // every call counts, a repeat too
        // a second open report of the same thing by the same person is a silent success: nothing is stored
        if (this.reports.some((r) => r.reporterId === me && r.kind === input.kind && r.target === input.target && r.status === 'open')) return;
        this.seed({
          reporterId: me,
          kind: input.kind,
          target: input.target,
          reason: input.reason,
          details: cleanText(input.details, DETAILS_MAX),
          snapshot: `(what ${input.kind} ${input.target} said)`,
        });
        this.log.push(`report:${input.kind}:${input.target}`);
      },

      reports: async (filter, limit = 100) => {
        admin();
        const rows = this.reports.filter((r) => (filter === 'open' ? r.status === 'open' : r.status !== 'open'));
        return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
      },

      resolveReport: async (id, action) => {
        write();
        admin();
        const r = this.reports.find((x) => x.id === id);
        if (!r) throw new SafetyError('not_found');
        if (r.status !== 'open') throw new SafetyError('already_resolved');
        r.status = action === 'dismiss' ? 'dismissed' : 'actioned';
      },

      storagePaths: async () => {
        need();
        this.log.push('paths');
        return [...(this.files.get(me) ?? [])];
      },

      removeFiles: async (files) => {
        need();
        this.log.push(`remove:${files.length}`);
        let failed = 0;
        for (const f of files) {
          if (this.stuckFiles.has(f.path)) failed += 1;
          else
            this.files.set(
              me,
              (this.files.get(me) ?? []).filter((m) => !(m.bucket === f.bucket && m.path === f.path)),
            );
        }
        return failed;
      },

      deleteAccount: async (confirmUsername) => {
        write();
        const username = this.usernames.get(me);
        if (!username || confirmUsername.trim().toLowerCase() !== username.toLowerCase()) throw new SafetyError('confirm_mismatch');
        const handOver = this.transfers.get(me) ?? [];
        if (handOver.length > 0) throw new SafetyError('must_transfer', 'must_transfer', handOver);
        this.deleted.add(me);
        this.log.push('delete');
      },
    };
  }
}
