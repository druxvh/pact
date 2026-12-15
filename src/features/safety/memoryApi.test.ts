import { beforeEach, describe, expect, it } from 'vitest';
import { MemorySafetyServer } from './memoryApi';
import { REPORTS_PER_DAY } from './types';

const ME = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const T = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let server: MemorySafetyServer;
beforeEach(() => {
  server = new MemorySafetyServer();
  server.admins.add(ME);
});

describe('the in-memory safety server follows the contract', () => {
  it('stores a cleaned report; refuses unknown kinds, reasons and unseen targets', async () => {
    const api = server.api(ME);
    await api.report({ kind: 'note', target: T(1), reason: 'spam', details: `  a\n\nb ${'z'.repeat(700)}` });
    expect(server.reports[0]?.details.length).toBeLessThanOrEqual(500);
    await expect(api.report({ kind: 'x' as never, target: T(1), reason: 'spam', details: '' })).rejects.toMatchObject({ code: 'invalid' });
    server.canSee = () => false;
    await expect(api.report({ kind: 'note', target: T(2), reason: 'spam', details: '' })).rejects.toMatchObject({ code: 'not_allowed' });
  });

  it('a repeat of an open report stores nothing, says nothing, and still counts toward the limit', async () => {
    const api = server.api(ME);
    for (let i = 0; i < REPORTS_PER_DAY; i++) await api.report({ kind: 'note', target: T(1), reason: 'spam', details: '' });
    expect(server.reports).toHaveLength(1);
    await expect(api.report({ kind: 'note', target: T(2), reason: 'spam', details: '' })).rejects.toMatchObject({ code: 'rate_limited' });
  });

  it('the limit is per day', async () => {
    const api = server.api(ME);
    let now = Date.now();
    server.now = () => now;
    for (let i = 0; i < REPORTS_PER_DAY; i++) await api.report({ kind: 'note', target: T(i + 10), reason: 'spam', details: '' });
    now += 25 * 3_600_000;
    await expect(api.report({ kind: 'note', target: T(99), reason: 'spam', details: '' })).resolves.toBeUndefined();
  });

  it('only admins read and decide; deciding twice keeps the first decision', async () => {
    const other = server.api(T(5));
    const r = server.seed({ reporterId: T(5) });
    await expect(other.reports('open')).rejects.toMatchObject({ code: 'not_admin' });
    await expect(other.resolveReport(r.id, 'dismiss')).rejects.toMatchObject({ code: 'not_admin' });
    const api = server.api(ME);
    await api.resolveReport(r.id, 'dismiss');
    await expect(api.resolveReport(r.id, 'actioned')).rejects.toMatchObject({ code: 'already_resolved' });
    await expect(api.resolveReport('nope', 'actioned')).rejects.toMatchObject({ code: 'not_found' });
    expect(server.reports[0]?.status).toBe('dismissed');
    expect(await api.reports('open')).toEqual([]);
    expect(await api.reports('resolved')).toHaveLength(1);
  });
});
