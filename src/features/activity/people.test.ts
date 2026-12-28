import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommunityApi } from '@/features/community/api';
import { MemoryServer } from '@/features/community/memoryApi';
import { CommunityError } from '@/features/community/types';
import { setCommunityApiForTesting } from '@/features/community/useCommunityStore';
import { connectivity } from '@/lib/offline';
import { useActivityStore } from './hooks';
import { usePeopleStore, useResolvedOwners } from './people';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * A lookup of who someone is (name, picture) that fails because there is no connection must not hide that person until the page is
 * reloaded: what is known stays, the lookup is made again — later and later, and at once when the connection is back — and a later
 * answer fills the person in. Only an answer that does not have the person ("not readable") is final.
 */
let server: MemoryServer;
let maya: string;
let noor: string;
let stranger: string;
let down: boolean;
let calls: string[][];

const api = (): CommunityApi => {
  const base = server.api(maya);
  return new Proxy(base, {
    get(target, prop) {
      if (prop !== 'getProfiles') return Reflect.get(target, prop);
      return async (ids: string[]) => {
        calls.push([...ids]);
        if (down) throw new CommunityError('network');
        return target.getProfiles(ids.filter((id) => id !== stranger)); // a stranger's profile is not readable: no row, no error
      };
    },
  }) as CommunityApi;
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0.5); // no jitter: a back-off of 5 s is exactly 5 s
  server = new MemoryServer();
  maya = server.addUser('maya', 'Maya M');
  noor = server.addUser('noor', 'Noor N');
  stranger = server.addUser('stranger', 'Some Stranger');
  down = false;
  calls = [];
  setCommunityApiForTesting(api());
  usePeopleStore.getState().reset();
});
afterEach(() => {
  usePeopleStore.getState().reset();
  setCommunityApiForTesting(null);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const state = () => usePeopleStore.getState();

describe('looking people up', () => {
  it('a lookup that cannot be made hides nobody for good: they are deferred, not "unreadable"', async () => {
    down = true;
    await state().load([noor]);
    expect(state().people[noor]).toBeUndefined();
    expect(state().failed[noor]).toBeUndefined();
    expect(state().deferred[noor]).toBe(true);
  });

  it('what is already known stays when a later lookup fails', async () => {
    await state().load([maya]);
    down = true;
    await state().load([noor]);
    expect(state().people[maya]?.name).toBe('Maya M');
    expect(state().deferred).toEqual({ [noor]: true });
  });

  it('asks again with a growing pause, and the first answer that comes fills the person in', async () => {
    down = true;
    state().ensure([noor]);
    await vi.advanceTimersByTimeAsync(50); // the batch is sent
    expect(calls).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(4_900); // 5 s after the first failure: not yet…
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(200);
    expect(calls).toHaveLength(2); // …now (the second failure)
    await vi.advanceTimersByTimeAsync(9_000);
    expect(calls).toHaveLength(2); // the pause doubled: 10 s
    await vi.advanceTimersByTimeAsync(1_100);
    expect(calls).toHaveLength(3);

    down = false;
    await vi.advanceTimersByTimeAsync(20_100); // the next pause is 20 s
    expect(calls).toHaveLength(4);
    expect(state().people[noor]?.name).toBe('Noor N');
    expect(state().deferred).toEqual({});
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(calls).toHaveLength(4); // recovered: nothing more is asked, and no timer is left
    expect(vi.getTimerCount()).toBe(0);
  });

  it('the pause never grows past a minute', async () => {
    down = true;
    state().ensure([noor]);
    await vi.advanceTimersByTimeAsync(50);
    for (let i = 0; i < 12; i++) await vi.advanceTimersByTimeAsync(60_000);
    const before = calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls.length - before).toBe(1);
  });

  it('is asked again at once when the connection comes back, without waiting out the pause', async () => {
    down = true;
    state().ensure([noor]);
    await vi.advanceTimersByTimeAsync(50);
    expect(calls).toHaveLength(1);
    down = false;
    await act(async () => {
      connectivity.markUnreachable();
      window.dispatchEvent(new Event('online'));
    });
    await vi.advanceTimersByTimeAsync(10);
    expect(calls).toHaveLength(2);
    expect(state().people[noor]?.name).toBe('Noor N');
  });

  it('an answer that does not have the person is final: a stranger is never asked about again, and never retried', async () => {
    state().ensure([stranger]);
    await vi.advanceTimersByTimeAsync(50);
    expect(state().failed[stranger]).toBe(true);
    expect(state().deferred[stranger]).toBeUndefined();
    state().ensure([stranger]);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(calls).toEqual([[stranger]]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps people apart: one batch failing does not undo the ones that were answered', async () => {
    await state().load([maya]);
    down = true;
    await state().load([noor, stranger]);
    down = false;
    await vi.advanceTimersByTimeAsync(5_100);
    expect(state().people[maya]?.name).toBe('Maya M');
    expect(state().people[noor]?.name).toBe('Noor N');
    expect(state().failed).toEqual({ [stranger]: true }); // only now, from a real answer
  });

  it('reset forgets the pending retries (sign-out must not leave a timer asking for someone else’s people)', async () => {
    down = true;
    await state().load([noor]);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    state().reset();
    expect(vi.getTimerCount()).toBe(0);
    expect(state().deferred).toEqual({});
  });
});

function Probe({ ids }: { ids: string[] }) {
  const { known, pending } = useResolvedOwners(ids);
  return createElement('p', null, `known=${[...known].sort().join(',')};pending=${pending}`);
}

describe('who is shown while lookups are failing', () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });
  const show = async (ids: string[]) => {
    await act(async () => root.render(createElement(Probe, { ids })));
    await act(async () => void (await vi.advanceTimersByTimeAsync(60)));
  };

  it('waiting for a lookup is "pending"; once it has failed it stops being waited for — and the person appears as soon as a retry succeeds', async () => {
    down = true;
    await show([noor]);
    expect(host.textContent).toBe('known=;pending=false'); // not stuck "resolving", not hidden for good
    down = false;
    await act(async () => void (await vi.advanceTimersByTimeAsync(5_100)));
    expect(host.textContent).toBe(`known=${noor};pending=false`);
  });

  it('a stranger stays unknown and is not waited for', async () => {
    await show([stranger, maya]);
    expect(host.textContent).toBe(`known=${maya};pending=false`);
  });
});

