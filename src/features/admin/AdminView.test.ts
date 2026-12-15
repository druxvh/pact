import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/store/useAuthStore';
import { useNavStore } from '@/store/useNavStore';
import { click, type Mounted, mount, run } from '@/test/render';
import { AdminView } from './AdminView';
import { type AdminApi, setAdminApiForTesting } from './api';
import { Dashboard } from './Dashboard';
import { createMemoryAdminApi, type MemoryMode } from './memoryApi';
import { stopWatchingAdminStatus, useAdminStore } from './store';
import { AdminError, type Overview } from './types';

const download = vi.hoisted(() => vi.fn());
vi.mock('@/lib/download', () => ({ downloadText: download }));

let m: Mounted | null = null;
const T = '2026-11-19';

const signedIn = () => useAuthStore.setState({ status: 'signedIn', user: { id: 'u1', email: 'o@x.test', provider: 'github', name: 'Owner' } });
const use = (mode: MemoryMode) => setAdminApiForTesting(createMemoryAdminApi({ mode, today: T }));
const settle = async (ms = 400) => {
  await run(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};
const text = () => m?.container.textContent ?? '';
const root = (): HTMLElement => {
  if (!m) throw new Error('not mounted');
  return m.container;
};

beforeEach(() => {
  vi.useFakeTimers();
  stopWatchingAdminStatus();
  localStorage.clear();
  useAdminStore.setState({ status: 'unknown', failed: false });
  useAuthStore.setState({ status: 'guest', user: null });
  useNavStore.setState({ section: 'admin', sub: null });
  download.mockClear();
});
afterEach(async () => {
  await m?.unmount();
  m = null;
  setAdminApiForTesting(null);
  vi.useRealTimers();
});

describe('who gets the page', () => {
  it('a guest never sees it: the loading shape, then Home — no error, no sign-in prompt', async () => {
    use('demo');
    m = await mount(createElement(AdminView));
    await settle(10);
    expect(useNavStore.getState().section).toBe('home');
    expect(text()).not.toMatch(/Usage metrics|Sign in|error|admin/i);
  });

  it('a signed-in account that is not an admin is sent Home the same way, and sees nothing of the page', async () => {
    use('notAdmin');
    signedIn();
    m = await mount(createElement(AdminView));
    await settle();
    expect(useAdminStore.getState().status).toBe('no');
    expect(useNavStore.getState().section).toBe('home');
    expect(text()).not.toMatch(/Active today|Usage metrics|not an admin/i);
  });

  it('while the answer is not known yet it shows the loading shape, not the page and not an error', async () => {
    let release: (v: boolean) => void = () => {};
    setAdminApiForTesting({ isAdmin: () => new Promise<boolean>((r) => (release = r)), overview: vi.fn(), events: vi.fn() } as unknown as AdminApi);
    signedIn();
    m = await mount(createElement(AdminView));
    await settle(10);
    expect(useNavStore.getState().section).toBe('admin');
    expect(m.container.querySelector('[aria-hidden="true"]')).not.toBeNull();
    expect(text()).not.toMatch(/Active today/);
    use('demo');
    release(true);
  });

  it('with no connection (and nothing cached) it says so, with a way to try again — it does not load for ever, does not leave, and asks the server once, not in a loop', async () => {
    const offline = createMemoryAdminApi({ mode: 'offline', today: T });
    const asked = vi.fn(() => offline.isAdmin());
    setAdminApiForTesting({ ...offline, isAdmin: asked });
    signedIn();
    m = await mount(createElement(AdminView));
    await settle(2_000);
    expect(useNavStore.getState().section).toBe('admin');
    expect(text()).toContain('Couldn’t reach the server');
    expect(asked).toHaveBeenCalledTimes(1);
    use('demo');
    await click([...root().querySelectorAll('button')].find((b) => b.textContent?.includes('Try again')) as HTMLButtonElement);
    await settle(800);
    expect(text()).toContain('Active today');
  });

  it('an admin gets the dashboard', async () => {
    use('demo');
    signedIn();
    m = await mount(createElement(AdminView));
    await settle(600);
    expect(useNavStore.getState().section).toBe('admin');
    for (const label of [
      'Usage metrics',
      'Active today',
      'Active this week',
      'Active this month',
      'Accounts',
      'New installs today',
      'Sessions today',
      'People active per day',
      'Do people come back?',
      'What people use',
    ]) {
      expect(text(), label).toContain(label);
    }
  });

  it('a stale "yes" (the database says this account is no longer an admin) ends with the page leaving, not with an error shown', async () => {
    use('notAdmin');
    signedIn();
    localStorage.setItem('pact-admin', JSON.stringify({ uid: 'u1', admin: true, at: Date.now() }));
    useAdminStore.setState({ status: 'yes' });
    m = await mount(createElement(AdminView));
    await settle(800);
    expect(useAdminStore.getState().status).toBe('no');
    expect(useNavStore.getState().section).toBe('home');
  });

  it('a "no" remembered from earlier is asked again before anyone is turned away: an account made an admin since gets in', async () => {
    use('demo'); // the server now says yes
    signedIn();
    localStorage.setItem('pact-admin', JSON.stringify({ uid: 'u1', admin: false, at: Date.now() - 30 * 60_000 }));
    useAdminStore.setState({ status: 'no', fresh: false }); // what the sign-in read out of the memory
    m = await mount(createElement(AdminView));
    await settle(800);
    expect(useNavStore.getState().section).toBe('admin');
    expect(text()).toContain('Active today');
    expect(JSON.parse(localStorage.getItem('pact-admin') ?? '{}')).toMatchObject({ admin: true });
  });

  it('…and when the server confirms the no, the person is sent Home after one question (not a loop)', async () => {
    const notAdmin = createMemoryAdminApi({ mode: 'notAdmin', today: T });
    const asked = vi.fn(() => notAdmin.isAdmin());
    setAdminApiForTesting({ ...notAdmin, isAdmin: asked });
    signedIn();
    useAdminStore.setState({ status: 'no', fresh: false });
    m = await mount(createElement(AdminView));
    await settle(2_000);
    expect(asked).toHaveBeenCalledTimes(1);
    expect(useNavStore.getState().section).toBe('home');
    expect(text()).not.toMatch(/Usage metrics|not an admin/);
  });

  it('…and with no connection to ask, what is remembered stands: Home, with nothing about the page or the failure shown', async () => {
    use('offline');
    signedIn();
    useAdminStore.setState({ status: 'no', fresh: false });
    m = await mount(createElement(AdminView));
    await settle(2_000);
    expect(useNavStore.getState().section).toBe('home');
    expect(text()).not.toMatch(/Couldn’t reach|Usage metrics/);
  });

  it('an answer the server has just given is not asked for twice (a fresh no leaves at once)', async () => {
    const notAdmin = createMemoryAdminApi({ mode: 'notAdmin', today: T });
    const asked = vi.fn(() => notAdmin.isAdmin());
    setAdminApiForTesting({ ...notAdmin, isAdmin: asked });
    signedIn();
    useAdminStore.setState({ status: 'no', fresh: true });
    m = await mount(createElement(AdminView));
    await settle(400);
    expect(asked).not.toHaveBeenCalled();
    expect(useNavStore.getState().section).toBe('home');
  });
});

describe('every state of the page', () => {
  const open = async (mode: MemoryMode) => {
    use(mode);
    signedIn();
    useAdminStore.setState({ status: 'yes' });
    m = await mount(createElement(AdminView));
    await settle(600);
  };

  it('loading: the page’s own shape while the first numbers come', async () => {
    use('demo');
    signedIn();
    useAdminStore.setState({ status: 'yes' });
    m = await mount(createElement(AdminView));
    expect(
      m.container.querySelectorAll('[class*="animate-shimmer"], [data-slot="skeleton"], .animate-pulse').length +
        m.container.querySelectorAll('[aria-hidden="true"]').length,
    ).toBeGreaterThan(0);
    await settle(600);
  });

  it('empty: a project with nothing counted says so and what to check, instead of a page of zeros', async () => {
    await open('empty');
    expect(text()).toContain('Nothing has been counted yet');
    expect(text()).toMatch(/development builds never count/i);
    expect(text()).not.toContain('Active today');
  });

  it('error (offline): an explanation and a way to retry — and nothing is claimed about the numbers', async () => {
    await open('error');
    expect(text()).toContain('Couldn’t reach the server');
    expect(text()).toContain('Try again');
    expect(text()).not.toContain('Active today');
  });

  it('not set up: says which SQL to run, in plain words', async () => {
    await open('unset');
    expect(text()).toContain('aren’t set up on this project');
    expect(text()).toContain('pending-setup.sql');
  });

  it('catching up: shows the numbers it has, says how many days remain, then settles', async () => {
    use('pending');
    signedIn();
    useAdminStore.setState({ status: 'yes' });
    m = await mount(createElement(AdminView));
    await settle(200);
    expect(text()).toMatch(/Catching up on older days \(\d+ to go\)/);
    await settle(3000);
    expect(text()).not.toMatch(/Catching up/);
    expect(text()).toMatch(/Updated .* UTC/);
  });

  it('the numbers stay on screen while a refresh runs, and a failed refresh says so without dropping them', async () => {
    await open('demo');
    expect(text()).toContain('Active today');
    let calls = 0;
    const real = createMemoryAdminApi({ mode: 'demo', today: T });
    setAdminApiForTesting({
      ...real,
      overview: async (n: number) => {
        calls++;
        if (calls > 0) throw new AdminError('network');
        return real.overview(n);
      },
    });
    const refresh = [...root().querySelectorAll('button')].find((b) => b.textContent?.includes('Refresh')) as HTMLButtonElement;
    await click(refresh);
    await settle(300);
    expect(text()).toContain('Active today');
    expect(text()).toContain('These are the numbers from before');
  });

  it('the range switch asks for 7 and 90 days', async () => {
    const seen: number[] = [];
    const real = createMemoryAdminApi({ mode: 'demo', today: T });
    setAdminApiForTesting({
      ...real,
      overview: async (n: number) => {
        seen.push(n);
        return real.overview(n);
      },
    });
    signedIn();
    useAdminStore.setState({ status: 'yes' });
    m = await mount(createElement(AdminView));
    await settle(400);
    const tab = (label: string) => [...root().querySelectorAll('[role="tab"]')].find((t) => t.textContent === label) as HTMLElement;
    await click(tab('7 days'));
    await settle(400);
    await click(tab('90 days'));
    await settle(400);
    expect(seen).toEqual([30, 7, 90]);
  });

  it('the CSV menu saves a file with the range in its name', async () => {
    await open('demo');
    const trigger = [...root().querySelectorAll('button')].find((b) => b.textContent?.includes('Export CSV')) as HTMLButtonElement;
    await run(() => {
      trigger.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
      trigger.click();
    });
    await settle(50);
    const item = [...document.querySelectorAll('[role="menuitem"]')].find((i) => i.textContent?.includes('Daily totals')) as HTMLElement | undefined;
    if (!item) throw new Error('menu did not open');
    await click(item);
    await settle(50);
    expect(download).toHaveBeenCalledTimes(1);
    const [filename, body, type] = download.mock.calls[0] as [string, string, string];
    expect(filename).toMatch(/^pact-usage-daily-2026-\d\d-\d\d_2026-11-19\.csv$/);
    expect(type).toContain('text/csv');
    expect(body.split('\r\n')[0]).toContain('day,people');
  });
});

describe('the dashboard never renders what the server sends as markup', () => {
  it('shows hostile names, keys, versions and error classes as text — no element, no handler', async () => {
    const real = await createMemoryAdminApi({ mode: 'demo', today: T, delayMs: 0 }).overview(30);
    const evil = '<img src=x onerror="window.__pwned=1"><script>window.__pwned=1</script>';
    const o: Overview = {
      ...real,
      features: [{ name: evil, events: 5, users: 2, installs: 2, days: [1, 2, 3] }, ...real.features],
      breakdown: [{ name: 'tool_used', key: evil, events: 9, users: 3, installs: 3, days: [] }, ...real.breakdown],
      errors: [{ kind: evil, where: evil, events: 1, installs: 1, lastDay: T, versions: [evil] }],
      versions: [{ value: evil, installs: 3, events: 4 }],
      langs: [{ value: evil, installs: 1, events: 1 }],
      timezones: [{ value: evil, installs: 1, events: 1 }],
    };
    m = await mount(createElement(Dashboard, { overview: o, busy: false }));
    expect(m.container.querySelector('img, script, iframe, [onerror]')).toBeNull();
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
    expect(text()).toContain('<img src=x');
  });

  it('copes with a document that has nothing in some parts (a brand-new project, an older server)', async () => {
    const real = await createMemoryAdminApi({ mode: 'demo', today: T, delayMs: 0 }).overview(30);
    const o: Overview = { ...real, retention: [], features: [], breakdown: [], errors: [], versions: [], platforms: [], langs: [], timezones: [] };
    m = await mount(createElement(Dashboard, { overview: o, busy: false }));
    expect(text()).toContain('No installs in this range yet');
    expect(text()).toContain('Nothing has been counted in this range');
    expect(text()).toContain('No errors reported in this range');
  });
});
