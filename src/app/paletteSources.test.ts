import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildProviders, type SourceOptions } from '@/app/paletteSources';
import { ENGINE } from '@/components/omnibox/useOmnibox';
import { useKanbanStore } from '@/features/kanban/store';
import { useNotesStore } from '@/features/notes/store';
import { useTimerStore } from '@/features/timer/store';
import { OMNI_EFFECTS } from '@/lib/appearance/omniEffect';
import { THEME_STYLES } from '@/lib/appearance/themeStyle';
import { runOmnibox } from '@/lib/omnibox/engine';
import { emptyUsage } from '@/lib/omnibox/frecency';
import type { OmniCtx, OmniResult } from '@/lib/omnibox/types';
import { useAppearanceStore } from '@/store/useAppearanceStore';
import { useAuthStore } from '@/store/useAuthStore';
import { useNavStore } from '@/store/useNavStore';
import { useThemeStore } from '@/store/useThemeStore';
import { useUiStore } from '@/store/useUiStore';

const toast = vi.hoisted(() => ({ notify: { success: vi.fn(), error: vi.fn(), info: vi.fn(), action: vi.fn(), undo: vi.fn() } }));
vi.mock('@/lib/toast', () => toast);
vi.mock('@/lib/ext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/ext')>()),
  openUrl: vi.fn(),
  webSearch: vi.fn(async () => {}),
  pactUrl: (h = '') => `chrome-extension://x/newtab.html${h}`,
}));
vi.mock('@/lib/clipboard', () => ({ copyText: vi.fn(async () => true) }));

const setUser = (signedIn: boolean) =>
  useAuthStore.setState(signedIn ? { status: 'signedIn', user: { id: 'u1', email: 'a@b.c', provider: 'github', name: 'A' } } : { status: 'guest', user: null });

const opts = (over: Partial<SourceOptions> = {}): SourceOptions => ({
  surface: 'palette',
  signedIn: true,
  links: [],
  recent: [],
  removeRecent: vi.fn(),
  recordSearch: vi.fn(),
  ...over,
});
const ctx = (o: SourceOptions, over: Partial<OmniCtx> = {}) =>
  ({
    surface: o.surface,
    now: new Date(2026, 10, 17, 9, 30),
    locale: 'en-US',
    signedIn: o.signedIn,
    refresh: vi.fn(),
    scope: null,
    pinned: [],
    ...over,
  }) as OmniCtx;
const search = (q: string, o: SourceOptions, c: Partial<OmniCtx> = {}) =>
  runOmnibox(q, ctx(o, c), buildProviders(o), { ...emptyUsage(), pinned: [...(c.pinned ?? [])] }, { recentFromUsage: o.surface === 'palette' });
const find = (results: OmniResult[], id: string) => results.find((r) => r.id === id);

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  setUser(true);
  useNavStore.setState({ section: 'home', sub: null });
  useUiStore.setState({ signInOpen: false, paletteOpen: false, pendingNewTask: false, pendingTaskId: null });
  useNotesStore.setState({ notes: [], selectedId: null });
  useKanbanStore.setState({ tasks: [] });
  useTimerStore.getState().reset();
});

