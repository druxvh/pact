/**
 * What deleting an account touches in the real app: the community list (for the "hand over admin first" check), this device's data and the
 * session. Separate from `deleteAccount.ts` (the order of the steps) so that file stays free of the app's stores.
 */

import { ADMIN_CACHE_KEY } from '@/features/admin/store';
import { getCommunityApi } from '@/features/community/useCommunityStore';
import { haltNotesSync } from '@/features/notes/sync/engine';
import { getSafetyApi } from '@/features/safety/hooks';
import { leaveDeletedNotice } from '@/features/safety/SafetyHost';
import { SafetyError, type TransferCommunity } from '@/features/safety/types';
import { resetAnalyticsAfterErase } from '@/lib/analytics';
import { isOffline } from '@/lib/offline';
import { freezePersistence } from '@/lib/persist';
import { signOut } from '@/lib/supabase/auth';
import { OWNER_KEY, wipePersonalData } from '@/lib/supabase/owner';
import { resetAllData } from '@/store/demoServer';
import { useNotificationStore } from '@/store/useNotificationStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import type { DeleteDeps } from './accountDeletion';

/** Communities I administer that still have other members. */
export async function communitiesToHandOver(): Promise<TransferCommunity[]> {
  const api = getCommunityApi();
  const mine = (await api.listCommunities()).filter((c) => c.role === 'admin');
  const out: TransferCommunity[] = [];
  for (const c of mine) {
    const members = await api.listMembers(c.id);
    if (members.some((m) => m.userId !== api.me)) out.push({ id: c.id, name: c.name });
  }
  return out;
}

/**
 * Wipe everything personal from this device, the way "Erase everything" does and then some: the per-person data of an account switch,
 * every stored slice, IndexedDB (chat files, snapshots, camera captures, wallpaper pictures and video), the analytics id, and the marks of
 * who this device belonged to. Persistence is frozen first so no store writes its old data back.
 */
export async function wipeDevice(): Promise<void> {
  haltNotesSync();
  freezePersistence();
  const countingOff = useSettingsStore.getState().analytics === false; // a choice to be left out of the counts outlives the account
  useNotificationStore.getState().clearAccountEntries();
  await wipePersonalData();
  await resetAllData();
  await resetAnalyticsAfterErase(countingOff).catch(() => {});
  try {
    localStorage.removeItem(OWNER_KEY);
    localStorage.removeItem(ADMIN_CACHE_KEY);
  } catch {
    /* storage unavailable */
  }
}

/** The real thing, for a signed-in person. Throws `not_signed_in` for a guest (who never sees the button). */
export function realDeleteDeps(onStep?: DeleteDeps['onStep']): DeleteDeps {
  const api = getSafetyApi();
  if (!api) throw new SafetyError('not_signed_in');
  return { api, communitiesToHandOver, wipeDevice, signOut, isOffline, onStep };
}

/** The page after a deletion: back at Home, as a visitor, from a clean start; the "account deleted" note follows it. */
export function finishAfterDeletion(filesFailed: number): void {
  leaveDeletedNotice(filesFailed);
  try {
    history.replaceState(null, '', `${location.pathname}${location.search}#/home`);
  } catch {
    /* the reload below still lands on the start page */
  }
  location.reload();
}
