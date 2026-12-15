/**
 * An in-memory "server" + per-user API that follows the contract's rules: nobody lists themselves, the list holds at most 500 people,
 * a saved name is cleaned and capped, changing the kind of someone already listed isn't "one more", and only the owner of a list can
 * read it. Used by tests and the dev harness — never a real account.
 *
 * `hides(viewer, other)` is the database's `private.act_hidden`: a mute counts for the one who made it, a block for both. Wire it
 * into the in-memory Activity and it behaves like the real one:
 *     activity.hides = blocks.hides;
 *     blocks.onBlock = (a, b) => activity.dropTies(a, b);
 */
import { cleanText } from '@/features/nowplaying/track';
import type { BlocksApi } from './api';
import { BLOCKS_MAX, BlocksError, LABEL_MAX, type RelationshipEntry, type RelationshipKind } from './types';

export class MemoryBlocksServer {
  /** Set false to see how the app behaves when the migration isn't applied. */
  available = true;
  /** When set, the next write rejects with this (to exercise rollbacks). */
  failNext: BlocksError | null = null;
  /** blocker → (blocked → entry). */
  lists = new Map<string, Map<string, RelationshipEntry>>();
  /** A block just cut the ties between these two (the in-memory Activity removes their comments and hearts). */
  onBlock: (a: string, b: string) => void = () => {};
  /** The clock. */
  now = () => Date.now();

  /** Is there a mute or block that hides `other` from `viewer` (and the other way round for blocks)? */
  hides = (viewer: string, other: string): boolean => {
    if (viewer === other) return false;
    return !!this.lists.get(viewer)?.has(other) || this.lists.get(other)?.get(viewer)?.kind === 'block';
  };

  /** Put someone on a list without going through the API (seed data). */
  seed(blocker: string, blocked: string, kind: RelationshipKind, label = ''): void {
    const list = this.lists.get(blocker) ?? new Map<string, RelationshipEntry>();
    list.set(blocked, { userId: blocked, kind, label, since: new Date(this.now()).toISOString() });
    this.lists.set(blocker, list);
  }

  api(me: string): BlocksApi {
    const need = () => {
      if (!this.available) throw new BlocksError('unavailable');
    };
    const write = () => {
      need();
      const f = this.failNext;
      if (f) {
        this.failNext = null;
        throw f;
      }
    };
    const mine = () => {
      let list = this.lists.get(me);
      if (!list) {
        list = new Map();
        this.lists.set(me, list);
      }
      return list;
    };

    return {
      me,

      list: async () => {
        need();
        return [...mine().values()].sort((a, b) => b.since.localeCompare(a.since) || a.userId.localeCompare(b.userId));
      },

      set: async (userId, kind, label) => {
        write();
        if (!userId || userId === me) throw new BlocksError('invalid');
        if (kind !== 'mute' && kind !== 'block') throw new BlocksError('invalid');
        const list = mine();
        const had = list.get(userId);
        if (!had && list.size >= BLOCKS_MAX) throw new BlocksError('limit');
        const name = cleanText(label, LABEL_MAX);
        list.set(userId, { userId, kind, label: name || had?.label || '', since: had?.since ?? new Date(this.now()).toISOString() });
        if (kind === 'block') this.onBlock(me, userId);
      },

      clear: async (userId) => {
        write();
        this.lists.get(me)?.delete(userId);
      },
    };
  }
}
