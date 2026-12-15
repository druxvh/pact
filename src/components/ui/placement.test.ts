import { describe, expect, it } from 'vitest';
import { computePlacement } from './placement';

const VIEW = { width: 1000, height: 700 };
const CARD = { width: 304, height: 280 };
const box = (left: number, top: number, width = 40, height = 40) => ({ left, top, width, height });

describe('computePlacement', () => {
  it('goes where it was asked when there is room: to the right, top edges level, a gap between', () => {
    const p = computePlacement(box(100, 200), CARD, VIEW, { side: 'right', align: 'start' });
    expect(p.side).toBe('right');
    expect(p.x).toBe(100 + 40 + 8);
    expect(p.y).toBe(200);
  });

  it('centres and ends along the cross axis', () => {
    expect(computePlacement(box(100, 200), CARD, VIEW, { side: 'right', align: 'center' }).y).toBe(200 + 20 - 140);
    expect(computePlacement(box(100, 300), CARD, VIEW, { side: 'right', align: 'end' }).y).toBe(300 + 40 - 280);
    expect(computePlacement(box(400, 300), CARD, VIEW, { side: 'bottom', align: 'center' }).x).toBe(400 + 20 - 152);
  });

  it('flips to the other side when the preferred side has no room and the other has more', () => {
    const p = computePlacement(box(800, 200), CARD, VIEW, { side: 'right', align: 'start' });
    expect(p.side).toBe('left');
    expect(p.x).toBe(800 - 8 - CARD.width);
    const below = computePlacement(box(300, 600), CARD, VIEW, { side: 'bottom', align: 'start' });
    expect(below.side).toBe('top');
    expect(below.y).toBe(600 - 8 - CARD.height);
  });

  it('does not flip to a side that is no better', () => {
    // a 200px-wide window: neither side fits, the preferred side has as much room as the other
    const p = computePlacement(box(80, 100), CARD, { width: 200, height: 700 }, { side: 'right' });
    expect(p.side).toBe('right');
  });

  it('never leaves the window, whatever the anchor is', () => {
    for (const [l, t] of [
      [0, 0],
      [960, 0],
      [0, 660],
      [960, 660],
      [500, 350],
    ] as const) {
      for (const side of ['top', 'right', 'bottom', 'left'] as const) {
        for (const align of ['start', 'center', 'end'] as const) {
          const p = computePlacement(box(l, t), CARD, VIEW, { side, align });
          expect(p.x, `${l},${t} ${side} ${align}`).toBeGreaterThanOrEqual(12);
          expect(p.y, `${l},${t} ${side} ${align}`).toBeGreaterThanOrEqual(12);
          expect(p.x + CARD.width, `${l},${t} ${side} ${align}`).toBeLessThanOrEqual(VIEW.width - 12);
          expect(p.y + CARD.height, `${l},${t} ${side} ${align}`).toBeLessThanOrEqual(VIEW.height - 12);
        }
      }
    }
  });

  it('a card taller than the window is capped to it and sits at the top padding', () => {
    const p = computePlacement(box(100, 300), { width: 304, height: 2000 }, VIEW, { side: 'right', align: 'start' });
    expect(p.maxHeight).toBe(VIEW.height - 24);
    expect(p.y).toBe(12);
  });

  it('above or below the anchor it may only use the room it has there', () => {
    const p = computePlacement(box(300, 100), { width: 304, height: 900 }, VIEW, { side: 'bottom' });
    expect(p.side).toBe('bottom');
    expect(p.maxHeight).toBe(VIEW.height - (100 + 40) - 8 - 12);
  });

  it('a narrow window (375px) keeps a wide card inside, shifted along the side', () => {
    const p = computePlacement(box(20, 300), CARD, { width: 375, height: 700 }, { side: 'bottom', align: 'start' });
    expect(p.x).toBeGreaterThanOrEqual(12);
    expect(p.x + CARD.width).toBeLessThanOrEqual(375 - 12);
    expect(p.maxWidth).toBe(375 - 24);
  });

  describe('a fallback side (a layer that sits on its anchor above, and beside it when there is no room above)', () => {
    const chip = box(300, 20, 88, 16);
    const BUBBLE = { width: 200, height: 90 };

    it('covers the anchor on the preferred side when it fits: bottom edges level, left edges level', () => {
      const p = computePlacement(box(300, 300, 88, 16), BUBBLE, VIEW, { side: 'top', align: 'start', gap: -16, fallback: 'right', fallbackGap: 6 });
      expect(p.side).toBe('top');
      expect(p.x).toBe(300);
      expect(p.y + BUBBLE.height).toBe(300 + 16);
    });

    it('goes beside the anchor, a gap away, when there is no room above and there is beside', () => {
      const p = computePlacement(chip, BUBBLE, VIEW, { side: 'top', align: 'start', gap: -16, fallback: 'right', fallbackGap: 6 });
      expect(p.side).toBe('right');
      expect(p.x).toBe(300 + 88 + 6);
      expect(p.y).toBe(20); // top edges level
    });

    it('tries the fallbacks in order: beside it on the right, then on the left at the window’s edge', () => {
      const atEdge = box(930, 20, 88, 16);
      const p = computePlacement(atEdge, BUBBLE, VIEW, { side: 'top', align: 'start', gap: -16, fallback: ['right', 'left'], fallbackGap: 6 });
      expect(p.side).toBe('left');
      expect(p.x).toBe(930 - 6 - BUBBLE.width);
      expect(p.y).toBe(20);
      // with room on the right it never gets that far
      expect(computePlacement(chip, BUBBLE, VIEW, { side: 'top', align: 'start', gap: -16, fallback: ['right', 'left'], fallbackGap: 6 }).side).toBe('right');
    });

    it('does not take the fallback side if it has no room either: the old rule (the opposite side, if it is roomier) applies', () => {
      const edge = box(930, 20, 88, 16);
      const p = computePlacement(edge, BUBBLE, VIEW, { side: 'top', align: 'start', gap: -16, fallback: 'right', fallbackGap: 6 });
      expect(p.side).toBe('bottom');
      expect(p.y).toBe(20); // covering the anchor from its top edge: the last resort
    });

    it('never leaves the window, whichever side it ends up on', () => {
      for (const [l, t] of [
        [0, 0],
        [940, 0],
        [0, 690],
        [940, 690],
        [500, 350],
      ] as const) {
        const p = computePlacement(box(l, t, 88, 16), BUBBLE, VIEW, { side: 'top', align: 'start', gap: -16, fallback: 'right', fallbackGap: 6 });
        expect(p.x, `${l},${t}`).toBeGreaterThanOrEqual(12);
        expect(p.y, `${l},${t}`).toBeGreaterThanOrEqual(12);
        expect(p.x + BUBBLE.width, `${l},${t}`).toBeLessThanOrEqual(VIEW.width - 12);
        expect(p.y + BUBBLE.height, `${l},${t}`).toBeLessThanOrEqual(VIEW.height - 12);
      }
    });

    it('with no fallback given nothing changes (the opposite side is the only flip)', () => {
      const p = computePlacement(box(300, 20), CARD, VIEW, { side: 'top', align: 'start' });
      expect(p.side).toBe('bottom');
    });
  });
});
