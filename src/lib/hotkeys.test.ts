import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Binding, isImeEvent, keyToken, useHotkeys } from '@/lib/hotkeys';
import { type Mounted, mount, run } from '@/test/render';

const views: Mounted[] = [];
afterEach(async () => {
  for (const v of views.splice(0)) await v.unmount();
  vi.useRealTimers();
});

/** A component that does nothing but bind keys, like the shell and the pages do. */
function Bind({ bindings }: { bindings: Binding[] }) {
  useHotkeys(bindings);
  return null;
}
const bind = async (bindings: Binding[]) => {
  views.push(await mount(createElement(Bind, { bindings })));
};

const press = (key: string, init: KeyboardEventInit & { target?: Element } = {}) =>
  run(() => {
    const { target, ...rest } = init;
    const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...rest });
    (target ?? document.body).dispatchEvent(e);
  });

describe('keyToken', () => {
  it('is the lower-cased character for keys that type one', () => {
    expect(keyToken({ key: 'G', code: 'KeyG' })).toBe('g');
    expect(keyToken({ key: '?', code: 'Slash' })).toBe('?');
    expect(keyToken({ key: ' ', code: 'Space' })).toBe(' ');
    expect(keyToken({ key: 'Enter', code: 'Enter' })).toBe('enter');
  });

  it('trusts what the key types on layouts that move Latin letters around (Dvorak, AZERTY)', () => {
    expect(keyToken({ key: 'i', code: 'KeyG' })).toBe('i'); // Dvorak: the physical G key types i
    expect(keyToken({ key: 'a', code: 'KeyQ' })).toBe('a'); // AZERTY
    expect(keyToken({ key: 'é', code: 'Digit2' })).toBe('é'); // an accented Latin letter is not "2"
  });

  it('falls back to the physical key when the layout types a script no binding is written in', () => {
    expect(keyToken({ key: 'п', code: 'KeyG' })).toBe('g'); // Russian
    expect(keyToken({ key: 'Π', code: 'KeyP' })).toBe('p'); // Greek
    expect(keyToken({ key: 'ش', code: 'KeyA' })).toBe('a'); // Arabic
    expect(keyToken({ key: '١', code: 'Digit1' })).toBe('1'); // Arabic-Indic digit
    expect(keyToken({ key: 'Dead', code: 'KeyN' })).toBe('n');
    expect(keyToken({ key: 'Unidentified', code: 'KeyK' })).toBe('k');
  });

  it('keeps the key when there is no letter or digit to fall back to', () => {
    expect(keyToken({ key: 'п', code: 'Backslash' })).toBe('п');
  });
});

describe('isImeEvent', () => {
  it('is true while composing and for Safari’s keyCode 229, false for an ordinary Enter', () => {
    expect(isImeEvent({ isComposing: true })).toBe(true);
    expect(isImeEvent({ isComposing: false, keyCode: 229 })).toBe(true);
    expect(isImeEvent({ isComposing: false, keyCode: 13 })).toBe(false);
    expect(isImeEvent({})).toBe(false);
  });
});

describe('useHotkeys', () => {
  it('fires single keys and ignores them while typing in a field', async () => {
    const n = vi.fn();
    await bind([{ keys: 'n', handler: n }]);
    await press('n');
    expect(n).toHaveBeenCalledTimes(1);
    const input = document.createElement('input');
    document.body.append(input);
    await press('n', { target: input });
    expect(n).toHaveBeenCalledTimes(1);
    input.remove();
  });

  it('does a chord once: the second key does not also reach another component’s single-key binding', async () => {
    const goNotes = vi.fn();
    const newNote = vi.fn();
    // the page mounts (and so registers) before the shell, as a child's effect does
    await bind([{ keys: 'n', handler: newNote }]);
    await bind([{ keys: 'g n', handler: goNotes }]);
    await press('g');
    await press('n');
    expect(goNotes).toHaveBeenCalledTimes(1);
    expect(newNote).not.toHaveBeenCalled();
    // …and the plain key still works afterwards
    await press('n');
    expect(newNote).toHaveBeenCalledTimes(1);
    expect(goNotes).toHaveBeenCalledTimes(1);
  });

  it('does the same whichever order the components registered in', async () => {
    const goKanban = vi.fn();
    const newTask = vi.fn();
    await bind([{ keys: 'g k', handler: goKanban }]);
    await bind([{ keys: 'k', handler: newTask }]);
    await press('g');
    await press('k');
    expect(goKanban).toHaveBeenCalledTimes(1);
    expect(newTask).not.toHaveBeenCalled();
  });

  it('lets the second key through when the chord is not bound (or is disabled)', async () => {
    const newNote = vi.fn();
    await bind([{ keys: 'n', handler: newNote }]);
    await bind([{ keys: 'g n', enabled: false, handler: vi.fn() }]);
    await press('g');
    await press('n');
    expect(newNote).toHaveBeenCalledTimes(1);
  });

  it('forgets a chord after a second, and does not complete one with Ctrl held', async () => {
    vi.useFakeTimers();
    const chord = vi.fn();
    await bind([{ keys: 'g n', handler: chord }]);
    await press('g');
    await run(() => void vi.advanceTimersByTime(1200));
    await press('n');
    expect(chord).not.toHaveBeenCalled();
    await press('g');
    await press('n', { ctrlKey: true });
    expect(chord).not.toHaveBeenCalled();
  });

  it('is not cancelled by a modifier key pressed between the two keys', async () => {
    const chord = vi.fn();
    await bind([{ keys: 'g ?', handler: chord }]);
    await press('g');
    await press('Shift', { shiftKey: true });
    await press('?', { shiftKey: true });
    expect(chord).toHaveBeenCalledTimes(1);
  });

  it('works on a non-Latin layout through the physical key', async () => {
    const goHome = vi.fn();
    const search = vi.fn();
    await bind([
      { keys: 'g h', handler: goHome },
      { keys: 'mod+k', allowInInput: true, handler: search },
    ]);
    await press('п', { code: 'KeyG' }); // Russian layout: the G key types п
    await press('р', { code: 'KeyH' });
    expect(goHome).toHaveBeenCalledTimes(1);
    await press('л', { code: 'KeyK', ctrlKey: true });
    expect(search).toHaveBeenCalledTimes(1);
  });

  it('ignores keys that are part of an input-method composition', async () => {
    const n = vi.fn();
    await bind([{ keys: 'n', handler: n }]);
    await press('n', { isComposing: true });
    await press('Process', { keyCode: 229 });
    expect(n).not.toHaveBeenCalled();
  });

  it('removes its listener when the last component goes', async () => {
    const n = vi.fn();
    const view = await mount(createElement(Bind, { bindings: [{ keys: 'n', handler: n }] }));
    await view.unmount();
    await press('n');
    expect(n).not.toHaveBeenCalled();
  });
});

function OneKey({ handler }: { handler: () => void }) {
  useHotkeys([{ keys: 'n', handler }]);
  return null;
}

describe('Chrome’s autofill', () => {
  it('sends a "keydown" with no key: not a shortcut, and not an error', async () => {
    const errors: unknown[] = [];
    const onError = (e: ErrorEvent) => void errors.push(e.error);
    window.addEventListener('error', onError);
    const handler = vi.fn();
    const m = await mount(createElement(OneKey, { handler }));
    await run(() => void document.body.dispatchEvent(new Event('keydown', { bubbles: true })));
    await m.unmount();
    window.removeEventListener('error', onError);
    expect(errors).toEqual([]);
    expect(handler).not.toHaveBeenCalled();
  });
});
