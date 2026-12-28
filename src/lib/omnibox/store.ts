import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { forgetUsage, recordUsage, togglePinned } from '@/lib/omnibox/frecency';
import type { Usage, UsageEntry } from '@/lib/omnibox/types';
import { syncAcrossTabs } from '@/lib/persist';
import { safeJSONStorage } from '@/lib/storageFull';

function cleanUsage(raw: unknown): Usage {
  const p = (raw ?? {}) as { entries?: unknown; pinned?: unknown };
  const entries = Object.entries((p.entries ?? {}) as Record<string, UsageEntry | null>).filter(([, e]) => Number.isFinite(e?.n) && Number.isFinite(e?.t));
  return {
    entries: Object.fromEntries(entries) as Record<string, UsageEntry>,
    pinned: Array.isArray(p.pinned) ? p.pinned.filter((k): k is string => typeof k === 'string') : [],
  };
}

type OmniState = {
  entries: Record<string, UsageEntry>;
  pinned: string[];
  /** The user picked something: remember it, so it ranks higher next time. */
  record: (key: string) => void;
  forget: (key: string) => void;
  togglePin: (key: string) => void;
  clear: () => void;
};

/** What you pick and pin in the omnibox. Small (capped at ~160 keys), on this device only. */
export const useOmniStore = create<OmniState>()(
  persist(
    (set) => ({
      entries: {},
      pinned: [],
      record: (key) => set((s) => recordUsage(s, key)),
      forget: (key) => set((s) => forgetUsage(s, key)),
      togglePin: (key) => set((s) => togglePinned(s, key)),
      clear: () => set({ entries: {}, pinned: [] }),
    }),
    {
      name: 'pact-omnibox',
      version: 1,
      storage: safeJSONStorage(),
      // Whatever is in storage (a restored backup, a hand edit) is coerced, never trusted: it is read on every keystroke.
      merge: (persisted, current) => ({ ...current, ...cleanUsage(persisted) }),
    },
  ),
);

syncAcrossTabs('pact-omnibox', useOmniStore);