describe('guests', () => {
  const o = opts({ signedIn: false });

  it('see locked rows for account sections that open the sign-in dialog', async () => {
    setUser(false);
    const { results } = search('notes', o);
    const row = find(results, 'lock:notes');
    expect(row).toMatchObject({ group: 'pages', locked: true, subtitle: 'Sign in to unlock' });
    await row?.primary.run();
    expect(useUiStore.getState().signInOpen).toBe(true);
  });

  it('never get notes, tasks or chats', () => {
    useNotesStore.getState().addNote({ title: 'Secret plans' });
    const groups = new Set(search('secret', o).results.map((r) => r.group));
    expect(groups.has('notes')).toBe(false);
    expect(groups.has('tasks')).toBe(false);
    expect(groups.has('chats')).toBe(false);
  });

  it('do get the tools (they run on the device, no account) — found by name, opened, and not behind a lock', async () => {
    // the Tools page itself is a plain page row, not a locked one
    const page = find(search('tools', o).results, 'page:tools');
    expect(page).toBeDefined();
    expect(page?.locked).not.toBe(true);
    expect(find(search('tools', o).results, 'lock:tools')).toBeUndefined();

    const tool = search('calc', o).results.find((r) => r.group === 'tools');
    expect(tool?.title).toBe('Calculator');
    await tool?.primary.run();
    expect(useNavStore.getState()).toMatchObject({ section: 'tools', sub: 'calc' });
    expect(useUiStore.getState().signInOpen).toBe(false);
  });

  it('get a locked note/timer card instead of creating anything', async () => {
    const note = search('note: buy milk', o).results[0];
    expect(note).toMatchObject({ id: 'intent:note', group: 'top', locked: true });
    await note?.primary.run();
    expect(useUiStore.getState().signInOpen).toBe(true);
    expect(useNotesStore.getState().notes).toHaveLength(0);

    const timer = search('timer 25', o).results[0];
    expect(timer).toMatchObject({ id: 'answer', locked: true });
    expect(timer?.answer?.cta).toBe('Sign in to use');
    await timer?.primary.run();
    expect(useTimerStore.getState().status).toBe('idle');
  });

  it('can still use sums, bangs and the Home-only actions', () => {
    expect(search('2+2', opts({ surface: 'home', signedIn: false })).results[0]?.answer?.value).toBe('4');
    expect(search('theme', o).results.some((r) => r.id === 'action:theme')).toBe(true);
    expect(search('new note', o).results.some((r) => r.id === 'action:new-note')).toBe(false);
  });

  it('get a single invitation, not seven locked rows, in an empty palette', () => {
    const ids = search('', o).results.map((r) => r.id);
    expect(ids[0]).toBe('try:sign-in');
    expect(ids.some((id) => id.startsWith('lock:'))).toBe(false);
  });

  it('see examples and a sign-in row on an empty Home box', () => {
    const { results } = search('', opts({ surface: 'home', signedIn: false }));
    expect(results.map((r) => r.id)).toEqual(['try:calc', 'try:unit', 'try:time', 'try:bang', 'try:sign-in']);
    expect(results[0]?.primary).toMatchObject({ fill: '12*(3+4)/2' });
  });
});

describe('signed in', () => {
  const o = opts();

  it('finds pages, but not the one you are on', () => {
    useNavStore.setState({ section: 'notes', sub: null });
    const ids = search('notes', o).results.map((r) => r.id);
    expect(ids).not.toContain('page:notes');
    expect(search('kanban', o).results[0]).toMatchObject({ id: 'page:kanban', kbd: ['G', 'K'] });
  });

  it('finds notes and tasks, highlights the title match, and opens them', async () => {
    const id = useNotesStore.getState().addNote({ title: 'Trip to Tokyo', body: 'ramen' });
    useKanbanStore.getState().addTask(useKanbanStore.getState().activeBoardId, 'todo', 'Book Tokyo flights');
    const { results } = search('tokyo', o);
    const note = find(results, `note:${id}`);
    expect(note).toMatchObject({ group: 'notes', title: 'Trip to Tokyo', matches: [8, 9, 10, 11, 12] });
    expect(results.some((r) => r.group === 'tasks' && r.title === 'Book Tokyo flights')).toBe(true);
    await note?.primary.run();
    expect(useNavStore.getState().section).toBe('notes');
    expect(useNotesStore.getState().selectedId).toBe(id);
  });

  it('can mark a task done from the action panel', () => {
    const board = useKanbanStore.getState().activeBoardId;
    const tid = useKanbanStore.getState().addTask(board, 'todo', 'Ship it');
    const row = find(search('ship', o).results, `task:${tid}`);
    void row?.actions?.find((a) => a.id === 'done')?.run();
    expect(useKanbanStore.getState().tasks.find((t) => t.id === tid)?.columnId).toBe('done');
  });

  it('only searches tools when something is typed', () => {
    expect(search('', o).results.some((r) => r.group === 'tools')).toBe(false);
    expect(search('qr', o).results.find((r) => r.group === 'tools')?.title).toBe('QR code');
  });

  it('empty palette: pages, actions and appearance in browsing order, plus your latest notes', () => {
    useNotesStore.getState().addNote({ title: 'Latest idea' });
    const v = search('', o);
    expect(v.sections.map((s) => s.id)).toEqual(['pages', 'actions', 'appearance', 'notes']);
    expect(v.results.map((r) => r.id)).toContain('action:new-note');
  });

  it('a pinned tool or note shows up in an empty box', () => {
    const v = search('', o, { pinned: ['tool:qr'] });
    expect(v.results.map((r) => r.id)).toContain('pinned:tool:qr');
    const home = search('', opts({ surface: 'home' }), { pinned: ['page:kanban'] });
    expect(home.sections.map((s) => s.id)).toEqual(['pinned', 'suggestions']);
  });

  it('suggestions on an empty Home box are capture shortcuts', () => {
    expect(search('', opts({ surface: 'home' })).results.map((r) => r.primary.fill)).toEqual(['note: ', 'task: ', 'timer 25']);
  });
});

