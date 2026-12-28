import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  confirm: vi.fn(async (_o: { title: string; description?: string; confirmLabel?: string; cancelLabel?: string }) => true),
  signOut: vi.fn(async (_o?: { scope?: string }) => ({ error: null })),
  user: 'user-b',
  onAuth: null as ((event: string, session: unknown) => void) | null,
  info: vi.fn(),
}));

vi.mock('@/components/ui', () => ({ confirm: h.confirm }));
vi.mock('@/lib/toast', () => ({ notify: { info: h.info, error: vi.fn(), success: vi.fn() } }));
vi.mock('@/lib/supabase/client', () => ({
  AUTH_STORAGE_KEY: 'pact-auth',
  SUPABASE_URL: 'https://x.supabase.co',
  isBackendConfigured: true,
  hasStoredSession: () => true,
  supabase: {
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: h.user, email: 'b@example.com', app_metadata: { provider: 'github' }, user_metadata: {} } } },
        error: null,
      }),
      onAuthStateChange: (cb: (event: string, session: unknown) => void) => {
        h.onAuth = cb;
        return { data: { subscription: { unsubscribe: () => {} } } };
      },
      signOut: h.signOut,
    },
  },
}));

const reload = vi.fn();
const seedDeviceOfA = () => {
  localStorage.setItem('pact-local-owner', 'user-a');
  localStorage.setItem('pact-auth', JSON.stringify({ access_token: 'a', refresh_token: 'r', user: { id: 'user-b' } })); // the session that was just stored
  localStorage.setItem('pact-kanban', JSON.stringify({ state: { tasks: [{ id: 't1' }, { id: 't2' }] }, version: 1 }));
  localStorage.setItem('pact-timer', JSON.stringify({ state: { sessions: [{ id: 's1' }] }, version: 1 }));
  localStorage.setItem('pact-notes', JSON.stringify({ state: { notes: [{ id: 'n1' }] }, version: 1 }));
};

/** A fresh page start: the module state (`started`, the tab's binding) is new, the disk is not. */
async function startPage() {
  vi.resetModules();
  const { startAuth } = await import('@/lib/supabase/auth');
  const { useAuthStore } = await import('@/store/useAuthStore');
  const owner = await import('@/lib/supabase/owner');
  const persist = await import('@/lib/persist');
  await startAuth();
  return { useAuthStore, owner, persist };
}

beforeEach(() => {
  h.user = 'user-b';
  h.confirm.mockReset();
  h.signOut.mockClear();
  h.info.mockClear();
  reload.mockClear();
  Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, reload } });
});

describe('a different account signs in on a device that still holds the previous account’s data', () => {
  it('asks first, naming what would be lost', async () => {
    seedDeviceOfA();
    h.confirm.mockResolvedValue(true);
    await startPage();
    expect(h.confirm).toHaveBeenCalledOnce();
    const o = h.confirm.mock.calls[0]?.[0];
    expect(o?.title).toMatch(/switch accounts/i);
    expect(o?.description).toMatch(/2 tasks and 1 focus session/);
    expect(o?.description).toMatch(/export a backup/i);
    expect(o?.confirmLabel).toBe('Remove it and sign in');
  });

  it('"remove it": the previous account’s data is wiped and the page reloads as the new account', async () => {
    seedDeviceOfA();
    h.confirm.mockResolvedValue(true);
    await startPage();
    expect(localStorage.getItem('pact-kanban')).toBeNull();
    expect(localStorage.getItem('pact-notes')).toBeNull();
    expect(localStorage.getItem('pact-local-owner')).toBe('user-b');
    expect(reload).toHaveBeenCalledOnce();
  });

  it('"keep it": nothing is wiped, this device signs the new account out again, and says so', async () => {
    seedDeviceOfA();
    h.confirm.mockResolvedValue(false);
    const { useAuthStore } = await startPage();
    expect(JSON.parse(localStorage.getItem('pact-kanban') as string).state.tasks).toHaveLength(2);
    expect(JSON.parse(localStorage.getItem('pact-timer') as string).state.sessions).toHaveLength(1);
    expect(localStorage.getItem('pact-local-owner')).toBe('user-a');
    expect(h.signOut).toHaveBeenCalledWith({ scope: 'local' }); // this device only: not the account's other devices
    expect(localStorage.getItem('pact-auth')).toBeNull(); // the stored session is gone even if the client left it
    expect(useAuthStore.getState()).toMatchObject({ status: 'guest', user: null });
    expect(reload).not.toHaveBeenCalled();
    expect(h.info).toHaveBeenCalledWith(expect.stringMatching(/still signed out/i), expect.stringMatching(/nothing on this device was changed/i));
  });

  it('does not ask when only notes are left (they sync back), and the account that owns the device is never asked', async () => {
    localStorage.setItem('pact-local-owner', 'user-a');
    localStorage.setItem('pact-notes', JSON.stringify({ state: { notes: [{ id: 'n1' }] }, version: 1 }));
    await startPage();
    expect(h.confirm).not.toHaveBeenCalled();
    expect(localStorage.getItem('pact-local-owner')).toBe('user-b');

    h.user = 'user-b';
    localStorage.setItem('pact-kanban', JSON.stringify({ state: { tasks: [{ id: 't1' }] }, version: 1 }));
    const { useAuthStore } = await startPage(); // the owner signing in again
    expect(h.confirm).not.toHaveBeenCalled();
    expect(useAuthStore.getState().status).toBe('signedIn');
    expect(localStorage.getItem('pact-kanban')).not.toBeNull();
  });

  it('asks once, however often the client reports the sign-in while the question is open (it does whenever the tab is shown again)', async () => {
    seedDeviceOfA();
    let answer: (v: boolean) => void = () => {};
    // like the real dialog: a new question settles the open one with "no"
    h.confirm.mockImplementation(
      () =>
        new Promise<boolean>((resolve) => {
          answer(false);
          answer = resolve;
        }),
    );
    const started = startPage();
    await vi.waitFor(() => expect(h.confirm).toHaveBeenCalled());
    h.onAuth?.('SIGNED_IN', { user: { id: 'user-b', email: null, app_metadata: {}, user_metadata: {} } });
    await new Promise((r) => setTimeout(r, 30));
    expect(h.confirm).toHaveBeenCalledOnce();
    expect(h.signOut).not.toHaveBeenCalled(); // the first question was not answered for the person
    answer(true);
    await started;
    expect(localStorage.getItem('pact-local-owner')).toBe('user-b');
    expect(localStorage.getItem('pact-auth')).not.toBeNull();
  });
});
