/**
 * The words of mute and block: what each menu item is called, what Block asks before it acts, and what is said afterwards. Pure, so the
 * menu and the tests share one source. Short and plain; nothing here says anything the other person could be told.
 */
import { cleanText } from '@/features/nowplaying/track';
import type { Relationship } from './types';

export type SafetyAction = 'mute' | 'unmute' | 'block' | 'unblock';

export type SafetyItem = {
  action: SafetyAction;
  label: string;
  destructive?: boolean;
  /** Asked before it happens (Block only: it removes comments and hearts, and is harder to take back in your head than a mute). */
  confirm?: { title: string; description: string; confirmLabel: string };
  /** The toast afterwards. */
  done: { title: string; description?: string };
  /** The toast when it fails: "Couldn’t mute Alex". */
  failed: string;
};

/** A name as it is spoken in a sentence: clean, short, never empty. */
export const spoken = (name: string | null | undefined): string => cleanText(name, 40) || 'this person';

const itemFor = (action: SafetyAction, who: string): SafetyItem => {
  switch (action) {
    case 'mute':
      return {
        action,
        label: 'Mute',
        done: { title: `Muted ${who}`, description: 'You won’t see their notes or activity. They aren’t told.' },
        failed: `Couldn’t mute ${who}`,
      };
    case 'unmute':
      return { action, label: 'Unmute', done: { title: `Unmuted ${who}` }, failed: `Couldn’t unmute ${who}` };
    case 'block':
      return {
        action,
        label: 'Block',
        destructive: true,
        confirm: {
          title: `Block ${who}?`,
          description: `${who} won’t see your notes or songs, and can’t send you hearts, comments or replies. You won’t see theirs either, and the comments and hearts you left on each other’s notes are removed. They aren’t told. You can unblock them in Settings.`,
          confirmLabel: 'Block',
        },
        done: { title: `Blocked ${who}` },
        failed: `Couldn’t block ${who}`,
      };
    case 'unblock':
      return { action, label: 'Unblock', done: { title: `Unblocked ${who}` }, failed: `Couldn’t unblock ${who}` };
  }
};

/** The menu for how I stand with someone: what can be done, in order. */
export function safetyItems(relationship: Relationship, name: string): SafetyItem[] {
  const who = spoken(name);
  if (relationship === 'muted') return [itemFor('unmute', who), itemFor('block', who)];
  if (relationship === 'blocked') return [itemFor('unblock', who)];
  return [itemFor('mute', who), itemFor('block', who)];
}

/** The small heading above the items when there is something to say about the person. */
export const standing = (relationship: Relationship): string | null => (relationship === 'muted' ? 'Muted' : relationship === 'blocked' ? 'Blocked' : null);

/** The label of the "more" button, for screen readers and the tooltip. */
export const triggerLabel = (relationship: Relationship, name: string): string => {
  const who = spoken(name);
  return relationship === 'none' ? `More options for ${who}` : `More options for ${who} (${standing(relationship)?.toLowerCase()})`;
};

/** The line in Settings that summarises the list. */
export function summary(counts: { muted: number; blocked: number }): string {
  const parts: string[] = [];
  if (counts.muted > 0) parts.push(`${counts.muted} muted`);
  if (counts.blocked > 0) parts.push(`${counts.blocked} blocked`);
  return parts.length > 0 ? parts.join(' · ') : 'Nobody. Use the ⋯ menu on someone’s card to mute or block them.';
}
