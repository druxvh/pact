/**
 * The Activity sheet's states, as a pure reducer — what the screen is doing, never how it animates (that is the component's job; it
 * tells the machine when a spring has come to rest with `settled`).
 *
 *   closed    only the handle is there; the sheet isn't rendered at all
 *   dragging  a hand holds it (`from` says which side it was picked up from)
 *   opening   settling to open (a spring, or a crossfade with reduced motion)
 *   open      at rest, open
 *   closing   settling to closed
 *
 * Two questions the page asks of it: is it `mounted` (the sheet exists in the page: anything but `closed`), and is it `modal` — the
 * person is *in* the sheet, so the page behind is inert and focus belongs to it. It becomes modal the moment it is decided to open
 * (not while a hand is still deciding, and not once it has been decided to close).
 */
import type { SheetSide } from './sheetGesture';

export type SheetPhase = 'closed' | 'dragging' | 'opening' | 'open' | 'closing';

export type SheetState = {
  phase: SheetPhase;
  /** While dragging: the side the hand picked it up from. */
  from: SheetSide | null;
};

export type SheetEvent =
  | { type: 'open' }
  | { type: 'close' }
  | { type: 'toggle' }
  | { type: 'dragStart'; from: SheetSide }
  /** The hand let go and the sheet will settle on `settle`. */
  | { type: 'dragEnd'; settle: SheetSide }
  /** The spring (or crossfade) came to rest. */
  | { type: 'settled' };

export const CLOSED: SheetState = { phase: 'closed', from: null };

export const isMounted = (s: SheetState): boolean => s.phase !== 'closed';

/** The person is inside the sheet: opening or open — and a hand dragging it down to close still has it open until they let go. */
export const isModal = (s: SheetState): boolean => s.phase === 'opening' || s.phase === 'open' || (s.phase === 'dragging' && s.from === 'open');

/** Where the sheet is headed, for the ARIA state of the handle and for a click to know which way to go. */
export const wantsOpen = (s: SheetState): boolean => isModal(s);

export function sheetReducer(s: SheetState, e: SheetEvent): SheetState {
  switch (e.type) {
    case 'open':
      return s.phase === 'opening' || s.phase === 'open' ? s : { phase: 'opening', from: null };
    case 'close':
      return s.phase === 'closed' || s.phase === 'closing' ? s : { phase: 'closing', from: null };
    case 'toggle':
      return sheetReducer(s, { type: wantsOpen(s) ? 'close' : 'open' });
    case 'dragStart':
      // a hand can pick the sheet up from rest, or in flight (it was opening or closing)
      return { phase: 'dragging', from: e.from };
    case 'dragEnd':
      if (s.phase !== 'dragging') return s;
      return { phase: e.settle === 'open' ? 'opening' : 'closing', from: null };
    case 'settled':
      if (s.phase === 'opening') return { phase: 'open', from: null };
      if (s.phase === 'closing') return CLOSED;
      return s;
  }
}
