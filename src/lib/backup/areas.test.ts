import { describe, expect, it } from 'vitest';
import { useCaptureStore } from '@/features/capture/store';
import { useChatStore } from '@/features/chat/store';
import { useCommandsStore } from '@/features/commands/store';
import { useDiscoverStore } from '@/features/discover/store';
import { useWidgetDataStore } from '@/features/home/canvas/data';
import { useHomeCanvasStore } from '@/features/home/canvas/store';
import { useHomeLayoutStore } from '@/features/home/layout';
import { useHomeStore } from '@/features/home/store';
import { useMainFocusStore } from '@/features/home/widgets/mainFocusStore';
import { DEFAULT_BOARD_ID, useKanbanStore } from '@/features/kanban/store';
import { DEFAULT_NOTEBOOK_ID, useNotesStore } from '@/features/notes/store';
import { usePartyStore } from '@/features/party/store';
import { useTimerStore } from '@/features/timer/store';
import { useTourStore } from '@/features/tour/store';
import { useOmniStore } from '@/lib/omnibox/store';
import { STORAGE_KEYS } from '@/store/demoServer';
import { useAppearanceStore } from '@/store/useAppearanceStore';
import { useNotificationStore } from '@/store/useNotificationStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useThemeStore } from '@/store/useThemeStore';
import { ME_ID, useUserStore } from '@/store/useUserStore';
import { AREA_BY_KEY, AREA_KEYS, AREAS, areaFields, DEFAULT_BOARD, DEFAULT_NOTEBOOK, ME, NOT_BACKED_UP, scrubForBackup } from './areas';
import { type PreparedBundle, parseEnvelope, prepareBundle } from './prepare';
import type { Bundle } from './types';

const NOW = '2026-11-17T12:00:00.000Z';
const env = (state: unknown, version: number) => JSON.stringify({ state, version });
const bundle = (data: Record<string, string>): Bundle => ({ exportedAt: NOW, appVersion: 't', account: null, data, wallpaper: null });
const st = (p: PreparedBundle) => (p.areas[0] as PreparedBundle['areas'][number]).state;
const only = (key: string, state: unknown, version: number) => prepareBundle(bundle({ [key]: env(state, version) }), NOW);
const N = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  notebookId: DEFAULT_NOTEBOOK,
  number: 1,
  title: id,
  body: '',
  pinned: false,
  assigneeId: null,
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
});

