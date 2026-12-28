import { isAuthRetryableFetchError, type Session } from '@supabase/supabase-js';
import { CONSENT, CONSENT_DECLINED_MESSAGE, requestDataConsent } from '@/lib/dataConsent';
import { getAuthRedirectUrl, isExtension, launchAuthFlow } from '@/lib/ext';
import { connectivity, isOffline } from '@/lib/offline';
import { supabase } from '@/lib/supabase/client';
import { bindTab, claimLocalData, DECLINED, type DeviceOnlyData, startAccountWatch, tabOwner } from '@/lib/supabase/owner';
import { removeStoredSession, type StoredSession, storedSession } from '@/lib/supabase/stored';
import { notify } from '@/lib/toast';
import { type AuthProvider, type AuthUser, useAuthStore } from '@/store/useAuthStore';

const toUser = (session: Session): AuthUser => {
  const u = session.user;
  const meta = (u.user_metadata ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  return {
    id: u.id,
    email: u.email ?? null,
    provider: str(u.app_metadata?.provider),
    name: str(meta.full_name) ?? str(meta.name) ?? str(meta.user_name),
  };
};

const fromStored = (s: StoredSession): AuthUser => ({ id: s.userId, email: s.email, provider: s.provider, name: s.name });

const setGuest = () => useAuthStore.setState({ status: 'guest', user: null, offline: false });

/** "1 task, 3 focus sessions and 40 messages" — what the question about switching accounts lists. */
export function describeDeviceOnly(d: DeviceOnlyData): string {
  const part = (n: number, one: string, many: string) => (n > 0 ? [`${n.toLocaleString('en-US')} ${n === 1 ? one : many}`] : []);
  const parts = [
    ...part(d.tasks, 'task', 'tasks'),
    ...part(d.sessions, 'focus session', 'focus sessions'),
    ...part(d.messages, 'chat message', 'chat messages'),
    ...part(d.snapshots, 'saved snapshot', 'saved snapshots'),
    ...part(d.widgets, 'filled-in widget', 'filled-in widgets'),
    ...part(d.commands, 'custom command', 'custom commands'),
    ...part(d.articles, 'saved article', 'saved articles'),
  ];
  if (parts.length < 2) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/** Only the tab being looked at asks (a hidden one would ask a person who isn't there — and every tab asking would be several questions). */
const whenVisible = (): Promise<void> =>
  document.visibilityState === 'visible'
    ? Promise.resolve()
    : new Promise((resolve) => {
        const on = () => {
          if (document.visibilityState !== 'visible') return;
          document.removeEventListener('visibilitychange', on);
          resolve();
        };
        document.addEventListener('visibilitychange', on);
      });

/** Calls that overlap share one run and its result. */
function shared<A extends unknown[], T>(fn: (...args: A) => Promise<T>): (...args: A) => Promise<T> {
  let running: Promise<T> | null = null;
  return (...args) => {
    running ??= fn(...args).finally(() => {
      running = null;
    });
    return running;
  };
}

/**
 * A different account is signing in on a device that still holds the previous person's data that exists nowhere else: ask before removing it.
 * One question at a time: the client reports the sign-in again whenever the tab is shown again, and a second dialog answers the first with "no".
 */
const confirmSwitch = shared(async (what: DeviceOnlyData): Promise<boolean> => {
  await whenVisible();
  const { confirm } = await import('@/components/ui'); // (loaded on demand: the auth code is needed long before any dialog is)
  return confirm({
    title: 'Switch accounts on this device?',
    description: `This device still holds ${describeDeviceOnly(what)} from the previous account that aren’t saved anywhere else. Signing in as a different account removes them from this device, because they can’t be shown to someone else. To keep them, stay signed out, export a backup from Settings → Data, then sign in again.`,
    confirmLabel: 'Remove it and sign in',
    cancelLabel: 'Keep it, stay signed out',
    destructive: true,
  });
});

/** The person chose to keep what is on the device: undo this sign-in on THIS device only (the account's other devices stay signed in), and touch nothing. */
const stepBackFrom = shared(async (): Promise<void> => {
  try {
    await supabase?.auth.signOut({ scope: 'local' });
  } catch {
    /* removed by hand below */
  }
  if (storedSession()) removeStoredSession();
  setGuest();
  notify.info(
    'You’re still signed out',
    'Nothing on this device was changed. Export a backup from Settings → Data if you want to keep it, then sign in again.',
  );
});

/**
 * Make `user` the signed-in account of this tab — after making sure this device's data is theirs. If it belonged to
 * someone else (or this tab's memory does), nothing is shown to the new account: persistence is frozen, the old
 * data is wiped by whichever tab noticed first, and the page reloads. Data that exists only on this device is not wiped
 * without asking (see `claimLocalData`).
 */
async function adopt(user: AuthUser, offline: boolean): Promise<void> {
  const clean = await claimLocalData(user.id, tabOwner(), confirmSwitch);
  if (clean === DECLINED) {
    await stepBackFrom();
    return;
  }
  if (!clean) {
    window.location.reload();
    return;
  }
  useAuthStore.setState({ status: 'signedIn', user, error: null, offline });
}

async function applySession(session: Session | null): Promise<void> {
  if (!session) {
    setGuest();
    return;
  }
  // A session handed out while there is no connection is the stored one, not one the server just confirmed (see offlineSession.ts).
  await adopt(toUser(session), isOffline());
}

export type InitialSession = { kind: 'session'; session: Session } | { kind: 'offline'; user: AuthUser } | { kind: 'guest' };

/**
 * What to do with the answer to "is there a session?" at startup.
 *
 * `getSession()` refreshes an expired access token over the network (they last an hour). With no connection that
 * fails, and the session comes back `null` even though a perfectly good one is stored — which used to lock the person
 * out of every signed-in section while offline. A stored session with a refresh token, when the failure is "can't
 * reach the server" (or we were offline / it timed out), opens the app in offline mode instead. A *rejected* session
 * (revoked, invalid) is gone from storage already and correctly lands on guest.
 */
export function resolveInitialSession(input: {
  session: Session | null;
  error: unknown;
  stored: StoredSession | null;
  online: boolean;
  timedOut?: boolean;
}): InitialSession {
  if (input.session) return { kind: 'session', session: input.session };
  const { stored } = input;
  if (stored?.hasRefreshToken && (input.timedOut || !input.online || isAuthRetryableFetchError(input.error)))
    return { kind: 'offline', user: fromStored(stored) };
  return { kind: 'guest' };
}

const START_TIMEOUT_MS = 4000;

async function settleInitial(result: { session: Session | null; error: unknown } | 'timeout'): Promise<void> {
  const decision = resolveInitialSession({
    session: result === 'timeout' ? null : result.session,
    error: result === 'timeout' ? null : result.error,
    stored: storedSession(),
    online: typeof navigator === 'undefined' ? true : navigator.onLine,
    timedOut: result === 'timeout',
  });
  if (decision.kind === 'session') await applySession(decision.session);
  else if (decision.kind === 'offline') await adopt(decision.user, true);
  else setGuest();
}

let started = false;

/** Retry delays for "the connection is back but the sign-in couldn't be checked yet" (the first answer can still be a failure). */
const REVALIDATE_RETRY_MS = [15_000, 30_000, 60_000, 120_000];
let revalidateTimer: number | undefined;

/** Ask the server whether the stored session still works (the network came back, or the first check timed out). */
async function revalidate(attempt = 0): Promise<void> {
  if (!supabase) return;
  window.clearTimeout(revalidateTimer);
  const { data, error } = await supabase.auth.getSession();
  if (data.session) {
    await applySession(data.session);
    return;
  }
  if (!isAuthRetryableFetchError(error) && !storedSession()) {
    setGuest();
    return;
  }
  // Still can't be checked (the refresh failed on the way, or the connection dropped again): keep the offline session and ask again later.
  const wait = REVALIDATE_RETRY_MS[attempt];
  if (wait !== undefined && useAuthStore.getState().offline) revalidateTimer = window.setTimeout(() => void revalidate(attempt + 1), wait);
}

/** Restore the session and follow sign-ins/outs (including from other tabs). Call once at startup. */
export async function startAuth(): Promise<void> {
  if (started || !supabase) return;
  started = true;
  bindTab(); // whose data did this tab's stores just load?
  startAccountWatch({
    onSessionRemoved: () => {
      if (useAuthStore.getState().status !== 'guest') setGuest();
    },
  });
  // supabase-js warns against awaiting other client calls inside this callback (it holds an internal lock), so defer.
  supabase.auth.onAuthStateChange((event, session) => {
    // The initial answer comes from getSession() below. (An offline start reports a `null` session here that is *not* a sign-out.)
    if (event === 'INITIAL_SESSION') return;
    if (!session && event !== 'SIGNED_OUT') return;
    window.setTimeout(() => void applySession(session), 0);
  });
  // The connection is back (the browser's `online` event, or a request got through again): check the sign-in we opened from storage.
  connectivity.onBackOnline(() => {
    if (useAuthStore.getState().offline) void revalidate();
  });

  const pending = supabase.auth.getSession();
  let timer: number | undefined;
  let unsubscribe = () => {};
  // Also stop waiting as soon as the app knows there is no connection (no point holding the page back for the timeout).
  const noConnection = new Promise<'timeout'>((resolve) => {
    if (isOffline()) resolve('timeout');
    else unsubscribe = connectivity.subscribe((off) => off && resolve('timeout'));
  });
  const first = await Promise.race([
    pending,
    noConnection,
    new Promise<'timeout'>((resolve) => (timer = window.setTimeout(() => resolve('timeout'), START_TIMEOUT_MS))),
  ]);
  window.clearTimeout(timer);
  unsubscribe();
  if (first === 'timeout') {
    // The network is stalling: open from the stored session now and let the real answer replace it when it lands.
    await settleInitial('timeout');
    void pending.then(({ data }) => (data.session ? applySession(data.session) : undefined)).catch(() => {});
    return;
  }
  await settleInitial({ session: first.data.session, error: first.error });
}

const PROVIDER_LABEL: Record<AuthProvider, string> = { github: 'GitHub', google: 'Google' };

/** Friendlier text for the failures people actually hit. */
function explain(err: unknown, redirectTo: string | null): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/cancel|closed|did not approve|user denied/i.test(msg)) return 'Sign-in was cancelled.';
  if (/redirect|not allowed|invalid.*url/i.test(msg)) {
    return `The provider rejected the redirect. Add ${redirectTo ?? 'this page’s URL'} to Redirect URLs in your Supabase project (Authentication → URL Configuration).`;
  }
  return msg || 'Something went wrong signing in.';
}

