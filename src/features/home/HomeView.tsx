import { PencilRuler, SlidersHorizontal } from 'lucide-react';
import { motion } from 'motion/react';
import { useRef } from 'react';
import { Button, EmptyState, IconButton, Kbd } from '@/components/ui';
import { ActivityDock } from '@/features/activity/ActivityDock';
import { activityFeedVisible } from '@/features/activity/feedPref';
import { Clock } from '@/features/home/Clock';
import { useEditor } from '@/features/home/canvas/editor';
import { useCustomHome, useHomeCanvasStore } from '@/features/home/canvas/store';
import { GrindDayBar } from '@/features/home/GrindDayBar';
import { useHomeLayoutStore } from '@/features/home/layout';
import { OmniSearch } from '@/features/home/OmniSearch';
import { ShortcutGrid, useHomeLinks } from '@/features/home/ShortcutGrid';
import { HomeWidgets, useVisibleWidgets } from '@/features/home/widgets/HomeWidgets';
import { cn } from '@/lib/cn';
import { useFlag } from '@/lib/flags';
import { modCombo, useHotkeys } from '@/lib/hotkeys';
import { lazyComponent } from '@/lib/lazyComponent';
import { fadeUp, stagger } from '@/lib/motion';
import { selectSignedIn, useAuthStore } from '@/store/useAuthStore';
import { useNavStore } from '@/store/useNavStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useUiStore } from '@/store/useUiStore';

// The custom Home and its editor are only fetched by people who use them; for them, as early as this module.
const HomeCanvas = lazyComponent(() => import('@/features/home/canvas/HomeCanvas'));
if (useHomeCanvasStore.getState().mode === 'custom') void HomeCanvas.preload().catch(() => {});

/** Opens the editor of the custom Home (starting it from the page as it is now, the first time). Signed-in people only, like Settings. */
export const customiseHome = (): void => useEditor.getState().start({ panel: 'widgets' });

export function HomeView() {
  const custom = useCustomHome();
  const signedIn = useAuthStore(selectSignedIn);
  const editing = useEditor((s) => s.open) && custom;
  const overlay = useUiStore((s) => s.paletteOpen || s.shortcutsOpen || s.captureOpen || s.cameraOpen);
  useHotkeys([{ keys: 'e', enabled: signedIn && !editing && !overlay, handler: customiseHome }]);
  return (
    // The frame holds the page (which scrolls on its own) and, over it, the Activity handle and sheet — which are not part of what scrolls.
    // `overflow-clip`: the sheet waits just below the bottom edge, and a clip (unlike `hidden`) can never be scrolled by a stray focus().
    <div className="group/home relative h-full overflow-clip">
      {custom ? <CustomHome editing={editing} /> : <SimpleHome />}
      {signedIn && !editing && (
        <IconButton
          label="Customise Home"
          shortcut="E"
          side="left"
          size="icon-sm"
          onClick={customiseHome}
          className="absolute bottom-1 right-2 z-10 text-muted-foreground opacity-50 transition-opacity hover:opacity-100 focus-visible:opacity-100 group-hover/home:opacity-80"
        >
          <PencilRuler />
        </IconButton>
      )}
    </div>
  );
}

function CustomHome({ editing }: { editing: boolean }) {
  const layout = useHomeLayoutStore((s) => s.layout);
  const activityPref = useSettingsStore((s) => s.activityFeed);
  const activityOn = useFlag('activity');
  const showActivity = !editing && activityOn && activityFeedVisible(activityPref, layout);
  const scroller = useRef<HTMLDivElement>(null);
  return (
    <>
      <HomeCanvas scroller={scroller} className={showActivity ? 'h-[calc(100%-2.25rem)]' : 'h-full'} />
      {showActivity && <ActivityDock scroller={scroller} />}
    </>
  );
}

function SimpleHome() {
  const { tiles, top, links, ready } = useHomeLinks();
  const layout = useHomeLayoutStore((s) => s.layout);
  const showGreeting = useSettingsStore((s) => s.showGreeting);
  const go = useNavStore((s) => s.go);
  const signedIn = useAuthStore(selectSignedIn);
  const widgetCount = useVisibleWidgets().length;
  const activityPref = useSettingsStore((s) => s.activityFeed);
  // Notes and music of the people in your communities: a handle on the bottom edge of the page that pulls up the Activity sheet. Never for guests.
  // (switched off by the owner — lib/flags — there is no handle at all)
  const activityOn = useFlag('activity');
  const showActivity = signedIn && activityOn && activityFeedVisible(activityPref, layout);
  // Guests can't reach Settings, and search + shortcuts are what Home offers them — never leave them with an empty page.
  const showSearch = layout.showSearch || !signedIn;
  const showShortcuts = layout.showShortcuts || !signedIn;
  // what the wheel and a swipe are read on, and what is made inert while the sheet is open
  const scroller = useRef<HTMLDivElement>(null);

  const hasClock = layout.clockStyle !== 'none' || showGreeting || layout.showDate;
  const hasMain = hasClock || showSearch || showShortcuts || widgetCount > 0;
  const nothing = !hasMain;

  return (
    <>
      <div
        ref={scroller}
        // overflow-x-hidden: the search bar effect's canvas reaches a little past the box (its glow), which on a narrow window is wider than the page.
        // With Activity on, its handle (36px, `h-9`) has the bottom of the frame to itself: the page ends where the handle begins — like the top
        // bar above it — so on a short window nothing scrolls under the handle, and the page is still centred in what is left.
        className={cn('relative flex flex-col items-center overflow-y-auto overflow-x-hidden px-4', showActivity ? 'h-[calc(100%-2.25rem)]' : 'h-full')}
      >
        <div aria-hidden="true" className="bg-dots pointer-events-none absolute inset-x-0 top-0 h-[75%] opacity-70" />

        {nothing ? (
          <div className="relative my-auto">
            <EmptyState
              icon={SlidersHorizontal}
              title="Your home is empty"
              description={
                showActivity
                  ? 'Only Activity is on. Pick a layout in Settings to bring the rest back.'
                  : 'Everything on this page is switched off. Pick a layout in Settings to bring it back.'
              }
              action={
                <Button variant="primary" onClick={() => go('settings')}>
                  Customize Home
                </Button>
              }
            />
          </div>
        ) : (
          <motion.div
            variants={stagger(0.07, 0.02)}
            initial="hidden"
            animate="show"
            className={cn(
              'relative my-auto flex w-full max-w-5xl flex-col items-center pt-6',
              // with widgets the page grows, so the vertical rhythm tightens a little
              widgetCount > 0 ? 'gap-8 pb-[5vh]' : 'gap-10 pb-[9vh]',
            )}
          >
            {hasClock && (
              <motion.div variants={fadeUp} className="w-full">
                <Clock />
                <GrindDayBar />
              </motion.div>
            )}

            {showSearch && (
              <motion.div variants={fadeUp} className="flex w-full justify-center">
                <OmniSearch links={links} />
              </motion.div>
            )}

            {showShortcuts && (
              <motion.div variants={fadeUp} className="w-full max-w-3xl">
                <ShortcutGrid tiles={tiles} top={top} ready={ready} />
              </motion.div>
            )}

            <HomeWidgets />

            {showSearch && layout.showHints && (
              <motion.p data-hint variants={fadeUp} className="text-center text-xs text-subtle-foreground">
                Press <Kbd className="align-middle">/</Kbd> to search · <Kbd className="align-middle">{modCombo('K')}</Kbd> from any page to come back here
              </motion.p>
            )}
          </motion.div>
        )}
      </div>
      {showActivity && <ActivityDock scroller={scroller} />}
    </>
  );
}
