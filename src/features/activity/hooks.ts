import { useEffect, useMemo } from 'react';
import { useBlocksStore, useHiddenIds } from '@/features/blocks/hooks';
import { getCommunityApi } from '@/features/community/useCommunityStore';
import { isUserId } from '@/features/nowplaying/api';
import { useLocalNowStore } from '@/features/nowplaying/localNow';
import { trackedActivityApi } from '@/lib/analytics/apiTracking';
import { useFlag } from '@/lib/flags';
import { notify } from '@/lib/toast';
import { useAuthStore } from '@/store/useAuthStore';
import { useNavStore } from '@/store/useNavStore';
import { useNotificationStore } from '@/store/useNotificationStore';
import type { ActivityApi } from './api';
import { demoActivityApi } from './demo';
import { buildThreads, type Thread, unreadTotal } from './describe';
import { messagesWithout } from './hidden';
import { canonicalId, personInfo, usePeopleStore } from './people';
import { type ActivitySink, createActivityStore } from './store';
import { activityApiFor } from './supabaseApi';
import { ActivityError, type Engagement, NO_ENGAGEMENT, type Note, refKey, type SubjectRef } from './types';

/** Test / dev-harness override. Production never sets this. */
let override: ActivityApi | null = null;
export const setActivityApiForTesting = (api: ActivityApi | null) => {
  override = api;
};

/** The data layer for whoever is signed in, or null for a guest (a guest has no activity of their own). */
export function getActivityApi(): ActivityApi | null {
  if (override) return override;
  const user = useAuthStore.getState().user;
  return user ? trackedActivityApi(activityApiFor(user.id)) : null; // (counts what was done, never what it said — see lib/analytics/apiTracking)
}

/** Like `getActivityApi`, but rejects when there is no account — for the writes that need one. */
export function requireActivityApi(): ActivityApi {
  const api = getActivityApi();
  if (!api) throw new ActivityError('not_signed_in');
  return api;
}

/** A person's name for a notice: what we know, or one lookup of their profile. */
async function nameOf(id: string): Promise<string> {
  if (!personInfo(id).known) await usePeopleStore.getState().load([id]);
  return personInfo(id).name;
}

/** The people in my communities — who the Home feed is about. */
async function peersOf(): Promise<string[]> {
  const api = getCommunityApi();
  const communities = await api.listCommunities();
  const lists = await Promise.all(communities.slice(0, 12).map((c) => api.listMembers(c.id).catch(() => null)));
  // (not one of them could be read: that is a failure, asked again with the next look at the feed — not "nobody", which is kept for the session)
  if (lists.length > 0 && lists.every((l) => l === null)) throw new ActivityError('network');
  const mine = api.me;
  return [...new Set(lists.flatMap((l) => l ?? []).map((m) => m.userId))].filter((id) => id !== mine && isUserId(id)).slice(0, 200);
}

/** The app's notification centre and toasts, as the activity store sees them. */
const sink: ActivitySink = {
  notice: (n) => useNotificationStore.getState().upsert(n.key, { title: n.title, body: n.body, kind: 'chat', link: { section: 'chat', sub: n.sub } }),
  resolve: (prefix) => useNotificationStore.getState().markReadByKey(prefix),
  // someone I just muted or blocked: what they already sent leaves the bell too
  dismiss: (prefix) => {
    const { notifications, dismiss } = useNotificationStore.getState();
    for (const n of notifications) if (n.key?.startsWith(prefix)) dismiss(n.id);
  },
  toast: ({ title, body, sub }) => notify.action(title, 'Open', () => useNavStore.getState().go('chat', sub), body),
};

/** Everyone's notes, hearts, comments and activity messages (see store.ts). People I muted or blocked never reach it (features/blocks). */
export const useActivityStore = createActivityStore(getActivityApi, {
  demo: demoActivityApi,
  names: nameOf,
  peers: peersOf,
  sink,
  hidden: () => useBlocksStore.getState().hidden,
});

const myId = (s: { user: { id: string } | null }) => s.user?.id ?? null;