describe('the area list stays in step with the app', () => {
  it('constants mirror the real ones', () => {
    expect(ME).toBe(ME_ID);
    expect(DEFAULT_NOTEBOOK).toBe(DEFAULT_NOTEBOOK_ID);
    expect(DEFAULT_BOARD).toBe(DEFAULT_BOARD_ID);
  });

  it('every area’s version is the store’s current persist version (otherwise current data would be treated as "older")', () => {
    const versions: Record<string, number> = {
      'pact-notes': useNotesStore.persist.getOptions().version as number,
      'pact-kanban': useKanbanStore.persist.getOptions().version as number,
      'pact-timer': useTimerStore.persist.getOptions().version as number,
      'pact-chat': useChatStore.persist.getOptions().version as number,
      'pact-user': useUserStore.persist.getOptions().version as number,
      'pact-home': useHomeStore.persist.getOptions().version as number,
      'pact-home-layout': useHomeLayoutStore.persist.getOptions().version as number,
      'pact-home-canvas': useHomeCanvasStore.persist.getOptions().version as number,
      'pact-widget-data': useWidgetDataStore.persist.getOptions().version as number,
      'pact-main-focus': useMainFocusStore.persist.getOptions().version as number,
      'pact-capture': useCaptureStore.persist.getOptions().version as number,
      'pact-omnibox': useOmniStore.persist.getOptions().version as number,
      'pact-commands': useCommandsStore.persist.getOptions().version as number,
      'pact-tour': useTourStore.persist.getOptions().version as number,
      'pact-settings': useSettingsStore.persist.getOptions().version as number,
      'pact-appearance': useAppearanceStore.persist.getOptions().version as number,
      'pact-theme': useThemeStore.persist.getOptions().version as number,
      'pact-notifications': useNotificationStore.persist.getOptions().version as number,
      'pact-party': usePartyStore.persist.getOptions().version as number,
      'pact-discover': useDiscoverStore.persist.getOptions().version as number,
    };
    for (const a of AREAS) expect(a.version, a.key).toBe(versions[a.key]);
    expect(Object.keys(versions).sort()).toEqual([...AREA_KEYS].sort());
  });

  it('knows every top-level field each store persists — a new persisted field must be added to its area, or backups would silently drop it', () => {
    const stores: Record<string, { getState: () => unknown; persist: { getOptions: () => { partialize?: (s: never) => unknown } } }> = {
      'pact-notes': useNotesStore,
      'pact-kanban': useKanbanStore,
      'pact-timer': useTimerStore,
      'pact-chat': useChatStore,
      'pact-user': useUserStore,
      'pact-home': useHomeStore,
      'pact-home-layout': useHomeLayoutStore,
      'pact-home-canvas': useHomeCanvasStore,
      'pact-widget-data': useWidgetDataStore,
      'pact-main-focus': useMainFocusStore,
      'pact-capture': useCaptureStore,
      'pact-omnibox': useOmniStore,
      'pact-commands': useCommandsStore,
      'pact-tour': useTourStore,
      'pact-settings': useSettingsStore,
      'pact-appearance': useAppearanceStore,
      'pact-theme': useThemeStore,
      'pact-notifications': useNotificationStore,
      'pact-party': usePartyStore,
      'pact-discover': useDiscoverStore,
    } as never;
    // persisted on purpose but not backed up: a static directory the store rebuilds, what still has to be sent to the account, and secrets
    const LEFT_OUT: Record<string, string[]> = { 'pact-user': ['teammates', 'unsent'], 'pact-party': ['recent'] };
    for (const a of AREAS) {
      const store = stores[a.key];
      const state = store?.getState() as Record<string, unknown>;
      const persisted = store?.persist.getOptions().partialize?.(state as never) ?? state;
      const keys = Object.keys(persisted as Record<string, unknown>).filter((k) => typeof (persisted as Record<string, unknown>)[k] !== 'function');
      const missing = keys.filter((k) => !areaFields(a).includes(k) && !(LEFT_OUT[a.key] ?? []).includes(k));
      expect(missing, a.key).toEqual([]);
    }
  });

  it('covers every key the old backup covered (STORAGE_KEYS)', () => {
    for (const k of STORAGE_KEYS) expect(AREA_KEYS, k).toContain(k);
  });

  it('every persisted key declared anywhere in the source is either backed up or deliberately left out', () => {
    // A new store added by any feature must make a decision here — silently missing from backups is data loss.
    const files = import.meta.glob('/src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    const found = new Set<string>();
    for (const [path, text] of Object.entries(files)) {
      if (/\.test\.|\/src\/dev\/|\/src\/lib\/backup\//.test(path)) continue;
      for (const m of text.matchAll(/(?:name:\s*|_KEY\s*=\s*)'(pact-[a-z0-9-]+)'/g)) found.add(m[1] as string);
    }
    const missing = [...found].filter((k) => !AREA_KEYS.includes(k) && !(k in NOT_BACKED_UP));
    expect(missing).toEqual([]);
  });
});

describe('what a backup must never carry', () => {
  it('the auth session, owner marker and sync bookkeeping are not areas', () => {
    for (const k of ['pact-auth', 'pact-local-owner', 'pact-sync-notes', 'pact-appearance-boot']) expect(AREA_BY_KEY[k]).toBeUndefined();
  });

  it('VibeParty room codes are passwords — nothing of VibeParty is kept (who you are in a party is your account)', () => {
    const raw = env({ recent: [{ code: 'amber-lofi-k7q2x9dm', at: 1 }] }, 2);
    const scrubbed = JSON.parse(scrubForBackup('pact-party', raw));
    expect(scrubbed.state).toEqual({ recent: [] });
    expect(scrubForBackup('pact-notes', 'x')).toBe('x');
    // a backup made by the previous version (a typed name, and rooms) restores as nothing at all
    const p = only('pact-party', { name: 'Ada'.repeat(20), recent: [{ code: 'secret' }] }, 1);
    expect(st(p)).toEqual({});
  });
});

describe('prepareBundle: never trust what is in a file', () => {
  it('reads valid notes and keeps their text', () => {
    const p = only(
      'pact-notes',
      {
        notebooks: [{ id: DEFAULT_NOTEBOOK, name: 'Personal', memberIds: [ME], nextNumber: 3, createdAt: NOW }],
        notes: [N('a', { title: 'Hello', body: 'World' })],
      },
      3,
    );
    expect(p.areas).toHaveLength(1);
    expect(p.areas[0]?.strict).toBe(true);
    expect((st(p).notes as Array<{ title: string }>)[0]?.title).toBe('Hello');
    expect(p.warnings).toEqual([]);
  });

  it('drops unreadable entries, keeps the rest, and says how many', () => {
    const p = only(
      'pact-notes',
      { notebooks: [{ id: 'nb', name: 'x' }], notes: [N('ok', { notebookId: 'nb' }), { id: 5 }, 'text', null, { title: 'no id' }, N('x'.repeat(100))] },
      3,
    );
    expect((st(p).notes as unknown[]).length).toBe(1);
    expect(p.warnings.join(' ')).toMatch(/5 unreadable entries in Notes were skipped/);
  });

  it('coerces wrong field types to safe defaults instead of letting them reach the stores', () => {
    const p = only(
      'pact-notes',
      {
        notebooks: [{ id: 'nb', name: 5, nextNumber: 'x' }],
        notes: [{ id: 'a', notebookId: 'nb', title: { x: 1 }, body: 7, pinned: 'yes', updatedAt: 'garbage', number: -3 }],
      },
      3,
    );
    const note = (st(p).notes as Array<Record<string, unknown>>)[0] as Record<string, unknown>;
    expect(note.title).toBe('');
    expect(note.body).toBe('');
    expect(note.pinned).toBe(false);
    expect(typeof note.updatedAt).toBe('string');
    expect(Number.isNaN(Date.parse(note.updatedAt as string))).toBe(false);
    expect(note.number).toBeGreaterThanOrEqual(0);
    const nb = (st(p).notebooks as Array<Record<string, unknown>>)[0] as Record<string, unknown>;
    expect(nb.name).toBe('Notebook');
    expect(nb.nextNumber).toBeGreaterThanOrEqual(1);
  });

  it('repairs structure: a notebook always exists, orphan notes are re-homed, duplicate numbers are renumbered, the counter stays ahead', () => {
    const p = only(
      'pact-notes',
      {
        notebooks: [],
        notes: [N('a', { notebookId: 'gone', number: 4 }), N('b', { notebookId: 'gone', number: 4 }), N('c', { number: 2 })],
        activeNotebookId: 'nope',
        selectedId: 'nope',
      },
      3,
    );
    const s = st(p) as {
      notebooks: Array<Record<string, unknown>>;
      notes: Array<Record<string, unknown>>;
      activeNotebookId: string;
      selectedId: unknown;
    };
    expect(s.notebooks.map((b) => b.id)).toEqual([DEFAULT_NOTEBOOK]);
    expect(s.notes.every((n) => n.notebookId === DEFAULT_NOTEBOOK)).toBe(true);
    const numbers = s.notes.map((n) => n.number);
    expect(new Set(numbers).size).toBe(3);
    expect(s.notebooks[0]?.nextNumber).toBeGreaterThan(Math.max(...(numbers as number[])));
    expect(s.activeNotebookId).toBe(DEFAULT_NOTEBOOK);
    expect(s.selectedId).toBeNull();
  });

  it('skips an area that is not an object, or not valid JSON, without touching the others', () => {
    const p = prepareBundle(bundle({ 'pact-notes': '[1,2,3]', 'pact-kanban': 'not json', 'pact-theme': env({ mode: 'light' }, 2) }), NOW);
    expect(p.areas.map((a) => a.spec.key)).toEqual(['pact-theme']);
    expect(p.rejected.map((r) => r.spec.key).sort()).toEqual(['pact-kanban', 'pact-notes']);
  });

  it('a store saved by a NEWER version of the app is skipped with a clear warning (never half-read)', () => {
    const p = only('pact-notes', { notes: [] }, 99);
    expect(p.areas).toHaveLength(0);
    expect(p.rejected[0]?.reason).toBe('newer');
    expect(p.warnings.join(' ')).toMatch(/newer version of pact/);
  });

  it('an OLDER version is accepted leniently (the store upgrades it on load): ids optional, types still checked', () => {
    const p = only('pact-notes', { notes: [{ title: 'v1 note', body: 'x', pinned: 3 }, { id: 'keep' }, 'junk'] }, 1);
    expect(p.areas[0]?.strict).toBe(false);
    expect(p.areas[0]?.version).toBe(1);
    const notes = st(p).notes as Array<Record<string, unknown>>;
    expect(notes).toEqual([{ title: 'v1 note', body: 'x' }, { id: 'keep' }]);
    expect(st(p).notebooks).toBeUndefined(); // the store's migrate supplies it
  });

  describe('Home shortcuts', () => {
    it('only web links are accepted — a shortcut is rendered as a link', () => {
      const p = only(
        'pact-home',
        {
          pinned: [
            { id: 'a', title: 'ok', url: 'https://example.com/x' },
            { id: 'b', title: 'js', url: 'javascript:alert(1)' },
            { id: 'c', title: 'data', url: 'data:text/html,<script>1</script>' },
            { id: 'd', title: 'chrome', url: 'chrome://settings' },
            { id: 'e', title: 'plain', url: 'not a url' },
            { id: 'f', title: 'http', url: 'http://example.org' },
          ],
          hiddenHosts: ['a.com', 7, ''],
        },
        1,
      );
      expect((st(p).pinned as Array<{ id: string }>).map((x) => x.id)).toEqual(['a', 'f']);
      expect(st(p).hiddenHosts).toEqual(['a.com']);
    });
  });

  describe('Home layout: the clock size and the search bar size', () => {
    const layout = { clockStyle: 'analog', showSeconds: true, showDate: false, showSearch: false, showShortcuts: false, showHints: false, widgets: ['quote'] };

    it('are carried by the backup, as persist version 2', () => {
      expect(AREA_BY_KEY['pact-home-layout']?.version).toBe(2);
      expect(areaFields(AREA_BY_KEY['pact-home-layout'] as NonNullable<(typeof AREA_BY_KEY)[string]>)).toEqual(
        expect.arrayContaining(['layout', 'clockSize', 'searchSize', 'countdown', 'draft']),
      );
      for (const size of ['sm', 'md', 'lg']) {
        const p = only('pact-home-layout', { layout, clockSize: size, searchSize: size }, 2);
        expect(st(p)).toEqual({ layout, clockSize: size, searchSize: size });
        expect(p.areas[0]?.strict).toBe(true);
        expect(p.areas[0]?.dropped).toBe(0);
      }
    });

    it('are one of the three known steps — anything else is dropped (the store then opens it at Medium); it ends up in an attribute and an inline style', () => {
      for (const bad of ['xl', 'LG', 'large', '"><script>', '1; } body { display:none', 3, null, {}, ['lg']]) {
        const p = only('pact-home-layout', { clockSize: bad, searchSize: 'lg' }, 2);
        expect(st(p), JSON.stringify(bad)).toEqual({ searchSize: 'lg' }); // the unknown one is left out, the good one kept
        expect(p.areas[0]?.dropped, JSON.stringify(bad)).toBeGreaterThan(0);
        const q = only('pact-home-layout', { searchSize: bad, clockSize: 'sm' }, 2);
        expect(st(q), JSON.stringify(bad)).toEqual({ clockSize: 'sm' });
      }
    });

    it('a backup from before sizes (version 1) imports as it is, with no sizes in it — Medium on load, and the layout untouched', () => {
      const p = only('pact-home-layout', { layout, countdown: { title: 'Launch', date: '2026-12-25' }, draft: 'x' }, 1);
      expect(p.areas[0]?.strict).toBe(false);
      expect(st(p)).toEqual({ layout, countdown: { title: 'Launch', date: '2026-12-25' }, draft: 'x' });
      expect(st(p)).not.toHaveProperty('clockSize');
      expect(st(p)).not.toHaveProperty('searchSize');
    });

    it('a size in an older file is still checked, not trusted', () => {
      const p = only('pact-home-layout', { layout, clockSize: 'huge' }, 1);
      expect(st(p)).toEqual({ layout });
    });
  });

  describe('Appearance: values end up inside a generated stylesheet', () => {
    it('colours must be exactly #rrggbb — CSS can’t be smuggled in', () => {
      const evil = 'red;} body{background:url(//evil.example/x)} .x{color:';
      const p = only('pact-appearance', { accent: { kind: 'custom', hex: evil }, wallpaper: { kind: 'solid', color: evil }, font: 'geist' }, 5);
      const s = st(p) as Record<string, unknown>;
      expect(s.accent).toBeUndefined();
      expect(s.wallpaper).toBeUndefined();
      expect(s.font).toBe('geist');
      const good = only(
        'pact-appearance',
        { accent: { kind: 'custom', hex: '#12abEF' }, wallpaper: { kind: 'gradient', from: '#000000', to: '#ffffff', angle: 90 } },
        5,
      );
      expect(st(good).accent).toEqual({ kind: 'custom', hex: '#12abEF' });
      expect(st(good).wallpaper).toEqual({ kind: 'gradient', from: '#000000', to: '#ffffff', angle: 90 });
    });

    it('unknown fonts, presets and meshes are dropped; numbers are range-checked; an image wallpaper always points at the one stored picture', () => {
      const p = only(
        'pact-appearance',
        {
          accent: { kind: 'preset', id: 'nope' },
          font: 'comic-sans-from-the-internet',
          monoFont: 5,
          wallpaper: { kind: 'mesh', id: 'nope' },
          dim: { light: 999, dark: 'x' },
          blur: 500,
        },
        5,
      );
      const s = st(p) as Record<string, unknown>;
      expect(s.accent).toBeUndefined();
      expect(s.font).toBeUndefined();
      expect(s.wallpaper).toBeUndefined();
      expect(s.blur).toBeUndefined();
      expect(s.dim).toEqual({ light: 0, dark: 0 });
      const img = only('pact-appearance', { wallpaper: { kind: 'image', id: '../../etc/passwd', name: 'n'.repeat(500) } }, 5);
      expect(st(img).wallpaper).toEqual({ kind: 'image', id: 'wallpaper-image', name: 'n'.repeat(200) });
    });

    it('a video wallpaper keeps only its small description: a name, a brightness, a clean tint; never an id, and never anything that could carry the video', () => {
      const tint = `data:image/jpeg;base64,${'/9j/4AAQSkZJRgABAQAAAQABAAD'.repeat(4)}`;
      const ok = only('pact-appearance', { wallpaper: { kind: 'video', name: 'beach.mp4', v: 1700000000000, luminance: 0.4, tint } }, 5);
      expect(st(ok).wallpaper).toEqual({ kind: 'video', name: 'beach.mp4', v: 1700000000000, luminance: 0.4, tint });

      const messy = only(
        'pact-appearance',
        {
          wallpaper: {
            kind: 'video',
            id: '../../etc/passwd',
            name: 'n'.repeat(500),
            v: -3,
            luminance: 12,
            tint: 'red;}body{display:none',
            base64: 'AAAA',
            blob: 'x',
          },
        },
        5,
      );
      expect(st(messy).wallpaper).toEqual({ kind: 'video', name: 'n'.repeat(200), v: 0, luminance: 0.5 });
      expect(JSON.stringify(st(messy))).not.toContain('display:none');

      const bare = only('pact-appearance', { wallpaper: { kind: 'video' } }, 5);
      expect(st(bare).wallpaper).toEqual({ kind: 'video', name: 'Video', v: 0, luminance: 0.5 });
    });

    it('roundness is one of the four known steps — anything else is dropped (it ends up in CSS variables)', () => {
      for (const radius of ['none', 'sm', 'md', 'lg']) expect(st(only('pact-appearance', { radius }, 5))).toEqual({ radius });
      for (const radius of ['xl', 'MD', '12px; } body { display:none', 12, null, {}]) {
        const p = only('pact-appearance', { radius, font: 'geist' }, 5);
        expect(st(p)).toEqual({ font: 'geist' });
        expect(p.areas[0]?.dropped).toBeGreaterThan(0);
      }
    });

    it('the theme style is one of the known styles and the search bar effect one of the known effects — anything else is dropped', () => {
      for (const style of ['default', 'dotmatrix']) expect(st(only('pact-appearance', { style }, 5))).toEqual({ style });
      for (const omniEffect of ['none', 'beam', 'fire', 'electric', 'haze', 'neon', 'aurora', 'stardust', 'matrix', 'lava'])
        expect(st(only('pact-appearance', { omniEffect }, 5))).toEqual({ omniEffect });
      for (const bad of ['retro', 'DOTMATRIX', '"><script>', 3, null, {}, ['fire']]) {
        for (const field of ['style', 'omniEffect']) {
          const p = only('pact-appearance', { [field]: bad, font: 'geist' }, 5);
          expect(st(p), `${field}=${JSON.stringify(bad)}`).toEqual({ font: 'geist' });
          expect(p.areas[0]?.dropped).toBeGreaterThan(0);
        }
      }
    });

    it('the style tone is one a style offers (Blue, Black) or none — anything else is dropped (it ends up in an attribute that selects CSS)', () => {
      for (const styleTone of ['', 'blue', 'black']) expect(st(only('pact-appearance', { styleTone }, 5))).toEqual({ styleTone });
      for (const bad of ['Black', 'red', '"><script>', '] { display:none', 3, null, {}, ['black']]) {
        const p = only('pact-appearance', { styleTone: bad, font: 'geist' }, 5);
        expect(st(p), `styleTone=${JSON.stringify(bad)}`).toEqual({ font: 'geist' });
        expect(p.areas[0]?.dropped).toBeGreaterThan(0);
      }
    });

    it('a v4 backup (before tones) still imports as it is; the store gives it the style’s own tone on load', () => {
      const p = only('pact-appearance', { style: 'ultramarine', font: 'geist' }, 4);
      expect(st(p)).toEqual({ style: 'ultramarine', font: 'geist' });
      expect(p.areas[0]?.strict).toBe(false);
    });

    it('a v3 backup (before styles and effects) still imports; the store gives it Default and no effect on load', () => {
      const p = only('pact-appearance', { font: 'geist', radius: 'lg' }, 3);
      expect(st(p)).toEqual({ font: 'geist', radius: 'lg' });
      expect(p.areas[0]?.strict).toBe(false);
    });

    it('an older backup without roundness still imports; the store gives it the stock look on load', () => {
      const p = only('pact-appearance', { font: 'geist', dim: 30 }, 2);
      expect(st(p)).toEqual({ font: 'geist', dim: 30 });
      expect(p.areas[0]?.strict).toBe(false);
    });
  });

  it('Settings and theme accept only their known values', () => {
    const s = only('pact-settings', { clock: '99h', showGreeting: 'yes', sounds: false, motion: 'full', extra: 1 }, 1).areas[0]?.state;
    expect(s).toEqual({ sounds: false, motion: 'full' });
    expect(only('pact-theme', { mode: 'neon' }, 2).areas[0]?.state).toEqual({});
  });

  it('a timer that was running when the backup was made is never revived', () => {
    const p = only(
      'pact-timer',
      {
        phase: 'focus',
        status: 'running',
        endsAt: 5,
        remainingMs: 7,
        durations: { focus: 30, short: 5, long: 15 },
        sessions: [{ id: 's1', phase: 'focus', minutes: 25, completedAt: NOW }],
        lastCompleted: { id: 'x' },
      },
      2,
    );
    const s = st(p) as Record<string, unknown>;
    expect(s.status).toBe('idle');
    expect(s.endsAt).toBeNull();
    expect(s.remainingMs).toBe(30 * 60_000);
    expect(s.lastCompleted).toBeNull();
    expect(s.sessions).toHaveLength(1);
  });

  it('profile: the id is forced to the local user, usernames are validated, email stays optional', () => {
    const p = only(
      'pact-user',
      {
        currentUser: { id: 'someone-else', displayName: 'Ada', username: 'NOT VALID!', email: 5 },
        friendIds: ['alex', 3],
        friendRequests: [{ id: 'r1', fromId: 'a', toId: 'b', status: 'weird' }, 'x'],
      },
      4,
    );
    const s = st(p) as { currentUser: Record<string, unknown>; friendIds: string[]; friendRequests: Array<Record<string, unknown>> };
    expect(s.currentUser).toMatchObject({ id: ME, displayName: 'Ada', username: 'you' });
    expect(s.currentUser.email).toBeUndefined();
    expect(s.friendIds).toEqual(['alex']);
    expect(s.friendRequests).toEqual([{ id: 'r1', fromId: 'a', toId: 'b', status: 'pending', createdAt: expect.any(String) }]);
  });

  it('chat: messages must belong to a conversation that is in the backup', () => {
    const conv = { id: 'c1', kind: 'dm', participantIds: [ME], createdAt: NOW, lastMessageAt: NOW, lastReadAt: NOW };
    const p = only(
      'pact-chat',
      {
        conversations: [conv],
        messages: [
          { id: 'm1', conversationId: 'c1', senderId: ME, body: 'hi', createdAt: NOW },
          { id: 'm2', conversationId: 'ghost', body: 'x' },
        ],
        activeId: 'ghost',
      },
      2,
    );
    const s = st(p) as { messages: unknown[]; activeId: unknown };
    expect(s.messages).toHaveLength(1);
    expect(s.activeId).toBeNull();
  });
});

describe('Your commands (quicklinks, snippets, aliases)', () => {
  const stamp = { createdAt: NOW, updatedAt: NOW };
  const ql = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    kind: 'quicklink',
    name: id,
    alias: '',
    url: 'https://example.com/?q={query}',
    icon: '',
    ...stamp,
    ...over,
  });
  const items = (p: PreparedBundle) => (st(p).items as Array<Record<string, unknown>>) ?? [];

  it('only http(s) addresses survive — a quicklink is opened from the search box', () => {
    const p = only(
      'pact-commands',
      {
        items: [
          ql('ok'),
          ql('js', { url: 'javascript:alert(1)' }),
          ql('data', { url: 'data:text/html,<script>1</script>' }),
          ql('chrome', { url: 'chrome://settings' }),
          ql('file', { url: 'file:///etc/passwd' }),
          ql('plain', { url: 'not a url' }),
          ql('placeholder-scheme', { url: '{query}://evil.example' }),
          ql('creds', { url: 'https://user:pw@example.com/' }),
          ql('unknown-placeholder', { url: 'https://example.com/{nope}' }),
          ql('http', { url: 'http://example.org/{clipboard}' }),
        ],
      },
      1,
    );
    expect(items(p).map((x) => x.id)).toEqual(['ok', 'http']);
    expect(p.warnings.join(' ')).toMatch(/8 unreadable entries in .*commands.* were skipped/i);
  });

  it('checks lengths, alias format and icons; unknown fields never ride along', () => {
    const p = only(
      'pact-commands',
      {
        items: [
          ql('a', { name: 'n'.repeat(80), alias: 'MyGH', icon: 'icon:rocket', evil: '<script>', __proto__: { x: 1 } }),
          ql('b', { alias: 'bad alias!', icon: 'emoji:x' }),
          ql('c', { icon: 'icon:../../etc', alias: 'x'.repeat(40) }),
          { id: 's', kind: 'snippet', name: 'Sig', alias: 'sig', text: 'Hi {date}', ...stamp },
          { id: 's2', kind: 'snippet', name: 'Too long', alias: '', text: 'x'.repeat(5000), ...stamp },
          { id: 'al', kind: 'alias', name: 'Focus', alias: 't', target: 'page:timer', ...stamp },
          { id: 'al2', kind: 'alias', name: 'Bad target', alias: 'z', target: 'javascript:1', ...stamp },
          { id: 'al3', kind: 'alias', name: 'No alias', alias: '', target: 'page:notes', ...stamp },
          { id: 'w', kind: 'wat', name: 'x', ...stamp },
        ],
      },
      1,
    );
    const got = items(p);
    expect(got.map((x) => x.id)).toEqual(['a', 'b', 'c', 's', 'al']);
    expect(got[0]).toMatchObject({ name: 'n'.repeat(40), alias: 'mygh', icon: 'icon:rocket' });
    expect(Object.keys(got[0] ?? {}).sort()).toEqual(['alias', 'createdAt', 'icon', 'id', 'kind', 'name', 'updatedAt', 'url']);
    expect(got[1]).toMatchObject({ alias: '', icon: '' }); // an unusable alias / icon is cleared, the link stays
    expect(got[2]).toMatchObject({ alias: '', icon: '' });
  });

  it('a clashing alias is resolved after the data is read: built-in searches and earlier commands keep theirs', () => {
    const p = only(
      'pact-commands',
      {
        items: [
          ql('one', { alias: 'repo' }),
          ql('two', { alias: 'repo' }),
          ql('gh', { alias: 'gh' }), // a built-in bang trigger
          { id: 'al', kind: 'alias', name: 'Focus', alias: 'repo', target: 'page:timer', ...stamp },
          { id: 'dup', kind: 'quicklink', name: 'same id', alias: '', url: 'https://a.example/', icon: '', ...stamp },
          { id: 'dup', kind: 'quicklink', name: 'same id again', alias: '', url: 'https://b.example/', icon: '', ...stamp },
        ],
      },
      1,
    );
    expect(items(p).map((x) => [x.id, x.alias])).toEqual([
      ['one', 'repo'],
      ['two', ''],
      ['gh', ''],
      ['dup', ''],
    ]);
  });

  it('is capped at 100 and counts what it left out', () => {
    const many = Array.from({ length: 130 }, (_, i) => ql(`q${i}`));
    const p = only('pact-commands', { items: many }, 1);
    expect(items(p)).toHaveLength(100);
    expect(p.warnings.join(' ')).toMatch(/30 unreadable/);
  });
});