/** The URL that must be on the Supabase "Redirect URLs" allow-list for sign-in to work here. */
export function authRedirectUrl(): string {
  return (isExtension ? getAuthRedirectUrl() : null) ?? `${window.location.origin}${window.location.pathname}`;
}

export async function signInWith(provider: AuthProvider): Promise<void> {
  if (!supabase) {
    useAuthStore.setState({ error: 'The backend isn’t configured for this build.' });
    return;
  }
  if (isOffline()) {
    useAuthStore.setState({ error: 'You’re offline. Connect to the internet to sign in.' });
    return;
  }
  // Firefox only: an account stores the person's name, email, picture and messages, which they can decline to share at install.
  // Asked first, straight from the click (a no-op in other browsers).
  if (!(await requestDataConsent(CONSENT.account))) {
    useAuthStore.setState({ error: CONSENT_DECLINED_MESSAGE });
    return;
  }
  const redirectTo = authRedirectUrl();
  useAuthStore.setState({ signingIn: provider, error: null });
  try {
    if (isExtension) {
      const { data, error } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo, skipBrowserRedirect: true } });
      if (error || !data.url) throw error ?? new Error('No sign-in URL was returned.');
      const back = new URL(await launchAuthFlow(data.url));
      const failure = back.searchParams.get('error_description') ?? back.searchParams.get('error');
      if (failure) throw new Error(failure.replace(/\+/g, ' '));
      const code = back.searchParams.get('code');
      if (!code) throw new Error('The provider did not return a sign-in code.');
      const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
      if (exchangeError) throw exchangeError;
    } else {
      // Dev web page: a normal redirect round-trip (supabase-js reads ?code= when we come back).
      const { error } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo } });
      if (error) throw error;
    }
  } catch (err) {
    useAuthStore.setState({ error: explain(err, redirectTo) });
  } finally {
    useAuthStore.setState({ signingIn: null });
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const normalizeEmail = (v: string) => v.trim().toLowerCase();
export const isEmail = (v: string) => v.length <= 254 && EMAIL_RE.test(normalizeEmail(v));
/** Supabase codes are 6 digits by default (up to 10 if the project is configured that way). */
export const normalizeCode = (v: string) => v.replace(/\s+/g, '');
export const isCode = (v: string) => /^\d{6,10}$/.test(normalizeCode(v));

function explainEmail(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/rate limit|too many|seconds/i.test(msg)) return 'Too many attempts — wait a minute and try again.';
  if (/expired|invalid/i.test(msg)) return 'That code is wrong or has expired. Check the newest email, or send a new code.';
  if (/signups? not allowed|disabled/i.test(msg)) return 'Email sign-in is turned off for this project.';
  return msg || 'Something went wrong.';
}

