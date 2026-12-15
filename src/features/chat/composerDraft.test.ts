import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Composer } from '@/features/chat/Composer';
import { useChatStore } from '@/features/chat/store';
import { mount, type } from '@/test/render';

let unmount: (() => Promise<void>) | null = null;

beforeEach(() => {
  useChatStore.setState({ conversations: [], messages: [], activeId: null, drafts: {}, typing: {}, replyingTo: {}, recentEmoji: [], search: '' });
});
afterEach(async () => {
  await unmount?.();
  unmount = null;
  document.body.innerHTML = '';
});

describe('the simulated chats’ message box', () => {
  it('keeps what was typed in the last moments when you switch conversation (the save is debounced, leaving must flush it)', async () => {
    const m = await mount(createElement(Composer, { conversationId: 'c1', registerAddFiles: () => {} }));
    unmount = m.unmount;
    await type(m.container.querySelector('textarea') as HTMLTextAreaElement, 'half a thought');
    expect(useChatStore.getState().drafts.c1).toBeUndefined(); // still inside the debounce window
    await m.unmount();
    unmount = null;
    expect(useChatStore.getState().drafts.c1).toBe('half a thought');
  });
});
