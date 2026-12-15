import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { DEMO_DIRECTORY, ME_ID } from '@/store/useUserStore';
import { mount } from '@/test/render';
import { ConversationRow } from './ConversationRow';
import { isSampleConversation, isSamplePerson, SampleTag } from './sample';

let unmount: (() => Promise<void>) | null = null;
afterEach(async () => {
  await unmount?.();
  unmount = null;
  document.body.innerHTML = '';
});

describe('sample friends', () => {
  it('are exactly the simulated directory — never a real account', () => {
    for (const p of DEMO_DIRECTORY) expect(isSamplePerson(p.id)).toBe(true);
    expect(isSamplePerson('00000000-0000-4000-8000-000000000002')).toBe(false);
    expect(isSamplePerson(null)).toBe(false);
    expect(isSamplePerson(undefined)).toBe(false);
  });

  it('a chat is a sample when everyone but you is one; a mixed group or an empty one is not', () => {
    const real = '00000000-0000-4000-8000-000000000002';
    expect(isSampleConversation({ participantIds: [ME_ID, 'alex'] }, ME_ID)).toBe(true);
    expect(isSampleConversation({ participantIds: [ME_ID, 'alex', 'jordan'] }, ME_ID)).toBe(true);
    expect(isSampleConversation({ participantIds: [ME_ID, 'alex', real] }, ME_ID)).toBe(false);
    expect(isSampleConversation({ participantIds: [ME_ID] }, ME_ID)).toBe(false);
  });

  it('the tag says "Sample" and explains itself on hover; the row shows it after the name', async () => {
    const m = await mount(
      createElement(ConversationRow, {
        active: false,
        onClick: () => {},
        avatar: null,
        title: 'Alex Rivera',
        tag: createElement(SampleTag),
        time: '2m',
        preview: 'hi',
        unread: 0,
      }),
    );
    unmount = m.unmount;
    const tag = [...m.container.querySelectorAll('span')].find((s) => s.textContent === 'Sample') as HTMLElement;
    expect(tag).toBeDefined();
    expect(tag.getAttribute('title')).toContain('simulated');
    expect(m.container.textContent).toContain('Alex Rivera');
  });
});