describe('quick capture', () => {
  const o = opts();

  it('"note: …" is the default action; plain "note …" is an Action row below it', () => {
    expect(search('note: buy milk', o).results[0]).toMatchObject({ id: 'intent:note', group: 'top', title: 'Create note “buy milk”' });
    // On Home the literal web search stays the default, so searching "note taking apps" can never create a note by accident…
    const home = search('note buy milk', opts({ surface: 'home' }));
    expect(home.results.find((r) => r.id === 'intent:note')).toMatchObject({ group: 'actions' });
    expect(home.results[0]?.id).toBe('web-search');
    // …while in the command palette the create-note command is the first result.
    expect(search('note buy milk', o).results[0]).toMatchObject({ id: 'intent:note', group: 'actions' });
  });

  it('creates a note (title from the text, long text goes to the body) and offers to open it', async () => {
    await search('note: buy milk', o).results[0]?.primary.run();
    expect(useNotesStore.getState().notes[0]).toMatchObject({ title: 'buy milk', body: '' });
    expect(toast.notify.action).toHaveBeenCalledWith('Note saved', 'Open', expect.any(Function), 'buy milk');
    const long = 'a'.repeat(100);
    await search(`note: ${long}`, o).results[0]?.primary.run();
    expect(useNotesStore.getState().notes[0]?.title).toBe(`${'a'.repeat(60)}…`);
    expect(useNotesStore.getState().notes[0]?.body).toBe(long);
  });

  it('"create and open" also navigates', async () => {
    const row = search('note: buy milk', o).results[0];
    await row?.actions?.find((a) => a.hotkey === 'mod+enter')?.run();
    expect(useNavStore.getState().section).toBe('notes');
    expect(useNotesStore.getState().notes).toHaveLength(1);
  });

  it('adds a task to the active board, in To do', async () => {
    const before = useKanbanStore.getState().tasks.length;
    await search('task: fix the login redirect', o).results[0]?.primary.run();
    const t = useKanbanStore.getState().tasks.at(-1);
    expect(useKanbanStore.getState().tasks).toHaveLength(before + 1);
    expect(t).toMatchObject({ title: 'fix the login redirect', columnId: 'todo', boardId: useKanbanStore.getState().activeBoardId });
  });

  it('starts the focus timer for the typed length', async () => {
    const card = search('timer 45', o).results[0];
    expect(card).toMatchObject({ id: 'answer', group: 'answer', title: '45 min' });
    expect(card?.answer).toMatchObject({ kind: 'intent', cta: 'Start timer' });
    await card?.primary.run();
    const t = useTimerStore.getState();
    expect(t.status).toBe('running');
    expect(t.phase).toBe('focus');
    expect(t.durations.focus).toBe(45);
    expect(Math.round(((t.endsAt ?? 0) - Date.now()) / 60_000)).toBe(45);
    // asking again says it will replace the running one
    expect(search('timer 10', o).results[0]?.answer?.caption).toBe('Replaces the timer that is running now');
    await search('timer 10', o).results[0]?.primary.run();
    expect(useTimerStore.getState().durations.focus).toBe(10);
    expect(Math.round(((useTimerStore.getState().endsAt ?? 0) - Date.now()) / 60_000)).toBe(10);
  });
});

