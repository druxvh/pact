import { Search } from 'lucide-react';
import { useAutoHide, useAutoHideActive } from '@/app/autoHide';
import { NotificationCenter } from '@/app/NotificationCenter';
import { openOmnibox } from '@/app/openOmnibox';
import { ProfileMenu } from '@/app/ProfileMenu';
import { SyncBadge } from '@/app/SyncBadge';
import { Button, IconButton, Kbd, ThemeToggle } from '@/components/ui';
import { TimerPill } from '@/features/timer/TimerPill';
import { cn } from '@/lib/cn';
import { MOD_KEY } from '@/lib/hotkeys';
import { selectSignedIn, useAuthStore } from '@/store/useAuthStore';
import { useNavStore } from '@/store/useNavStore';
import { useUiStore } from '@/store/useUiStore';

/**
 * With "Auto-hide top bar" on it floats over the page and slides out of view until the pointer rests at the window's top edge
 * (see app/autoHide); the narrow layout keeps it — it carries the account menu there — so nobody is left without one.
 */
export function TopBar() {
  const isHome = useNavStore((s) => s.section === 'home');
  const setSignInOpen = useUiStore((s) => s.setSignInOpen);
  const signedIn = useAuthStore(selectSignedIn);
  const checking = useAuthStore((s) => s.status === 'loading');
  const hide = useAutoHide('topBar');
  // With both floating, the top bar starts where it would beside the rail: its search box never ends up under the rail when both are
  // out, and does not move when the rail comes and goes. (A top bar that stays does not need the gap: the rail simply covers it.)
  const railFloats = useAutoHideActive('sidebar');

  return (
    <>
      {hide.zone}
      <header
        data-autohide={hide.state}
        {...hide.chromeProps}
        className={cn(
          'flex h-14 shrink-0 items-center gap-3 px-4 md:px-6',
          // Home stays chromeless so the search is the hero — but a bar that floats over the page needs a surface of its own.
          hide.active ? ['surface-glass border-b', hide.floating] : ['z-10', !isHome && 'surface-glass border-b'],
          hide.active && railFloats && 'md:pl-[calc(68px+1.5rem)]',
        )}
      >
        {!isHome && (
          <button
            type="button"
            data-tour="palette"
            onClick={() => openOmnibox({ toggle: false })}
            className="group hidden h-8 w-72 items-center gap-2 rounded-lg border bg-card/60 px-3 text-[13px] text-muted-foreground transition-[border-color,background-color] duration-150 hover:border-foreground/20 hover:bg-accent md:flex"
          >
            <Search className="size-3.5" />
            <span className="flex-1 text-left">Search or jump to…</span>
            <Kbd>{MOD_KEY} K</Kbd>
          </button>
        )}

        <div className="ml-auto flex items-center gap-1">
          {signedIn && <TimerPill />}
          <IconButton
            label="Search"
            shortcut={`${MOD_KEY}K`}
            data-tour="palette"
            onClick={() => openOmnibox({ toggle: false })}
            className={cn(!isHome && 'md:hidden')}
          >
            <Search />
          </IconButton>
          <ThemeToggle />
          {signedIn && <SyncBadge />}
          {signedIn && <NotificationCenter />}
          {!signedIn && !checking && (
            <Button variant="primary" className="ml-1" data-tour="sign-in" onClick={() => setSignInOpen(true)}>
              Sign in
            </Button>
          )}
          {signedIn && (
            <div className="ml-1 md:hidden">
              <ProfileMenu side="bottom" />
            </div>
          )}
        </div>
      </header>
    </>
  );
}
