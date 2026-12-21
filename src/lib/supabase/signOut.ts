import { confirm } from '@/components/ui';
import { drainNotes, haltNotesSync, useNotesSync } from '@/features/notes/sync/engine';
import { SYNC_STATE_KEY } from '@/features/notes/sync/model';
import { stopSharingNow } from '@/features/nowplaying/sync';
import { createSnapshot } from '@/lib/backup/snapshots';
import { announceDeviceWipe, freezePersistence } from '@/lib/persist';
import { signOut } from '@/lib/supabase/auth';
import { notify } from '@/lib/toast';
import { useNotificationStore } from '@/store/useNotificationStore';

/**
 * Sign out without losing work: first let any pending note changes upload; if some can't (offline), say so and let the
 * person choose. A snapshot of what's on the device is kept first (it stays in Settings → Data safety). Then the session
 * is ended — everywhere when online — notes are removed from this device (they're safe in the account) and the page
 * reloads clean. If the session can't be ended the notes are left alone: never half signed-in with an empty notes list.
 */
export async function requestSignOut(): Promise<void> {
  const pending = await drainNotes(5000);
  const held = useNotesSync.getState().localOnly;
  const full = held.filter((i) => i.reason === 'quota').length; // (waiting for room in the account)
  const stuck = held.length - full; // (the server refuses them outright)
  const lines = [
    pending > 0
      ? `${pending} recent note change${pending === 1 ? '' : 's'} couldn’t be saved to your account yet and will be lost. Stay signed in until you’re back online to keep them.`
      : 'Your notes are saved in your account and will be here when you sign back in. Tasks, timer history and chats are stored only on this device for now and stay put.',
  ];
  if (full > 0) {
    lines.push(
      `${full} ${full === 1 ? 'item is' : 'items are'} waiting for room in your full account and ${full === 1 ? 'exists' : 'exist'} only on this device — signing out removes ${full === 1 ? 'it' : 'them'} from here (a snapshot is kept in Settings → Data safety). Delete some notes first, or keep this tab open until they sync.`,
    );
  }
  if (stuck > 0) {
    lines.push(
      `${stuck} ${stuck === 1 ? 'item is' : 'items are'} too large to sync and ${stuck === 1 ? 'exists' : 'exist'} only on this device — signing out removes ${stuck === 1 ? 'it' : 'them'} from here (a snapshot is kept in Settings → Data safety).`,
    );
  }
  const ok = await confirm({
    title: 'Sign out of pact?',
    description: lines.join(' '),
    confirmLabel: 'Sign out',
    destructive: pending > 0 || stuck > 0 || full > 0,
  });
  if (!ok) return;

  // A safety net for anything that existed only here. Best effort — it must never block signing out.
  await createSnapshot({ kind: 'safety', label: 'Before sign-out' }).catch(() => null);

  // Take down the track others can see while there is still a session to do it with (never blocks for long).
  await stopSharingNow();

  const outcome = await signOut();
  if (!outcome.signedOutHere) {
    notify.error('Couldn’t sign out', 'Your session is still active, and your notes were left as they are. Try again.');
    return;
  }

  // What other people wrote to this account (bell entries for private replies, comments, mentions) must not be left on a signed-out screen.
  useNotificationStore.getState().clearAccountEntries();

  // Stop the engine and every store from writing, then clear this account's notes and bookkeeping.
  haltNotesSync();
  freezePersistence();
  try {
    localStorage.removeItem('pact-notes');
    localStorage.removeItem(SYNC_STATE_KEY);
  } catch {
    /* ignore */
  }
  // Every other pact tab still holds this account's notes in memory: tell them (now that the data is gone, so what they reload is clean).
  announceDeviceWipe();
  if (!outcome.revokedEverywhere) {
    notify.error('Signed out on this device only', 'We couldn’t reach the server to sign out your other devices. Sign in and out again once you’re online.');
  }
  window.setTimeout(() => window.location.reload(), outcome.revokedEverywhere ? 0 : 2200);
}
