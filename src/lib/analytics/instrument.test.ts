import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { useChatStore } from '@/features/chat/store';
import { PRESETS, presetLayout, useHomeLayoutStore } from '@/features/home/layout';
import { useHomeStore } from '@/features/home/store';
import { type Task, useKanbanStore } from '@/features/kanban/store';
import { useNotesStore } from '@/features/notes/store';
import { generateRoomCode } from '@/features/party/roomCode';
import { usePartyStore } from '@/features/party/store';
import { useTimerStore } from '@/features/timer/store';
import { useTourStore } from '@/features/tour/store';
import { useProfileSync } from '@/lib/supabase/profile';
import { useAppearanceStore } from '@/store/useAppearanceStore';
import { useAuthStore } from '@/store/useAuthStore';
import { useNavStore } from '@/store/useNavStore';
import { useThemeStore } from '@/store/useThemeStore';
import { useUiStore } from '@/store/useUiStore';
import { ME_ID, useUserStore } from '@/store/useUserStore';
import { EXT_NOTE_KEY } from './extEvents';
import { startInstrumentation } from './instrument';

type Doc = EventTarget & { visibilityState: 'visible' | 'hidden' };

let emitted: Array<[string, Record<string, string>?]>;
let stop: () => void;
let doc: Doc;
let t: { now: number };

const emit = (name: string, props?: Record<string, string>) => void emitted.push(props ? [name, props] : [name]);
const names = () => emitted.map((e) => e[0]);
const start = (over: Parameters<typeof startInstrumentation>[0] = {}) => {
  stop = startInstrumentation({ emit: emit as never, doc: doc as unknown as Document, page: {}, extensionNote: false, now: () => t.now, ...over });
};
const note = (id: string, ageMs = 0) => ({
  id,
  notebookId: 'nb-personal',
  number: 1,
  title: 't',
  body: 'b',
  pinned: false,
  assigneeId: null,
  createdAt: new Date(t.now - ageMs).toISOString(),
  updatedAt: new Date(t.now).toISOString(),
});
const task = (id: string, over: Record<string, unknown> = {}, ageMs = 0): Task =>
  ({
    id,
    boardId: 'board-personal',
    columnId: 'todo',
    number: 1,
    title: 't',
    description: '',
    assigneeId: null,
    priority: 'none',
    due: null,
    order: 1,
    createdAt: new Date(t.now - ageMs).toISOString(),
    updatedAt: new Date(t.now).toISOString(),
    completedAt: null,
    ...over,
  }) as Task;

beforeEach(() => {
  vi.useFakeTimers();
  t = { now: Date.parse('2026-11-19T12:00:00Z') };
  vi.setSystemTime(t.now);
  emitted = [];
  doc = Object.assign(new EventTarget(), { visibilityState: 'visible' as 'visible' | 'hidden' }) as Doc;
  useNavStore.setState({ section: 'home', sub: null });
  useAuthStore.setState({ status: 'guest', user: null, signingIn: null });
  useUiStore.setState({ signInOpen: false, cameraOpen: false });
  useNotesStore.setState({ notes: [] });
  useKanbanStore.setState({ tasks: [] });
  useHomeStore.setState({ pinned: [] });
  useChatStore.setState({ messages: [] });
  usePartyStore.setState({ recent: [] });
  useTourStore.setState({ active: false, index: 0, kind: 'full' });
  useTimerStore.setState({ status: 'idle', phase: 'focus', sessions: [], lastCompleted: null });
  useUserStore.setState({ onboarded: false });
  useProfileSync.setState({ ready: false });
  useThemeStore.setState({ mode: 'dark' });
});
afterEach(() => {
  stop?.();
  vi.useRealTimers();
});

describe('opening the page', () => {
  it('counts app_open and the first page once the page is visible', () => {
    useNavStore.setState({ section: 'notes', sub: null });
    start();
    expect(emitted).toEqual([['app_open'], ['section_view', { section: 'notes' }]]);
  });

  it('waits for the page to be visible: a tab the browser restored in the background opened nothing', () => {
    doc.visibilityState = 'hidden';
    start();
    expect(emitted).toEqual([]);
    doc.visibilityState = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(emitted).toEqual([['app_open'], ['section_view', { section: 'home' }]]);
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(names()).toEqual(['app_open', 'section_view']);
  });

  it('counts a page load once, however many times instrumentation is started (React StrictMode runs effects twice)', () => {
    const page = {};
    start({ page });
    stop();
    start({ page });
    expect(names().filter((n) => n === 'app_open')).toHaveLength(1);
  });
});

