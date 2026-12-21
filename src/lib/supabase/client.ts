/**
 * The one Supabase client. Only the *publishable* key ever ships in the extension (it is public by design — Row Level
 * Security is what protects the data); the secret/service key must never appear here.
 *
 * Configure with WXT_SUPABASE_URL and WXT_SUPABASE_PUBLISHABLE_KEY (see .env.example). Without them pact still runs
 * as a guest-only app and the sign-in screen says the backend isn't configured.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { CONSENT, consentGatedFetch, watchDataConsent } from '@/lib/dataConsent';
import { isExtension } from '@/lib/ext';
import { connectivity, withConnectivity } from '@/lib/offline';
import { createBreaker } from '@/lib/supabase/breaker';
import { createOfflineSessionStorage } from '@/lib/supabase/offlineSession';

export const SUPABASE_URL: string = (import.meta.env.WXT_SUPABASE_URL as string | undefined)?.trim() ?? '';
const KEY: string = (import.meta.env.WXT_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim() ?? '';
/** The publishable key (public by design, like the URL) — for the few requests that bypass supabase-js, such as the usage counter's `keepalive` POST. */
export const SUPABASE_PUBLISHABLE_KEY: string = KEY;

export const AUTH_STORAGE_KEY = 'pact-auth';

/**
 * Email sign-in sends a one-time CODE, which needs the project's email template to contain `{{ .Token }}` — and Supabase only
 * lets you edit templates once custom SMTP is set up (its built-in mailer is also limited to a few emails an hour). Until
 * that's done the option stays hidden; set WXT_EMAIL_SIGN_IN=true when the template + SMTP are ready.
 */
export const EMAIL_SIGN_IN_ENABLED = (import.meta.env.WXT_EMAIL_SIGN_IN as string | undefined)?.trim() === 'true';

/** Refusals that repeating can't fix (a dead session, a migration that isn't applied) are answered from memory for a while — see breaker.ts. */
const breaker = createBreaker({ fetch: (input, init) => fetch(input, init) });
/** Outside the breaker: while there is no network a request fails at once, unsent (and every answer or network failure feeds lib/offline). */
const clientFetch = withConnectivity(consentGatedFetch(breaker.fetch));
// (`consentGatedFetch`: on Firefox, a person who withdraws the account's data-collection consent in about:addons stops what the client SENDS from then
// on — asked again per request, not only at sign-in. Anywhere else it is `breaker.fetch` itself.)

/** localStorage, or null where a page may not touch it. */
function localStore(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
const store = localStore();

export const isBackendConfigured = SUPABASE_URL.startsWith('https://') && KEY.length > 0;

export const supabase: SupabaseClient | null = isBackendConfigured
  ? createClient(SUPABASE_URL, KEY, {
      global: { fetch: clientFetch },
      // postgrest-js re-sends a failed read up to three times, after 1 s, 2 s and 4 s. Offline that made every list 7 s slow to say "no" (and
      // sent four requests for one); the app already has its own back-off for what must be retried (lib/retry.ts, lib/offline.ts, the breaker).
      db: { retry: false },
      auth: {
        // PKCE: the extension never sees a token in a URL, only a one-time code it exchanges.
        flowType: 'pkce',
        persistSession: true,
        autoRefreshToken: true,
        storageKey: AUTH_STORAGE_KEY,
        // An expired sign-in must not stall every request for ~25 s when there is no network (see offlineSession.ts).
        ...(store
          ? { storage: createOfflineSessionStorage({ base: store, key: AUTH_STORAGE_KEY, connectivity, probeUrl: `${SUPABASE_URL}/auth/v1/health` }) }
          : null),
        // In the extension we run the exchange ourselves (launchWebAuthFlow returns the URL); as a plain dev web
        // page the provider redirects back to this page, so let the client read `?code=`.
        detectSessionInUrl: !isExtension,
      },
    })
  : null;

// A Realtime WebSocket that is already open is not a `fetch`, so the gate above cannot refuse it: when the account's data-collection consent is
// withdrawn (Firefox, about:addons) the socket is closed here. (Anywhere else `watchDataConsent` answers "granted" once and never fires again.)
if (supabase) {
  const realtime = supabase.realtime;
  watchDataConsent(CONSENT.account, (granted) => {
    if (!granted) void realtime.disconnect();
  });
}

/** True when a previous session is stored — lets the UI avoid flashing the guest state for a signed-in user. */
export function hasStoredSession(): boolean {
  try {
    return localStorage.getItem(AUTH_STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}
