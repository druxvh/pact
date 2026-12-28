import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CommunityApi } from './api';
import { MemoryServer } from './memoryApi';
import { createCommunityStore } from './store';
import { CommunityError } from './types';

/** What happens when answers arrive late: after the view closed, the account changed, or the person went somewhere else. */

const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
};

/** An API whose named methods can be held back (they have read the server by then — only the answer is late) or replaced. */
function held(api: CommunityApi) {
  const gates = new Map<string, Array<() => void>>();
  const override: Partial<Record<keyof CommunityApi, (...a: never[]) => unknown>> = {};
  const proxy = new Proxy(api, {
    get(target, prop) {
      const value = Reflect.get(target, prop);
      if (typeof prop !== 'string' || typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        const custom = override[prop as keyof CommunityApi];
        if (custom) return (custom as (...a: unknown[]) => unknown)(...args);
        const gate = gates.get(prop);
        if (!gate) return (value as (...a: unknown[]) => unknown).apply(target, args);
        const answer = (value as (...a: unknown[]) => Promise<unknown>).apply(target, args);
        return new Promise<void>((r) => gate.push(r)).then(() => answer);
      };
    },
  });
  return {
    api: proxy,
    override,
    hold: (name: keyof CommunityApi) => void gates.set(name, []),
    /** Stop holding, and hand back what lets the ones that are waiting through. */
    later(name: keyof CommunityApi) {
      const waiting = gates.get(name) ?? [];
      gates.delete(name);
      return () => {
        for (const go of waiting) go();
      };
    },
    /** Let what is waiting through; later calls are not held any more. */
    release(name: keyof CommunityApi) {
      this.later(name)();
    },
  };
}