/**
 * Keep activity live for the whole signed-in app (mount once, in AppShell): messages arrive in the bell and as an unread badge, my
 * note is known, expired notes are dropped. Starts on sign-in; stops and forgets everything on sign-out or when another account signs in.
 * Also remembers the songs this browser plays (this session only) so one can be picked for a note.
 */
export function useActivityBackground(): void {
  const userId = useAuthStore((s) => (s.status === 'signedIn' ? myId(s) : null));
  // Switched off by the owner (lib/flags): the inbox stream and the polls never start (or stop when it goes off): nothing is asked of the server.
  const on = useFlag('activity');
  useEffect(() => {
    const store = useActivityStore.getState();
    store.reset();
    usePeopleStore.getState().reset();
    // The mute / block list goes with the account like everything else, and is read first: whenever it changes, what the store holds about
    // someone newly on it goes at once (and comes back, read afresh once the server has let go of them, when they are taken off).
    const blocks = useBlocksStore.getState();
    blocks.reset();
    const stopHiding = useBlocksStore.subscribe((s, prev) => {
      if (s.hidden !== prev.hidden) useActivityStore.getState().hiddenChanged();
      if (s.settled !== prev.settled) useActivityStore.getState().hiddenSettled();
    });
    if (userId) {
      void blocks.load();
      if (on) void store.start();
    }
    // (leaving — hot reload, a test, the shell going away — closes the inbox stream and stops the polls)
    return () => {
      stopHiding();
      useActivityStore.getState().reset();
      useBlocksStore.getState().reset();
    };
  }, [userId, on]);

  useEffect(() => {
    if (!userId || !on) return;
    const note = () => {
      const local = useLocalNowStore.getState().now;
      if (local?.playing) useActivityStore.getState().noteRecent(local.track);
    };
    note();
    return useLocalNowStore.subscribe(note);
  }, [userId, on]);
}

/**
 * The current note of `userId` (null when none, or when it has expired). Registers interest while mounted, so the feed — the one
 * place notes of other people come from — is loaded once for the whole page, not once per avatar. Accepts the simulated "me".
 */
export function useNote(userId: string | null | undefined): Note | null {
  const id = canonicalId(userId);
  const note = useActivityStore((s) => (id ? s.notes[id] : undefined));
  const hidden = useHiddenIds();
  // Switched off by the owner (lib/flags): no notes anywhere, and nothing is loaded for them
  const on = useFlag('activity');
  useEffect(() => (id && on ? useActivityStore.getState().watchNote(id) : undefined), [id, on]);
  if (!on) return null;
  // (someone I muted or blocked has no note for me: the store already dropped it; this is the second lock)
  if (id && hidden.has(id)) return null;
  return note && Date.parse(note.expiresAt) > Date.now() ? note : null;
}

/** Hearts and comment counts of a subject; `NO_ENGAGEMENT` until fetched. Registers interest while mounted (batched, cached). */
export function useEngagement(ref: SubjectRef | null): Engagement {
  const k = ref ? refKey(ref) : '';
  const e = useActivityStore((s) => (k ? s.engagement[k] : undefined));
  // biome-ignore lint/correctness/useExhaustiveDependencies: the key identifies the subject
  useEffect(() => (ref ? useActivityStore.getState().watchEngagement(ref) : undefined), [k]);
  return e ?? NO_ENGAGEMENT;
}

/** The signed-in account's id, or null. */
export const useMyId = (): string | null => useAuthStore(myId);

/** Unread activity messages (for the Chat badge). */
export function useUnreadActivity(): number {
  const me = useMyId();
  const messages = useActivityStore((s) => s.messages);
  const hidden = useHiddenIds();
  return useMemo(() => (me ? unreadTotal(messagesWithout(messages, me, hidden), me) : 0), [messages, me, hidden]);
}

/** One thread per person, most recent first. */
export function useThreads(): Thread[] {
  const me = useMyId();
  const messages = useActivityStore((s) => s.messages);
  const hidden = useHiddenIds();
  return useMemo(() => (me ? buildThreads(messagesWithout(messages, me, hidden), me) : []), [messages, me, hidden]);
}
