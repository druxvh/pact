import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cached, clearRequestCache } from './requestCache';

beforeEach(() => clearRequestCache());

describe('cached', () => {
  it('identical requests in flight share one call', async () => {
    let release = (_v: string) => {};
    const load = vi.fn(() => new Promise<string>((r) => (release = r)));
    const a = cached('k', 1000, load);
    const b = cached('k', 1000, load);
    expect(load).toHaveBeenCalledTimes(1);
    release('answer');
    expect(await a).toBe('answer');
    expect(await b).toBe('answer');
  });

  it('remembers a success for the ttl, then asks again', async () => {
    let t = 0;
    const load = vi.fn(async () => `v${load.mock.calls.length}`);
    expect(await cached('k', 1000, load, () => t)).toBe('v1');
    t = 999;
    expect(await cached('k', 1000, load, () => t)).toBe('v1');
    t = 1001;
    expect(await cached('k', 1000, load, () => t)).toBe('v2');
  });

  it('never remembers a failure', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce('ok');
    await expect(cached('k', 1000, load)).rejects.toThrow('offline');
    expect(await cached('k', 1000, load)).toBe('ok');
  });

  it('keeps different keys apart and is bounded', async () => {
    const load = vi.fn(async () => 'x');
    for (let i = 0; i < 150; i++) await cached(`k${i}`, 60_000, load);
    expect(load).toHaveBeenCalledTimes(150);
    await cached('k149', 60_000, load); // recent: still there
    expect(load).toHaveBeenCalledTimes(150);
    await cached('k0', 60_000, load); // the oldest were dropped
    expect(load).toHaveBeenCalledTimes(151);
  });
});
