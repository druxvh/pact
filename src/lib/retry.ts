/**
 * What a failure means for "should I try again, and when?" — one answer for every loop that retries a request (notes sync, the
 * Now playing publisher, …), so none of them has to guess from a message.
 *
 *   auth     the server refused who is asking (HTTP 401/403, PGRST301, "JWT expired", an `UploadFailure` of kind `auth`): trying again
 *            with the same session cannot work. Wait a long while (a refreshed token is let through by the client's breaker anyway).
 *   missing  the table / column / function isn't in the database (the migration isn't applied): minutes, not seconds.
 *   network  no answer, a timeout, a 5xx or 429: the ordinary exponential back-off.
 *   other    anything else.
 */
export type FailureKind = 'auth' | 'missing' | 'network' | 'other';

type Failing = { status?: unknown; code?: unknown; message?: unknown; kind?: unknown; name?: unknown };

const MISSING_CODES = new Set(['42P01', '42703', '42883', 'PGRST202', 'PGRST204', 'PGRST205']);

export function failureKind(err: unknown): FailureKind {
  if (err === null || err === undefined) return 'other';
  const e = (typeof err === 'object' ? err : { message: String(err) }) as Failing;
  const code = typeof e.code === 'string' ? e.code : '';
  const message = typeof e.message === 'string' ? e.message : '';
  const status = typeof e.status === 'number' ? e.status : 0;
  if (e.kind === 'auth' || status === 401 || status === 403 || code === 'PGRST301' || code === 'PGRST302' || code === 'PGRST303' || /\bjwt\b/i.test(message))
    return 'auth';
  if (code === '42501' && /permission denied (for|to)/i.test(message)) return 'auth';
  if (MISSING_CODES.has(code) || /does not exist|schema cache/i.test(message)) return 'missing';
  if (
    status === 429 ||
    status >= 500 ||
    e.name === 'AbortError' ||
    e.name === 'TimeoutError' ||
    /failed to fetch|network|load failed|timed? ?out/i.test(message) ||
    err instanceof TypeError
  )
    return 'network';
  return 'other';
}

export type BackoffOptions = { base: number; cap: number; random?: () => number };

/** `base`, 2×`base`, 4× … up to `cap`, spread ±20 % so tabs and devices that failed together don't retry together. `attempt` counts from 1. */
export function backoffDelay(attempt: number, { base, cap, random = Math.random }: BackoffOptions): number {
  const raw = Math.min(cap, base * 2 ** Math.max(0, Math.min(attempt, 30) - 1));
  return Math.round(raw * (0.8 + random() * 0.4));
}

/** The wait before the next try of something that has failed `attempt` times in a row for this reason. */
export function retryDelay(kind: FailureKind, attempt: number, random?: () => number): number {
  switch (kind) {
    case 'auth':
      return backoffDelay(attempt, { base: 30_000, cap: 5 * 60_000, random });
    case 'missing':
      return backoffDelay(attempt, { base: 5 * 60_000, cap: 15 * 60_000, random });
    default:
      return backoffDelay(attempt, { base: 5_000, cap: 60_000, random });
  }
}
