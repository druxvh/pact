import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectivity } from '@/lib/offline';
import { useAuthStore } from '@/store/useAuthStore';
import { useUserStore } from '@/store/useUserStore';

const fake = vi.hoisted(() => {
  const calls = { update: 0, payloads: [] as unknown[] };
  const failing = { value: true };
  const builder = {
    select: () => builder,
    eq: () => builder,
    maybeSingle: async () => ({ data: null, error: { code: '', message: 'TypeError: Failed to fetch' } }),
    update: (payload: unknown) => ({
      eq: async () => {
        calls.update++;
        calls.payloads.push(payload);
        return { error: failing.value ? { code: '', message: 'TypeError: Failed to fetch' } : null };
      },
    }),
  };
  return { calls, failing, client: { from: () => builder } };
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
