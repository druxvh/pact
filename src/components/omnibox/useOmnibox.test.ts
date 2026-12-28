import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommandPalette } from '@/app/CommandPalette';
import { domId, ENGINE, isActionsKey } from '@/components/omnibox/useOmnibox';
import { IS_MAC } from '@/lib/hotkeys';
import { MAX_PINNED } from '@/lib/omnibox/frecency';
import { useAuthStore } from '@/store/useAuthStore';
import { useUiStore } from '@/store/useUiStore';
import { type Mounted, mount, press, run, type } from '@/test/render';

const ext = vi.hoisted(() => ({ openUrl: vi.fn() }));
vi.mock('@/lib/ext', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/ext')>()), openUrl: ext.openUrl }));
vi.mock('@/lib/clipboard', () => ({ copyText: vi.fn(async () => true) }));

let view: Mounted | null = null;
const input = () => document.querySelector('input[role="combobox"]') as HTMLInputElement;
const open = (v: boolean) => run(() => void useUiStore.setState({ paletteOpen: v }));
const mod = IS_MAC ? { metaKey: true } : { ctrlKey: true };
const tick = (ms: number) => run(() => void vi.advanceTimersByTime(ms));

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  ext.openUrl.mockClear();
  useAuthStore.setState({ status: 'guest', user: null });
  useUiStore.setState({ paletteOpen: false });
  view = await mount(createElement(CommandPalette));
  await open(true);
});
afterEach(async () => {
  await open(false);
  await view?.unmount();
  vi.useRealTimers();
});

describe('the palette after copying an answer', () => {
  it('closes by itself', async () => {
    await type(input(), '2+2');
    await press(input(), 'Enter');
    expect(useUiStore.getState().paletteOpen).toBe(true);
    await tick(800);
    expect(useUiStore.getState().paletteOpen).toBe(false);
  });

  it('stays open when it was closed and opened again, or typed in, before that', async () => {
    await type(input(), '2+2');
    await press(input(), 'Enter');
    await open(false);
    await open(true);
    await tick(800);
    expect(useUiStore.getState().paletteOpen).toBe(true);

    await type(input(), '2+2');
    await press(input(), 'Enter');
    await type(input(), '2+23');
    await tick(800);
    expect(useUiStore.getState().paletteOpen).toBe(true);
  });
});

it('the action panel runs the keys it prints: ⌘↵ opens a new tab, not the highlighted first action', async () => {
  await type(input(), 'github.com');
  await press(input(), '/', { code: 'Slash', ...mod });
  expect(document.querySelector('[role="menu"]')).not.toBeNull();
  await press(input(), 'Enter', mod);
  await tick(50);
  expect(ext.openUrl).toHaveBeenCalledWith('https://github.com', { newTab: true });
});

it('Ctrl+- on a layout with the minus where US has the slash is still the browser’s zoom', () => {
  expect(isActionsKey({ key: '-', code: 'Slash', altKey: false }, true)).toBe(false);
  expect(isActionsKey({ key: '/', code: 'Digit7', altKey: false }, true)).toBe(true);
  expect(isActionsKey({ key: '.', code: 'Slash', altKey: false }, true)).toBe(true); // Russian
});

it('rows whose ids differ only in letters outside a–z keep separate DOM ids', () => {
  const ids = ['search:猫', 'search:犬', 'search:c++', 'search:c--', 'search:c__'].map((i) => domId('o', i));
  expect(new Set(ids).size).toBe(ids.length);
});

it('the empty palette has room for every pin', () => {
  expect(ENGINE.palette.caps?.pinned).toBe(MAX_PINNED);
});
