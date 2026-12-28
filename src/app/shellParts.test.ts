import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GUEST_SECTIONS, SECTION_BY_ID } from '@/app/routes';
import { MobileNav } from '@/app/Sidebar';
import { WallpaperLayer } from '@/app/WallpaperLayer';
import { CommandForm } from '@/features/commands/CommandForm';
import { tourSteps } from '@/features/tour/logic';
import { useAppearanceStore } from '@/store/useAppearanceStore';
import { type Mounted, mount, run, type } from '@/test/render';

const assets = vi.hoisted(() => ({ getAsset: vi.fn() }));
vi.mock('@/lib/assets', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/assets')>()), getAsset: assets.getAsset }));

let view: Mounted | null = null;
afterEach(async () => {
  await view?.unmount();
  view = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

let made = 0;
beforeEach(() => {
  made = 0;
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:${++made}`);
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  vi.stubGlobal(
    'Image',
    class {
      onload?: () => void;
      set src(_: string) {
        queueMicrotask(() => this.onload?.());
      }
    },
  );
});

it('a new picture replaces the old one although both are stored under the same id', async () => {
  const pick = (name: string, bytes: string) =>
    run(async () => {
      assets.getAsset.mockResolvedValue(new Blob([bytes], { type: 'image/jpeg' }));
      useAppearanceStore.setState({ wallpaper: { kind: 'image', id: 'wallpaper-image', name } });
      await Promise.resolve();
    });
  const painted = () => (view?.container.firstElementChild as HTMLElement | null)?.style.backgroundImage ?? '';
  await pick('a.jpg', 'one');
  view = await mount(createElement(WallpaperLayer));
  await run(() => {});
  expect(painted()).toContain('blob:1');
  await pick('b.jpg', 'another');
  await run(() => {});
  expect(painted()).toContain('blob:2');
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:1');
  // the same picture again (another tab saved some other setting): nothing is reloaded
  await pick('b.jpg', 'another');
  await run(() => {});
  expect(painted()).toContain('blob:2');
  expect(made).toBe(2);
  await run(() => void useAppearanceStore.setState({ wallpaper: { kind: 'none' } }));
  expect(painted()).toBe('');
});

it('the bottom bar says how much is unread, as the rail does', async () => {
  view = await mount(createElement(MobileNav, { badges: { chat: 3 } }));
  expect(view.container.querySelector('[data-tour="nav-chat"]')?.getAttribute('aria-label')).toBe('Chat, 3 unread');
});

it('the guest tour does not say a page that works without an account needs one', () => {
  const body = tourSteps('guest', { mod: '⌘', captureKeys: [] }).find((s) => s.id === 'sections')?.body ?? '';
  const locked = body.slice(0, body.indexOf('need a free account'));
  for (const id of GUEST_SECTIONS) expect(locked).not.toContain(SECTION_BY_ID[id].label);
});

it('emptying the emoji field takes the emoji off the quicklink', async () => {
  view = await mount(createElement(CommandForm, { kind: 'quicklink', initial: { icon: 'emoji:🍵' }, variant: 'inline', onDone: () => {}, onCancel: () => {} }));
  const field = view.container.querySelector('input[id$="-emoji"]') as HTMLInputElement;
  expect(field.value).toBe('🍵');
  await type(field, '');
  expect(view.container.querySelector('[role="radio"][aria-label="Site icon"]')?.getAttribute('aria-checked')).toBe('true');
});