describe('late answers', () => {
  let server: MemoryServer;
  let alice: string;
  let bob: string;
  let club: string;
  let other: string;
  let general: string;
  const rejections: unknown[] = [];
  const onRejection = (reason: unknown) => void rejections.push(reason);
  const stores: Array<ReturnType<typeof createCommunityStore>> = [];
  const make = (api: () => CommunityApi) => {
    const s = createCommunityStore(api);
    stores.push(s);
    return s;
  };
  const say = (body: string, channelId = general, communityId = club) =>
    server.api(alice).sendMessage({ communityId, channelId, body, attachments: [], replyTo: null });

  beforeEach(async () => {
    localStorage.clear();
    rejections.length = 0;
    process.on('unhandledRejection', onRejection);
    server = new MemoryServer();
    alice = server.addUser('alice', 'Alice A');
    bob = server.addUser('bob', 'Bob B');
    for (const name of ['Pact Club', 'Other Club']) {
      const id = await server.api(alice).createCommunity({ name, description: '', hue: 200 });
      const inv = await server.api(alice).createInvite(id, { maxUses: null, expiresInHours: null });
      await server.api(bob).joinCommunity(inv.code);
    }
    club = server.communities[0]?.id as string;
    other = server.communities[1]?.id as string;
    general = server.channels.find((c) => c.communityId === club)?.id as string;
  });
  afterEach(() => {
    process.off('unhandledRejection', onRejection);
    for (const s of stores.splice(0)) s.getState().reset();
  });

  it('a view that closed while it was loading leaves no live stream behind, and one that opened again has exactly one', async () => {
    const h = held(server.api(bob));
    const B = make(() => h.api);
    h.hold('listChannels');
    const first = B.getState().init();
    await flush();
    B.getState().dispose();
    const second = B.getState().init();
    await flush();
    h.release('listChannels');
    await Promise.all([first, second]);
    expect(server.subs.size).toBe(1);
    expect(server.typingSubs.size).toBe(1);
    expect(B.getState().activeChannelId).toBe(general);
    B.getState().dispose();
    expect(server.subs.size).toBe(0);
    expect(server.typingSubs.size).toBe(0);

    h.hold('listCommunities');
    const third = B.getState().init();
    await flush();
    B.getState().dispose();
    h.release('listCommunities');
    await third;
    expect(server.subs.size).toBe(0);
  });

  it('signing out while the list loads: the old account’s communities do not appear, and nothing starts for nobody', async () => {
    const h = held(server.api(bob));
    let signedIn = true;
    const B = make(() => {
      if (!signedIn) throw new CommunityError('not_allowed');
      return h.api;
    });
    h.hold('listCommunities');
    const loading = B.getState().init();
    await flush();
    B.getState().reset();
    signedIn = false;
    h.release('listCommunities');
    await loading;
    expect(B.getState()).toMatchObject({ communities: [], ready: false, activityOn: false, loadFailure: null });
    signedIn = true;
    await B.getState().startActivity(); // the next sign-in really subscribes
    expect(server.activitySubs.size).toBe(1);
  });

  it('a message (or an edit) that arrives live while the channel’s page is on its way is not wiped by that page', async () => {
    const old = await say('first');
    const h = held(server.api(bob));
    const B = make(() => h.api);
    await B.getState().init();
    h.hold('listMessages');
    const loading = B.getState().selectChannel(general);
    await flush();
    await say('while loading');
    await server.api(alice).editMessage(old.id, 'first, edited');
    h.release('listMessages');
    await loading;
    expect(B.getState().messages[general]?.map((m) => m.body)).toEqual(['first, edited', 'while loading']);
  });

  it('a late list of channels never opens a channel of the community you have left for another one', async () => {
    const h = held(server.api(bob));
    const B = make(() => h.api);
    await B.getState().init();
    h.hold('listChannels');
    const late = B.getState().refreshChannels();
    await flush();
    const arrive = h.later('listChannels');
    await B.getState().select(other);
    arrive();
    await late;
    await flush();
    const theirs = server.channels.find((c) => c.communityId === other)?.id;
    expect(B.getState()).toMatchObject({ activeId: other, activeChannelId: theirs });
  });

  it('being out of one community does not close the other one you have open since', async () => {
    const h = held(server.api(bob));
    const B = make(() => h.api);
    await B.getState().init();
    await server.api(bob).leaveCommunity(club);
    h.override.listMembers = () => Promise.resolve([]);
    h.hold('listCommunities');
    const late = B.getState().refreshMembers();
    await flush();
    delete h.override.listMembers;
    await B.getState().select(other);
    h.release('listCommunities');
    await late;
    await flush();
    expect(B.getState().activeId).toBe(other);
    expect(server.subs.size).toBe(1);
  });

  it('offline, live events do not turn into unhandled rejections', async () => {
    const h = held(server.api(bob));
    const B = make(() => h.api);
    await B.getState().init();
    const carol = server.addUser('carol', 'Carol C');
    const no = () => Promise.reject(new CommunityError('network'));
    Object.assign(h.override, { listMembers: no, listCommunities: no, getProfiles: no });
    const inv = await server.api(alice).createInvite(club, { maxUses: null, expiresInHours: null });
    await server.api(carol).joinCommunity(inv.code); // members-changed
    await server.api(carol).sendMessage({ communityId: club, channelId: general, body: 'hi', attachments: [], replyTo: null }); // an unknown author
    await expect(B.getState().refreshMembers()).resolves.toBeUndefined();
    await flush();
    expect(rejections).toEqual([]);
    expect(B.getState().activeId).toBe(club);
  });

  it('a message that was sent is sent, even when the names can’t be read (else it is sent twice)', async () => {
    const h = held(server.api(bob));
    h.override.getProfiles = () => Promise.reject(new CommunityError('network'));
    const B = make(() => h.api);
    await B.getState().init();
    await expect(B.getState().send('once', [])).resolves.toBeUndefined();
    expect(server.messages.map((m) => m.body)).toEqual(['once']);
  });

  it('unread counts read before you opened the channel don’t put its badge back while you are looking at it', async () => {
    await say('unread');
    const h = held(server.api(bob));
    h.hold('unreadCounts');
    const B = make(() => h.api);
    await B.getState().init();
    h.release('unreadCounts');
    await flush();
    expect(B.getState().unread).toEqual({});
  });

  it('picking a channel while the view re-reads the list on opening is not undone by it', async () => {
    const memes = (await server.api(alice).createChannel(club, 'memes', '')).id;
    const h = held(server.api(bob));
    const B = make(() => h.api);
    await B.getState().init();
    B.getState().dispose();
    h.hold('listCommunities');
    const again = B.getState().init();
    await flush();
    await B.getState().select(club);
    await B.getState().selectChannel(memes);
    h.release('listCommunities');
    await again;
    expect(B.getState()).toMatchObject({ activeId: club, activeChannelId: memes, loading: false });
    expect(server.subs.size).toBe(1);
  });

  it('a reply picked while the last message was on its way is kept', async () => {
    const target = await say('answer me');
    const h = held(server.api(bob));
    const B = make(() => h.api);
    await B.getState().init();
    h.hold('sendMessage');
    const sending = B.getState().send('unrelated', []);
    await flush();
    B.getState().setReplyTo(target);
    h.release('sendMessage');
    await sending;
    expect(B.getState().replyTo?.id).toBe(target.id);
  });

  it('an older page that no longer continues the list is not pasted onto it', async () => {
    for (let i = 0; i < 120; i++) await say(`m${i}`);
    const h = held(server.api(bob));
    const B = make(() => h.api);
    await B.getState().init();
    await B.getState().loadOlder();
    h.hold('listMessages');
    const late = B.getState().loadOlder(); // before m20
    await flush();
    const arrive = h.later('listMessages');
    await B.getState().selectChannel(general); // the list starts again from the newest page (m70…)
    arrive();
    await late;
    expect(B.getState().messages[general]?.[0]?.body).toBe('m70');
    expect(B.getState().hasMore[general]).toBe(true);
  });
});
