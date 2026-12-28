import { parseEventRows, parseOverview } from './parse';
import { AdminError, type AdminErrorCode, type EventRow, type Overview } from './types';

/** What the dashboard needs from a backend. `supabaseApi` is the real one; `memoryApi` (tests and the dev harness) fabricates numbers. */
export interface AdminApi {
  /** Is the signed-in account in `app_admins`? (False for anyone else — and when the metrics SQL isn't applied.) */
  isAdmin(): Promise<boolean>;
  overview(days: number): Promise<Overview>;
  events(range: { from?: string; to?: string; name?: string }): Promise<EventRow[]>;
}

type DbError = { code?: string; message?: string; status?: number } | null;

/** What a refusal from the database means here. `not_admin` is also what an unsigned-in caller gets (no permission on the function). */
export function toAdminError(e: NonNullable<DbError>): AdminError {
  const code = e.code ?? '';
  const message = e.message ?? '';
  let kind: AdminErrorCode = 'unavailable';
  if (/not_admin/.test(message) || code === '42501' || e.status === 403) kind = 'not_admin';
  else if (code === 'PGRST301' || e.status === 401 || /\bjwt\b/i.test(message)) kind = 'not_signed_in';
  else if (['42883', 'PGRST202', '42P01'].includes(code) || /could not find the function|does not exist|schema cache/i.test(message)) kind = 'unavailable';
  // a server in trouble (5xx, a timeout, too many requests) gave no answer: the same as no connection
  else if (
    /failed to fetch|network|load failed|fetch failed/i.test(message) ||
    code === '57014' ||
    (e.status ?? 0) >= 500 ||
    e.status === 408 ||
    e.status === 429
  )
    kind = 'network';
  return new AdminError(kind, message);
}

/** The real implementation over a Supabase-like client (anything with `rpc`). Kept apart from the client import so tests can pass a fake. */
export type RpcClient = {
  rpc(
    fn: string,
    args?: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: DbError /** The HTTP status: supabase-js has it here, not in the error. */; status?: number }>;
};

export function createAdminApi(client: () => RpcClient | null): AdminApi {
  const rpc = async (fn: string, args?: Record<string, unknown>) => {
    const c = client();
    if (!c) throw new AdminError('unavailable', 'Accounts aren’t set up in this build.');
    const { data, error, status } = await c.rpc(fn, args);
    if (error) throw toAdminError({ status, ...error });
    return data;
  };
  return {
    async isAdmin() {
      try {
        return (await rpc('is_admin')) === true;
      } catch (e) {
        // only a real "no" (or "there is nothing to ask") is a no; a dropped connection or an expired session is not an answer
        if (e instanceof AdminError && (e.code === 'network' || e.code === 'not_signed_in')) throw e;
        return false;
      }
    },
    async overview(days) {
      return parseOverview(await rpc('admin_metrics_overview', { p_days: Math.min(90, Math.max(1, Math.trunc(days) || 30)) }));
    },
    async events({ from, to, name }) {
      return parseEventRows(await rpc('admin_metrics_events', { p_from: from ?? null, p_to: to ?? null, p_name: name ?? null }));
    },
  };
}

// ── which one is in use ──

let override: AdminApi | null = null;
/** Test / dev-harness override. Production never sets this. */
export const setAdminApiForTesting = (api: AdminApi | null) => {
  override = api;
};

let real: AdminApi | null = null;
/** The data layer for the signed-in account. The Supabase client is loaded when it is first needed. */
export async function getAdminApi(): Promise<AdminApi> {
  if (override) return override;
  if (!real) {
    const { supabase } = await import('@/lib/supabase/client');
    real = createAdminApi(() => supabase as unknown as RpcClient | null);
  }
  return real;
}
