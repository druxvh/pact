/**
 * Where pact's usage events come from: one module that LISTENS — to the router, the stores, the window — so the features themselves
 * stay untouched. (Where nothing observable exists, a feature calls `track()` itself: the search box, quick capture, Now playing, the
 * error boundary, VibeParty; and the two backends are wrapped in `apiTracking.ts`.)
 *
 * The rules that keep the numbers honest:
 *   • A change that arrives from ANOTHER pact tab (a `storage` event rehydrating a persisted store) is not something this tab's person
 *     did: it is ignored, so a setting changed once is counted once, not once per open tab.
 *   • "Created" means created now: a note or task that appears with an old `createdAt` came from a sync, an import or an undo. A
 *     handful at once (a sample workspace, a backup) is not counted at all.
 *   • Looking is counted only while the page is visible: tabs the browser restored in the background never opened anything.
 *   • A control that fires many changes while you drag it (the wallpaper colour) is counted once, when it settles.
 *   • Values come from the registries (sections, tools, styles, effects, home layouts, the search box's groups) — never from text.
 */

import { useChatStore } from '@/features/chat/store';
import { presetOf, useHomeLayoutStore } from '@/features/home/layout';
import { useHomeStore } from '@/features/home/store';
import { useKanbanStore } from '@/features/kanban/store';
import { useNotesStore } from '@/features/notes/store';
import { wasGeneratedHere } from '@/features/party/roomCode';
import { usePartyStore } from '@/features/party/store';
import { useTimerStore } from '@/features/timer/store';
import { TOOLS } from '@/features/tools/registry';
import { tourSteps } from '@/features/tour/logic';
import { useTourStore } from '@/features/tour/store';
import { useProfileSync } from '@/lib/supabase/profile';
import { useAppearanceStore } from '@/store/useAppearanceStore';
import { useAuthStore } from '@/store/useAuthStore';
import { type Section, useNavStore } from '@/store/useNavStore';
import { useThemeStore } from '@/store/useThemeStore';
import { useUiStore } from '@/store/useUiStore';
import { ME_ID, useUserStore } from '@/store/useUserStore';
import { createErrorReporter, installErrorReporting } from './errors';
import { type EventProps, focusBucket } from './events';
import { consumeExtensionNote } from './extEvents';
import { track } from './index';
import { usageNoticeSeen, useUsageNoticeStore } from './noticeState';
import type { Analytics } from './queue';

type Emit = Analytics['track'];
type Subscribable<S> = { subscribe: (listener: (state: S, prev: S) => void) => () => void };

/** A new note or task is "created now" when it appeared this recently. */
const FRESH_MS = 15_000;
/** More than this many at once is an import, a sample workspace or a restore. */
const MAX_AT_ONCE = 3;
/** Someone who opened the sign-in card or started a sign-in this recently, and then became signed in, signed in. */
const SIGN_IN_WINDOW_MS = 10 * 60_000;
const SETTLE_MS = 1500;

const pagesStarted = new WeakSet<object>();

export type InstrumentDeps = {
  emit?: Emit;
  doc?: Document;
  win?: Window;
  now?: () => number;
  /** Identifies this page load: `app_open` is counted once per page however often this starts (React StrictMode runs effects twice). */
  page?: object;
  /** Pick up the service worker's install / update note. */
  extensionNote?: boolean;
};

const providerOf = (p: string | null | undefined): EventProps<'sign_in'>['provider'] => (p === 'github' || p === 'google' || p === 'email' ? p : 'other');

/** Notes / tasks that are new in `next` and were created just now. Cheap when nothing was added (the common case). */
function createdNow<T extends { id: string; createdAt: string }>(next: readonly T[], prev: readonly T[], now: number): T[] {
  if (next.length <= prev.length) return [];
  const known = new Set(prev.map((x) => x.id));
  return next.filter((x) => !known.has(x.id) && now - Date.parse(x.createdAt) < FRESH_MS);
}

