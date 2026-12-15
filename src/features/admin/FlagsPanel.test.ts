import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FLAG_DEFAULTS, FLAG_INFO, FLAG_KEYS } from '@/lib/flags/keys';
import { useFlagsStore } from '@/lib/flags/store';
import { click, type Mounted, mount, run } from '@/test/render';
import { FLAGS_PROBLEM, FlagsPanel } from './FlagsPanel';
import {
  createFlagsAdminApi,
  createMemoryFlagsAdminApi,
  type FlagsAdminApi,
  type MemoryFlagsMode,
  parseFlagChange,
  setFlagsAdminApiForTesting,
} from './flagsApi';
import { AdminError } from './types';

let m: Mounted | null = null;
const settle = async () => {
  await run(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
};
const use = (mode: MemoryFlagsMode, who: string | null = 'You') => {
  const api = createMemoryFlagsAdminApi({ mode, who });
  setFlagsAdminApiForTesting(api);
  return api;
};
const open = async (defaultOpen = true) => {
  m = await mount(createElement(FlagsPanel, { defaultOpen }));
  await settle();
  return m.container;
};
const row = (c: HTMLElement, key: string) => c.querySelector(`[data-flag="${key}"]`) as HTMLElement;
const sw = (c: HTMLElement, key: string) => row(c, key).querySelector('[role="switch"]') as HTMLElement;
const isOn = (c: HTMLElement, key: string) => sw(c, key).getAttribute('aria-checked') === 'true';

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  useFlagsStore.setState({ flags: { ...FLAG_DEFAULTS } });
});
afterEach(async () => {
  await m?.unmount();
  m = null;
  setFlagsAdminApiForTesting(null);
  useFlagsStore.setState({ flags: { ...FLAG_DEFAULTS } });
  vi.useRealTimers();
});

describe('the panel', () => {
  it('lists the seven switches with plain descriptions, and says when clients pick a change up', async () => {
    use('allOn');
    const c = await open();
    expect(FLAG_KEYS).toHaveLength(7);
    for (const k of FLAG_KEYS) {
      expect(row(c, k), k).not.toBeNull();
      expect(row(c, k).textContent).toContain(FLAG_INFO[k].label);
      expect(row(c, k).textContent).toContain(FLAG_INFO[k].description);
      expect(isOn(c, k)).toBe(true);
    }
    expect(c.textContent).toMatch(/within about 10 minutes/);
    expect(c.textContent).toContain('Everything is on');
  });

  it('says what is paused, in the summary and on the rows', async () => {
    use('demo');
    const c = await open(false); // collapsed: the summary is still there
    expect(c.querySelector('#flags-body')).toBeNull();
    expect(c.textContent).toContain('2 paused');
    expect(c.textContent).toContain(FLAG_INFO.gifs.label);
    await click(c.querySelector('button[aria-expanded]') as HTMLElement);
    expect(isOn(c, 'gifs')).toBe(false);
    expect(isOn(c, 'discover')).toBe(false);
    expect(isOn(c, 'party')).toBe(true);
    expect(row(c, 'gifs').textContent).toContain('Paused');
  });

  it('shows loading placeholders first, not an error and not a guess', async () => {
    let release: (f: typeof FLAG_DEFAULTS) => void = () => {};
    setFlagsAdminApiForTesting({ read: () => new Promise((r) => (release = r)), set: vi.fn() } as unknown as FlagsAdminApi);
    m = await mount(createElement(FlagsPanel, { defaultOpen: true }));
    const c = m.container;
    expect(c.querySelector('[data-flag]')).toBeNull();
    expect(c.querySelectorAll('[aria-hidden="true"]').length).toBeGreaterThan(3);
    expect(c.textContent).not.toMatch(/Couldn.t|error/i);
    await run(async () => release({ ...FLAG_DEFAULTS, party: false }));
    expect(isOn(c, 'party')).toBe(false);
  });

  it('a switch is pressed: it moves at once, the server is asked, and who/when appears', async () => {
    const api = use('allOn', 'Dana Quill');
    const c = await open();
    await click(sw(c, 'communities'));
    expect(api.calls).toEqual([{ key: 'communities', enabled: false }]);
    await settle();
    expect(isOn(c, 'communities')).toBe(false);
    expect(row(c, 'communities').textContent).toMatch(/Changed by Dana Quill, /);
    expect(c.textContent).toContain('1 paused');
    // …and this very page follows at once instead of waiting for its next read
    expect(useFlagsStore.getState().flags.communities).toBe(false);
  });

  it('with no name from the server it still says when', async () => {
    use('allOn', null);
    const c = await open();
    await click(sw(c, 'discover'));
    await settle();
    expect(row(c, 'discover').textContent).toMatch(/Changed /);
    expect(row(c, 'discover').textContent).not.toMatch(/Changed by/);
  });

  it('turning one back on works the same way', async () => {
    const api = use('demo');
    const c = await open();
    await click(sw(c, 'gifs'));
    await settle();
    expect(api.calls).toEqual([{ key: 'gifs', enabled: true }]);
    expect(isOn(c, 'gifs')).toBe(true);
    expect(useFlagsStore.getState().flags.gifs).toBe(true);
  });

  it('shows the new position before the server has answered, and disables that one switch meanwhile', async () => {
    let finish: (v: { by: string | null; at: string | null }) => void = () => {};
    const api: FlagsAdminApi = { read: async () => ({ ...FLAG_DEFAULTS }), set: () => new Promise((r) => (finish = r)) };
    setFlagsAdminApiForTesting(api);
    const c = await open();
    await click(sw(c, 'party'));
    expect(isOn(c, 'party')).toBe(false); // optimistic
    expect(sw(c, 'party').hasAttribute('data-disabled')).toBe(true);
    expect(isOn(c, 'gifs')).toBe(true);
    expect(sw(c, 'gifs').hasAttribute('data-disabled')).toBe(false);
    await run(async () => finish({ by: null, at: null }));
    expect(sw(c, 'party').hasAttribute('data-disabled')).toBe(false);
    expect(isOn(c, 'party')).toBe(false);
  });

  it('puts the switch back, in place and without a toast, when the server refuses', async () => {
    use('refuses');
    const c = await open();
    await click(sw(c, 'party'));
    await settle();
    expect(isOn(c, 'party')).toBe(true); // rolled back
    expect(row(c, 'party').querySelector('[role="alert"]')?.textContent).toBe(FLAGS_PROBLEM.unavailable);
    expect(useFlagsStore.getState().flags.party).toBe(true); // the page's own copy never saw it
    expect(row(c, 'party').textContent).not.toMatch(/Changed/);
    // another try works the usual way once it is allowed again
    expect(sw(c, 'party').hasAttribute('data-disabled')).toBe(false);
  });

  it('a refused turn-back-on also goes back (to paused)', async () => {
    const api = createMemoryFlagsAdminApi({ mode: 'demo' });
    const set = vi.spyOn(api, 'set').mockRejectedValue(new AdminError('network'));
    setFlagsAdminApiForTesting(api);
    const c = await open();
    await click(sw(c, 'gifs'));
    await settle();
    expect(set).toHaveBeenCalledWith('gifs', true);
    expect(isOn(c, 'gifs')).toBe(false);
    expect(row(c, 'gifs').querySelector('[role="alert"]')?.textContent).toBe(FLAGS_PROBLEM.network);
  });

  it('no connection and nothing loaded: says so with a way to try again (no switches to mislead)', async () => {
    const api = use('offline');
    const c = await open();
    expect(c.querySelector('[data-flag]')).toBeNull();
    expect(c.querySelector('[role="alert"]')?.textContent).toContain(FLAGS_PROBLEM.network);
    expect(c.textContent).toContain('Couldn’t load');
    api.state.party = false;
    // back online: Try again reads again
    const again = createMemoryFlagsAdminApi({ mode: 'demo' });
    setFlagsAdminApiForTesting(again);
    await click([...c.querySelectorAll('button')].find((b) => /Try again/.test(b.textContent ?? '')) as HTMLElement);
    await settle();
    expect(c.querySelector('[role="alert"]')).toBeNull();
    expect(isOn(c, 'gifs')).toBe(false);
  });

  it('a project without the SQL says what to run', async () => {
    use('unset');
    const c = await open();
    expect(c.querySelector('[role="alert"]')?.textContent).toContain('supabase/pending-setup.sql');
  });
});

