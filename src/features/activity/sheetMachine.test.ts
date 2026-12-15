import { describe, expect, it } from 'vitest';
import { CLOSED, isModal, isMounted, type SheetEvent, type SheetState, sheetReducer, wantsOpen } from './sheetMachine';

const run = (events: SheetEvent[], from: SheetState = CLOSED): SheetState => events.reduce(sheetReducer, from);
const phases = (events: SheetEvent[]): string[] => {
  const out: string[] = [];
  events.reduce((s, e) => {
    const next = sheetReducer(s, e);
    out.push(next.phase);
    return next;
  }, CLOSED);
  return out;
};

describe('the sheet’s states', () => {
  it('starts closed, with nothing in the page', () => {
    expect(CLOSED.phase).toBe('closed');
    expect(isMounted(CLOSED)).toBe(false);
    expect(isModal(CLOSED)).toBe(false);
  });

  it('a click or a key: closed → opening → open, and back through closing', () => {
    expect(phases([{ type: 'open' }, { type: 'settled' }, { type: 'close' }, { type: 'settled' }])).toEqual(['opening', 'open', 'closing', 'closed']);
  });

  it('is modal from the moment it is decided to open, until it is decided to close', () => {
    const opening = run([{ type: 'open' }]);
    expect(isModal(opening)).toBe(true);
    expect(isMounted(opening)).toBe(true);
    const closing = run([{ type: 'open' }, { type: 'settled' }, { type: 'close' }]);
    expect(isModal(closing)).toBe(false); // the page is back (and focus with it) as soon as it starts to leave
    expect(isMounted(closing)).toBe(true); // …but it is still on screen, sliding away
  });

  it('a hand picking it up from the handle: not modal while it decides, modal once it opens', () => {
    const held = run([{ type: 'dragStart', from: 'closed' }]);
    expect(held).toEqual({ phase: 'dragging', from: 'closed' });
    expect(isMounted(held)).toBe(true);
    expect(isModal(held)).toBe(false);
    expect(
      run([
        { type: 'dragStart', from: 'closed' },
        { type: 'dragEnd', settle: 'open' },
      ]).phase,
    ).toBe('opening');
    expect(
      run([
        { type: 'dragStart', from: 'closed' },
        { type: 'dragEnd', settle: 'closed' },
      ]).phase,
    ).toBe('closing');
  });

  it('a hand pulling the open sheet down: still modal until it lets go; letting go either closes or springs back', () => {
    const open = run([{ type: 'open' }, { type: 'settled' }]);
    const held = sheetReducer(open, { type: 'dragStart', from: 'open' });
    expect(isModal(held)).toBe(true);
    expect(sheetReducer(held, { type: 'dragEnd', settle: 'closed' }).phase).toBe('closing');
    const back = sheetReducer(held, { type: 'dragEnd', settle: 'open' });
    expect(back.phase).toBe('opening');
    expect(isModal(back)).toBe(true); // never left: focus doesn't move
  });

  it('toggle goes the way it is not headed', () => {
    expect(run([{ type: 'toggle' }]).phase).toBe('opening');
    expect(run([{ type: 'toggle' }, { type: 'toggle' }]).phase).toBe('closing');
    expect(wantsOpen(run([{ type: 'open' }]))).toBe(true);
    expect(wantsOpen(run([{ type: 'open' }, { type: 'close' }]))).toBe(false);
  });

  it('can be reopened while it is closing, and grabbed in flight', () => {
    const closing = run([{ type: 'open' }, { type: 'settled' }, { type: 'close' }]);
    expect(sheetReducer(closing, { type: 'open' }).phase).toBe('opening');
    expect(sheetReducer(closing, { type: 'dragStart', from: 'open' }).phase).toBe('dragging');
    const opening = run([{ type: 'open' }]);
    expect(sheetReducer(opening, { type: 'dragStart', from: 'open' })).toEqual({ phase: 'dragging', from: 'open' });
  });

  it('ignores what makes no sense: closing a closed sheet, opening an open one, a stray settle, a release without a hand', () => {
    expect(sheetReducer(CLOSED, { type: 'close' })).toBe(CLOSED);
    expect(sheetReducer(CLOSED, { type: 'settled' })).toBe(CLOSED);
    expect(sheetReducer(CLOSED, { type: 'dragEnd', settle: 'open' })).toBe(CLOSED);
    const open = run([{ type: 'open' }, { type: 'settled' }]);
    expect(sheetReducer(open, { type: 'open' })).toBe(open);
    expect(sheetReducer(open, { type: 'settled' })).toBe(open);
    const closing = run([{ type: 'open' }, { type: 'close' }]);
    expect(sheetReducer(closing, { type: 'close' })).toBe(closing);
  });

  it('a drag that goes nowhere ends closed again, with the sheet leaving the page', () => {
    const s = run([{ type: 'dragStart', from: 'closed' }, { type: 'dragEnd', settle: 'closed' }, { type: 'settled' }]);
    expect(s).toBe(CLOSED);
    expect(isMounted(s)).toBe(false);
  });
});
