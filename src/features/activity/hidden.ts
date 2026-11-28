/**
 * People I muted or blocked (features/blocks) never reach the Activity UI. The database already leaves them out of every read, so this is
 * the second lock: if a Realtime event, a cached page or an older answer carries something about a hidden person anyway, it is dropped here.
 * Pure functions over a set of account ids; `hidden` may be empty (the usual case).
 */
import { counterpart } from './describe';
import type { ActivityMessage, Comment, FeedItem } from './types';

export type Hidden = ReadonlySet<string>;

/** Notes (and anything else in the feed) of people who aren't hidden. */
export const feedWithout = (items: readonly FeedItem[], hidden: Hidden): FeedItem[] =>
  hidden.size === 0 ? [...items] : items.filter((i) => !hidden.has(i.ref.ownerId));

/** Messages of conversations with people who aren't hidden (either direction: the other person is the one that counts). */
export const messagesWithout = <T extends Pick<ActivityMessage, 'senderId' | 'recipientId'>>(messages: readonly T[], me: string, hidden: Hidden): T[] =>
  hidden.size === 0 ? [...messages] : messages.filter((m) => !hidden.has(counterpart(m, me)));

/** Comments by people who aren't hidden, and none at all under the note of someone who is. */
export const commentsWithout = (comments: readonly Comment[], hidden: Hidden): Comment[] =>
  hidden.size === 0 ? [...comments] : comments.filter((c) => !hidden.has(c.authorId) && !hidden.has(c.ref.ownerId));

export const peersWithout = (peers: readonly string[], hidden: Hidden): string[] => (hidden.size === 0 ? [...peers] : peers.filter((id) => !hidden.has(id)));
