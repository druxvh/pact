import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setActivityApiForTesting, useActivityStore } from '@/features/activity/hooks';
import { MemoryActivityServer } from '@/features/activity/memoryApi';
import { usePeopleStore } from '@/features/activity/people';
import { setBlocksApiForTesting, useBlocksStore } from '@/features/blocks/hooks';
import { MemoryBlocksServer } from '@/features/blocks/memoryApi';
import { MemoryServer } from '@/features/community/memoryApi';
import { setCommunityApiForTesting } from '@/features/community/useCommunityStore';
import { setNowPlayingApiForTesting } from '@/features/nowplaying/hooks';
import { MemoryNowPlayingServer } from '@/features/nowplaying/memoryApi';
import { useAuthStore } from '@/store/useAuthStore';
import { useNavStore } from '@/store/useNavStore';
import { ME_ID } from '@/store/useUserStore';
import { click, mount, press, run, type as typeInto } from '@/test/render';
import { ChatView } from './ChatView';
import { Composer } from './Composer';
import { isEmojiOnly } from './emoji-data';
import { forgetThreadDrafts, PersonThread } from './PersonThread';
import { useChatStore } from './store';
import { Thread } from './Thread';

let stored = () => {};
vi.mock('./idb', () => ({
  putBlob: () =>
    new Promise<void>((r) => {
      stored = r;
    }),
  getBlob: async () => undefined,
  deleteBlob: async () => {},
  clearBlobs: async () => {},
}));

/** Things that happen while something else is still going on: another tab, a slow send, a hidden page, midnight. */
const ME = '11111111-1111-4111-8111-111111111111';
const MAYA = '22222222-2222-4222-8222-222222222222';
const wait = (ms = 60) => run(() => new Promise<void>((r) => setTimeout(r, ms)));

let server: MemoryActivityServer;
let unmount: (() => Promise<void>) | null = null;
const show = async (node: Parameters<typeof mount>[0]) => {
  const m = await mount(node);
  unmount = m.unmount;
  return m.container;
};
const box = (c: HTMLElement) => c.querySelector('textarea') as HTMLTextAreaElement;
const setVisible = (v: 'visible' | 'hidden') => Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
const dm = (person = 'alex') => {
  const id = useChatStore.getState().ensureDm(person);
  const conversation = useChatStore.getState().conversations.find((c) => c.id === id);
  if (!conversation) throw new Error('no conversation');
  return conversation;
};

beforeEach(() => {
  forgetThreadDrafts();
  server = new MemoryActivityServer();
  setActivityApiForTesting(server.api(ME));
  setCommunityApiForTesting(new MemoryServer().api(ME));
  setNowPlayingApiForTesting(new MemoryNowPlayingServer().api(ME));
  setBlocksApiForTesting(new MemoryBlocksServer().api(ME));
  useAuthStore.setState({ status: 'signedIn', user: { id: ME, email: null, provider: null, name: null } });
  useActivityStore.getState().reset();
  useBlocksStore.getState().reset();
  usePeopleStore.setState({ people: { [MAYA]: { name: 'Maya Lin', username: 'maya' } } });
  useChatStore.setState({ conversations: [], messages: [], activeId: null, drafts: {}, typing: {}, replyingTo: {}, recentEmoji: [], search: '' });
  useNavStore.setState({ section: 'chat', sub: null });
  localStorage.removeItem('pact-chat-tab');
});
afterEach(async () => {
  await unmount?.();
  unmount = null;
  document.body.innerHTML = '';
  Reflect.deleteProperty(document, 'visibilityState');
  vi.useRealTimers();
  vi.restoreAllMocks();
  useActivityStore.getState().reset();
  useBlocksStore.getState().reset();
  setActivityApiForTesting(null);
  setBlocksApiForTesting(null);
  setCommunityApiForTesting(null);
  setNowPlayingApiForTesting(null);
  useAuthStore.setState({ status: 'guest', user: null });
  useNavStore.setState({ section: 'home', sub: null });
});

