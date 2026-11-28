/**
 * Mute and block for Activity — a private list of people you don't want to see (mute) or want to keep away (block).
 *
 *   * **Mute** is quiet. You stop seeing that person's notes, songs and activity, and what they send you (hearts, comments, replies)
 *     is kept but never shown. They aren't told and can keep writing. Unmuting brings everything back.
 *   * **Block** is firm. The same, both ways: they can't see your notes or songs either, and the database refuses their hearts,
 *     comments and replies to you (with the same plain "not allowed" every refusal gives — nothing says why). Blocking also removes
 *     the comments and hearts the two of you left on each other's notes.
 *
 * Every rule is in the database (supabase/migrations/20261123000000_activity_blocks.sql); this feature only asks for a change and
 * keeps the list so the UI can show the right menu, and so anything about a hidden person is dropped again on this side.
 * Communities and the simulated Direct messages are not covered.
 */

/** What is stored: the word the database knows. */
export type RelationshipKind = 'mute' | 'block';

/** What the UI talks about: how I stand with someone. */
export type Relationship = 'none' | 'muted' | 'blocked';

export type RelationshipEntry = {
  userId: string;
  kind: RelationshipKind;
  /** The name I saw when I muted / blocked them — for my own list, when their profile can't be read (a stranger's isn't). */
  label: string;
  /** When I did it (ISO). */
  since: string;
};

/** The longest a list may get (the database agrees). */
export const BLOCKS_MAX = 500;
/** The longest a saved name may be (the database agrees). */
export const LABEL_MAX = 60;

export const relationshipOf = (kind: RelationshipKind | undefined): Relationship => (kind === 'block' ? 'blocked' : kind === 'mute' ? 'muted' : 'none');

export class BlocksError extends Error {
  constructor(
    public code: 'unavailable' | 'not_signed_in' | 'not_allowed' | 'limit' | 'rate_limited' | 'invalid' | 'network',
    message?: string,
  ) {
    super(message ?? code);
  }
}

/** What went wrong, in a sentence a person can act on. */
export function explainBlocksError(err: unknown): string {
  switch ((err as { code?: string } | null)?.code) {
    case 'unavailable':
      return 'Mute and block aren’t available on this server yet.';
    case 'not_signed_in':
      return 'Sign in to do that.';
    case 'limit':
      return `Your list is full (${BLOCKS_MAX} people). Remove someone first.`;
    case 'rate_limited':
      return 'You’re changing this a lot. Try again in a little while.';
    case 'network':
      return 'Couldn’t reach the server. Check your connection and try again.';
    case 'invalid':
    case 'not_allowed':
      return 'That didn’t work. Try again.';
    default:
      return 'Something went wrong. Try again.';
  }
}