describe('parseEnvelope', () => {
  it('needs { state: object }, defaults a missing version to 0, and never throws', () => {
    expect(parseEnvelope(env({ a: 1 }, 3))).toEqual({ state: { a: 1 }, version: 3 });
    expect(parseEnvelope(JSON.stringify({ state: {} }))).toEqual({ state: {}, version: 0 });
    for (const bad of [undefined, null, '', 'x', '[]', '{"state":[]}', '{"state":5}']) expect(parseEnvelope(bad)).toBeNull();
  });
});

describe('restoring gives back what was there', () => {
  it('a note over the sync limit exists only on this device and in its snapshots: it comes back whole', () => {
    const body = 'x'.repeat(600_000);
    const title = 't'.repeat(900);
    const p = only('pact-notes', { notebooks: [{ id: 'nb', name: 'x' }], notes: [N('big', { notebookId: 'nb', title, body })] }, 3);
    const note = (st(p).notes as Array<{ title: string; body: string }>)[0];
    expect(note?.body.length).toBe(body.length);
    expect(note?.title.length).toBe(title.length);
  });

  it('a long task title is not cut', () => {
    const p = only('pact-kanban', { boards: [{ id: 'b', name: 'x' }], tasks: [{ id: 't', boardId: 'b', title: 'w'.repeat(900) }] }, 2);
    expect((st(p).tasks as Array<{ title: string }>)[0]?.title).toHaveLength(900);
  });

  it('a timer running in a backup from an older version is not revived either', () => {
    const s = st(only('pact-timer', { phase: 'focus', status: 'running', endsAt: 5, durations: { focus: 30, short: 5, long: 15 } }, 1));
    expect(s).toMatchObject({ status: 'idle', endsAt: null, remainingMs: 30 * 60_000 });
  });

  it('a timer with a damaged length gets the usual one, not none at all', () => {
    const s = st(only('pact-timer', { phase: 'short', status: 'idle', durations: { focus: 50, short: 0 } }, 2));
    expect(s).toMatchObject({ durations: { focus: 50, short: 5, long: 15 }, remainingMs: 5 * 60_000 });
  });
});
