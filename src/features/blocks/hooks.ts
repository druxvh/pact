import { useEffect, useMemo } from 'react';
import { isUserId } from '@/features/nowplaying/api';
import { useAuthStore } from '@/store/useAuthStore';
import type { BlocksApi } from './api';
import { createBlocksStore } from './store';
import { blocksApiFor } from './supabaseApi';
import { type Relationship, type RelationshipEntry, relationshipOf } from './types';

/** Test / dev-harness override. Production never sets this. */
let override: BlocksApi | null = null;
export const setBlocksApiForTesting = (api: BlocksApi | null) => {
  override = api;
};

/** The data layer for whoever is signed in, or null for a guest (a guest has nobody to mute). */
export function getBlocksApi(): BlocksApi | null {
  if (override) return override;
  const user = useAuthStore.getState().user;
  return user ? blocksApiFor(user.id) : null;
}

/** My mute / block list (see store.ts). Started and cleared with the account by `useActivityBackground`. */
export const useBlocksStore = createBlocksStore(getBlocksApi);

/** How I stand with someone right now (not a hook: for code that runs outside React). */
export const relationshipWith = (userId: string | null | undefined): Relationship =>
  relationshipOf(userId ? useBlocksStore.getState().entries[userId]?.kind : undefined);

/** Is this person on my list, muted or blocked? (Not a hook.) */
export const isHidden = (userId: string | null | undefined): boolean => !!userId && useBlocksStore.getState().hidden.has(userId);

/**
 * How I stand with `userId`: `'none' | 'muted' | 'blocked'`. Makes sure the list has been read (once for the whole app, however many
 * cards ask). Someone who isn't an account (a simulated demo friend) is always `'none'`.
 */
export function useRelationship(userId: string | null | undefined): Relationship {
  const kind = useBlocksStore((s) => (userId ? s.entries[userId]?.kind : undefined));
  const real = !!userId && isUserId(userId);
  useEffect(() => {
    if (real) void useBlocksStore.getState().ensure();
  }, [real]);
  return real ? relationshipOf(kind) : 'none';
}

/** Everyone on my list (muted or blocked) — one stable set that changes only when the list does. */
export const useHiddenIds = (): ReadonlySet<string> => useBlocksStore((s) => s.hidden);

/** My list, newest first. */
export function useRelationshipList(): RelationshipEntry[] {
  const entries = useBlocksStore((s) => s.entries);
  return useMemo(() => Object.values(entries).sort((a, b) => b.since.localeCompare(a.since) || a.userId.localeCompare(b.userId)), [entries]);
}

/** Has the server said it doesn't have the mute / block update yet? Then there is nothing to offer. */
export const useBlocksUnavailable = (): boolean => useBlocksStore((s) => s.status === 'unavailable');
