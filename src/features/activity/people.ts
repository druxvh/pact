/**
 * Who someone is, for the Activity UI: a name and a picture for an account id (or a simulated person's id).
 *
 * Order of lookup: me → the simulated people (`useUserStore`) → what the Communities store already loaded → one batched lookup of
 * the profile (people who share a community with me are readable; anyone else stays "Someone" — their note is still shown).
 * Everything is cleaned again before it is shown.
 */
import { useEffect, useMemo } from 'react';
import { create } from 'zustand';
import { useHiddenIds } from '@/features/blocks/hooks';
import { getCommunityApi, useCommunityStore } from '@/features/community/useCommunityStore';
import { isUserId } from '@/features/nowplaying/api';
import { cleanText } from '@/features/nowplaying/track';
import { connectivity } from '@/lib/offline';
import { failureKind, retryDelay } from '@/lib/retry';
import type { SocialLink } from '@/lib/socialLinks';
import { useAuthStore } from '@/store/useAuthStore';
import { ME_ID, useUserStore } from '@/store/useUserStore';

/** What the rest of a profile adds (for a hover card): what they do, a bio, their links. Only people whose profile we may read have them. */
type ProfileExtras = { designation?: string; bio?: string; links?: SocialLink[] };

export type PersonInfo = { id: string; name: string; username?: string; avatarUrl?: string; known: boolean } & ProfileExtras;
type Cached = { name: string; username?: string; avatarUrl?: string } & ProfileExtras;

type PeopleState = {
  people: Record<string, Cached>;
  /** Accounts we asked about and the answer was "not readable" (a stranger's profile is not): their name stays unknown. Final for the session. */
  failed: Record<string, true>;
  /** Accounts whose lookup could not be made (offline, a server error): not final — they are asked for again, with a growing pause, and when the connection is back. */
  deferred: Record<string, true>;
  /** Look these accounts up (batched, once each). Never throws. */
  ensure(ids: readonly string[]): void;
  /** Look them up now and wait for the answer. Never throws. */
  load(ids: readonly string[]): Promise<void>;
  reset(): void;
};

const BATCH_MS = 40;
const asked = new Set<string>();
let queue = new Set<string>();
let timer: ReturnType<typeof setTimeout> | undefined;
/** Accounts whose lookup failed for a reason that may pass, and how many lookups in a row have failed (the pause before the next grows with it). */
const deferredIds = new Set<string>();
let failures = 0;
/** Bumped by `reset`: an answer asked for by the account before this one is not about what this one may read. */
let era = 0;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let offNet: (() => void) | null = null;

function stopRetrying() {
  clearTimeout(retryTimer);
  retryTimer = undefined;
  offNet?.();
  offNet = null;
}

export const usePeopleStore = create<PeopleState>((set, get) => {
  /** Ask again for the accounts that could not be looked up — now if the page is showing, else when it next is checked. */
  function retryDeferred() {
    retryTimer = undefined;
    const ids = [...deferredIds].filter((id) => !get().people[id]);
    if (ids.length === 0) {
      stopRetrying();
      return;
    }
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      retryTimer = setTimeout(retryDeferred, retryDelay('network', Math.max(1, failures)));
      return;
    }
    void get().load(ids);
  }

  /** One lookup failed: keep what we know, and try again later (and straight away when the connection comes back). */
  function lookupFailed(err: unknown) {
    failures += 1;
    clearTimeout(retryTimer);
    retryTimer = setTimeout(retryDeferred, retryDelay(failureKind(err), failures));
    offNet ??= connectivity.onBackOnline(() => {
      clearTimeout(retryTimer);
      retryTimer = undefined;
      retryDeferred();
    });
  }

  return {
    people: {},
    failed: {},
    deferred: {},

    async load(ids) {
      const batch = [...new Set(ids)].filter((id) => isUserId(id) && !get().people[id]).slice(0, 100);
      if (batch.length === 0) return;
      for (const id of batch) asked.add(id);
      const mine = era;
      try {
        const found = await getCommunityApi().getProfiles(batch);
        if (mine !== era) return;
        const got = new Set(found.map((p) => p.id));
        failures = 0;
        for (const id of batch) deferredIds.delete(id);
        if (deferredIds.size === 0) stopRetrying();
        else if (retryTimer === undefined) retryTimer = setTimeout(retryDeferred, BATCH_MS); // (more than one batch of them: the rest are asked for next)
        set((s) => {
          const deferred = { ...s.deferred };
          for (const id of batch) delete deferred[id];
          return {
            people: {
              ...s.people,
              ...Object.fromEntries(
                found.map((p) => [
                  p.id,
                  {
                    name: cleanText(p.displayName, 60) || cleanText(p.username, 60) || 'Someone',
                    username: cleanText(p.username, 30) || undefined,
                    avatarUrl: p.avatarUrl,
                    designation: p.designation || undefined,
                    bio: p.bio || undefined,
                    links: p.links,
                  },
                ]),
              ),
            },
            // asked and answered, and they are not in the answer: a stranger — not readable, for good
            failed: { ...s.failed, ...Object.fromEntries(batch.filter((id) => !got.has(id)).map((id) => [id, true as const])) },
            deferred,
          };
        });
      } catch (err) {
        if (mine !== era) return;
        // The question could not be asked (offline, a server error, an expired session): nothing is known about these people yet, and
        // what we already know stays. They are not "unreadable" — that would hide them until the page is reloaded — but asked again.
        for (const id of batch) deferredIds.add(id);
        set((s) => ({ deferred: { ...s.deferred, ...Object.fromEntries(batch.map((id) => [id, true as const])) } }));
        lookupFailed(err);
      }
    },

    ensure(ids) {
      for (const id of ids) if (isUserId(id) && !asked.has(id) && !get().people[id]) queue.add(id);
      if (queue.size === 0 || timer) return;
      timer = setTimeout(() => {
        timer = undefined;
        const batch = [...queue].slice(0, 100);
        queue = new Set([...queue].slice(100));
        void get().load(batch);
        if (queue.size > 0) get().ensure([]);
      }, BATCH_MS);
    },

    reset() {
      era++;
      asked.clear();
      queue = new Set();
      clearTimeout(timer);
      timer = undefined;
      deferredIds.clear();
      failures = 0;
      stopRetrying();
      set({ people: {}, failed: {}, deferred: {} });
    },
  };
});

