import type { RelationshipEntry, RelationshipKind } from './types';

/**
 * What the app needs from a backend for the mute / block list. `supabaseApi` is the real thing (the `activity_blocks` table, written
 * only through `set_relationship` / `clear_relationship`); `memoryApi` is an in-memory stand-in for tests and the dev harness.
 * Only the signed-in person's own list is ever reachable: nobody can read who muted or blocked them.
 */
export interface BlocksApi {
  /** The signed-in user's id. */
  readonly me: string;
  /** My list, newest first. */
  list(): Promise<RelationshipEntry[]>;
  /**
   * Mute or block `userId` (or change which). `label` = the name I know them by, kept for my own list. Rejects: `invalid` (myself, an
   * unknown person), `limit` (500 people), `rate_limited`, `unavailable` (the migration isn't applied).
   */
  set(userId: string, kind: RelationshipKind, label: string): Promise<void>;
  /** Take them off my list. Nothing happens if they weren't on it. */
  clear(userId: string): Promise<void>;
}
