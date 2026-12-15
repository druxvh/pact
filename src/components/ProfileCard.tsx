import type { ReactElement, ReactNode } from 'react';
import { SocialIcon } from '@/components/SocialIcon';
import { Avatar } from '@/components/ui';
import { HoverCard } from '@/components/ui/HoverCard';
import { Tooltip } from '@/components/ui/Tooltip';
import { useCanHover } from '@/components/ui/useHoverIntent';
import { PersonActivity } from '@/features/activity/PersonActivity';
import { PersonSafetyMenu, useSafetyMenuOpen } from '@/features/blocks/PersonSafetyMenu';
import { ListeningRow } from '@/features/nowplaying/ListeningRow';
import { PersonAvatar } from '@/features/nowplaying/PersonAvatar';
import type { Track } from '@/features/nowplaying/track';
import { cn } from '@/lib/cn';
import { linkLabel, PLATFORMS, type SocialLink, sanitizeLinks } from '@/lib/socialLinks';

export type ProfileCardData = {
  name: string;
  username?: string;
  /** What they do ("Designer") */
  role?: string;
  bio?: string;
  avatarUrl?: string;
  links?: unknown;
  /** A small label next to the name, e.g. the community role ("Admin"). */
  badge?: string;
  /** Extra line under the bio (e.g. "Member since Nov 2026"). */
  meta?: string;
  /** What they are listening to right now, if they let you see it (features/nowplaying) — shown as a "Listening now" row. Optional. */
  listening?: Track | null;
  /**
   * Their account id (or a simulated person's id). With it the card also shows their note and lets you heart / comment / reply
   * (features/activity), and the avatar carries their note bubble. Without it the card is display-only, as before.
   */
  userId?: string;
};

/** The card itself: banner, avatar, name, @username, role, bio, what they're listening to, and up to five social links. Pure display. */
export function ProfileCard({ person, footer, className }: { person: ProfileCardData; footer?: ReactNode; className?: string }) {
  const links: SocialLink[] = sanitizeLinks(person.links);
  return (
    <div className={cn('relative w-76 max-w-full overflow-hidden', className)}>
      <div aria-hidden="true" className="h-14 bg-gradient-to-br from-brand/35 via-brand-soft to-transparent" />
      {person.userId && (
        <div className="absolute right-2 top-2">
          <PersonSafetyMenu userId={person.userId} name={person.name} />
        </div>
      )}
      <div className="px-4 pb-4">
        {person.userId ? (
          // (the pull-up margin is on the wrapper, so the note bubble sits above the avatar rather than 32px down it)
          <div className="-mt-8 w-fit">
            <PersonAvatar
              userId={person.userId}
              note="peek"
              name={person.name}
              src={person.avatarUrl}
              size="xl"
              className="size-16 border-4 border-popover text-xl"
            />
          </div>
        ) : (
          <Avatar name={person.name} src={person.avatarUrl} size="xl" className="-mt-8 size-16 border-4 border-popover text-xl" />
        )}
        <div className="mt-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
          <p className="max-w-full truncate text-[15px] font-semibold leading-tight tracking-tight">{person.name}</p>
          {person.badge && (
            <span className="rounded-sm bg-brand-soft px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-brand-text">{person.badge}</span>
          )}
        </div>
        {person.username && <p className="truncate text-[13px] text-muted-foreground">@{person.username}</p>}
        {person.role && <p className="mt-1.5 truncate text-[13px] font-medium">{person.role}</p>}
        {person.bio && <p className="mt-1.5 line-clamp-4 whitespace-pre-line break-words text-[13px] leading-relaxed text-muted-foreground">{person.bio}</p>}
        {person.meta && <p className="mt-2 text-xs text-subtle-foreground">{person.meta}</p>}
        {person.userId ? (
          <PersonActivity userId={person.userId} name={person.name} listening={person.listening} />
        ) : (
          person.listening && <ListeningRow track={person.listening} className="mt-3" />
        )}
        {links.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Links">
            {links.map((l) => (
              <li key={l.url}>
                {/* the shared tooltip (rests 500 ms, fades in) rather than the browser's own `title` bubble */}
                <Tooltip content={`${PLATFORMS[l.kind].label} · ${linkLabel(l)}`}>
                  <a
                    href={l.url}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    aria-label={`${PLATFORMS[l.kind].label}: ${linkLabel(l)}`}
                    className="grid size-8 place-items-center rounded-md border bg-card/60 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  >
                    <SocialIcon kind={l.kind} />
                  </a>
                </Tooltip>
              </li>
            ))}
          </ul>
        )}
        {footer && <div className="mt-3 border-t pt-3">{footer}</div>}
      </div>
    </div>
  );
}

/**
 * Hover (or keyboard-focus) a name or avatar to see the person's card, like X or Discord. `children` is the thing to hover —
 * a single element; it is rendered as the trigger itself, so it keeps its own layout and click behaviour. The timing, animation and
 * dismissal are the shared hover-intent rules (`components/ui/hoverIntent.ts`), the same as every other thing that appears on hover:
 *
 * - It opens after the pointer has RESTED on the trigger (400 ms) — a pointer passing through opens nothing — and fades in. It closes
 *   after a short grace (so crossing from the trigger into the card never flickers it shut), and at once on Esc, on a scroll, or on a
 *   press outside. Only one is open at a time.
 * - `focusable`: make the trigger a tab stop so the card also opens, at once, for keyboard users (use it on names, not on avatars or on
 *   things that are already buttons).
 * - `disabled`: nothing to show yet (e.g. the profile hasn't loaded). Cancels opening instead of changing the tree, so the
 *   trigger isn't remounted when it flips and a list never flickers.
 * - Hover opens only for a mouse or trackpad, never for touch; with no hover-capable pointer at all the card is off entirely
 *   (and `focusable` adds no tab stops).
 * - Esc closes the card first: while it is open it takes the key, so a dialog or popover it floats over stays open.
 * - The card is portalled, so no `overflow-hidden` ancestor can clip it; it flips/shifts to stay inside the window.
 */
export function ProfileHover({
  person,
  children,
  footer,
  disabled,
  focusable,
  side = 'right',
  align = 'start',
}: {
  person: ProfileCardData;
  children: ReactElement<Record<string, unknown>>;
  footer?: ReactNode;
  disabled?: boolean;
  focusable?: boolean;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
}) {
  const canHover = useCanHover();
  const off = disabled || !canHover;
  // the mute / block menu opens in a layer of its own: the card stays while it is in use
  const menuOpen = useSafetyMenuOpen();
  return (
    <HoverCard
      hold={menuOpen}
      content={<ProfileCard person={person} footer={footer} />}
      side={side}
      align={align}
      disabled={off}
      focusable={focusable}
      label={`${person.name}’s profile`}
    >
      {children}
    </HoverCard>
  );
}
