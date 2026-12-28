/**
 * What the "Feature switches" panel needs from a backend: read the switches fresh from the server, and set one (`admin_set_flag`, admins only).
 * `createFlagsAdminApi` is the real one over the shared client; `createMemoryFlagsAdminApi` (tests, the dev harness) keeps them in memory.
 */
import { FLAG_DEFAULTS, type FlagKey, type Flags } from '@/lib/flags/keys';
import { isFlagsPayload, parseFlags } from '@/lib/flags/parse';
import { type RpcClient, toAdminError } from './api';
import { AdminError } from './types';

/** What the server said about a change: who made it and when, when it says so (null = it did not). */
export type FlagChange = { by: string | null; at: string | null };

export interface FlagsAdminApi {
  /** The switches as the server has them right now (not the page's remembered copy). */
  read(): Promise<Flags>;
  set(key: FlagKey, enabled: boolean): Promise<FlagChange>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `admin_set_flag` may return the changed row (or nothing): take a name and a time from it if they are there, and nothing else. Hostile-safe. */
export function parseFlagChange(data: unknown): FlagChange {
  const row = Array.isArray(data) ? data[0] : data;
  const out: FlagChange = { by: null, at: null };
  if (!row || typeof row !== 'object') return out;
  const o = row as Record<string, unknown>;
  const text = (...keys: string[]) => {
    for (const k of keys) {
      const v = o[k];
      if (typeof v === 'string' && v.trim()) return v.trim().slice(0, 80);
    }
    return null;
  };
  const by = text('updated_by_name', 'updatedByName', 'updated_by', 'updatedBy', 'by');
  out.by = by && !UUID.test(by) ? by : null; // an account id says nothing to the owner
  const at = text('updated_at', 'updatedAt', 'at');
  out.at = at && !Number.isNaN(Date.parse(at)) ? new Date(at).toISOString() : null;
  return out;
}

export function createFlagsAdminApi(client: () => RpcClient | null): FlagsAdminApi {
  const rpc = async (fn: string, args?: Record<string, unknown>) => {
    const c = client();
    if (!c) throw new AdminError('unavailable', 'Accounts aren’t set up in this build.');
    const { data, error, status } = await c.rpc(fn, args);
    if (error) throw toAdminError({ status, ...error });
    return data;
  };
  return {
    async read() {
      const data = await rpc('feature_flags');
      if (!isFlagsPayload(data)) throw new AdminError('unavailable', 'The server did not answer with switches.');
      return parseFlags(data);
    },
    async set(key, enabled) {
      return parseFlagChange(await rpc('admin_set_flag', { p_key: key, p_enabled: enabled }));
    },
  };
}

// ── which one is in use ──

let override: FlagsAdminApi | null = null;
/** Test / dev-harness override. Production never sets this. */
export const setFlagsAdminApiForTesting = (api: FlagsAdminApi | null) => {
  override = api;
};

let real: FlagsAdminApi | null = null;
export async function getFlagsAdminApi(): Promise<FlagsAdminApi> {
  if (override) return override;
  if (!real) {
    const { supabase } = await import('@/lib/supabase/client');
    real = createFlagsAdminApi(() => supabase as unknown as RpcClient | null);
  }
  return real;
}

// ── in memory ──

export type MemoryFlagsMode = 'demo' | 'allOn' | 'error' | 'offline' | 'unset' | 'refuses' | 'notAdmin';

export type MemoryFlagsAdminApi = FlagsAdminApi & { state: Flags; calls: Array<{ key: FlagKey; enabled: boolean }> };

/** `demo`: two switches already off. `allOn`: everything on. `error`/`offline`/`unset`/`notAdmin`: reading fails. `refuses`: reading works, every change is refused. */
export function createMemoryFlagsAdminApi({ mode = 'demo', who = 'You' }: { mode?: MemoryFlagsMode; who?: string | null } = {}): MemoryFlagsAdminApi {
  const state: Flags = { ...FLAG_DEFAULTS, ...(mode === 'demo' ? { gifs: false, discover: false } : null) };
  const calls: MemoryFlagsAdminApi['calls'] = [];
  return {
    state,
    calls,
    async read() {
      if (mode === 'error') throw new AdminError('unavailable');
      if (mode === 'offline') throw new AdminError('network');
      if (mode === 'unset') throw new AdminError('unavailable');
      if (mode === 'notAdmin') throw new AdminError('not_admin');
      return { ...state };
    },
    async set(key, enabled) {
      calls.push({ key, enabled });
      if (mode === 'refuses') throw new AdminError('unavailable', 'refused');
      if (mode === 'offline') throw new AdminError('network');
      if (mode === 'notAdmin') throw new AdminError('not_admin');
      state[key] = enabled;
      return { by: who, at: new Date().toISOString() };
    },
  };
}
