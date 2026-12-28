import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useChatStore } from '@/features/chat/store';
import { sendMessage } from '@/store/demoServer';
import { useNotificationStore } from '@/store/useNotificationStore';

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  useChatStore.setState({ conversations: [], messages: [], activeId: null, typing: {} });
  useNotificationStore.setState({ notifications: [] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('a demo friend who is still typing', () => {
  it('answers in a conversation that is there', () => {
    const id = useChatStore.getState().ensureDm('alex');
    sendMessage({ conversationId: id, body: 'hi' });
    vi.advanceTimersByTime(60_000);
    expect(useChatStore.getState().messages).toHaveLength(2);
    expect(useNotificationStore.getState().notifications).toHaveLength(1);
  });

  it('says nothing once the conversation has been deleted: no bell entry that leads nowhere, no message left behind', () => {
    const id = useChatStore.getState().ensureDm('alex');
    sendMessage({ conversationId: id, body: 'hi' });
    useChatStore.getState().deleteConversation(id);
    vi.advanceTimersByTime(60_000);
    expect(useNotificationStore.getState().notifications).toEqual([]);
    expect(useChatStore.getState().messages).toEqual([]);
  });
});
