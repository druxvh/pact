import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A member-only file is shown through a signed address that Storage makes valid for an hour. The data layer remembers one for most of
 * that hour, shares a request that is already on its way, and — when asked — makes a new one.
 */
let calls: string[];
let answer: (path: string) => Promise<{ data: { signedUrl: string } | null; error: unknown }>;
let counter = 0;

const fake = {
  storage: {
    from: () => ({
      createSignedUrl: (path: string, seconds: number) => {
        calls.push(`${path}@${seconds}`);
        return answer(path);
      },
    }),
  },
};
vi.mock('@/lib/supabase/client', () => ({ supabase: fake }));

const load = async () => {
  vi.resetModules();
  const { createSupabaseApi } = await import('./supabaseApi');
  return createSupabaseApi('me');
};

beforeEach(() => {
  calls = [];
  counter = 0;
  answer = async (path) => ({ data: { signedUrl: `https://files.test/${path}?token=${++counter}` }, error: null });
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
});
afterEach(() => vi.useRealTimers());

describe('attachmentUrl', () => {
  it('asks Storage for an hour-long address, and reuses it while it is good', async () => {
    const api = await load();
    expect(await api.attachmentUrl('c/u/a.png')).toBe('https://files.test/c/u/a.png?token=1');
    expect(await api.attachmentUrl('c/u/a.png')).toBe('https://files.test/c/u/a.png?token=1');
    expect(calls).toEqual(['c/u/a.png@3600']);
  });

  it('makes a new address once the remembered one is close to its end — before the picture could fail to load', async () => {
    const api = await load();
    await api.attachmentUrl('c/u/a.png');
    vi.setSystemTime(Date.now() + 49 * 60_000);
    expect(await api.attachmentUrl('c/u/a.png')).toBe('https://files.test/c/u/a.png?token=1');
    vi.setSystemTime(Date.now() + 2 * 60_000); // 51 minutes after it was made: less than ten left, so not handed out any more
    expect(await api.attachmentUrl('c/u/a.png')).toBe('https://files.test/c/u/a.png?token=2');
  });

  it('`fresh` skips what is remembered (a picture that stopped loading) and the new address is the one remembered from then on', async () => {
    const api = await load();
    await api.attachmentUrl('c/u/a.png');
    expect(await api.attachmentUrl('c/u/a.png', { fresh: true })).toBe('https://files.test/c/u/a.png?token=2');
    expect(await api.attachmentUrl('c/u/a.png')).toBe('https://files.test/c/u/a.png?token=2');
    expect(calls).toHaveLength(2);
  });

  it('the same file asked for twice at once is one request, whoever asks', async () => {
    const release: Array<() => void> = [];
    answer = (path) =>
      new Promise((r) => {
        release.push(() => r({ data: { signedUrl: `https://files.test/${path}?token=${++counter}` }, error: null }));
      });
    const api = await load();
    const a = api.attachmentUrl('c/u/a.png');
    const b = api.attachmentUrl('c/u/a.png', { fresh: true });
    const c = api.attachmentUrl('c/u/other.png');
    expect(calls).toHaveLength(2); // a.png once, other.png once
    for (const r of release) r();
    expect(await a).toBe(await b);
    expect(await c).toContain('other.png');
  });

  it('a failure is null, is never remembered, and the next ask tries again', async () => {
    answer = async () => ({ data: null, error: new Error('offline') });
    const api = await load();
    expect(await api.attachmentUrl('c/u/a.png')).toBeNull();
    answer = async (path) => ({ data: { signedUrl: `https://files.test/${path}?token=${++counter}` }, error: null });
    expect(await api.attachmentUrl('c/u/a.png')).toBe('https://files.test/c/u/a.png?token=1');
    expect(calls).toHaveLength(2);
  });

  it('remembers a bounded number of addresses (a long-open tab does not grow without end)', async () => {
    const api = await load();
    for (let i = 0; i < 520; i++) await api.attachmentUrl(`c/u/${i}.png`);
    expect(calls).toHaveLength(520);
    await api.attachmentUrl('c/u/519.png'); // recent: still remembered
    expect(calls).toHaveLength(520);
    await api.attachmentUrl('c/u/0.png'); // the oldest were let go
    expect(calls).toHaveLength(521);
  });
});
