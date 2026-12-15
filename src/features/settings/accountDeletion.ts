/**
 * Deleting your own account, step by step. The order matters and is the whole point of this file:
 *
 *   1. (before anything is touched) ask which communities still need a new admin — nothing is removed while there are any;
 *   2. find my files in Storage (`my_storage_paths` answers in pages: at most 100 pictures and 5000 uploads per call);
 *   3. remove them, and ask again until nothing new comes back — one that can't be removed is counted, never a reason to stop;
 *   4. `delete_my_account` — the one step that can't be undone; if it is refused, everything on this device is still here;
 *   5. only now wipe this device and sign out, because the account is gone and nothing local belongs to anyone any more.
 *
 * Kept free of React and of the Supabase client (they are passed in) so the order can be tested with a fake server.
 */
import type { SafetyApi } from '@/features/safety/api';
import { SafetyError, type StorageFile, type TransferCommunity } from '@/features/safety/types';

export type DeleteStep = 'checking' | 'files' | 'account' | 'device';

export type DeleteDeps = {
  api: Pick<SafetyApi, 'storagePaths' | 'removeFiles' | 'deleteAccount'>;
  /** Communities I administer that still have other members (a courtesy check: the server decides). Failing to answer isn't an error. */
  communitiesToHandOver?: () => Promise<TransferCommunity[]>;
  /** Erase this device's personal data (stores, IndexedDB, device owner, analytics id). */
  wipeDevice: () => Promise<void>;
  /** End the session. */
  signOut: () => Promise<unknown>;
  isOffline: () => boolean;
  onStep?: (step: DeleteStep) => void;
};

export type DeleteResult = {
  /** Files that could not be removed from Storage. */
  filesFailed: number;
  /** Files that were removed. */
  filesRemoved: number;
};

/** What the person types to confirm: their username with or without the @, any case. */
export const typedUsername = (typed: string): string => typed.trim().replace(/^@+/, '').trim();

/** Does what was typed match the username? (The server checks again.) */
export const matchesUsername = (typed: string, username: string): boolean => {
  const t = typedUsername(typed).toLowerCase();
  return t.length > 0 && t === username.trim().replace(/^@+/, '').toLowerCase();
};

/** The most rounds of "ask, remove" (each answer holds up to 5000 files, so this is far more than anyone has). */
export const FILE_ROUNDS_MAX = 40;

/**
 * Remove every file of mine: ask for the list, remove it, ask again until the list is empty — or holds nothing that wasn't already tried
 * (files that can't be removed come back every time and must not make this loop). Counts what was removed and what could not be.
 * A failure to ask for the list in a later round ends the loop (the first round's failure is the caller's, as it always was).
 */
export async function removeAllFiles(api: Pick<SafetyApi, 'storagePaths' | 'removeFiles'>): Promise<{ removed: number; failed: number }> {
  const tried = new Set<string>();
  let removed = 0;
  let failed = 0;
  for (let round = 0; round < FILE_ROUNDS_MAX; round++) {
    let files: StorageFile[];
    try {
      files = await api.storagePaths();
    } catch (err) {
      if (round === 0) throw err;
      break;
    }
    const fresh = files.filter((f) => !tried.has(`${f.bucket}/${f.path}`));
    if (fresh.length === 0) break;
    for (const f of fresh) tried.add(`${f.bucket}/${f.path}`);
    const bad = await api.removeFiles(fresh).catch(() => fresh.length);
    failed += bad;
    removed += Math.max(0, fresh.length - bad);
  }
  return { removed, failed };
}

/**
 * Run the deletion. Rejects with a `SafetyError`: `offline`, `confirm_mismatch`, `must_transfer` (`.communities`), `network`, … — and
 * in each of those cases nothing on this device has been touched. (Files, once removed from Storage, stay removed: step 3 comes before
 * step 4 because an account that is already gone can no longer remove them.)
 */
export async function deleteAccount(typed: string, deps: DeleteDeps): Promise<DeleteResult> {
  const { api, onStep } = deps;
  const confirmUsername = typedUsername(typed);
  if (!confirmUsername) throw new SafetyError('confirm_mismatch');
  if (deps.isOffline()) throw new SafetyError('offline');

  onStep?.('checking');
  const handOver = await deps.communitiesToHandOver?.().catch(() => [] as TransferCommunity[]);
  if (handOver && handOver.length > 0) throw new SafetyError('must_transfer', 'must_transfer', handOver);

  onStep?.('files');
  const { removed, failed: filesFailed } = await removeAllFiles(api);

  onStep?.('account');
  await api.deleteAccount(confirmUsername);

  // Past this point the account no longer exists. Nothing below may stop the person from leaving it behind.
  onStep?.('device');
  await deps.wipeDevice().catch(() => {});
  await deps.signOut().catch(() => {});
  return { filesFailed, filesRemoved: removed };
}
