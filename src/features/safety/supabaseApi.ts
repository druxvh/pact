/**
 * The real data layer for safety, over the project's functions (see `SafetyApi`). Every rule lives in the database; this file shapes
 * requests and turns refusals into `SafetyError`s a person can read. A project that doesn't have the migration yet answers `unavailable`.
 *
 * Whatever comes back is another person's text and is cleaned before anyone sees it: ids must look like ids, names and snapshots go
 * through `cleanText`, anything else is dropped. Only ever rendered as text.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { isTransient, timestamp } from '@/features/activity/supabaseRows';
import { removeInBatches } from '@/features/community/storageCleanup';
import { isUserId } from '@/features/nowplaying/api';
import { cleanText } from '@/features/nowplaying/track';
import { supabase } from '@/lib/supabase/client';
import type { SafetyApi } from './api';
import {
  type AdminReport,
  DETAILS_MAX,
  isReportKind,
  isReportReason,
  type ReportInput,
  type ReportStatus,
  SafetyError,
  type StorageFile,
  type TransferCommunity,
} from './types';

/** The two buckets a person's files can be in. Nothing the server names outside this list is ever removed. (The second is `community-media`, see features/community/supabaseApi.) */
export const ALLOWED_BUCKETS: readonly string[] = ['avatars', 'community-media'];
const AVATARS = 'avatars';
/** Far more files than a person can have; a bound against a hostile answer. */
const FILES_MAX = 20_000;
/** Most reports a moderator's list asks for at once. */
const LIMIT_MAX = 200;

type DbError = { code?: string; message?: string; details?: string | null; status?: number } | null;

function client(): SupabaseClient {
  if (!supabase) throw new SafetyError('unavailable', 'Accounts aren’t set up in this build.');
  return supabase;
}

const isMissing = (e: NonNullable<DbError>) =>
  ['42P01', '42703', '42883', 'PGRST202', 'PGRST204', 'PGRST205'].includes(e.code ?? '') ||
  /does not exist|schema cache|could not find the function/i.test(e.message ?? '');

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The communities named in a `must_transfer` error's DETAIL (a JSON list of `{id, name}`); anything unreadable is dropped. */
export function parseTransferList(details: unknown): TransferCommunity[] {
  let raw: unknown = details;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(raw)) return [];
  const out: TransferCommunity[] = [];
  for (const item of raw.slice(0, 100)) {
    if (!isRecord(item) || typeof item.id !== 'string' || !isUserId(item.id)) continue;
    out.push({ id: item.id.toLowerCase(), name: cleanText(item.name, 80) || 'A community' });
  }
  return out;
}

/** What a database refusal means to the person. Order matters: the more specific rules first. Anything unknown is the generic `unavailable`. */
export function toSafetyError(e: NonNullable<DbError>): SafetyError {
  const code = e.code ?? '';
  const message = e.message ?? '';
  if (/must_transfer/.test(message)) return new SafetyError('must_transfer', message, parseTransferList(e.details));
  if (/confirm_mismatch/.test(message)) return new SafetyError('confirm_mismatch', message);
  if (/rate_limited|rate limit|too many|too_many/i.test(message) || e.status === 429) return new SafetyError('rate_limited', message);
  if (/duplicate|already[ _]reported|already_open|open report/i.test(message) || code === '23505') return new SafetyError('duplicate', message);
  if (/not_admin/.test(message)) return new SafetyError('not_admin', message);
  if (/already_resolved/.test(message)) return new SafetyError('already_resolved', message);
  if (/not_found/.test(message)) return new SafetyError('not_found', message);
  if (/not_signed_in/.test(message) || code === 'PGRST301' || e.status === 401 || /\bjwt\b/i.test(message)) return new SafetyError('not_signed_in', message);
  if (isMissing(e)) return new SafetyError('unavailable', message);
  if (/not_allowed/.test(message) || code === '42501' || e.status === 403 || /permission denied|row-level security/i.test(message))
    return new SafetyError('not_allowed', message);
  if (/invalid/i.test(message) || /^(22|23)/.test(code)) return new SafetyError('invalid', message);
  if (/failed to fetch|network|load failed|fetch failed/i.test(message) || isTransient(e)) return new SafetyError('network', message);
  return new SafetyError('unavailable', message);
}

/** What the thing said when it was reported: a string, or the readable text fields of an object. Clean, short, possibly empty. */
export function snapshotText(raw: unknown): string {
  if (typeof raw === 'string') return cleanText(raw, 400);
  if (!isRecord(raw)) return '';
  const parts: string[] = [];
  for (const key of ['text', 'body', 'name', 'display_name', 'username', 'title', 'description']) {
    const v = cleanText(raw[key], 300);
    if (v) parts.push(v);
  }
  return cleanText(parts.join(' · '), 400);
}