describe('looking people up, at the edges', () => {
  it('an answer meant for the account before this one is thrown away: who it could not read says nothing about who I can', async () => {
    let answer = () => {};
    setCommunityApiForTesting({
      ...server.api(maya),
      getProfiles: async () => {
        await new Promise<void>((r) => {
          answer = r;
        });
        return [];
      },
    } as CommunityApi);
    const late = state().load([noor]);
    state().reset(); // another account signed in
    answer();
    await late;
    expect(state().failed[noor]).toBeUndefined();
  });

  it('a name made only of invisible characters is not an empty one', async () => {
    setCommunityApiForTesting({
      ...server.api(maya),
      getProfiles: async () => [{ id: noor, username: 'noor', displayName: String.fromCodePoint(0x200b, 0x200b) }],
    } as unknown as CommunityApi);
    await state().load([noor]);
    expect(state().people[noor]?.name).toBe('noor');
  });
});

describe('the people in my communities', () => {
  it('are asked for again when not one member list could be read (it is not “nobody”)', async () => {
    const club = await server.api(noor).createCommunity({ name: 'Club', description: '', hue: 200 });
    const invite = await server.api(noor).createInvite(club, { maxUses: null, expiresInHours: null });
    await server.api(maya).joinCommunity(invite.code);
    const real = server.api(maya);
    let broken = true;
    setCommunityApiForTesting(
      Object.assign(server.api(maya), { listMembers: (id: string) => (broken ? Promise.reject(new CommunityError('network')) : real.listMembers(id)) }),
    );
    useActivityStore.getState().reset();
    await useActivityStore.getState().loadPeers();
    broken = false;
    await useActivityStore.getState().loadPeers();
    expect(useActivityStore.getState().peers).toEqual([noor]);
    useActivityStore.getState().reset();
  });
});
