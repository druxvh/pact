import { Ban, Eye, EyeOff, MoreHorizontal, Undo2 } from 'lucide-react';
import { type KeyboardEvent, type MouseEvent, type ReactNode, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { confirm, DropdownContent, DropdownItem, DropdownLabel, DropdownMenu, DropdownSeparator, DropdownTrigger, IconButton } from '@/components/ui';
import { isUserId } from '@/features/nowplaying/api';
import { useCanReport } from '@/features/safety/hooks';
import { ReportMenuItem } from '@/features/safety/ReportEntry';
import type { ReportTarget } from '@/features/safety/types';
import { notify } from '@/lib/toast';
import { useAuthStore } from '@/store/useAuthStore';
import { type SafetyAction, type SafetyItem, safetyItems, spoken, standing, triggerLabel } from './copy';
import { useBlocksStore, useBlocksUnavailable, useRelationship } from './hooks';
import { explainBlocksError } from './types';

const ICONS: Record<SafetyAction, ReactNode> = {
  mute: <EyeOff />,
  unmute: <Eye />,
  block: <Ban />,
  unblock: <Undo2 />,
};

// How many of these menus are open right now. A card that closes when the pointer leaves it can ask (`useSafetyMenuOpen`) to stay put
// while its menu — which opens in a layer of its own, outside the card — is in use.
let openMenus = 0;
const listeners = new Set<() => void>();
const setOpenCount = (delta: number) => {
  openMenus = Math.max(0, openMenus + delta);
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
/** Is a mute / block menu open anywhere? (For a hover card that would otherwise close under the menu.) */
export const useSafetyMenuOpen = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => openMenus > 0,
    () => false,
  );

// The menu sits inside cards that open or navigate when clicked: a click or an Enter on the button or on an item is the menu's alone.
const stopClick = (e: MouseEvent) => e.stopPropagation();
const stopActivate = (e: KeyboardEvent) => {
  if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
};

/**
 * A small "more" button with the mute / block choices for one person: Mute or Unmute, Block (after one sentence of what it does) or
 * Unblock. Put it anywhere a person is shown — a profile card, a note, a conversation. Renders nothing for yourself, for someone who
 * isn't an account (a simulated friend), for a guest, and while the server doesn't have mute and block yet.
 *
 * It also holds "Report": the profile by default, or what `report` names (a note, say) — shown even where mute and block aren't available
 * yet, and never for yourself, a guest or a simulated friend.
 *
 * Self-contained: it reads and writes the list itself (`features/blocks/hooks`), says what happened in a toast with an Undo, and tells
 * the person plainly when it fails. The other person is never told anything.
 */
export function PersonSafetyMenu({ userId, name, report }: { userId: string; name: string; report?: Pick<ReportTarget, 'kind' | 'target' | 'snippet'> }) {
  const me = useAuthStore((s) => s.user?.id ?? null);
  const relationship = useRelationship(userId);
  const unavailable = useBlocksUnavailable();
  const [open, setOpen] = useState(false);
  const counted = useRef(false);
  const reportTarget: ReportTarget = report ? { ...report, ownerId: userId, name } : { kind: 'profile', target: userId, ownerId: userId, name };
  const canReport = useCanReport(reportTarget);

  const onOpenChange = useCallback((next: boolean) => {
    setOpen(next);
    if (counted.current !== next) {
      counted.current = next;
      setOpenCount(next ? 1 : -1);
    }
  }, []);
  // a card that goes away with its menu open must not leave the count stuck
  useEffect(
    () => () => {
      if (counted.current) setOpenCount(-1);
      counted.current = false;
    },
    [],
  );

  if (!me || userId === me || !isUserId(userId)) return null;
  // mute and block need the server's update; Report doesn't wait for it
  if (unavailable && !canReport) return null;

  const who = spoken(name);
  const items = safetyItems(relationship, name);
  const heading = standing(relationship);

  const run = async (item: SafetyItem) => {
    if (item.confirm) {
      const ok = await confirm({
        title: item.confirm.title,
        description: item.confirm.description,
        confirmLabel: item.confirm.confirmLabel,
        destructive: true,
      });
      if (!ok) return;
    }
    const store = useBlocksStore.getState();
    try {
      if (item.action === 'mute') await store.set(userId, 'mute', name);
      else if (item.action === 'block') await store.set(userId, 'block', name);
      else await store.clear(userId);
    } catch (err) {
      notify.error(item.failed, explainBlocksError(err));
      return;
    }
    if (item.action === 'mute' || item.action === 'block')
      notify.undo(
        item.done.title,
        () => {
          const now = useBlocksStore.getState();
          // back to how it was: someone who was muted before being blocked is muted again
          const back = item.action === 'block' && relationship === 'muted' ? now.set(userId, 'mute', name) : now.clear(userId);
          void back.catch((err) => notify.error(`Couldn’t undo that`, explainBlocksError(err)));
        },
        item.done.description,
      );
    else notify.success(item.done.title);
  };

  return (
    // (React events from the menu's own layer reach here too, so one handler covers the button and the items. The span is not a control:
    // it only keeps a click on the menu from also being a click on the card it sits in.)
    // biome-ignore lint/a11y/noStaticElementInteractions: a wrapper that stops events, not an interactive element
    <span className="inline-flex" onClick={stopClick} onKeyDown={stopActivate}>
      <DropdownMenu open={open} onOpenChange={onOpenChange} modal={false}>
        <DropdownTrigger render={<IconButton label={triggerLabel(relationship, name)} size="icon-xs" aria-haspopup="menu" />}>
          <MoreHorizontal />
        </DropdownTrigger>
        <DropdownContent className="w-48" align="end">
          {!unavailable && heading && <DropdownLabel>{heading}</DropdownLabel>}
          {!unavailable &&
            items.map((item) => (
              <DropdownItem
                key={item.action}
                icon={ICONS[item.action]}
                destructive={item.destructive}
                onClick={() => void run(item)}
                aria-label={`${item.label} ${who}`}
              >
                {item.label}
              </DropdownItem>
            ))}
          {!unavailable && canReport && <DropdownSeparator />}
          <ReportMenuItem report={reportTarget} />
        </DropdownContent>
      </DropdownMenu>
    </span>
  );
}
