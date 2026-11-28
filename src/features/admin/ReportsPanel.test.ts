import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setSafetyApiForTesting } from '@/features/safety/hooks';
import { MemorySafetyServer } from '@/features/safety/memoryApi';
import { SafetyError } from '@/features/safety/types';
import { useAuthStore } from '@/store/useAuthStore';
import { click, type Mounted, mount, run } from '@/test/render';

const toasts: string[] = [];
vi.mock('@/lib/toast', () => ({
  notify: {
    success: (m: string) => void toasts.push(`ok:${m}`),
    error: (m: string) => void toasts.push(`err:${m}`),
    info: (m: string) => void toasts.push(`info:${m}`),
  },
}));
const { ReportsPanel, shortId } = await import('./ReportsPanel');

const ME = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
let server: MemorySafetyServer;
let mounted: Mounted | null = null;
const settle = () => run(async () => void (await new Promise((r) => setTimeout(r, 30))));
const panel = () => document.querySelector<HTMLElement>('[data-admin-reports]') as HTMLElement;
const rows = () => [...panel().querySelectorAll('li')];
const button = (text: string, within: ParentNode = panel()) =>
  [...within.querySelectorAll<HTMLElement>('button, [role="radio"]')].find((b) => b.textContent?.trim().includes(text)) as HTMLElement;
const show = async () => {
  mounted = await mount(createElement(ReportsPanel));
  await settle();
};

beforeEach(() => {
  server = new MemorySafetyServer();
  server.admins.add(ME);
  setSafetyApiForTesting(server.api(ME));
  useAuthStore.setState({ status: 'signedIn', user: { id: ME, email: null, provider: 'github', name: null } });
  toasts.length = 0;
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
  setSafetyApiForTesting(null);
  useAuthStore.setState({ status: 'guest', user: null });
  document.body.innerHTML = '';
});

describe('the reports panel', () => {
  it('empty: says there is nothing open', async () => {
    await show();
    expect(panel().textContent).toContain('No open reports');
  });

  it('lists open reports with reason, kind, the snapshot as plain text, short ids and age', async () => {
    server.seed({
      id: 'r1',
      reporterId: OTHER,
      kind: 'message',
      target: ME,
      reason: 'harassment',
      snapshot: '<img src=x onerror=alert(1)> hello',
      details: 'keeps tagging me',
      targetOwnerId: OTHER,
    });
    await show();
    expect(rows()).toHaveLength(1);
    const text = rows()[0]?.textContent ?? '';
    expect(text).toContain('Harassment or bullying');
    expect(text).toContain('message');
    expect(text).toContain('<img src=x onerror=alert(1)> hello'); // as text
    expect(rows()[0]?.querySelector('img')).toBeNull();
    expect(text).toContain('keeps tagging me');
    expect(text).toContain(shortId(OTHER));
    expect(text).toContain('bbbbbbbb');
    expect(text).not.toContain(OTHER);
    expect(text).toMatch(/just now|min|sec|now|ago/);
  });

  it('Dismiss and Mark actioned decide the report and take it off the open list', async () => {
    server.seed({ id: 'a', reporterId: OTHER, createdAt: new Date(Date.now() - 2000).toISOString() });
    server.seed({ id: 'b', reporterId: OTHER });
    await show();
    await click(button('Dismiss', rows()[0] as HTMLElement));
    await settle();
    expect(rows()).toHaveLength(1);
    await click(button('Mark actioned', rows()[0] as HTMLElement));
    await settle();
    expect(server.reports.map((r) => r.status).sort()).toEqual(['actioned', 'dismissed']);
    expect(toasts).toEqual(['ok:Report dismissed', 'ok:Marked as actioned']);
    expect(panel().textContent).toContain('No open reports');
  });

  it('Resolved shows decided reports, without buttons to decide again', async () => {
    server.seed({ id: 'a', reporterId: OTHER, status: 'dismissed' });
    server.seed({ id: 'b', reporterId: OTHER, status: 'actioned' });
    server.seed({ id: 'c', reporterId: OTHER });
    await show();
    await click(button('Resolved'));
    await settle();
    expect(rows()).toHaveLength(2);
    expect(panel().textContent).toContain('Dismissed');
    expect(panel().textContent).toContain('Actioned');
    expect(button('Dismiss', panel())).toBeUndefined();
    expect(panel().querySelector('[data-report-id="c"]')).toBeNull();
  });

  it('a report decided elsewhere leaves the list and says the first decision stands', async () => {
    server.seed({ id: 'a', reporterId: OTHER });
    await show();
    const first = server.reports[0];
    if (first) first.status = 'dismissed';
    await click(button('Mark actioned'));
    await settle();
    expect(rows()).toHaveLength(0);
    expect(toasts).toEqual(['info:Already decided']);
    expect(server.reports[0]?.status).toBe('dismissed');
  });

  it('error: says what happened and offers to try again', async () => {
    server.mode = 'error';
    await show();
    expect(panel().querySelector('[role="alert"]')?.textContent).toContain('aren’t set up');
    server.mode = 'demo';
    server.seed({ id: 'a', reporterId: OTHER });
    await click(button('Try again'));
    await settle();
    expect(rows()).toHaveLength(1);
  });

  it('offline and not-an-admin read as sentences', async () => {
    server.mode = 'offline';
    await show();
    expect(panel().querySelector('[role="alert"]')?.textContent).toContain('Couldn’t reach the server');
    await mounted?.unmount();
    server.mode = 'demo';
    server.admins.clear();
    await show();
    expect(panel().querySelector('[role="alert"]')?.textContent).toContain('isn’t an admin');
    expect(button('Try again')).toBeUndefined();
  });

  it('a failed decision keeps the report and says so', async () => {
    server.seed({ id: 'a', reporterId: OTHER });
    await show();
    server.failNext = new SafetyError('network');
    await click(button('Dismiss'));
    await settle();
    expect(rows()).toHaveLength(1);
    expect(toasts[0]).toBe('err:Couldn’t update that report');
  });

  it('shortId shortens and never returns an empty string', () => {
    expect(shortId('12345678-1234-1234-1234-123456789012')).toBe('12345678');
    expect(shortId('abc')).toBe('abc');
    expect(shortId('')).toBe('—');
    expect(shortId(null)).toBe('—');
  });
});