describe('the data layer', () => {
  const client = (reply: { data: unknown; error: { code?: string; message?: string; status?: number } | null }) => {
    const calls: Array<{ fn: string; args?: Record<string, unknown> }> = [];
    return {
      calls,
      rpc(fn: string, args?: Record<string, unknown>) {
        calls.push({ fn, args });
        return Promise.resolve(reply);
      },
    };
  };

  it('reads feature_flags and makes the answer safe', async () => {
    const c = client({ data: { party: false, gifs: 'no', bogus: false }, error: null });
    expect(await createFlagsAdminApi(() => c).read()).toEqual({ ...FLAG_DEFAULTS, party: false });
    expect(c.calls).toEqual([{ fn: 'feature_flags', args: undefined }]);
  });

  it('an answer that is not an object is a failure, not "everything on"', async () => {
    await expect(createFlagsAdminApi(() => client({ data: null, error: null })).read()).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('sets a flag with the contract’s argument names', async () => {
    const c = client({ data: { updated_by: 'Dana', updated_at: '2026-11-25T10:00:00Z' }, error: null });
    const done = await createFlagsAdminApi(() => c).set('party', false);
    expect(c.calls).toEqual([{ fn: 'admin_set_flag', args: { p_key: 'party', p_enabled: false } }]);
    expect(done).toEqual({ by: 'Dana', at: '2026-11-25T10:00:00.000Z' });
  });

  it('classifies refusals: not an admin, no function, no connection, no client', async () => {
    const code = async (error: { code?: string; message?: string; status?: number } | null) =>
      createFlagsAdminApi(() => client({ data: null, error }))
        .set('party', false)
        .catch((e: AdminError) => e.code);
    expect(await code({ message: 'not_admin' })).toBe('not_admin');
    expect(await code({ code: '42501', message: 'permission denied' })).toBe('not_admin');
    expect(await code({ code: 'PGRST202', message: 'Could not find the function' })).toBe('unavailable');
    expect(await code({ message: 'Failed to fetch' })).toBe('network');
    await expect(createFlagsAdminApi(() => null).read()).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('parseFlagChange takes a name and a time when present, and nothing else (hostile-safe)', () => {
    expect(parseFlagChange(undefined)).toEqual({ by: null, at: null });
    expect(parseFlagChange('x')).toEqual({ by: null, at: null });
    expect(parseFlagChange([{ updatedBy: 'Dana', updatedAt: '2026-11-25T10:00:00Z' }])).toEqual({ by: 'Dana', at: '2026-11-25T10:00:00.000Z' });
    expect(parseFlagChange({ updated_by: '8c2f7b8e-1d2a-4c3b-9a41-5d6e7f8091a2' }).by).toBeNull(); // an account id says nothing
    expect(parseFlagChange({ updated_at: 'not a date' }).at).toBeNull();
    expect(parseFlagChange({ updated_by: 'x'.repeat(500) }).by).toHaveLength(80);
    expect(parseFlagChange({ updated_by: { evil: true }, updated_at: 7 })).toEqual({ by: null, at: null });
  });
});