describe('Home shortcuts and history', () => {
  const home = opts({
    surface: 'home',
    links: [
      { id: 'a', title: 'GitHub', url: 'https://github.com/' },
      { id: 'top-github.com', title: 'GitHub Gist', url: 'https://github.com/gist' },
    ],
  });

  it('lists matching shortcuts once per site, with the title highlighted and a completion', () => {
    const rows = search('gith', home).results.filter((r) => r.group === 'shortcuts');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: 'site:github.com', title: 'GitHub', matches: [0, 1, 2, 3], completion: { text: 'GitHub' } });
  });

  it('finds every shortcut the person made, also two on one site', () => {
    const docs = opts({
      surface: 'home',
      links: [
        { id: 'sc_1', title: 'Budget', url: 'https://docs.google.com/document/d/1' },
        { id: 'sc_2', title: 'Holiday plan', url: 'https://docs.google.com/document/d/2' },
      ],
    });
    const hit = search('holiday', docs).results.find((r) => r.group === 'shortcuts');
    expect(hit).toMatchObject({ id: 'site:https://docs.google.com/document/d/2', title: 'Holiday plan' });
    expect(find(search('budget', docs).results, 'site:docs.google.com')?.title).toBe('Budget');
  });

  it('a long note title is never cut through the middle of an emoji (the server refuses half of one)', () => {
    const r = search(`note: ${'a'.repeat(59)}😀 ${'b'.repeat(40)}`, opts()).results.find((x) => x.id === 'intent:note');
    r?.primary.run();
    expect(useNotesStore.getState().notes[0]?.title).toBe(`${'a'.repeat(59)}…`);
  });

  it('recent searches: shown when empty, prefix-matched when typing, removable', () => {
    const removeRecent = vi.fn();
    const o = opts({ surface: 'home', recent: ['how to sourdough', 'react 19'], removeRecent });
    expect(search('', o).results.map((r) => r.title)).toEqual(['how to sourdough', 'react 19', 'Capture a note', 'Add a task', 'Start a timer']);
    const typed = search('how', o).results.find((r) => r.group === 'recent');
    expect(typed?.title).toBe('how to sourdough');
    typed?.removable?.();
    expect(removeRecent).toHaveBeenCalledWith('how to sourdough');
    expect(search('how', o).ghost?.text).toBe('how to sourdough');
  });

  it('the Home box shows a section action to clear history only through engine options', () => {
    const o = opts({ surface: 'home', recent: ['x'] });
    const clear = { label: 'Clear', run: vi.fn() };
    const v = runOmnibox('', ctx(o), buildProviders(o), emptyUsage(), { sectionActions: { recent: clear } });
    expect(v.sections[0]?.headerAction).toBe(clear);
  });
});

