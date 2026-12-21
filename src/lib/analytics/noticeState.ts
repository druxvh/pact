import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { syncAcrossTabs } from '@/lib/persist';
import { safeJSONStorage } from '@/lib/storageFull';

/**
 * Has THIS browser been told that pact counts anonymous usage? Until it has, nothing is counted or sent (src/lib/analytics/index.ts `enabled`).
 *
 * The notice is for everyone, guests included: a guest never opens Settings, never signs in, and would otherwise be counted without ever
 * being told. It is device-local on purpose — not part of a backup or an account — because what matters is whether the person in front of
 * THIS browser saw it. "Erase everything" resets it with the rest of the usage counter (resetAnalyticsAfterErase).
 *
 * Light on purpose (a zustand store and one key): index.ts imports it, and index.ts is imported by the quick-capture popup.
 */
export const NOTICE_KEY = 'pact-analytics-notice';

export type UsageNoticeState = {
  /** When the notice was put in front of the person (ms since 1970), or 0 = not yet. */
  seenAt: number;
  markSeen: (at?: number) => void;
};

const validTime = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

export const useUsageNoticeStore = create<UsageNoticeState>()(
  persist(
    (set) => ({
      seenAt: 0,
      markSeen: (at = Date.now()) => set((s) => (s.seenAt > 0 ? s : { seenAt: validTime(at) || 1 })),
    }),
    {
      name: NOTICE_KEY,
      storage: safeJSONStorage(),
      version: 1,
      partialize: (s) => ({ seenAt: s.seenAt }),
      merge: (persisted, current) => ({ ...current, seenAt: validTime((persisted as { seenAt?: unknown } | null)?.seenAt) }),
    },
  ),
);
syncAcrossTabs(NOTICE_KEY, useUsageNoticeStore);

export const usageNoticeSeen = (): boolean => useUsageNoticeStore.getState().seenAt > 0;

/** "Erase everything": this browser has not been told yet any more. Resets the live store as well as the stored copy (nothing is written back). */
export function resetUsageNotice(): void {
  useUsageNoticeStore.setState({ seenAt: 0 });
  useUsageNoticeStore.persist.clearStorage();
}
