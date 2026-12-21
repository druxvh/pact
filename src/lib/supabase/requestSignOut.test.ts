import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocalOnlyItem } from '@/features/notes/sync/engine';

const m = vi.hoisted(() => ({
  confirm: vi.fn(async (_o: { title: string; description: string; destructive?: boolean }) => true),
  drain: vi.fn(async () => 0),
  halt: vi.fn(),
  signOut: vi.fn(async () => ({ signedOutHere: true, revokedEverywhere: true })),
  announce: vi.fn(),
  freeze: vi.fn(),
  held: { current: [] as LocalOnlyItem[] },
  notesAtAnnounce: undefined as string | null | undefined,
  syncAtAnnounce: undefined as string | null | undefined,
}));

vi.mock('@/components/ui', () => ({ confirm: m.confirm }));
vi.mock('@/features/notes/sync/engine', () => ({
  drainNotes: m.drain,
  haltNotesSync: m.halt,
  useNotesSync: { getState: () => ({ localOnly: m.held.current }) },
}));
vi.mock('@/features/nowplaying/sync', () => ({ stopSharingNow: vi.fn(async () => {}) }));
vi.mock('@/lib/backup/snapshots', () => ({ createSnapshot: vi.fn(async () => null) }));
vi.mock('@/lib/persist', async (orig) => ({
  ...(await orig<typeof import('@/lib/persist')>()),
  freezePersistence: m.freeze,
  announceDeviceWipe: () => {
    m.notesAtAnnounce = localStorage.getItem('pact-notes');
    m.syncAtAnnounce = localStorage.getItem('pact-sync-notes');
    m.announce();
  },
}));
vi.mock('@/lib/supabase/auth', () => ({ signOut: m.signOut }));
vi.mock('@/lib/toast', () => ({ notify: { error: vi.fn(), info: vi.fn(), success: vi.fn() } }));

import { requestSignOut } from '@/lib/supabase/signOut';

const item = (over: Partial<LocalOnlyItem>): LocalOnlyItem => ({ kind: 'note', id: 'a', title: 'a', message: '', reason: 'too-large', ...over });

beforeEach(() => {
  vi.useFakeTimers();
  m.confirm.mockClear();
  m.announce.mockClear();
  m.halt.mockClear();
  m.freeze.mockClear();
  m.held.current = [];
  m.notesAtAnnounce = undefined;
  m.syncAtAnnounce = undefined;
  m.drain.mockResolvedValue(0);
  m.signOut.mockResolvedValue({ signedOutHere: true, revokedEverywhere: true });
  localStorage.setItem('pact-notes', '{"state":{"notes":[{"id":"n"}]}}');
  localStorage.setItem('pact-sync-notes', '{"owner":"u"}');
  Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, reload: vi.fn() } });
});

describe('requestSignOut — other tabs', () => {
  it('removes the notes and the bookkeeping from disk, THEN tells the other tabs (one that reloads earlier would read them back)', async () => {
    await requestSignOut();
    expect(m.halt).toHaveBeenCalledOnce();
    expect(m.freeze).toHaveBeenCalled();
    expect(m.announce).toHaveBeenCalledOnce();
    expect(m.notesAtAnnounce).toBeNull();
    expect(m.syncAtAnnounce).toBeNull();
  });

  it('tells nobody when the person backs out, or when the session could not be ended (the notes are left alone)', async () => {
    m.confirm.mockResolvedValueOnce(false);
    await requestSignOut();
    expect(m.announce).not.toHaveBeenCalled();
    expect(localStorage.getItem('pact-notes')).not.toBeNull();

    m.signOut.mockResolvedValueOnce({ signedOutHere: false, revokedEverywhere: false });
    await requestSignOut();
    expect(m.announce).not.toHaveBeenCalled();
    expect(localStorage.getItem('pact-notes')).not.toBeNull();
  });
});

describe('requestSignOut — the warning', () => {
  it('names notes waiting for room in a full account as that, with what to do — not as "too large"', async () => {
    m.held.current = [item({ id: 'a', reason: 'quota', quota: 'notes' }), item({ id: 'b', reason: 'quota', quota: 'notes' })];
    await requestSignOut();
    const o = m.confirm.mock.calls[0]?.[0];
    expect(o?.description).toMatch(/2 items are waiting for room in your full account/);
    expect(o?.description).not.toMatch(/too large/);
    expect(o?.destructive).toBe(true);
  });

  it('still says "too large" for what the server refuses outright, and counts the two kinds apart', async () => {
    m.held.current = [item({ id: 'a', reason: 'quota', quota: 'bytes' }), item({ id: 'b', reason: 'too-large' })];
    await requestSignOut();
    const d = m.confirm.mock.calls[0]?.[0]?.description ?? '';
    expect(d).toMatch(/1 item is waiting for room/);
    expect(d).toMatch(/1 item is too large to sync/);
  });

  it('is not alarming when nothing is held back', async () => {
    await requestSignOut();
    expect(m.confirm.mock.calls[0]?.[0]?.destructive).toBe(false);
  });
});