describe('a message that takes a while to send', () => {
  it('keeps what you type to a real person meanwhile', async () => {
    let arrive = () => {};
    const real = server.api(ME);
    server.seedNote(MAYA, 'hello', null, 0, 'everyone');
    setActivityApiForTesting({
      ...real,
      sendReply: async (...a) => {
        await new Promise<void>((r) => {
          arrive = r;
        });
        return real.sendReply(...a);
      },
    });
    const c = await show(createElement(PersonThread, { personId: MAYA }));
    await wait();
    await typeInto(box(c), 'first');
    await press(box(c), 'Enter');
    await typeInto(box(c), 'first and the second');
    await run(() => arrive());
    await wait();
    expect(server.messages.map((m) => m.body)).toEqual(['first']);
    expect(box(c).value).toBe('and the second');
  });

  it('keeps what you type to a friend while a picture is being stored, and lets go of the previews when you leave', async () => {
    const made: string[] = [];
    const gone: string[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      made.push(`blob:${made.length}`);
      return made.at(-1) as string;
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation((u) => void gone.push(u));
    let add: (f: File[]) => void = () => {};
    const c = await show(
      createElement(Composer, {
        conversationId: 'c1',
        registerAddFiles: (fn) => {
          add = fn;
        },
      }),
    );
    await run(() => add([new File(['x'], 'a.mp4', { type: 'video/mp4' })]));
    expect(made).toHaveLength(1);
    await typeInto(box(c), 'look');
    await press(box(c), 'Enter');
    await typeInto(box(c), 'look and another thing');
    await run(() => add([new File(['y'], 'b.mp4', { type: 'video/mp4' })]));
    await run(() => stored());
    await wait();
    expect(useChatStore.getState().messages.map((m) => [m.body, m.attachments?.length])).toEqual([['look', 1]]);
    expect(box(c).value).toBe('and another thing');
    expect(gone).toEqual(['blob:0']); // the second picture is still waiting to be sent
    await unmount?.();
    unmount = null;
    expect(gone).toEqual(made);
    expect(useChatStore.getState().drafts.c1).toBe('and another thing');
  });
});

describe('emoji on their own are drawn big', () => {
  it('but a number is a message', () => {
    for (const t of ['123', '7', '#1', '* *', '2026']) expect(isEmojiOnly(t), t).toBe(false);
    for (const t of ['🔥', '👍🏽 🎉', '❤️', '1️⃣', '🇫🇷', '👩‍💻']) expect(isEmojiOnly(t), t).toBe(true);
  });
});

describe('a friend’s thread', () => {
  it('what came in while the page was hidden is read when you are back', async () => {
    const conversation = dm();
    await show(createElement(Thread, { conversation }));
    setVisible('hidden');
    await run(() => void useChatStore.getState().addMessage({ conversationId: conversation.id, senderId: 'alex', body: 'ping' }));
    await wait();
    const lastRead = () => useChatStore.getState().conversations[0]?.lastReadAt ?? '';
    const at = useChatStore.getState().messages[0]?.createdAt ?? '';
    expect(lastRead() < at).toBe(true);
    setVisible('visible');
    await run(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(lastRead()).toBe(at);
  });

  it('dragging a file out of the window takes the “Drop to attach” sheet away; dragged text still drops into the box', async () => {
    const c = await show(createElement(Thread, { conversation: dm() }));
    const log = c.querySelector('[role="log"]') as HTMLElement;
    const drag = (type: string, types: string[], relatedTarget: Element | null = null) => {
      const e = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(e, { dataTransfer: { types, files: [] }, relatedTarget });
      return e;
    };
    await run(() => void log.dispatchEvent(drag('dragover', ['Files'])));
    expect(c.textContent).toContain('Drop to attach');
    await run(() => void log.dispatchEvent(drag('dragleave', ['Files'], box(c)))); // only onto the message box
    expect(c.textContent).toContain('Drop to attach');
    await run(() => void log.dispatchEvent(drag('dragleave', ['Files'])));
    await wait();
    expect(c.textContent).not.toContain('Drop to attach');
    const text = drag('drop', ['text/plain']);
    await run(() => void box(c).dispatchEvent(text));
    expect(text.defaultPrevented).toBe(false);
  });

  it('yesterday’s messages stop saying “Today” when midnight passes under an open tab', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 20, 23, 50));
    const conversation = dm();
    useChatStore.getState().addMessage({ conversationId: conversation.id, senderId: 'alex', body: 'late', createdAt: new Date().toISOString() });
    const m = await mount(createElement(Thread, { conversation }));
    expect(m.container.textContent).toContain('Today');
    await run(async () => void (await vi.advanceTimersByTimeAsync(20 * 60_000)));
    expect(m.container.textContent).toContain('Yesterday');
    await m.unmount();
  });
});