describe('navigating', () => {
  it('counts each page viewed — not a change of sub-route, not the owner’s own dashboard, not a hash change in a hidden tab', () => {
    start();
    emitted.length = 0;
    useNavStore.getState().go('notes');
    useNavStore.getState().go('notes', 'abc');
    useNavStore.getState().go('admin');
    doc.visibilityState = 'hidden';
    useNavStore.getState().go('kanban');
    expect(emitted).toEqual([['section_view', { section: 'notes' }]]);
  });

  it('counts a tool when it is opened — a known tool only (a hand-edited address is nothing)', () => {
    start();
    emitted.length = 0;
    useNavStore.getState().go('tools', 'qr');
    useNavStore.getState().go('tools', 'definitely-not-a-tool');
    useNavStore.getState().go('tools', 'calc');
    expect(emitted).toEqual([
      ['section_view', { section: 'tools' }],
      ['tool_used', { tool: 'qr' }],
      ['tool_used', { tool: 'calc' }],
    ]);
  });

  it('counts Discover opening and an article being opened', () => {
    start();
    emitted.length = 0;
    useNavStore.getState().go('discover');
    useNavStore.getState().go('discover', 'story-1', { replace: true });
    useNavStore.getState().go('discover', null, { replace: true });
    expect(emitted).toEqual([['section_view', { section: 'discover' }], ['discover_opened'], ['article_opened']]);
  });
});

describe('signing in and out', () => {
  it('counts a sign-in this tab started, with the provider; not a stored session coming back, not another tab’s sign-in', () => {
    useAuthStore.setState({ status: 'loading' });
    start();
    emitted.length = 0;
    useAuthStore.setState({ status: 'signedIn', user: { id: 'u', email: null, provider: 'github', name: null } }); // restored from storage
    expect(emitted).toEqual([]);
    useAuthStore.setState({ status: 'guest', user: null });
    emitted.length = 0;
    useAuthStore.setState({ status: 'signedIn', user: { id: 'u', email: null, provider: 'github', name: null } }); // arrived with no sign-in started here
    expect(emitted).toEqual([]);
    useAuthStore.setState({ status: 'guest', user: null });
    emitted.length = 0; // (that was a sign-out, counted)
    useAuthStore.setState({ signingIn: 'google' });
    useAuthStore.setState({ signingIn: null });
    useAuthStore.setState({ status: 'signedIn', user: { id: 'u', email: null, provider: 'google', name: null } });
    expect(emitted).toEqual([['sign_in', { provider: 'google' }]]);
  });

  it('opening the sign-in card counts as starting one (the email-code path has no `signingIn`), and an unknown provider is "other"', () => {
    start();
    emitted.length = 0;
    useUiStore.setState({ signInOpen: true });
    useAuthStore.setState({ status: 'signedIn', user: { id: 'u', email: 'a@b.co', provider: 'saml', name: null } });
    expect(emitted).toEqual([['sign_in', { provider: 'other' }]]);
  });

  it('an intent older than ten minutes is not a sign-in', () => {
    start();
    emitted.length = 0;
    useUiStore.setState({ signInOpen: true });
    t.now += 11 * 60_000;
    useAuthStore.setState({ status: 'signedIn', user: { id: 'u', email: null, provider: 'github', name: null } });
    expect(emitted).toEqual([]);
  });

  it('counts a sign-out in the tab where it happened, not in a hidden one', () => {
    useAuthStore.setState({ status: 'signedIn', user: { id: 'u', email: null, provider: 'github', name: null } });
    start();
    emitted.length = 0;
    useAuthStore.setState({ status: 'guest', user: null });
    expect(emitted).toEqual([['sign_out']]);
    useAuthStore.setState({ status: 'signedIn', user: { id: 'u', email: null, provider: 'github', name: null } });
    doc.visibilityState = 'hidden';
    emitted.length = 0;
    useAuthStore.setState({ status: 'guest', user: null });
    expect(emitted).toEqual([]);
  });
});

describe('first run', () => {
  it('counts the welcome form being finished — not the account’s flag arriving from the server', () => {
    useAuthStore.setState({ status: 'signedIn', user: { id: 'u', email: null, provider: 'github', name: null } });
    start();
    emitted.length = 0;
    useUserStore.setState({ onboarded: true }); // from the server: the profile is not "ready" yet
    expect(emitted).toEqual([]);
    useUserStore.setState({ onboarded: false });
    useProfileSync.setState({ ready: true });
    useUserStore.setState({ onboarded: true }); // the form
    expect(emitted).toEqual([['onboarding_done']]);
  });

  it('counts the tour as finished at its last step and as skipped anywhere before', () => {
    start();
    useTourStore.setState({ active: true, kind: 'full', index: 2 });
    useTourStore.setState({ active: false, index: 0 });
    useTourStore.setState({ active: true, kind: 'guest', index: 3 });
    useTourStore.setState({ active: false, index: 0 });
    useTourStore.setState({ active: true, kind: 'full', index: 99 });
    useTourStore.setState({ active: false, index: 0 });
    expect(emitted.filter((e) => e[0].startsWith('tour'))).toEqual([['tour_skipped'], ['tour_done'], ['tour_done']]);
  });
});

