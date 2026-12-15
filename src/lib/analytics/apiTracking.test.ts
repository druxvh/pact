import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActivityApi } from '@/features/activity/api';
import type { CommunityApi } from '@/features/community/api';

const track = vi.fn();
vi.mock('./index', () => ({ track: (...a: unknown[]) => track(...a) }));

const { trackedActivityApi, trackedCommunityApi } = await import('./apiTracking');

beforeEach(() => track.mockClear());

const activity = () =>
  ({
    me: 'me',
    postNote: vi.fn(async () => ({ id: 'n' })),
    like: vi.fn(async () => {}),
    unlike: vi.fn(async () => {}),
    addComment: vi.fn(async () => ({ id: 'c' })),
    sendReply: vi.fn(async () => ({ id: 'm' })),
    feed: vi.fn(async () => []),
  }) as unknown as ActivityApi;

const community = () =>
  ({
    me: 'me',
    createCommunity: vi.fn(async () => 'c1'),
    joinCommunity: vi.fn(async (code: string) => (code === 'good' ? 'c1' : null)),
    sendMessage: vi.fn(async () => ({ id: 'm' })),
    listCommunities: vi.fn(async () => []),
  }) as unknown as CommunityApi;

describe('Activity', () => {
  it('counts a note, a heart (and what kind), a comment and a reply — after they succeed', async () => {
    const api = trackedActivityApi(activity());
    await api.postNote({ text: 'the secret text', track: null });
    await api.like({ ownerId: 'x', kind: 'note', key: 'k' }, { kind: 'note', text: 'more secret text' });
    await api.like({ ownerId: 'x', kind: 'listening', key: 'k' }, { kind: 'listening' });
    await api.addComment({ ownerId: 'x', kind: 'note', key: 'k' }, 'a comment body', { kind: 'note' });
    await api.sendReply('someone', 'a private reply', null);
    expect(track.mock.calls).toEqual([
      ['note_posted'],
      ['heart_sent', { kind: 'note' }],
      ['heart_sent', { kind: 'listening' }],
      ['comment_sent'],
      ['reply_sent'],
    ]);
    expect(JSON.stringify(track.mock.calls)).not.toMatch(/secret|comment body|private reply|someone/);
  });

  it('does not count a call that failed, and leaves the failure as it was', async () => {
    const raw = activity();
    (raw.postNote as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('rate_limited'));
    const api = trackedActivityApi(raw);
    await expect(api.postNote({ text: 'x', track: null })).rejects.toThrow('rate_limited');
    expect(track).not.toHaveBeenCalled();
  });

  it('passes everything else through untouched (reads, un-likes, the account id) and returns what the call returned', async () => {
    const raw = activity();
    const api = trackedActivityApi(raw);
    expect(api.me).toBe('me');
    await api.unlike({ ownerId: 'x', kind: 'note', key: 'k' });
    await api.feed();
    expect(await api.postNote({ text: 'x', track: null })).toEqual({ id: 'n' });
    expect(track.mock.calls.map((c) => c[0])).toEqual(['note_posted']);
  });

  it('is cached per API object, so getApi() === getApi() still holds', () => {
    const raw = activity();
    expect(trackedActivityApi(raw)).toBe(trackedActivityApi(raw));
  });

  it('a counting failure never turns a success into one', async () => {
    track.mockImplementationOnce(() => {
      throw new Error('queue broke');
    });
    const api = trackedActivityApi(activity());
    await expect(api.postNote({ text: 'x', track: null })).resolves.toEqual({ id: 'n' });
  });
});

describe('Communities', () => {
  it('counts a community created, one joined (only when the code worked) and a message sent', async () => {
    const api = trackedCommunityApi(community());
    await api.createCommunity({ name: 'Secret Club', description: 'private', hue: 1 });
    await api.joinCommunity('good');
    await api.joinCommunity('bad');
    await api.sendMessage({ communityId: 'c', channelId: 'ch', body: 'my private message', attachments: [], replyTo: null });
    expect(track.mock.calls).toEqual([['community_created'], ['community_joined'], ['message_sent', { surface: 'community' }]]);
    expect(JSON.stringify(track.mock.calls)).not.toMatch(/Secret|private|good|bad/);
  });
});
