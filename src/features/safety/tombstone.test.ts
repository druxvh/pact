import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { MessageItem } from '@/features/community/MessageItem';
import { toMessage } from '@/features/community/mapping';
import { useAuthStore } from '@/store/useAuthStore';
import { type Mounted, mount } from '@/test/render';

const ME = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
let mounted: Mounted | null = null;
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
  useAuthStore.setState({ status: 'guest', user: null });
  document.body.innerHTML = '';
});

const row = {
  id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  community_id: 'c',
  channel_id: 'ch',
  author_id: null,
  body: '',
  attachments: [],
  reply_to: null,
  created_at: '2026-11-25T10:00:00Z',
  deleted_at: '2026-11-25T11:00:00Z',
};

describe('a message of a deleted account', () => {
  it('maps without an author', () => {
    expect(toMessage(row)).toMatchObject({ authorId: '', deletedAt: '2026-11-25T11:00:00Z', body: '', attachments: [] });
  });

  it('shows as an ordinary deleted message: no crash, "Someone", no menu, nothing to report or moderate', async () => {
    useAuthStore.setState({ status: 'signedIn', user: { id: ME, email: null, provider: 'github', name: null } });
    mounted = await mount(
      createElement(MessageItem, {
        message: toMessage(row),
        previous: null,
        replied: undefined,
        author: undefined,
        repliedAuthor: undefined,
        authorMember: undefined,
        reactions: [],
        me: ME,
        myRole: 'admin',
        onJumpTo: () => {},
      }),
    );
    const text = mounted.container.textContent ?? '';
    expect(text).toContain('This message was deleted.');
    expect(text).toContain('Someone');
    expect(mounted.container.querySelector('button[aria-label="More actions"]')).toBeNull();
    expect(text).not.toContain('Report');
  });
});