describe('work', () => {
  it('counts a note created now — not one that arrived from a sync, an undo or a backup, and not a bulk load', () => {
    start();
    emitted.length = 0;
    useNotesStore.setState({ notes: [note('a')] });
    useNotesStore.setState({ notes: [note('b', 3_600_000), note('a')] }); // an hour old: synced from another device
    useNotesStore.setState({ notes: [note('c'), note('d'), note('e'), note('f'), note('g'), note('b', 3_600_000), note('a')] }); // five at once: sample / import
    expect(emitted).toEqual([['note_created']]);
  });

  it('counts a task created and a task finished (moved to Done), not an edit', () => {
    start();
    emitted.length = 0;
    useKanbanStore.setState({ tasks: [task('t1')] });
    useKanbanStore.setState({ tasks: [task('t1', { title: 'renamed' })] });
    useKanbanStore.setState({ tasks: [task('t1', { columnId: 'done' })] });
    useKanbanStore.setState({ tasks: [task('t1', { columnId: 'todo' })] });
    expect(emitted).toEqual([['task_created'], ['task_done']]);
  });

  it('counts a focus session started (from idle) and completed with its length bucket — not a break, not a resume', () => {
    start();
    emitted.length = 0;
    useTimerStore.setState({ status: 'running', phase: 'focus' });
    useTimerStore.setState({ status: 'paused' });
    useTimerStore.setState({ status: 'running' }); // a resume
    useTimerStore.setState({ status: 'idle', phase: 'short' });
    useTimerStore.setState({ status: 'running', phase: 'short' }); // a break
    expect(emitted).toEqual([['focus_started']]);
    emitted.length = 0;
    useTimerStore.setState({
      sessions: [{ id: 's1', phase: 'focus', minutes: 50, completedAt: '', intent: null, taskId: null }],
      lastCompleted: { id: 's1', phase: 'focus', at: t.now, intent: null, taskId: null },
    });
    useTimerStore.setState({ lastCompleted: { id: 's2', phase: 'short', at: t.now, intent: null, taskId: null } });
    expect(emitted).toEqual([['focus_completed', { minutes_bucket: '35_59' }]]);
  });

  it('counts a shortcut added — not the starter set, which adds eight at once', () => {
    start();
    emitted.length = 0;
    const sc = (id: string) => ({ id, title: id, url: 'https://x.test' });
    useHomeStore.setState({ pinned: [sc('a')] });
    useHomeStore.setState({ pinned: Array.from({ length: 9 }, (_, i) => sc(`s${i}`)) });
    expect(emitted).toEqual([['shortcut_added']]);
  });

  it('counts a message I sent in Chat, not one a friend sent, not an old one', () => {
    start();
    emitted.length = 0;
    const msg = (id: string, sender: string, ageMs = 0) => ({
      id,
      conversationId: 'c',
      senderId: sender,
      body: 'private text',
      createdAt: new Date(t.now - ageMs).toISOString(),
    });
    useChatStore.setState({ messages: [msg('1', ME_ID)] });
    useChatStore.setState({ messages: [msg('1', ME_ID), msg('2', 'alex')] });
    useChatStore.setState({ messages: [msg('1', ME_ID), msg('2', 'alex'), msg('3', ME_ID, 3_600_000)] });
    expect(emitted).toEqual([['message_sent', { surface: 'chat' }]]);
    expect(JSON.stringify(emitted)).not.toContain('private text');
  });

  it('counts the camera being opened', () => {
    start();
    emitted.length = 0;
    useUiStore.setState({ cameraOpen: true });
    useUiStore.setState({ cameraOpen: false });
    expect(emitted).toEqual([['camera_opened']]);
  });
});

