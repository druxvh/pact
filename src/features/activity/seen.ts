import { create } from 'zustand';
import { persistenceFrozen } from '@/lib/persist';
import { NOTHING_SEEN, type Seen } from './entries';

/**
 * What the person had looked at when the Activity sheet was last open — only two small facts (the time of the newest note they were
 * shown, and how many hearts and comments their own note had then), so Home's handle can say "3 new" and mean it across tabs and
 * visits. Nothing about anyone else is kept. It belongs to the account on this device: it is wiped when another account signs in and by
 * "Erase everything", and is not part of a backup (see `lib/storageLifecycle.test.ts`).
 *
 * Read when the module loads and written only when something has actually been looked at — a guest, who never has the sheet, never
 * gets a key. (Not a zustand `persist` store for that reason: those write their defaults the moment they are created.)
 */
export const ACTIVITY_SEEN_KEY = 'pact-activity-seen';

/** A stored value of any shape — hand-edited, damaged, from the future — as a valid `Seen`. */
export function sanitizeSeen(v: unknown): Seen {
  const s = (v && typeof v === 'object' ? v : {}) as Partial<Record<keyof Seen, unknown>>;
  const m = s.mine && typeof s.mine === 'object' ? (s.mine as Record<string, unknown>) : null;
  const count = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0);
  const mine = m && typeof m.id === 'string' && m.id ? { id: m.id.slice(0, 100), likes: count(m.likes), comments: count(m.comments) } : null;
  return { notesAt: count(s.notesAt), mine };
}

function read(): Seen {
  try {
    const raw = localStorage.getItem(ACTIVITY_SEEN_KEY);
    return raw ? sanitizeSeen(JSON.parse(raw)) : NOTHING_SEEN;
  } catch {
    return NOTHING_SEEN;
  }
}

function write(seen: Seen): void {
  if (persistenceFrozen()) return; // the page is about to reload under another account: never write the old one's state back
  try {
    localStorage.setItem(ACTIVITY_SEEN_KEY, JSON.stringify(seen));
  } catch {
    /* storage full or blocked: the handle just says "new" a little longer */
  }
}

const same = (a: Seen, b: Seen): boolean =>
  a.notesAt === b.notesAt && a.mine?.id === b.mine?.id && a.mine?.likes === b.mine?.likes && a.mine?.comments === b.mine?.comments;

type SeenState = {
  seen: Seen;
  /** Everything shown right now has been looked at. */
  mark(next: Seen): void;
  /** Another tab wrote it (or it was erased): read it again. */
  reload(): void;
};

export const useActivitySeen = create<SeenState>((set, get) => ({
  seen: read(),
  mark(next) {
    if (same(get().seen, next)) return;
    set({ seen: next });
    write(next);
  },
  reload: () => set({ seen: read() }),
}));

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.storageArea === window.localStorage && (e.key === ACTIVITY_SEEN_KEY || e.key === null)) useActivitySeen.getState().reload();
  });
}
