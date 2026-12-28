/**
 * Keeps three things in step, for the whole app (mounted once in AppShell, for guests too):
 *   • the service worker — the preference is mirrored to `storage.local` (with `share` forced to "off" when nobody is signed in);
 *   • the account — who may see the track is read from the profile when you sign in and when you come back to the page;
 *   • the browser — if the permission was taken back at chrome://extensions, the switch follows.
 * And it follows what the service worker says is playing right now (`useLocalNow`).
 */
import { useEffect } from 'react';
import { useFlag } from '@/lib/flags';
import { selectSignedIn, useAuthStore } from '@/store/useAuthStore';
import { canDetect, hasMusicAccess, onConfigChanged, onPermissionsChanged, writeConfig } from './extension';
import { getNowPlayingApi, useNowPlayingStore } from './hooks';
import { startLocalNowSync } from './localNow';
import { currentShareChoice, useNowPlayingPrefs } from './prefs';
import type { NowPlayingConfig } from './protocol';

/** Coming back to the page re-reads the sharing setting, but not more often than this (it only changes if you change it on another device). */
const REFRESH_GAP_MS = 5 * 60_000;

/** What the service worker is told: the person's choices, but nothing is ever shared without an account. */
export function effectiveConfig(
  prefs: { detect: boolean; share: NowPlayingConfig['share']; paused: boolean },
  signedIn: boolean,
  enabled = true,
): NowPlayingConfig {
  // switched off by the owner (lib/flags): the worker stops detecting and publishes nothing; the person's own choices stay as they are for when it is back
  if (!enabled) return { detect: false, share: 'off', paused: prefs.paused };
  return { detect: prefs.detect, share: signedIn ? prefs.share : 'off', paused: prefs.paused };
}

/** Read who may see the track from the account (it may have been changed on another device). Quietly keeps the copy if that fails. */
export async function refreshShare(): Promise<void> {
  try {
    const api = getNowPlayingApi();
    const choice = currentShareChoice();
    const share = await api?.getVisibility();
    // not if the person chose something else, or another account signed in, while this was on its way
    if (share && choice === currentShareChoice() && api === getNowPlayingApi()) useNowPlayingPrefs.setState({ share });
  } catch {
    /* offline, or the database update isn't applied yet: keep what we have */
  }
}

/** Stop sharing before sign-out: the row is removed while there is still a session to remove it with. Never blocks for long. */
export async function stopSharingNow(): Promise<void> {
  await Promise.race([
    (async () => {
      try {
        await getNowPlayingApi()?.clearMine();
      } catch {
        /* expires by itself */
      }
      const { detect, paused } = useNowPlayingPrefs.getState();
      await writeConfig({ detect, share: 'off', paused });
    })(),
    new Promise((resolve) => setTimeout(resolve, 2500)),
  ]);
}

export function useNowPlayingSync(): void {
  const signedIn = useAuthStore(selectSignedIn);
  const userId = useAuthStore((s) => (s.status === 'signedIn' ? (s.user?.id ?? null) : null));
  const checking = useAuthStore((s) => s.status === 'loading');
  const enabled = useFlag('nowPlaying');

  // The service worker follows the preference.
  useEffect(() => {
    let last = '';
    const push = () => {
      // A stored session still being checked is not "signed out": saying "off" now would delete the shared track on every new tab.
      if (checking && enabled) return;
      const config = effectiveConfig(useNowPlayingPrefs.getState(), signedIn, enabled);
      const key = JSON.stringify(config);
      if (key === last) return;
      last = key;
      void writeConfig(config);
    };
    push();
    const off = useNowPlayingPrefs.subscribe(push);
    // …and the other way round: the worker found out the account isn't sharing.
    const offConfig = onConfigChanged((c) => {
      // (while the owner has Now playing off the worker is told "off" by us: that is not the account refusing, and not the person's choice)
      if (enabled && c.share === 'off' && useNowPlayingPrefs.getState().share !== 'off') useNowPlayingPrefs.setState({ share: 'off' });
    });
    return () => {
      off();
      offConfig();
    };
  }, [signedIn, checking, enabled]);

  // The browser permission is the truth: if it is gone, so is "detect".
  useEffect(() => {
    if (!canDetect) return;
    let live = true;
    const check = () =>
      void hasMusicAccess().then((granted) => {
        if (live && !granted && useNowPlayingPrefs.getState().detect) useNowPlayingPrefs.setState({ detect: false });
      });
    check();
    const off = onPermissionsChanged(check);
    return () => {
      live = false;
      off();
    };
  }, []);

  // What is playing here.
  useEffect(() => startLocalNowSync(), []);

  // The account's setting.
  useEffect(() => {
    if (!userId || !enabled) return;
    void refreshShare();
    let at = Date.now();
    const back = () => {
      if (document.visibilityState === 'visible' && Date.now() - at >= REFRESH_GAP_MS) {
        at = Date.now();
        void refreshShare();
      }
    };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [userId, enabled]);

  // Other people's tracks: start over when the account changes (and look up whoever is on screen with the new account).
  // biome-ignore lint/correctness/useExhaustiveDependencies: `userId` is the trigger, not a value the effect reads
  useEffect(() => {
    useNowPlayingStore.getState().reset();
  }, [userId]);
}