describe('Appearance: theme, style and search bar effect', () => {
  const o = opts();
  // with the limits the real box uses (the Appearance group shows more rows than the default six, so "effect" can list all ten)
  const view = (q: string, over: SourceOptions = o, c: Partial<OmniCtx> = {}) =>
    runOmnibox(q, ctx(over, c), buildProviders(over), { ...emptyUsage(), pinned: [...(c.pinned ?? [])] }, ENGINE[over.surface]);
  const appearance = (q: string, over: SourceOptions = o, c: Partial<OmniCtx> = {}) => view(q, over, c).results.filter((r) => r.group === 'appearance');
  const reset = () => {
    document.documentElement.className = 'dark';
    useThemeStore.setState({ mode: 'dark', resolved: 'dark' });
    useAppearanceStore.getState().resetAppearance();
  };

  beforeEach(reset);
  afterEach(() => {
    delete (document as { startViewTransition?: unknown }).startViewTransition;
    reset();
  });

  describe('finding them', () => {
    it('"dark" and "light" find the theme, with an icon, and mark the one that is on', () => {
      const dark = view('dark', o).results[0];
      expect(dark).toMatchObject({ id: 'theme:dark', group: 'appearance', title: 'Use dark theme', current: true });
      expect(typeof dark?.icon).toMatch(/function|object/);
      const light = view('light', o).results[0];
      expect(light).toMatchObject({ id: 'theme:light', title: 'Use light theme' });
      expect(light?.current).toBeUndefined();
    });

    it('"theme" lists light, dark, system and the toggle — the theme in use first', () => {
      expect(appearance('theme').map((r) => r.id)).toEqual(['theme:dark', 'action:theme', 'theme:light', 'action:system-theme']);
      expect(
        appearance('theme')
          .filter((r) => r.current)
          .map((r) => r.id),
      ).toEqual(['theme:dark']);
      useThemeStore.setState({ mode: 'system', resolved: 'dark' });
      expect(appearance('theme')[0]).toMatchObject({ id: 'action:system-theme', current: true });
    });

    it('"style" lists every style in the registry — Grind and any later one included — with the one in use first and marked', () => {
      const rows = appearance('style');
      expect(rows.map((r) => r.id)).toEqual(['style:default', ...THEME_STYLES.filter((s) => s.id !== 'default').map((s) => `style:${s.id}`)]);
      expect(rows.filter((r) => r.current).map((r) => r.id)).toEqual(['style:default']);
      useAppearanceStore.getState().setStyle('dusk');
      const after = appearance('style');
      expect(after[0]).toMatchObject({ id: 'style:dusk', current: true });
      expect(after.map((r) => r.id).sort()).toEqual(THEME_STYLES.map((s) => `style:${s.id}`).sort());
    });

    it('"effect" lists every search bar effect, None included, with the one in use first', () => {
      const rows = appearance('effect');
      expect(rows).toHaveLength(OMNI_EFFECTS.length);
      expect(rows.map((r) => r.id).sort()).toEqual(OMNI_EFFECTS.map((e) => `effect:${e.id}`).sort());
      expect(rows[0]).toMatchObject({ id: 'effect:none', current: true });
      expect(rows.filter((r) => r.current)).toHaveLength(1);
      expect(rows.find((r) => r.id === 'effect:none')?.title).toBe('Turn off the effect');
    });

    it('"appearance" lists all three kinds, the one in use first within each', () => {
      const ids = appearance('appearance').map((r) => r.id);
      expect(ids).toHaveLength(4 + THEME_STYLES.length + OMNI_EFFECTS.length);
      expect(ids.slice(0, 3)).toEqual(['theme:dark', 'style:default', 'effect:none']);
    });

    it('finds each style and effect by its own name, highlighting it in the title', () => {
      for (const s of THEME_STYLES) {
        const top = appearance(s.label).find((r) => r.id === `style:${s.id}`);
        expect(top, s.label).toBeDefined();
        expect(view(s.label, o).results[0], s.label).toMatchObject({ id: `style:${s.id}`, title: `Use ${s.label} style` });
      }
      for (const e of OMNI_EFFECTS) {
        const found = appearance(e.label).find((r) => r.id === `effect:${e.id}`);
        expect(found, e.label).toBeDefined();
      }
      // the highlight lands on the name, not on "Use "
      expect(view('dusk', o).results[0]?.matches).toEqual([4, 5, 6, 7]);
      expect(view('fire', o).results[0]).toMatchObject({ id: 'effect:fire', title: 'Use Fire effect', matches: [4, 5, 6, 7] });
    });

    it('"light" is the light theme and nothing else (not the Electric effect through "lightning")', () => {
      expect(appearance('light').map((r) => r.id)).toEqual(['theme:light', 'action:theme']);
    });

    it('finds them by the words people use: "dark mode", "style dusk", "fire effect", "night", "flames"', () => {
      expect(view('dark mode', o).results.some((r) => r.id === 'theme:dark')).toBe(true);
      expect(view('style dusk', o).results[0]?.id).toBe('style:dusk');
      expect(view('fire effect', o).results[0]?.id).toBe('effect:fire');
      expect(view('night', o).results[0]?.id).toBe('theme:dark');
      expect(view('flames', o).results[0]?.id).toBe('effect:fire');
    });

    it('stays out of the way of ordinary searches: nothing for one or two letters, nothing for "search", "use" or "app"', () => {
      for (const q of ['d', 'da', 'fi', 'search', 'use', 'app', 'search recipes', 'the weather']) expect(appearance(q), q).toEqual([]);
      // the start of an ordinary word is not a request: only an option's own name is found from three letters, the rest from four
      for (const q of ['the', 'sty', 'eff', 'com', 'dis', 'off', 'fog', 'moo', 'nor']) expect(appearance(q), q).toEqual([]);
      // ordinary words that an effect or a theme could have claimed as a synonym: they are web searches, not commands
      for (const q of ['code', 'space', 'sign', 'animation', 'rain', 'border', 'green', 'tube', 'auto', 'follow', 'flip', 'bright', 'glow', 'spark']) {
        expect(appearance(q), q).toEqual([]);
      }
      expect(appearance('dar').map((r) => r.id)).toContain('theme:dark');
    });

    it('works on the Home box too', () => {
      const home = opts({ surface: 'home' });
      expect(view('dark', home).results.map((r) => r.id)).toContain('theme:dark');
      // every style is listed, up to the Home box's own cap for the appearance group (ENGINE.home.caps.appearance)
      expect(appearance('style', home).length).toBeGreaterThanOrEqual(Math.min(THEME_STYLES.length, ENGINE.home.caps?.appearance ?? THEME_STYLES.length));
      expect(view('dark', home).results[0]?.id).toBe('web-search'); // ↵ on Home still searches the web unless you arrow down
    });

    it('guests can change the theme (the header sun toggle does too) but find styles and effects locked — Settings stays behind a sign-in', async () => {
      setUser(false);
      const guest = opts({ signedIn: false });
      const dark = view('dark', guest).results.find((r) => r.id === 'theme:dark');
      expect(dark).toBeDefined();
      expect(dark?.locked).toBeUndefined();
      void dark?.primary.run();
      expect(useThemeStore.getState().mode).toBe('dark');
      for (const q of ['style', 'effect', 'dusk', 'fire']) {
        const rows = appearance(q, guest);
        expect(rows.length, q).toBeGreaterThan(0);
        for (const r of rows) {
          expect(r, `${q} ${r.id}`).toMatchObject({ locked: true, subtitle: 'Sign in to unlock', frecencyKey: null });
          expect(r.id.startsWith('lock:'), r.id).toBe(true);
        }
      }
      const locked = appearance('dusk', guest)[0];
      expect(locked).toMatchObject({ id: 'lock:style:dusk', title: 'Use Dusk style' });
      await locked?.primary.run();
      expect(useUiStore.getState().signInOpen).toBe(true);
      expect(useAppearanceStore.getState().style).toBe('default'); // nothing changed
      const effect = appearance('fire', guest)[0];
      expect(effect?.primary.label).toBe('Sign in to change the search bar effect');
    });

    it('the user’s own alias still reaches the two theme commands that predate the group', () => {
      const withAlias = (alias: string, ...ids: string[]) =>
        runOmnibox(alias, ctx(o), buildProviders(o), emptyUsage(), { ...ENGINE.palette, aliases: { [alias]: ids } });
      expect(withAlias('zz', 'action:system-theme').results[0]).toMatchObject({
        id: 'action:system-theme',
        group: 'top',
        hint: 'zz',
        title: 'Use system theme',
      });
      expect(withAlias('tt', 'action:theme').results[0]).toMatchObject({ id: 'action:theme', group: 'top', hint: 'tt', title: 'Toggle light / dark theme' });
    });
  });

  describe('the empty box', () => {
    it('palette: the two theme commands it always had and a row each to browse styles and effects, under "Appearance" after Actions', () => {
      const v = view('', o);
      const ids = v.sections.map((s) => s.id);
      expect(ids.indexOf('appearance')).toBe(ids.indexOf('actions') + 1);
      const rows = v.sections.find((s) => s.id === 'appearance')?.results ?? [];
      expect(rows.map((r) => r.id)).toEqual(['action:theme', 'action:system-theme', 'appearance:styles', 'appearance:effects']);
      expect(v.sections.find((s) => s.id === 'appearance')?.title).toBe('Appearance');
      expect(v.sections.find((s) => s.id === 'actions')?.results.map((r) => r.id)).not.toContain('action:theme');
    });

    it('the browse rows put the kind in the box (↵), say what is on now, and cannot be recorded or pinned', () => {
      const rows = appearance('');
      const styles = rows.find((r) => r.id === 'appearance:styles');
      const effects = rows.find((r) => r.id === 'appearance:effects');
      expect(styles).toMatchObject({ title: 'Change style…', subtitle: `Now Default · ${THEME_STYLES.length} styles`, frecencyKey: null });
      expect(styles?.primary).toMatchObject({ label: 'Browse styles', fill: 'style' });
      expect(effects).toMatchObject({ title: 'Change search bar effect…', subtitle: `Now None · ${OMNI_EFFECTS.length} effects`, frecencyKey: null });
      expect(effects?.primary).toMatchObject({ label: 'Browse effects', fill: 'effect' });
      // and the word they type lists the options
      expect(appearance(styles?.primary.fill ?? '')[0]?.id).toBe('style:default');
      expect(appearance(effects?.primary.fill ?? '')[0]?.id).toBe('effect:none');
    });

    it('the subtitle follows the current style and effect', () => {
      useAppearanceStore.getState().setStyle('dusk');
      useAppearanceStore.getState().setOmniEffect('fire');
      const rows = appearance('');
      expect(rows.find((r) => r.id === 'appearance:styles')?.subtitle).toContain('Now Dusk');
      expect(rows.find((r) => r.id === 'appearance:effects')?.subtitle).toContain('Now Fire');
    });

    it('the Home box shows none of it until something is pinned', () => {
      const home = opts({ surface: 'home' });
      expect(appearance('', home)).toEqual([]);
      const v = view('', home, { pinned: ['style:dusk', 'action:theme'] });
      expect(v.sections.map((s) => s.id)).toEqual(['pinned', 'suggestions']);
      expect(v.results.filter((r) => r.group === 'pinned').map((r) => r.id)).toEqual(['pinned:style:dusk', 'pinned:action:theme']);
    });

    it('a pinned style or effect comes to the top of the empty palette', () => {
      const v = view('', o, { pinned: ['effect:fire'] });
      expect(v.results[0]).toMatchObject({ id: 'pinned:effect:fire', group: 'pinned', title: 'Use Fire effect' });
    });

    it('a guest’s empty palette has the two theme commands, and no way into the locked styles and effects', () => {
      setUser(false);
      const ids = appearance('', opts({ signedIn: false })).map((r) => r.id);
      expect(ids).toEqual(['action:theme', 'action:system-theme']);
    });
  });

  describe('choosing one', () => {
    const run = (q: string, id: string) => {
      const row = view(q, o).results.find((r) => r.id === id);
      expect(row, id).toBeDefined();
      void row?.primary.run();
    };

    it('a style is applied with its bundle, exactly like the Settings picker, and the toast can undo it', () => {
      useAppearanceStore.getState().setAccent({ kind: 'custom', hex: '#00aa55' });
      useAppearanceStore.getState().setFont('inter');
      useAppearanceStore.getState().setRadius('lg');
      const before = useAppearanceStore.getState();
      const prior = { style: before.style, accent: before.accent, font: before.font, monoFont: before.monoFont, radius: before.radius, plate: before.plate };
      run('dusk', 'style:dusk');
      const s = useAppearanceStore.getState();
      const dusk = THEME_STYLES.find((x) => x.id === 'dusk');
      expect(s).toMatchObject({
        style: 'dusk',
        accent: dusk?.bundle.accent,
        font: dusk?.bundle.font,
        monoFont: dusk?.bundle.monoFont,
        radius: dusk?.bundle.radius,
        styleWallpaper: true,
      });
      expect(toast.notify.undo).toHaveBeenCalledWith('Dusk style on', expect.any(Function), expect.stringContaining('accent, fonts and roundness'));
      // Undo puts every setting the style replaced back
      const undo = toast.notify.undo.mock.calls[0]?.[1] as (() => void) | undefined;
      expect(undo).toBeTypeOf('function');
      undo?.();
      expect(useAppearanceStore.getState()).toMatchObject(prior);
    });

    it('every style in the registry can be chosen from the box', () => {
      for (const def of THEME_STYLES) {
        run(def.label, `style:${def.id}`);
        expect(useAppearanceStore.getState().style, def.id).toBe(def.id);
        expect(useAppearanceStore.getState().accent, def.id).toEqual(def.bundle.accent);
      }
    });

    it('choosing the style that is already on changes nothing (it says so)', () => {
      useAppearanceStore.getState().setStyle('dusk');
      useAppearanceStore.getState().setAccent({ kind: 'custom', hex: '#00aa55' });
      run('dusk', 'style:dusk');
      expect(useAppearanceStore.getState().accent).toEqual({ kind: 'custom', hex: '#00aa55' });
      expect(toast.notify.info).toHaveBeenCalledWith('Dusk is already your style');
      expect(toast.notify.undo).not.toHaveBeenCalled();
    });

    it('an effect is set through the same store action, with a toast; "None" turns it off', () => {
      run('fire', 'effect:fire');
      expect(useAppearanceStore.getState().omniEffect).toBe('fire');
      expect(toast.notify.success).toHaveBeenCalledWith('Fire effect on', 'Shown around the Home search box.');
      run('effect', 'effect:none');
      expect(useAppearanceStore.getState().omniEffect).toBe('none');
      expect(toast.notify.success).toHaveBeenLastCalledWith('Search bar effect off');
      run('effect', 'effect:none');
      expect(toast.notify.info).toHaveBeenCalledWith('The search bar effect is already off');
    });

    it('light, dark and system go through the theme store (the palette and Home box both), and toggle flips it', () => {
      run('light', 'theme:light');
      expect(useThemeStore.getState()).toMatchObject({ mode: 'light', resolved: 'light' });
      expect(document.documentElement.classList.contains('dark')).toBe(false);
      expect(toast.notify.success).toHaveBeenLastCalledWith('Light theme on');
      run('dark', 'theme:dark');
      expect(useThemeStore.getState()).toMatchObject({ mode: 'dark', resolved: 'dark' });
      expect(toast.notify.success).toHaveBeenLastCalledWith('Dark theme on');
      run('theme', 'action:theme');
      expect(useThemeStore.getState()).toMatchObject({ mode: 'light', resolved: 'light' });
      expect(toast.notify.success).toHaveBeenLastCalledWith('Light theme on');
      run('system', 'action:system-theme');
      expect(useThemeStore.getState().mode).toBe('system');
      expect(toast.notify.success).toHaveBeenLastCalledWith('Following your system theme');
      run('system', 'action:system-theme');
      expect(toast.notify.info).toHaveBeenCalledWith('Already following your system theme');
    });

    it('choosing the theme that is already on says so and does not repaint', () => {
      run('dark', 'theme:dark');
      expect(toast.notify.info).toHaveBeenCalledWith('Dark theme is already on');
      expect(toast.notify.success).not.toHaveBeenCalled();
    });

    it('the theme change reveals as a circle growing from the middle of the screen', async () => {
      const animate = vi.fn();
      document.documentElement.animate = animate as never;
      (document as { startViewTransition?: unknown }).startViewTransition = (update: () => void) => {
        update();
        return { ready: Promise.resolve() };
      };
      run('light', 'theme:light');
      await Promise.resolve();
      await Promise.resolve();
      expect(animate).toHaveBeenCalledTimes(1);
      const keyframes = animate.mock.calls[0]?.[0] as { clipPath: string[] };
      const at = `at ${window.innerWidth / 2}px ${window.innerHeight / 2}px`;
      expect(keyframes.clipPath[0]).toBe(`circle(0px ${at})`);
      expect(keyframes.clipPath[1]).toContain(at);
    });

    it('counts towards ranking like any action (Recent), apart from the browse rows', () => {
      const dusk = view('dusk', o).results[0];
      expect(dusk?.id).toBe('style:dusk');
      expect(dusk?.frecencyKey).toBeUndefined(); // so the engine keys it by its id
      expect(appearance('').find((r) => r.id === 'appearance:styles')?.frecencyKey).toBeNull();
    });
  });

  it('keeps the old action ids: aliases, pins and history that refer to the toggle and the system theme still work', () => {
    const ids = appearance('theme').map((r) => r.id);
    expect(ids).toContain('action:theme');
    expect(ids).toContain('action:system-theme');
    expect(view('', o, { pinned: ['action:theme'] }).results[0]).toMatchObject({ id: 'pinned:action:theme', group: 'pinned' });
  });
});
