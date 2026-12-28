import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { Onboarding } from '@/app/Onboarding';
import { useProfileSync } from '@/lib/supabase/profile';
import { useAuthStore } from '@/store/useAuthStore';
import { useUserStore } from '@/store/useUserStore';
import { click, type Mounted, mount, run, type } from '@/test/render';

const toast = vi.hoisted(() => ({ success: vi.fn() }));
vi.mock('@/lib/toast', () => ({ notify: { success: toast.success, error: vi.fn(), info: vi.fn(), action: vi.fn(), undo: vi.fn() } }));
vi.mock('@/lib/supabase/username', () => ({ useUsernameAvailability: () => 'available' }));

let view: Mounted | null = null;
afterEach(async () => {
  await view?.unmount();
  view = null;
});
const button = (name: string) => [...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent?.trim() === name) as HTMLButtonElement;

it('a double click on the last button welcomes the person once', async () => {
  useAuthStore.setState({ status: 'signedIn', user: { id: 'u1', email: 'a@b.c', provider: 'google', name: 'Sam' } });
  useProfileSync.setState({ ready: true });
  useUserStore.setState({ onboarded: false });
  view = await mount(createElement(Onboarding));
  await type(document.querySelector('#ob-name') as HTMLInputElement, 'Sam Okafor');
  await click(button('Continue'));
  const start = button('Start using pact');
  await run(() => {
    start.click();
    start.click(); // the dialog is still there, fading out
  });
  expect(useUserStore.getState()).toMatchObject({ onboarded: true, currentUser: { displayName: 'Sam Okafor', username: 'samokafor' } });
  expect(toast.success).toHaveBeenCalledTimes(1);
});
