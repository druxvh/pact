/**
 * Direct messages is ONE list: the simulated chats (friends and groups, from the chat store) and the real people who have liked, commented
 * on or replied about your notes and songs (from the activity store) sit together, one entry per person or group, the latest activity first.
 * The two data layers stay separate; this is only how their entries are ordered.
 */

/** An entry's time as a number (an unreadable time sorts last). */
const at = (iso: string): number => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? Number.NEGATIVE_INFINITY : t;
};

export type InboxEntry<C, P> = { source: 'chat'; item: C } | { source: 'person'; item: P };

/** Both kinds of entry, newest first. On a tie the simulated chats come first (a stable, predictable order). */
export function mergeInbox<C extends { at: string }, P extends { at: string }>(chats: readonly C[], people: readonly P[]): Array<InboxEntry<C, P>> {
  const all: Array<{ entry: InboxEntry<C, P>; t: number }> = [
    ...chats.map((item) => ({ entry: { source: 'chat', item } as InboxEntry<C, P>, t: at(item.at) })),
    ...people.map((item) => ({ entry: { source: 'person', item } as InboxEntry<C, P>, t: at(item.at) })),
  ];
  // Array.prototype.sort is stable, so equal times keep the order above (chats first)
  return all.sort((a, b) => (b.t === a.t ? 0 : b.t > a.t ? 1 : -1)).map((x) => x.entry);
}
