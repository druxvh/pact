import { useSyncExternalStore } from 'react';
import { connectivity } from '@/lib/offline';

/** True while the app has no network (see lib/offline). Re-renders when that changes. */
export function useOffline(): boolean {
  return useSyncExternalStore(connectivity.subscribe, connectivity.offline, () => false);
}

/** Increases each time the connection comes back. Put it in a dependency list (or compare it) to try again what gave up while it was gone. */
export function useOnlineEpoch(): number {
  return useSyncExternalStore(connectivity.onBackOnline, connectivity.epoch, () => 0);
}
