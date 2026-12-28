/**
 * The real data layer for mute / block: the `activity_blocks` table (a person reads only their own rows) and the two functions that
 * write it, `set_relationship` and `clear_relationship` (supabase/migrations/20261123000000_activity_blocks.sql). Every rule — who
 * may be listed, the 500-person cap, the rate limit, what a saved name may hold — is in the database; this file only shapes requests
 * and turns refusals into `BlocksError`s. A project that hasn't had the migration yet answers `unavailable`.
 *
 * What comes back is cleaned before anyone sees it: ids must look like ids, the name goes through `cleanText`, and anything else is
 * dropped rather than shown. Only ever rendered as text.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { isTransient, timestamp } from '@/features/activity/supabaseRows';
import { isUserId } from '@/features/nowplaying/api';
import { cleanText } from '@/features/nowplaying/track';
import { supabase } from '@/lib/supabase/client';
import type { BlocksApi } from './api';
import { BLOCKS_MAX, BlocksError, LABEL_MAX, type RelationshipEntry } from './types';

function client(): SupabaseClient {
  if (!supabase) throw new BlocksError('unavailable', 'Accounts aren’t set up in this build.');
  return supabase;
}

type DbError = { code?: string; message?: string; status?: number } | null;

/** The migration isn't applied to this project yet (no such table / function). */
const isMissing = (e: DbError) =>
  !!e &&
  (['42P01', '42703', '42883', 'PGRST202', 'PGRST204', 'PGRST205'].includes(e.code ?? '') ||
    /does not exist|schema cache|could not find/i.test(e.message ?? ''));

/** What a database refusal means to the person. Order matters: the more specific rules first. */
export function toBlocksError(e: NonNullable<DbError>): BlocksError {
  const code = e.code ?? '';
  const message = e.message ?? '';
  if (/too_many/.test(message)) return new BlocksError('limit', message);
  if (/rate_limited/.test(message) || e.status === 429) return new BlocksError('rate_limited', message);
  if (isMissing(e)) return new BlocksError('unavailable', message);
  if (/not_signed_in/.test(message) || code === 'PGRST301' || e.status === 401 || /\bjwt\b/i.test(message)) return new BlocksError('not_signed_in', message);
  if (/invalid_target|invalid_kind/.test(message) || /^(22|23)/.test(code)) return new BlocksError('invalid', message);
  if (code === '42501' || e.status === 403 || /permission denied|row-level security/i.test(message)) return new BlocksError('not_allowed', message);
  if (/failed to fetch|network|load failed|fetch failed/i.test(message) || isTransient(e)) return new BlocksError('network', message);
  return new BlocksError('unavailable', message);
}

const fail = (e: NonNullable<DbError>): never => {
  throw toBlocksError(e);
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A row of `activity_blocks`, or null when it isn't one we can use. */
export function parseBlockRow(raw: unknown): RelationshipEntry | null {
  if (!isRecord(raw) || typeof raw.blocked_id !== 'string' || !isUserId(raw.blocked_id)) return null;
  if (raw.kind !== 'mute' && raw.kind !== 'block') return null;
  return { userId: raw.blocked_id, kind: raw.kind, label: cleanText(raw.label, LABEL_MAX), since: timestamp(raw.created_at) ?? new Date(0).toISOString() };
}

export function createSupabaseBlocksApi(me: string): BlocksApi {
  return {
    me,

    async list() {
      const { data, error } = await client()
        .from('activity_blocks')
        .select('blocked_id, kind, label, created_at')
        .order('created_at', { ascending: false })
        .limit(BLOCKS_MAX);
      if (error) return fail(error);
      const out: RelationshipEntry[] = [];
      const seen = new Set<string>();
      for (const row of Array.isArray(data) ? (data as unknown[]) : []) {
        const entry = parseBlockRow(row);
        if (entry && entry.userId !== me && !seen.has(entry.userId)) {
          seen.add(entry.userId);
          out.push(entry);
        }
      }
      return out;
    },

    async set(userId, kind, label) {
      if (!isUserId(userId) || userId === me) throw new BlocksError('invalid', 'That person can’t be muted.');
      if (kind !== 'mute' && kind !== 'block') throw new BlocksError('invalid');
      const { error } = await client().rpc('set_relationship', { p_user: userId, p_kind: kind, p_label: cleanText(label, LABEL_MAX) });
      if (error) fail(error);
    },

    async clear(userId) {
      if (!isUserId(userId)) throw new BlocksError('invalid');
      const { error } = await client().rpc('clear_relationship', { p_user: userId });
      if (error) fail(error);
    },
  };
}

let cached: { id: string; api: BlocksApi } | null = null;
/** One API object per signed-in user. */
export function blocksApiFor(userId: string): BlocksApi {
  if (!cached || cached.id !== userId) cached = { id: userId, api: createSupabaseBlocksApi(userId) };
  return cached.api;
}
