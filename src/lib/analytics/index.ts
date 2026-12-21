/**
 * pact's own usage counter. `track('section_view', { section: 'notes' })` — that is the whole API for the rest of the app.
 *
 * What it records, where it goes, and how to turn it off: docs/METRICS.md, PRIVACY.md §3, and Settings → Your data.
 * In short: event names and a few short values from a fixed catalog (./events.ts), a random install id, a per-tab session id, the
 * extension version, browser family, language and time zone name — to the project's own database, nothing else, nothing third-party.
 *
 * This module is the real wiring of the engine (./queue.ts) to the page: the setting, the stored identity, the Supabase request.
 * It is light on purpose — `track` is imported by the stores and the capture popup — and loads the Supabase client only when it sends.
 */
import { CONSENT, hasDataConsent, watchDataConsent } from '@/lib/dataConsent';
import { isOffline } from '@/lib/offline';
import { useSettingsStore } from '@/store/useSettingsStore';
import { countingAllowedFor, countingAvailableFor } from './gate';
import { readEnvironment, realIdentity, webKV } from './identity';
import { resetUsageNotice, usageNoticeSeen } from './noticeState';
import { type Analytics, createAnalytics } from './queue';
import { realTransport } from './transport';

/** A backend to count in: the project URL and key the build was given (the same test as `isBackendConfigured`, without loading the client). */
const backendConfigured = (): boolean => {
  const url = import.meta.env.WXT_SUPABASE_URL as string | undefined;
  const key = import.meta.env.WXT_SUPABASE_PUBLISHABLE_KEY as string | undefined;
  return typeof url === 'string' && url.trim().startsWith('https://') && typeof key === 'string' && key.trim().length > 0;
};

/** `wxt` (dev) builds count nothing, so the owner's own tinkering never lands in the numbers — unless WXT_ANALYTICS_DEV=true. */
const devOff = (): boolean => import.meta.env.DEV === true && (import.meta.env.WXT_ANALYTICS_DEV as string | undefined) !== 'true';

/** The person's choice (Settings → Your data). On unless they turned it off. */
export const analyticsEnabled = (): boolean => useSettingsStore.getState().analytics !== false;

/**
 * Firefox lets a person switch off "technical and interaction data" at install / in about:addons; counting stops while it is off.
 * (Elsewhere `watchDataConsent` answers true at once.) Starts false: until Firefox has answered, nothing is counted rather than risk counting without the OK.
 */
let technicalConsent = false;
watchDataConsent(CONSENT.usage, (granted) => {
  technicalConsent = granted;
});

/**
 * Would anything be counted if the person had been told? (Everything `enabled` checks except the notice.) The first-run notice (./notice.ts) uses
 * it to decide whether there is anything to tell.
 */
const facts = () => ({ setting: analyticsEnabled(), consent: technicalConsent, backend: backendConfigured(), dev: devOff() });
export const countingAvailable = (): boolean => countingAvailableFor(facts());

const identity = realIdentity();
const transport = realTransport();
let environment: ReturnType<typeof readEnvironment> | null = null;

const engine: Analytics = createAnalytics({
  now: Date.now,
  // Nothing is counted — let alone sent — until this browser has been shown the first-run notice (./notice.ts): a guest never opens Settings.
  enabled: () => countingAllowedFor({ ...facts(), noticeSeen: usageNoticeSeen() }),
  // Firefox lets a person withdraw consent in about:addons while pages stay open: asked again right before every request.
  allowed: () => hasDataConsent(CONSENT.usage),
  identity,
  environment: () => {
    environment ??= readEnvironment();
    return environment;
  },
  send: (events) => transport.send(events),
  ready: () => transport.ready(),
  online: () => !isOffline(),
  visible: () => typeof document === 'undefined' || document.visibilityState !== 'hidden',
  store: webKV(() => localStorage),
});

/** Count one event. Never throws, never waits, does nothing when counting is off. */
export const track: Analytics['track'] = engine.track;

/** Begin sending (every minute while visible, and when the tab hides or closes). Returns the function that stops. */
export function startAnalytics(): () => void {
  void transport.warm();
  void identity.installId();
  return engine.start();
}

/** Forget everything queued (counting was switched off). */
export const clearAnalyticsQueue = (): void => engine.clear();

/** Send what is queued now. */
export const flushAnalytics = (): Promise<void> => engine.flush();

/** A new anonymous id (after "Erase everything"): the old one is forgotten here and in the extension's storage. */
export const resetAnalyticsIdentity = (): Promise<void> => identity.reset();

export const analyticsPending = (): number => engine.pending();

/**
 * "Erase everything" resets pact to a fresh install, so the anonymous id goes too (the next page makes a new one) and what was waiting
 * to be sent is dropped. The one thing that must NOT be erased is a choice to be left out of the counts: Erase removes the preferences,
 * and counting would quietly switch back on, so that choice is written straight back.
 */
export async function resetAnalyticsAfterErase(keepOff: boolean): Promise<void> {
  engine.clear();
  await identity.reset();
  // a fresh install has not been told yet: the first-run notice comes back (when counting is on)
  resetUsageNotice();
  if (!keepOff) return;
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ state: { analytics: false }, version: 1 }));
  } catch {
    /* storage unavailable */
  }
}

/** Where the preferences live (useSettingsStore). */
const SETTINGS_KEY = 'pact-settings';
