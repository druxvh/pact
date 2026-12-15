import { type ComponentType, Suspense, useEffect, useState } from 'react';
import { AppShell } from '@/app/AppShell';
import { needsAccount, SECTION_BY_ID } from '@/app/routes';
import { SignInGate } from '@/app/SignIn';
import { createSectionLoader } from '@/app/sectionLoader';
import { PageSkeleton } from '@/components/skeletons/PageSkeleton';
import { useAuthStore } from '@/store/useAuthStore';
import { type Section, useNavStore } from '@/store/useNavStore';

/**
 * Each section is its own chunk so the new tab paints fast; the rest are
 * prefetched when the browser is idle so navigation is instant.
 */
const loaders: Record<Section, () => Promise<{ default: ComponentType }>> = {
  home: () => import('@/features/home/HomeView').then((m) => ({ default: m.HomeView })),
  notes: () => import('@/features/notes/NotesView').then((m) => ({ default: m.NotesView })),
  kanban: () => import('@/features/kanban/KanbanView').then((m) => ({ default: m.KanbanView })),
  timer: () => import('@/features/timer/TimerView').then((m) => ({ default: m.TimerView })),
  tools: () => import('@/features/tools/ToolsView').then((m) => ({ default: m.ToolsView })),
  discover: () => import('@/features/discover/DiscoverView').then((m) => ({ default: m.DiscoverView })),
  chat: () => import('@/features/chat/ChatView').then((m) => ({ default: m.ChatView })),
  party: () => import('@/features/party/PartyView').then((m) => ({ default: m.PartyView })),
  settings: () => import('@/features/settings/SettingsView').then((m) => ({ default: m.SettingsView })),
  // the owner's dashboard: not prefetched below (nobody else ever needs it); it checks for itself that the account may see it
  admin: () => import('@/features/admin/AdminView').then((m) => ({ default: m.AdminView })),
};

const sections = createSectionLoader(loaders);

/** Starts fetching a page's chunk (the one being opened is started from main.tsx, while React builds the shell). */
export const loadSection = sections.load;

/**
 * The view of a section, or null while its chunk is still on its way. This is deliberately not `React.lazy`: a lazy view that suspends shows
 * its fallback and then — however quickly the chunk arrives, even from a prefetch — React holds the real page back until the fallback has been
 * up for 300 ms (it throttles Suspense reveals). Here the arrival is an ordinary state update, which renders at once, and a section that was
 * prefetched while the browser was idle is on screen with no loading state at all.
 */
function useSectionView(section: Section): ComponentType | null {
  const [, setArrivals] = useState(0);
  const [failure, setFailure] = useState<{ section: Section; error: unknown } | null>(null);
  useEffect(() => {
    if (sections.peek(section)) return;
    let alive = true;
    sections.load(section).then(
      () => alive && setArrivals((n) => n + 1),
      (error: unknown) => alive && setFailure({ section, error }),
    );
    return () => {
      alive = false;
      setFailure(null); // coming back to this section tries the fetch again
    };
  }, [section]);
  // thrown into the shell's ErrorBoundary (which explains a stale chunk and offers a reload), as a failed lazy import was
  if (failure?.section === section) throw failure.error;
  return sections.peek(section);
}

/** The loading state is the page's own shape, so nothing jumps when the real view arrives. */
function ViewFallback({ section }: { section: Section }) {
  return <PageSkeleton section={section} label={SECTION_BY_ID[section].label} />;
}

export default function App() {
  const section = useNavStore((s) => s.section);
  const View = useSectionView(section);
  const status = useAuthStore((s) => s.status);
  // (the admin page decides for itself — it never shows a sign-in prompt: to anyone it isn't for, it is simply not there)
  const locked = needsAccount(section) && status !== 'signedIn' && section !== 'admin';

  useEffect(() => {
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback;
    const prefetch = () => {
      for (const id of Object.keys(loaders) as Section[]) if (id !== 'admin') loadSection(id).catch(() => {});
    };
    if (idle) idle(prefetch);
    else window.setTimeout(prefetch, 1500);
  }, []);

  return (
    <AppShell>
      {locked ? (
        // A stored session is still being checked → don't flash the sign-in prompt at someone who's already signed in.
        status === 'loading' ? (
          <ViewFallback section={section} />
        ) : (
          <SignInGate section={section} />
        )
      ) : (
        // (the Suspense is for anything lazy inside a view; the view itself no longer suspends)
        <Suspense fallback={<ViewFallback section={section} />}>{View ? <View /> : <ViewFallback section={section} />}</Suspense>
      )}
    </AppShell>
  );
}
