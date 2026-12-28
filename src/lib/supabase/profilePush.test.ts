import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectivity } from '@/lib/offline';
import { useAuthStore } from '@/store/useAuthStore';
import { useUserStore } from '@/store/useUserStore';

const fake = vi.hoisted(() => {
  const calls = { update: 0, payloads: [] as unknown[] };
  const failing = { value: true };
  /** What the server answers instead (a status with no useful body), and how long an answer takes. */
  const server = { status: 0, delay: 0, active: 0, most: 0 };
  const remote: { value: Record<string, unknown> | null } = { value: null };
  const builder = {
    select: () => builder,
    eq: () => builder,
    maybeSingle: async () => (remote.value ? { data: remote.value, error: null } : { data: null, error: { code: '', message: 'TypeError: Failed to fetch' } }),
    update: (payload: unknown) => ({
      eq: async () => {
        calls.update++;
        calls.payloads.push(payload);
        server.most = Math.max(server.most, ++server.active);
        if (server.delay) await new Promise((r) => setTimeout(r, server.delay));
        server.active--;
        if (server.status) return { status: server.status, error: { code: '', message: 'upstream connect error' } };
        return { error: failing.value ? { code: '', message: 'TypeError: Failed to fetch' } : null };
      },
    }),
  };
  return {
    calls,
    failing,
    remote,
    server,
    client: { from: () => builder, storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: 'https://x/p.webp' } }) }) } },
  };
});

vi.mock('@/lib/supabase/client', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/supabase/client')>()), supabase: fake.client }));

const A = '8c2f7b8e-1d2a-4c3b-9a41-5d6e7f8091a2';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  connectivity.reset();
});

describe('profile edits made with no connection', () => {
  it('are kept and sent once when the connection is back — with no toast and no revert', async () => {
    const { toast } = await import('sonner');
    const err = vi.spyOn(toast, 'error');
    const { startProfileSync, useProfileSync } = await import('./profile');
    useAuthStore.setState({ status: 'signedIn', user: { id: A, email: null, provider: 'github', name: null } });
    startProfileSync();
    await vi.advanceTimersByTimeAsync(10); // the first read fails (offline): the profile on this device stays
    expect(useProfileSync.getState().ready).toBe(true);

    useUserStore.setState((s) => ({ currentUser: { ...s.currentUser, bio: 'written on a train' } }));
    await vi.advanceTimersByTimeAsync(1_600);
    expect(fake.calls.update).toBe(1); // tried once, failed at the network
    expect(err).not.toHaveBeenCalled();
    expect(useUserStore.getState().currentUser.bio).toBe('written on a train'); // not put back to what the server had

    await vi.advanceTimersByTimeAsync(20_000); // and not retried in a loop while the connection is known to be gone
    connectivity.markUnreachable();
    await vi.advanceTimersByTimeAsync(31_000);
    expect(fake.calls.update).toBe(1);

    fake.failing.value = false;
    window.dispatchEvent(new Event('online')); // the connection returns
    await vi.advanceTimersByTimeAsync(100);
    expect(fake.calls.update).toBe(2);
    expect((fake.calls.payloads[1] as { bio?: string }).bio).toBe('written on a train');
    err.mockRestore();
  });
});

describe('a profile edit whose page was closed before it was sent', () => {
  it('is still there, and sent, the next time — the server’s older copy does not undo it', async () => {
    vi.resetModules();
    fake.failing.value = false;
    fake.remote.value = { username: 'ada', display_name: 'Ada', designation: 'Engineer', bio: 'old', onboarded: true, avatar_path: null, links: [] };
    const open = async () => {
      vi.resetModules();
      const { startProfileSync } = await import('./profile');
      const auth = await import('@/store/useAuthStore');
      const { useUserStore: users } = await import('@/store/useUserStore');
      auth.useAuthStore.setState({ status: 'signedIn', user: { id: A, email: null, provider: 'github', name: null } });
      startProfileSync();
      await vi.advanceTimersByTimeAsync(10);
      return users;
    };
    const first = await open();
    expect(first.getState().currentUser.bio).toBe('old');
    fake.calls.update = 0;
    fake.calls.payloads.length = 0;
    first.getState().updateProfile({ bio: 'new' }); // “Profile saved” — and the tab is closed within the second
    expect(fake.calls.update).toBe(0);
    vi.clearAllTimers();

    fake.remote.value = { ...fake.remote.value, designation: 'Lead' }; // meanwhile something else changed on another device
    const second = await open();
    expect(second.getState().currentUser).toMatchObject({ bio: 'new', designation: 'Lead' });
    await vi.advanceTimersByTimeAsync(100);
    expect(fake.calls.payloads.at(-1)).toMatchObject({ bio: 'new' });
    expect(fake.calls.payloads.at(-1)).not.toHaveProperty('designation'); // only what was changed here goes out
    vi.clearAllTimers();

    // it was sent: from now on the server's copy is what counts
    fake.remote.value = { ...fake.remote.value, bio: 'newer still' };
    expect((await open()).getState().currentUser.bio).toBe('newer still');
  });
});

describe('what a profile edit sends, and what happens when the server stumbles', () => {
  const open = async () => {
    vi.resetModules();
    localStorage.clear();
    fake.failing.value = false;
    fake.remote.value = {
      username: 'ada',
      display_name: 'Ada',
      designation: 'Engineer',
      bio: 'old',
      onboarded: true,
      avatar_path: `${A}/old-picture.webp`,
      links: [],
    };
    fake.calls.payloads.length = 0;
    fake.server.most = 0;
    const { startProfileSync } = await import('./profile');
    const auth = await import('@/store/useAuthStore');
    const { useUserStore: users } = await import('@/store/useUserStore');
    auth.useAuthStore.setState({ status: 'signedIn', user: { id: A, email: null, provider: 'github', name: null } });
    startProfileSync();
    await vi.advanceTimersByTimeAsync(10);
    return users;
  };
  afterEach(() => {
    Object.assign(fake.server, { status: 0, delay: 0 });
    vi.clearAllTimers();
  });

  it('only the changed field: a picture set on another device meanwhile is not put back to the old, deleted one', async () => {
    const users = await open();
    users.getState().updateProfile({ bio: 'new' });
    await vi.advanceTimersByTimeAsync(1_600);
    expect(fake.calls.payloads).toEqual([{ bio: 'new', updated_at: expect.any(String) }]);
  });

  it('a 503 keeps the edit and tries again (it used to be thrown away)', async () => {
    const users = await open();
    fake.server.status = 503;
    users.getState().updateProfile({ bio: 'typed during an outage' });
    await vi.advanceTimersByTimeAsync(1_600);
    expect(users.getState().currentUser.bio).toBe('typed during an outage');
    fake.server.status = 0;
    await vi.advanceTimersByTimeAsync(31_000);
    expect(fake.calls.payloads).toHaveLength(2);
    expect(fake.calls.payloads[1]).toMatchObject({ bio: 'typed during an outage' });
  });

  it('one write at a time, the last edit last', async () => {
    const users = await open();
    fake.server.delay = 5_000;
    users.getState().updateProfile({ bio: 'one' });
    await vi.advanceTimersByTimeAsync(1_600);
    users.getState().updateProfile({ bio: 'two' });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(fake.server.most).toBe(1);
    expect(fake.calls.payloads.map((p) => (p as { bio: string }).bio)).toEqual(['one', 'two']);
  });
});