describe('look and feel', () => {
  it('counts a style, an effect, a roundness and light / dark — with the value', () => {
    start();
    emitted.length = 0;
    useAppearanceStore.getState().setStyle('dusk');
    const other = useAppearanceStore.getState().radius === 'none' ? 'lg' : 'none'; // (a style comes with its own roundness)
    useAppearanceStore.getState().setOmniEffect('aurora');
    useAppearanceStore.getState().setRadius(other);
    useThemeStore.setState({ mode: 'light' });
    expect(emitted).toEqual([
      ['style_changed', { style: 'dusk' }],
      ['effect_changed', { effect: 'aurora' }],
      ['roundness_changed', { radius: other }],
      ['theme_changed', { mode: 'light' }],
    ]);
  });

  it('picking a style also sets its roundness: that is the style, not a roundness choice', () => {
    start();
    emitted.length = 0;
    useAppearanceStore.setState({ style: 'default', radius: 'md' });
    emitted.length = 0;
    useAppearanceStore.setState({ style: 'ultramarine', radius: 'none' });
    expect(emitted).toEqual([['style_changed', { style: 'ultramarine' }]]);
  });

  it('counts a wallpaper once, when the colour picker stops, with its final kind', () => {
    start();
    emitted.length = 0;
    for (const c of ['#111111', '#222222', '#333333', '#444444']) useAppearanceStore.getState().setWallpaper({ kind: 'solid', color: c });
    vi.advanceTimersByTime(1000);
    expect(emitted).toEqual([]);
    vi.advanceTimersByTime(600);
    expect(emitted).toEqual([['wallpaper_changed', { kind: 'solid' }]]);
  });

  it('counts a home layout by its preset (or "custom" once tweaked), once it settles', () => {
    start();
    emitted.length = 0;
    useHomeLayoutStore.setState({ layout: presetLayout(PRESETS[1]?.id ?? 'minimal') });
    useHomeLayoutStore.setState({ layout: { ...presetLayout(PRESETS[1]?.id ?? 'minimal'), showSeconds: true } });
    vi.advanceTimersByTime(2000);
    expect(emitted).toEqual([['home_layout_changed', { preset: 'custom' }]]);
  });
});

describe('VibeParty', () => {
  it('counts a room that is new to the recent list: a code made here is a party started, any other is one joined', () => {
    start();
    emitted.length = 0;
    const made = generateRoomCode();
    usePartyStore.setState({ recent: [{ code: made, at: 1 }] });
    usePartyStore.setState({
      recent: [
        { code: 'friends-room-abcdef12', at: 2 },
        { code: made, at: 1 },
      ],
    });
    usePartyStore.setState({
      recent: [
        { code: made, at: 3 },
        { code: 'friends-room-abcdef12', at: 2 },
      ],
    }); // an old room used again
    expect(emitted).toEqual([['vibeparty_created'], ['vibeparty_joined']]);
    expect(JSON.stringify(emitted)).not.toContain(made);
  });
});

describe('what another tab did is not this tab’s doing', () => {
  it('ignores store changes made while a `storage` event is being handled (persisted stores rehydrating), and counts the next real one', () => {
    start();
    emitted.length = 0;
    // what syncAcrossTabs does: a listener on `storage` rehydrates the store, synchronously
    const rehydrate = () => useThemeStore.setState({ mode: 'light' });
    window.addEventListener('storage', rehydrate);
    window.dispatchEvent(new StorageEvent('storage', { key: 'pact-theme' }));
    window.removeEventListener('storage', rehydrate);
    expect(emitted).toEqual([]);
    vi.advanceTimersByTime(1);
    useThemeStore.setState({ mode: 'dark' });
    expect(emitted).toEqual([['theme_changed', { mode: 'dark' }]]);
  });
});

describe('trouble and the extension', () => {
  it('counts an uncaught error as its class and file, and an expected failure not at all', () => {
    start();
    emitted.length = 0;
    window.dispatchEvent(
      Object.assign(new Event('error'), { error: new TypeError('secret text in the message'), filename: 'chrome-extension://id/chunks/NotesView-3f9a2b.js' }),
    );
    window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: new TypeError('Failed to fetch') }));
    expect(emitted).toEqual([['client_error', { kind: 'TypeError', where: 'NotesView-3f9a2b.js' }]]);
    expect(JSON.stringify(emitted)).not.toContain('secret');
  });

  it('counts the install / update the service worker noted — once', async () => {
    vi.useRealTimers();
    fakeBrowser.reset();
    await fakeBrowser.storage.local.set({ [EXT_NOTE_KEY]: 'update' });
    start({ extensionNote: true });
    await vi.waitFor(() => expect(names()).toContain('ext_update'));
    expect(names().filter((n) => n === 'ext_update')).toHaveLength(1);
    expect((await fakeBrowser.storage.local.get(EXT_NOTE_KEY))[EXT_NOTE_KEY]).toBeUndefined();
  });
});

describe('stopping', () => {
  it('detaches every listener and timer: nothing is counted afterwards', () => {
    start();
    stop();
    emitted.length = 0;
    useNavStore.getState().go('notes');
    useThemeStore.setState({ mode: 'light' });
    useNotesStore.setState({ notes: [note('x')] });
    useAppearanceStore.getState().setWallpaper({ kind: 'solid', color: '#000000' });
    vi.advanceTimersByTime(5000);
    window.dispatchEvent(Object.assign(new Event('error'), { error: new Error('x') }));
    expect(emitted).toEqual([]);
  });

  it('a store listener that throws never breaks the store update', () => {
    start({
      emit: (() => {
        throw new Error('queue broke');
      }) as never,
    });
    expect(() => useThemeStore.setState({ mode: 'light' })).not.toThrow();
    expect(useThemeStore.getState().mode).toBe('light');
  });
});
