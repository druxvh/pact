/**
 * Who is signed in, for VibeParty — kept in step with the account by pact's own pages.
 *
 * A party needs a signed-in account (that is who your friends see), but the pieces that run it live where pact's stores can't be
 * read: the YouTube panel (youtube.com's origin) and the party host (an offscreen page with no `chrome.storage`). So whenever the
 * account's profile changes — on sign-in, when the name or picture is edited, on sign-out — this publishes it (identityStore.ts):
 *
 *   • `chrome.storage.local`              → the YouTube panel and the toolbar popup: show who you are, or offer sign-in
 *   • the extension origin's localStorage → the party host: who to join as (it checks the record against the stored session, so
 *     a stale copy can't be used by someone else's account — see vibeparty/identity.ts `hostIdentity`)
 *
 * It is removed on sign-out. Mounted once from AppShell. (The toolbar popup has no live profile sync: it calls `repairIdentity`.)
 */
import { useEffect } from 'react';
import { useProfileSync } from '@/lib/supabase/profile';
import { useAuthStore } from '@/store/useAuthStore';
import { useUserStore } from '@/store/useUserStore';
import { publishIdentity } from './identityStore';
import { identityFromProfile, type StoredIdentity } from './vibeparty/identity';

/** The account as the app's stores have it right now: an identity, `null` for nobody, or `'wait'` while that isn't known yet. */
export function identityFromStores(): StoredIdentity | null | 'wait' {
  const auth = useAuthStore.getState();
  if (auth.status === 'loading') return 'wait'; // a stored session is still being checked: that is not "signed out"
  if (auth.status !== 'signedIn' || !auth.user) return null;
  if (!useProfileSync.getState().ready) return 'wait'; // the profile hasn't been merged yet: "You" / @you isn't anyone's name
  const me = useUserStore.getState().currentUser;
  return identityFromProfile({ userId: auth.user.id, displayName: me.displayName, username: me.username, avatarPath: me.avatarPath });
}

/** Mount once in the app shell. */
export function useIdentitySync(): void {
  useEffect(() => {
    let first = true;
    const run = () => {
      const next = identityFromStores();
      if (next === 'wait') return;
      void publishIdentity(next, { force: first });
      first = false;
    };
    run();
    const stops = [useAuthStore.subscribe(run), useUserStore.subscribe(run), useProfileSync.subscribe(run)];
    return () => {
      for (const stop of stops) stop();
    };
  }, []);
}