describe('the two tabs of Chat', () => {
  it('a message in the chat you came from does not pull you back out of Communities; going back finds the same conversation', async () => {
    const conversation = dm();
    useNavStore.setState({ section: 'chat', sub: `a:${MAYA}` });
    const c = await show(createElement(ChatView));
    await wait();
    const selected = () => c.querySelector('[role="tab"][aria-selected="true"]')?.textContent;
    expect(selected()).toContain('Direct messages');
    await click(c.querySelector('#chat-tab-communities') as HTMLElement);
    await run(() => void useChatStore.getState().addMessage({ conversationId: conversation.id, senderId: 'alex', body: 'ping' }));
    await wait();
    expect(selected()).toContain('Communities');
    await click(c.querySelector('#chat-tab-dms') as HTMLElement);
    await wait();
    expect(c.querySelector('section[aria-label="Conversation with Maya Lin"]')).not.toBeNull();
    // …and a link to that same conversation works from the other tab too
    await click(c.querySelector('#chat-tab-communities') as HTMLElement);
    await run(() => useNavStore.getState().go('chat', `a:${MAYA}`));
    expect(selected()).toContain('Direct messages');
  });

  it('…nor does one that comes in a simulated chat you opened', async () => {
    const conversation = dm();
    useNavStore.setState({ section: 'chat', sub: conversation.id });
    const c = await show(createElement(ChatView));
    await wait();
    await click(c.querySelector('#chat-tab-communities') as HTMLElement);
    await run(() => void useChatStore.getState().addMessage({ conversationId: conversation.id, senderId: 'alex', body: 'ping' }));
    await wait();
    expect(c.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toContain('Communities');
  });
});

describe('another browser tab', () => {
  it('opening a chat there does not change which one is open here — unless this one was deleted', async () => {
    const [alex, jordan] = [dm('alex'), dm('jordan')];
    useChatStore.getState().setActive(alex.id);
    const fromOther = (state: Record<string, unknown>) => {
      const stored = JSON.parse(localStorage.getItem('pact-chat') ?? '{}') as { state: Record<string, unknown> };
      localStorage.setItem('pact-chat', JSON.stringify({ ...stored, state: { ...stored.state, ...state } }));
      return useChatStore.persist.rehydrate();
    };
    await fromOther({ activeId: jordan.id, drafts: { [jordan.id]: 'typed there' } });
    expect(useChatStore.getState().activeId).toBe(alex.id);
    expect(useChatStore.getState().drafts[jordan.id]).toBe('typed there');
    await fromOther({ conversations: [jordan], activeId: jordan.id });
    expect(useChatStore.getState().activeId).toBe(jordan.id);
  });
});

describe('a person muted from their own conversation, then unmuted', () => {
  it('is read as it arrives again', async () => {
    server.seedNote(ME, 'mine', null, 0, 'everyone');
    await show(createElement(PersonThread, { personId: MAYA }));
    await wait();
    const stop = useBlocksStore.subscribe((s, p) => s.hidden !== p.hidden && useActivityStore.getState().hiddenChanged());
    // (the app's activity store reads who is hidden from this list)
    await run(() => useBlocksStore.getState().set(MAYA, 'mute', 'Maya'));
    expect(useActivityStore.getState().viewing).toBeNull();
    await run(() => useBlocksStore.getState().clear(MAYA));
    await wait();
    stop();
    expect(useActivityStore.getState().viewing).toBe(MAYA);
    void ME_ID;
  });
});