/** My own account id (the signed-in user), or null. */
export const myAccountId = (): string | null => useAuthStore.getState().user?.id ?? null;

/** The local "me" has two ids: `ME_ID` in the simulated parts of the app, the account id in everything real. Real ones win. */
export const canonicalId = (id: string | null | undefined): string | null => (id === ME_ID ? myAccountId() : (id ?? null));

type Sources = {
  myId: string | null;
  me: { displayName: string; username: string; avatarUrl?: string };
  teammates: ReadonlyArray<{ id: string; displayName: string; username: string; avatarUrl?: string }>;
  community: Record<string, ({ displayName: string; username: string; avatarUrl?: string } & ProfileExtras) | undefined>;
  cached: Record<string, Cached>;
};

function resolve(id: string, s: Sources): PersonInfo {
  if (id === ME_ID || id === s.myId) {
    return { id, name: cleanText(s.me.displayName, 60) || 'You', username: s.me.username, avatarUrl: s.me.avatarUrl, known: true };
  }
  const demo = s.teammates.find((t) => t.id === id);
  if (demo) return { id, name: demo.displayName || demo.username, username: demo.username, avatarUrl: demo.avatarUrl, known: true };
  const c = s.community[id];
  if (c) {
    return {
      id,
      name: cleanText(c.displayName || c.username, 60) || 'Someone',
      username: c.username,
      avatarUrl: c.avatarUrl,
      designation: c.designation || undefined,
      bio: c.bio,
      links: c.links,
      known: true,
    };
  }
  const cached = s.cached[id];
  return cached ? { id, ...cached, known: true } : { id, name: 'Someone', known: false };
}

/** Resolve without subscribing (for notices and tests). */
export function personInfo(id: string): PersonInfo {
  const user = useUserStore.getState();
  return resolve(id, {
    myId: myAccountId(),
    me: user.currentUser,
    teammates: user.teammates,
    community: useCommunityStore.getState().profiles,
    cached: usePeopleStore.getState().people,
  });
}

/** Hook form: re-renders when the lookup lands (it listens to this person's entries only, not to every profile). */
export function usePerson(id: string | null | undefined): PersonInfo {
  const key = id ?? '';
  const cached = usePeopleStore((s) => s.people[key]);
  const community = useCommunityStore((s) => s.profiles[key]);
  const me = useUserStore((s) => s.currentUser);
  const teammates = useUserStore((s) => s.teammates);
  const myId = useAuthStore((s) => s.user?.id ?? null);
  useEffect(() => {
    if (key) usePeopleStore.getState().ensure([key]);
  }, [key]);
  if (!key) return { id: '', name: 'Someone', known: false };
  return resolve(key, { myId, me, teammates, community: community ? { [key]: community } : {}, cached: cached ? { [key]: cached } : {} });
}

/**
 * Which of these accounts can be named — me, a simulated friend, someone whose profile we may read — and whether lookups are still
 * on their way. A note from someone we can't name (a stranger who shows notes to "everyone": their profile isn't readable) is not
 * shown by the feed: no "Unknown" cards. Neither is anyone I muted or blocked (features/blocks): they are never "known" here, so whatever
 * a feed is handed about them is not drawn.
 */
export function useResolvedOwners(ids: readonly string[]): { known: ReadonlySet<string>; pending: boolean } {
  const hidden = useHiddenIds();
  const cached = usePeopleStore((s) => s.people);
  const failed = usePeopleStore((s) => s.failed);
  const deferred = usePeopleStore((s) => s.deferred);
  const community = useCommunityStore((s) => s.profiles);
  const me = useUserStore((s) => s.currentUser);
  const teammates = useUserStore((s) => s.teammates);
  const myId = useAuthStore((s) => s.user?.id ?? null);
  // a stable list (re-created only when the set of ids changes), so callers can pass a fresh array every render
  const key = [...new Set(ids)].sort().join(',');
  const list = useMemo(() => (key ? key.split(',') : []), [key]);
  useEffect(() => {
    usePeopleStore.getState().ensure(list);
  }, [list]);
  return useMemo(() => {
    const known = new Set<string>();
    let pending = false;
    for (const id of list) {
      if (hidden.has(id)) continue;
      if (resolve(id, { myId, me, teammates, community, cached }).known) known.add(id);
      else if (isUserId(id) && !failed[id] && !deferred[id]) pending = true; // (a lookup that could not be made is retried, but is not waited for)
    }
    return { known, pending };
  }, [list, cached, failed, deferred, community, me, teammates, myId, hidden]);
}
