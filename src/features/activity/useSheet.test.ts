import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { mount, run } from '@/test/render';
import { type Sheet, useSheet } from './useSheet';

/*
 * The sheet's controller on its own: a hand (pointer or finger) and a key or a click can both say where the sheet goes. Whichever came last decides, and
 * the hand's release afterwards must not undo it. (The render helper turns Motion's animations off, so every move arrives at once.)
 */

let sheet: Sheet;
function Host() {
  sheet = useSheet({ extent: () => 400, motionOff: false });
  return null;
}

let unmount: (() => Promise<void>) | null = null;
const show = async () => {
  const m = await mount(createElement(Host));
  unmount = m.unmount;
};
afterEach(async () => {
  await unmount?.();
  unmount = null;
});

describe('a hand and a key at the same time', () => {
  it('A (open) pressed while the handle is being pulled up wins: letting go afterwards does not send the sheet back', async () => {
    await show();
    await run(() => {
      sheet.drag.begin('closed', 500, 0);
      sheet.drag.move(400, 40);
    });
    expect(sheet.state.phase).toBe('dragging');
    await run(() => sheet.open());
    expect(sheet.state.phase).toBe('open');
    expect(sheet.progress.get()).toBe(1);
    // the hand drifts back down and lets go: it was let go of when the key was pressed, so this is nothing
    await run(() => {
      sheet.drag.move(520, 80);
      expect(sheet.drag.end(520, 120)).toBe(false);
    });
    expect(sheet.state.phase).toBe('open');
    expect(sheet.progress.get()).toBe(1);
  });

  it('Escape (close) pressed while the header is being pulled down wins: the sheet is closed, and drawn closed', async () => {
    await show();
    await run(() => sheet.open());
    expect(sheet.state.phase).toBe('open');
    await run(() => {
      sheet.drag.begin('open', 100, 0);
      sheet.drag.move(200, 40);
    });
    expect(sheet.state.phase).toBe('dragging');
    await run(() => sheet.close());
    expect(sheet.state.phase).toBe('closed');
    expect(sheet.progress.get()).toBe(0);
    // the hand comes back up and lets go: it would have meant "stay open"
    await run(() => {
      sheet.drag.move(60, 80);
      expect(sheet.drag.end(60, 120)).toBe(false);
    });
    expect(sheet.state.phase).toBe('closed');
    expect(sheet.progress.get()).toBe(0);
  });

  it('a hand with nothing else going on still works: a pull past the middle opens it, a short one is put back', async () => {
    await show();
    await run(() => {
      sheet.drag.begin('closed', 500, 0);
      sheet.drag.move(250, 100);
    });
    expect(sheet.state.phase).toBe('dragging');
    await run(() => {
      expect(sheet.drag.end(250, 110)).toBe(true);
    });
    expect(sheet.state.phase).toBe('open');
    expect(sheet.progress.get()).toBe(1);

    await run(() => sheet.close());
    await run(() => {
      sheet.drag.begin('closed', 500, 200);
      sheet.drag.move(470, 240);
    });
    await run(() => {
      // (let go after a rest: a flick would decide by its speed instead)
      expect(sheet.drag.end(470, 500)).toBe(true);
    });
    expect(sheet.state.phase).toBe('closed');
    expect(sheet.progress.get()).toBe(0);
  });
});

describe('two fingers', () => {
  it('a second finger on the handle does not leave the sheet hanging half way', async () => {
    await show();
    await run(() => {
      sheet.drag.begin('closed', 500, 0);
      sheet.drag.move(250, 100);
      sheet.drag.begin('closed', 480, 120); // the second finger…
      sheet.drag.end(480, 160); // …comes and goes
      sheet.drag.end(250, 200);
    });
    expect(['open', 'closed']).toContain(sheet.state.phase);
  });
});