export function startInstrumentation(deps: InstrumentDeps = {}): () => void {
  const send: Emit = deps.emit ?? track;
  // counting must never be the reason something breaks: even a throwing sender is swallowed
  const emit: Emit = ((...args: Parameters<Emit>) => {
    try {
      (send as (...a: unknown[]) => void)(...args);
    } catch {
      /* ignore */
    }
  }) as Emit;
  const doc = deps.doc ?? document;
  const win = deps.win ?? window;
  const now = deps.now ?? Date.now;
  const page = deps.page ?? win;
  const visible = () => doc.visibilityState !== 'hidden';

  const stops: Array<() => void> = [];
  const timers = new Map<string, ReturnType<typeof setTimeout>>();

  /** Runs `fn` once, now if the page is visible, otherwise the first time it becomes visible. */
  const whenVisible = (fn: () => void) => {
    if (visible()) return fn();
    const on = () => {
      if (!visible()) return;
      doc.removeEventListener('visibilitychange', on);
      fn();
    };
    doc.addEventListener('visibilitychange', on);
    stops.push(() => doc.removeEventListener('visibilitychange', on));
  };

  /** Count `fn` once things have been quiet for a moment (a colour picker fires on every drag). */
  const settle = (key: string, fn: () => void) => {
    clearTimeout(timers.get(key));
    timers.set(
      key,
      setTimeout(() => {
        timers.delete(key);
        fn();
      }, SETTLE_MS),
    );
  };

  // A persisted store that another pact tab changed is rehydrated from a `storage` event, synchronously, inside that event's dispatch;
  // a capture-phase listener runs first and raises this flag for the dispatch.
  let fromStorage = false;
  const onStorage = () => {
    fromStorage = true;
    setTimeout(() => {
      fromStorage = false;
    }, 0);
  };
  win.addEventListener('storage', onStorage, true);
  stops.push(() => win.removeEventListener('storage', onStorage, true));

  /** Listen to a store, skipping changes that came from another tab. */
  const watch = <S>(store: Subscribable<S>, fn: (state: S, prev: S) => void) => {
    stops.push(
      store.subscribe((state, prev) => {
        if (fromStorage) return;
        try {
          fn(state, prev);
        } catch {
          /* counting must never break a store update */
        }
      }),
    );
  };

  // ── the page: opened, and which section is being looked at ──
  const route = (section: Section, sub: string | null, prev: { section: Section; sub: string | null } | null) => {
    if (section !== prev?.section) {
      if (section !== 'admin') emit('section_view', { section }); // the owner's own dashboard isn't usage
      if (section === 'discover') emit('discover_opened');
    }
    if (section === 'tools' && sub && sub !== prev?.sub && TOOLS.some((t) => t.id === sub)) emit('tool_used', { tool: sub });
    if (section === 'discover' && sub && sub !== prev?.sub) emit('article_opened');
  };
  if (!pagesStarted.has(page)) {
    pagesStarted.add(page);
    whenVisible(() => {
      emit('app_open');
      const { section, sub } = useNavStore.getState();
      route(section, sub, null);
    });
  }
  watch(useNavStore, (s, prev) => {
    if (!visible()) return; // a hash change in a background tab is nobody looking
    route(s.section, s.sub, { section: prev.section, sub: prev.sub });
  });

  // ── signing in and out ──
  let signInIntentAt = Number.NEGATIVE_INFINITY;
  watch(useAuthStore, (s, prev) => {
    if (s.signingIn && !prev.signingIn) signInIntentAt = now();
    // 'loading' → 'signedIn' is a stored session coming back, not a sign-in
    if (prev.status === 'guest' && s.status === 'signedIn' && now() - signInIntentAt < SIGN_IN_WINDOW_MS)
      emit('sign_in', { provider: providerOf(s.user?.provider) });
    if (prev.status === 'signedIn' && s.status === 'guest' && visible()) emit('sign_out');
  });
  watch(useUiStore, (s, prev) => {
    if (s.signInOpen && !prev.signInOpen) signInIntentAt = now();
    if (s.cameraOpen && !prev.cameraOpen) emit('camera_opened');
  });

  // ── first run ──
  watch(useUserStore, (s, prev) => {
    // the welcome form, finished — not the account's flag arriving from the server (that happens before the profile counts as ready)
    if (!prev.onboarded && s.onboarded && useProfileSync.getState().ready && useAuthStore.getState().status === 'signedIn') emit('onboarding_done');
  });
  watch(useTourStore, (s, prev) => {
    if (!prev.active || s.active) return;
    const last = tourSteps(prev.kind, { mod: '', captureKeys: [] }).length - 1;
    emit(prev.index >= last ? 'tour_done' : 'tour_skipped');
  });

  // ── the work ──
  watch(useNotesStore, (s, prev) => {
    const made = createdNow(s.notes, prev.notes, now());
    if (made.length > 0 && made.length <= MAX_AT_ONCE) for (let i = 0; i < made.length; i++) emit('note_created');
  });
  watch(useKanbanStore, (s, prev) => {
    if (s.tasks === prev.tasks) return;
    const made = createdNow(s.tasks, prev.tasks, now());
    if (made.length > 0 && made.length <= MAX_AT_ONCE) for (let i = 0; i < made.length; i++) emit('task_created');
    const before = new Map(prev.tasks.map((t) => [t.id, t.columnId]));
    let finished = 0;
    for (const t of s.tasks) if (t.columnId === 'done' && before.has(t.id) && before.get(t.id) !== 'done') finished++;
    if (finished > 0 && finished <= MAX_AT_ONCE) for (let i = 0; i < finished; i++) emit('task_done');
  });
  watch(useTimerStore, (s, prev) => {
    if (prev.status === 'idle' && s.status === 'running' && s.phase === 'focus') emit('focus_started');
    const done = s.lastCompleted;
    if (done && done.id !== prev.lastCompleted?.id && done.phase === 'focus') {
      emit('focus_completed', { minutes_bucket: focusBucket(s.sessions.find((x) => x.id === done.id)?.minutes ?? s.durations.focus) });
    }
  });
  watch(useHomeStore, (s, prev) => {
    if (s.pinned.length === prev.pinned.length + 1) emit('shortcut_added'); // the starter set adds eight at once: not counted
  });
  watch(usePartyStore, (s, prev) => {
    // a room that is new to this person's recent list: one that opened from a code made here is a party they started, any other they joined
    const top = s.recent[0];
    if (top && top.code !== prev.recent[0]?.code && !prev.recent.some((r) => r.code === top.code))
      emit(wasGeneratedHere(top.code) ? 'vibeparty_created' : 'vibeparty_joined');
  });
  watch(useChatStore, (s, prev) => {
    const last = s.messages.at(-1);
    if (last && last.id !== prev.messages.at(-1)?.id && last.senderId === ME_ID && now() - Date.parse(last.createdAt) < FRESH_MS)
      emit('message_sent', { surface: 'chat' });
  });

  // ── look and feel ──
  watch(useAppearanceStore, (s, prev) => {
    if (s.style !== prev.style) emit('style_changed', { style: s.style });
    else if (s.radius !== prev.radius) emit('roundness_changed', { radius: s.radius }); // picking a style also sets its roundness: that's the style
    if (s.omniEffect !== prev.omniEffect) emit('effect_changed', { effect: s.omniEffect });
    if (s.wallpaper !== prev.wallpaper) settle('wallpaper', () => emit('wallpaper_changed', { kind: useAppearanceStore.getState().wallpaper.kind }));
  });
  watch(useThemeStore, (s, prev) => {
    if (s.mode !== prev.mode) emit('theme_changed', { mode: s.mode });
  });
  watch(useHomeLayoutStore, (s, prev) => {
    if (s.layout === prev.layout) return;
    const was = presetOf(prev.layout);
    if (presetOf(s.layout) !== was) settle('layout', () => emit('home_layout_changed', { preset: presetOf(useHomeLayoutStore.getState().layout) }));
  });

  // ── trouble ──
  stops.push(installErrorReporting(createErrorReporter(emit), win));

  // ── the extension's own install / update ──
  // (Counting only starts once the first-run notice has been shown — ./notice.ts — so on a brand-new install the note is kept until then:
  // consuming it earlier would delete it and the count with it. A test that injects its own `emit` has no notice to wait for.)
  if (deps.extensionNote !== false) {
    const consume = () => void consumeExtensionNote((name) => emit(name));
    if (deps.emit || usageNoticeSeen()) consume();
    else {
      const stop = useUsageNoticeStore.subscribe((s) => {
        if (s.seenAt <= 0) return;
        stop();
        consume();
      });
      stops.push(stop);
    }
  }

  return () => {
    for (const stop of stops.splice(0)) stop();
    for (const t of timers.values()) clearTimeout(t);
    timers.clear();
  };
}
