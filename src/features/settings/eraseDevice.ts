import { haltNotesSync } from '@/features/notes/sync/engine';
import { resetAnalyticsAfterErase } from '@/lib/analytics';
import { NOTICE_KEY } from '@/lib/analytics/noticeState';
import { clearSnapshots } from '@/lib/backup/db';
import { announceDeviceWipe, freezePersistence } from '@/lib/persist';
import { resetAllData } from '@/store/demoServer';
import { useSettingsStore } from '@/store/useSettingsStore';

/**
 * "Erase everything": remove pact's data from this device. The caller reloads afterwards.
 *
 * The order matters. The sync engine is stopped and every store is frozen FIRST — otherwise a store that still holds the old data (a running
 * timer saves every second) writes it straight back into the storage that is being emptied, and the engine of a signed-in person could still be
 * in the middle of an upload or record a half-erased state. Only then is the data removed, and only after it is gone are the other open
 * tabs told, so that what they reload is empty (a tab that reloads earlier reads the old data back and writes it again).
 */
export async function eraseThisDevice(): Promise<void> {
  haltNotesSync();
  freezePersistence();
  const countingOff = useSettingsStore.getState().analytics === false; // a choice to be left out must survive the erase
  await resetAllData();
  await clearSnapshots().catch(() => {});
  await resetAnalyticsAfterErase(countingOff).catch(() => {});
  try {
    localStorage.removeItem(NOTICE_KEY); // ("not told yet" again: with persistence frozen the store cannot clear its own copy)
  } catch {
    /* storage unavailable */
  }
  announceDeviceWipe();
}
