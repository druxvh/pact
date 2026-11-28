import { describe, expect, it } from 'vitest';
import { commentsWithout, feedWithout, messagesWithout, peersWithout } from './hidden';
import type { ActivityMessage, Comment, FeedItem, Note } from './types';

const ME = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const X = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const Y = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const none = new Set<string>();
const hide = (...ids: string[]) => new Set(ids);

const note = (owner: string): FeedItem => {
  const n: Note = { id: `n-${owner}`, ownerId: owner, text: 'hi', track: null, createdAt: '2026-11-23T10:00:00Z', expiresAt: '2026-11-24T10:00:00Z' };
  return { kind: 'note', ref: { ownerId: owner, kind: 'note', key: n.id }, at: n.createdAt, note: n, engagement: { likes: 0, likedByMe: false, comments: 0 } };
};
const msg = (sender: string, recipient: string): ActivityMessage => ({
  id: `${sender}>${recipient}`,
  senderId: sender,
  recipientId: recipient,
  kind: 'reply',
  body: 'x',
  context: null,
  createdAt: '2026-11-23T10:00:00Z',
  readAt: null,
});
const comment = (author: string, owner: string): Comment => ({
  id: `${author}@${owner}`,
  ref: { ownerId: owner, kind: 'note', key: `n-${owner}` },
  authorId: author,
  body: 'x',
  createdAt: '2026-11-23T10:00:00Z',
});

describe('what is dropped about a hidden person', () => {
  it('nothing, when nobody is hidden (and a copy, never the same array)', () => {
    const feed = [note(X), note(Y)];
    expect(feedWithout(feed, none)).toEqual(feed);
    expect(feedWithout(feed, none)).not.toBe(feed);
  });
  it('their notes leave the feed', () => {
    expect(feedWithout([note(X), note(Y), note(ME)], hide(X)).map((i) => i.ref.ownerId)).toEqual([Y, ME]);
  });
  it('a conversation with them goes, in both directions, whoever sent what', () => {
    const all = [msg(X, ME), msg(ME, X), msg(Y, ME), msg(ME, Y)];
    expect(messagesWithout(all, ME, hide(X)).map((m) => m.id)).toEqual([`${Y}>${ME}`, `${ME}>${Y}`]);
  });
  it('their comments go, and so does everything under their note', () => {
    const all = [comment(X, Y), comment(Y, Y), comment(Y, X), comment(ME, Y)];
    expect(commentsWithout(all, hide(X)).map((c) => c.id)).toEqual([`${Y}@${Y}`, `${ME}@${Y}`]);
  });
  it('they are not among the people to follow', () => {
    expect(peersWithout([X, Y], hide(X))).toEqual([Y]);
    expect(peersWithout([X, Y], none)).toEqual([X, Y]);
  });
  it('a hidden person who is not in the data changes nothing', () => {
    expect(messagesWithout([msg(Y, ME)], ME, hide(X))).toHaveLength(1);
    expect(feedWithout([note(Y)], hide(X))).toHaveLength(1);
  });
});
