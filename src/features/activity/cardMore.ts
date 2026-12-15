import { createElement, type ReactNode } from 'react';
import { PersonSafetyMenu } from '@/features/blocks/PersonSafetyMenu';
import type { ReportTarget } from '@/features/safety/types';

/**
 * THE SLOT for a card's small "more" menu (mute, block). Every note and song card — the Home feed's, the profile card's, the note
 * popover's — asks this once for what to show at the end of its Reply / Comment pill, and passes it as `ActivityCard`'s `more`.
 * The menu itself shows nothing for your own things, for people who aren't real accounts (the demo friends) and while the backend
 * hasn't got the feature yet, so a card never offers a button that can't work. The same menu holds "Report": the person's profile by
 * default, or — when `report` names one — that note.
 */
export function useCardMore(ownerId: string, name: string, report?: Pick<ReportTarget, 'kind' | 'target' | 'snippet'>): ReactNode {
  return createElement(PersonSafetyMenu, { userId: ownerId, name, report });
}