const STATUS: Record<string, ReportStatus> = { open: 'open', dismissed: 'dismissed', dismiss: 'dismissed', actioned: 'actioned' };

/** A row of `admin_reports`, or null when it isn't one we can show. */
export function parseReport(raw: unknown): AdminReport | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || raw.id.length === 0 || raw.id.length > 64) return null;
  const kind = isReportKind(raw.kind) ? raw.kind : 'other';
  const reason = isReportReason(raw.reason) ? raw.reason : 'other';
  const idOf = (v: unknown) => (typeof v === 'string' ? cleanText(v, 64) : '');
  const status = typeof raw.status === 'string' ? (STATUS[raw.status] ?? 'dismissed') : 'open';
  return {
    id: raw.id.replace(/\s+/g, ''),
    kind,
    target: idOf(raw.target),
    reason,
    details: cleanText(raw.details, DETAILS_MAX),
    snapshot: snapshotText(raw.snapshot),
    reporterId: idOf(raw.reporter_id),
    targetOwnerId: idOf(raw.target_owner_id) || null,
    status,
    createdAt: timestamp(raw.created_at) ?? new Date(0).toISOString(),
  };
}

/** The files named by `my_storage_paths`: pictures in `avatars`, the rest with their bucket. Only the two known buckets, only real paths. */
export function parseStoragePaths(raw: unknown): StorageFile[] {
  if (!isRecord(raw)) return [];
  const seen = new Set<string>();
  const out: StorageFile[] = [];
  const add = (bucket: unknown, path: unknown) => {
    if (typeof bucket !== 'string' || typeof path !== 'string' || !ALLOWED_BUCKETS.includes(bucket)) return;
    if (path.length === 0 || path.length > 512 || path.startsWith('/') || path.split('/').includes('..')) return;
    const key = `${bucket}/${path}`;
    if (seen.has(key) || out.length >= FILES_MAX) return;
    seen.add(key);
    out.push({ bucket, path });
  };
  for (const p of Array.isArray(raw.avatars) ? raw.avatars : []) add(AVATARS, p);
  for (const a of Array.isArray(raw.attachments) ? raw.attachments : []) if (isRecord(a)) add(a.bucket, a.path);
  return out;
}

export function createSupabaseSafetyApi(me: string): SafetyApi {
  const rpc = async (fn: string, args?: Record<string, unknown>) => {
    const { data, error } = await client().rpc(fn, args);
    if (error) throw toSafetyError(error as NonNullable<DbError>);
    return data as unknown;
  };

  return {
    me,

    async report(input: ReportInput) {
      if (!isReportKind(input.kind) || !isReportReason(input.reason)) throw new SafetyError('invalid');
      const target = typeof input.target === 'string' ? input.target.trim() : '';
      if (!target || target.length > 64) throw new SafetyError('invalid');
      await rpc('report_content', { p_kind: input.kind, p_target: target, p_reason: input.reason, p_details: cleanText(input.details, DETAILS_MAX) });
    },

    async reports(filter, limit = 100) {
      const p_limit = Math.min(LIMIT_MAX, Math.max(1, Math.trunc(limit) || 100));
      // the database lists one status at a time (open | dismissed | actioned): "resolved" is the two decided ones, newest first
      const statuses = filter === 'open' ? ['open'] : ['dismissed', 'actioned'];
      const out: AdminReport[] = [];
      for (const p_status of statuses) {
        const data = await rpc('admin_reports', { p_status, p_limit });
        for (const row of Array.isArray(data) ? data : []) {
          const r = parseReport(row);
          if (r) out.push(r);
        }
      }
      return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, p_limit);
    },

    async resolveReport(id, action) {
      if (action !== 'dismiss' && action !== 'actioned') throw new SafetyError('invalid');
      await rpc('admin_resolve_report', { p_id: id, p_action: action });
    },

    async storagePaths() {
      return parseStoragePaths(await rpc('my_storage_paths'));
    },

    async removeFiles(files) {
      const byBucket = new Map<string, string[]>();
      let failed = 0;
      for (const f of files) {
        if (!ALLOWED_BUCKETS.includes(f.bucket)) {
          failed += 1;
          continue;
        }
        byBucket.set(f.bucket, [...(byBucket.get(f.bucket) ?? []), f.path]);
      }
      for (const [bucket, paths] of byBucket) {
        try {
          failed += await removeInBatches((batch) => client().storage.from(bucket).remove(batch), paths);
        } catch {
          failed += paths.length;
        }
      }
      return failed;
    },

    async deleteAccount(confirmUsername) {
      await rpc('delete_my_account', { p_confirm: confirmUsername });
    },
  };
}

let cached: { id: string; api: SafetyApi } | null = null;
/** One API object per signed-in user. */
export function safetyApiFor(userId: string): SafetyApi {
  if (!cached || cached.id !== userId) cached = { id: userId, api: createSupabaseSafetyApi(userId) };
  return cached.api;
}
