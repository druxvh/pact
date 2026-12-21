import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { isValidRoomCode, normalizeRoomCode } from '@/features/party/roomCode';
import { syncAcrossTabs } from '@/lib/persist';
import { safeJSONStorage } from '@/lib/storageFull';

export type RecentRoom = { code: string; at: number };

const MAX_RECENT = 6;

type PartyState = {
  recent: RecentRoom[];
  /** Move (or add) a room to the top of the recent list. */
  remember: (code: string) => void;
  forget: (code: string) => void;
  clearRecent: () => void;
};

/** What is in storage is untrusted (an older build, a hand edit): keep only well-formed rooms. */
export function sanitizeRecent(raw: unknown): RecentRoom[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: RecentRoom[] = [];
  for (const r of raw) {
    const code = typeof r?.code === 'string' ? normalizeRoomCode(r.code) : '';
    const at = typeof r?.at === 'number' && Number.isFinite(r.at) ? r.at : 0;
    if (!isValidRoomCode(code) || seen.has(code)) continue;
    seen.add(code);
    out.push({ code, at });
    if (out.length >= MAX_RECENT) break;
  }
  return out;
}

export const usePartyStore = create<PartyState>()(
  persist(
    (set) => ({
      recent: [],
      remember: (raw) => {
        const code = normalizeRoomCode(raw);
        if (!isValidRoomCode(code)) return;
        set((s) => ({ recent: [{ code, at: Date.now() }, ...s.recent.filter((r) => r.code !== code)].slice(0, MAX_RECENT) }));
      },
      forget: (code) => set((s) => ({ recent: s.recent.filter((r) => r.code !== code) })),
      clearRecent: () => set({ recent: [] }),
    }),
    {
      name: 'pact-party',
      storage: safeJSONStorage(),
      // v2: the "name in the party" setting is gone — a party uses your pact account's name, @username and picture. Rebuilding the
      // object here drops the old `name` instead of carrying it around forever.
      version: 2,
      migrate: (persisted) => ({ recent: sanitizeRecent((persisted as { recent?: unknown } | null)?.recent) }) as PartyState,
    },
  ),
);

syncAcrossTabs('pact-party', usePartyStore);