/** Email a one-time code (creates the account on first use). Returns an error message, or null on success. */
export async function sendEmailCode(email: string): Promise<string | null> {
  if (!supabase) return 'The backend isn’t configured for this build.';
  if (!isEmail(email)) return 'Enter a valid email address.';
  if (!(await requestDataConsent(CONSENT.account))) return CONSENT_DECLINED_MESSAGE;
  const { error } = await supabase.auth.signInWithOtp({ email: normalizeEmail(email), options: { shouldCreateUser: true } });
  return error ? explainEmail(error) : null;
}

/** Exchange the emailed code for a session. Returns an error message, or null on success. */
export async function verifyEmailCode(email: string, code: string): Promise<string | null> {
  if (!supabase) return 'The backend isn’t configured for this build.';
  if (!isCode(code)) return 'Enter the code from the email (digits only).';
  const { error } = await supabase.auth.verifyOtp({ email: normalizeEmail(email), token: normalizeCode(code), type: 'email' });
  return error ? explainEmail(error) : null;
}

export const providerLabel = (p: AuthProvider) => PROVIDER_LABEL[p];

export type SignOutOutcome = {
  /** This device is signed out (the stored session is gone and the app is in guest state). */
  signedOutHere: boolean;
  /** Every session of the account was ended on the server (needs a connection). */
  revokedEverywhere: boolean;
  /** Why the server-side part failed, if it did. */
  message?: string;
};

