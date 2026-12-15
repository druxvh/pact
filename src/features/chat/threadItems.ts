/**
 * A real person's thread, as the rows of one conversation: their likes, comments and replies and yours, oldest first. Pure — the screen
 * (PersonThread) only draws what this says.
 *
 * Several likes in a row from one person (the same run rule as everything else: same day, minutes apart) become ONE entry, so a person
 * who hearts five of your songs in a minute is a single tidy bubble with five small rows, not five tall cards.
 */
import { counterpart } from '@/features/activity/describe';
import type { ActivityMessage, MessageContext } from '@/features/activity/types';
import { joinsRun } from './rows';

export type TextItem = { kind: 'text'; id: string; senderId: string; createdAt: string; message: ActivityMessage };
export type LikesItem = { kind: 'likes'; id: string; senderId: string; createdAt: string; endsAt: string; messages: ActivityMessage[] };
export type ThreadItem = TextItem | LikesItem;

const time = (m: { createdAt: string }): number => {
  const t = Date.parse(m.createdAt);
  return Number.isNaN(t) ? 0 : t;
};
const oldestFirst = (a: ActivityMessage, b: ActivityMessage) => time(a) - time(b) || a.id.localeCompare(b.id);

/** The messages of `personId`'s thread (both ways), oldest first — by real time, whatever format the server wrote it in. */
export function orderedThread(messages: readonly ActivityMessage[], me: string, personId: string): ActivityMessage[] {
  return messages.filter((x) => counterpart(x, me) === personId).sort(oldestFirst);
}

/**
 * Entries from messages that are already oldest first. A like joins the entry before it when that is also a like from the same person
 * within the run gap; otherwise it starts one. An entry is keyed by its FIRST message, so adding a like to a group does not remount it;
 * it starts at its first like and ends at its last.
 */
export function groupItems(ordered: readonly ActivityMessage[]): ThreadItem[] {
  const items: ThreadItem[] = [];
  for (const m of ordered) {
    const last = items.at(-1);
    if (m.kind === 'like' && last?.kind === 'likes' && joinsRun(last.messages.at(-1), m)) {
      last.messages.push(m);
      last.endsAt = m.createdAt;
    } else if (m.kind === 'like') {
      items.push({ kind: 'likes', id: m.id, senderId: m.senderId, createdAt: m.createdAt, endsAt: m.createdAt, messages: [m] });
    } else {
      items.push({ kind: 'text', id: m.id, senderId: m.senderId, createdAt: m.createdAt, message: m });
    }
  }
  return items;
}

/** The entries of `personId`'s thread, oldest first. */
export const threadItems = (messages: readonly ActivityMessage[], me: string, personId: string): ThreadItem[] =>
  groupItems(orderedThread(messages, me, personId));

/** What a snapshot is about, in a word. A like or reply with nothing readable attached is taken to be about a note. */
export const subjectNoun = (ctx: MessageContext | null | undefined): 'song' | 'note' => (ctx?.kind === 'listening' ? 'song' : 'note');

/** The words after the heart in a like bubble: "liked your note", "liked 3 of your songs", "You liked 2 of their notes and songs". */
export function likeSentence(likes: readonly ActivityMessage[], mine: boolean): string {
  const nouns = new Set(likes.map((m) => subjectNoun(m.context)));
  const who = mine ? 'their' : 'your';
  const lead = mine ? 'You liked' : 'liked';
  if (likes.length <= 1) return `${lead} ${who} ${[...nouns][0] ?? 'note'}`;
  const what = nouns.size > 1 ? 'notes and songs' : `${[...nouns][0]}s`;
  return `${lead} ${likes.length} of ${who} ${what}`;
}

/** The title of a quote on a comment or reply: "Comment on your note", "Reply to their song". */
export function aboutLine(kind: 'comment' | 'reply', ctx: MessageContext | null | undefined, mine: boolean): string {
  return `${kind === 'comment' ? 'Comment on' : 'Reply to'} ${mine ? 'their' : 'your'} ${subjectNoun(ctx)}`;
}
