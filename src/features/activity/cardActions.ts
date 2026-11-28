/**
 * What a note or song card offers, as pure rules — the card (`ActivityCard`) only draws them.
 *
 * Like is always on the card. Everything else sits in the small pill that appears when the card is pointed at, focused or tapped:
 * a private reply (not to yourself) and, for notes only, a public comment — a live song has nothing for comments to stay attached to.
 */
import type { SubjectRef } from './types';

/** The two things that open under a card. */
export type CardPanel = 'comments' | 'reply';

/** The pill's actions in the order shown: Reply first, then Comment. */
export function cardActions({ kind, own }: { kind: SubjectRef['kind']; own: boolean }): CardPanel[] {
  const actions: CardPanel[] = [];
  if (!own) actions.push('reply');
  if (kind === 'note') actions.push('comments');
  return actions;
}

/** What the visible words of the pill's buttons are. */
export const ACTION_WORD: Record<CardPanel, string> = { reply: 'Reply', comments: 'Comment' };

/** The accessible names of the pill's buttons — they start with the visible word, so a voice user can say what they see. */
export function actionName(action: CardPanel, what: string): string {
  return action === 'reply' ? `Reply privately to ${what}` : `Comment on ${what}`;
}

/** The accessible name of the quiet comment count: "Comments on Maya’s note, 3". */
export const commentsName = (what: string, count: number): string => `Comments on ${what}${count > 0 ? `, ${count}` : ''}`;

/** The name of the card's own (screen-reader) button that shows or hides the pill. */
export const triggerName = (what: string): string => `Actions for ${what}`;

const INTERACTIVE = 'a, button, input, textarea, select, label, summary, [role="button"], [role="menuitem"], [contenteditable=""], [contenteditable="true"]';

/**
 * Did a press land on the card itself (its background, its text) rather than on something that has its own job — a link, a button, a field?
 * Only the first toggles the pill; a tap on the song's link opens the song, a tap on the heart gives a heart.
 */
export function isCardPress(target: EventTarget | null, card: Element): boolean {
  const el = target as Element | null;
  if (!el || typeof el.closest !== 'function') return false;
  const hit = el.closest(INTERACTIVE);
  return !hit || !card.contains(hit) || hit === card;
}

/**
 * Focus that lands in a text field (the comment box, the reply box) is someone typing, not someone arriving on the card by keyboard —
 * it must not bring the pill back right after it has been used.
 */
export function isTextField(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.matches !== 'function') return false;
  return el.matches('textarea, input:not([type="button"], [type="submit"], [type="checkbox"], [type="radio"]), [contenteditable=""], [contenteditable="true"]');
}