/**
 * Sign out, robustly. Callers that care about unsynced changes go through `requestSignOut`.
 *
 * supabase-js *returns* errors from `signOut()` instead of throwing them, so the old `await signOut()` + try/catch
 * could never notice a failure: offline, the global sign-out is refused *before* the session is removed, the page
 * reloaded still signed in — and with its notes already wiped. Now:
 *  1. Online → `scope: 'global'`, which ends this account's sessions everywhere (a stolen refresh token dies too).
 *  2. If that fails (offline, server error) → `scope: 'local'`, which removes the stored session *before* it contacts
 *     the server, so it can't be blocked by the network.
 *  3. Whatever happened, make sure the session is really gone from storage and the app is in guest state — never
 *     half signed-in — and report what did and didn't happen so the UI can say so.
 */
export async function signOut(): Promise<SignOutOutcome> {
  if (!supabase) return { signedOutHere: true, revokedEverywhere: true };
  let revokedEverywhere = false;
  let message: string | undefined;
  if (!isOffline()) {
    try {
      const { error } = await supabase.auth.signOut({ scope: 'global' });
      if (error) message = error.message;
      else revokedEverywhere = true;
    } catch (err) {
      message = err instanceof Error ? err.message : String(err);
    }
  } else {
    message = 'You’re offline.';
  }
  if (!revokedEverywhere) {
    try {
      await supabase.auth.signOut({ scope: 'local' });
    } catch {
      /* handled below: the stored session is removed by hand */
    }
  }
  if (storedSession()) removeStoredSession();
  const signedOutHere = storedSession() === null;
  if (signedOutHere) setGuest();
  return { signedOutHere, revokedEverywhere, ...(message ? { message } : null) };
}
