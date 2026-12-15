import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@/test/render';

vi.mock('@/lib/supabase/client', async (orig) => ({
  ...(await orig<typeof import('@/lib/supabase/client')>()),
  isBackendConfigured: true,
  EMAIL_SIGN_IN_ENABLED: false,
}));
const { AgreeNotice, GUIDELINES_PAGE, guidelinesUrl, privacyUrl, TERMS_PAGE, termsUrl } = await import('./links');
const { SignInCard } = await import('@/app/SignIn');
const { AboutSection } = await import('@/features/settings/AboutSection');

let unmount: (() => Promise<void>) | null = null;
afterEach(async () => {
  await unmount?.();
  unmount = null;
  document.body.innerHTML = '';
});

const links = (root: ParentNode) =>
  [...root.querySelectorAll<HTMLAnchorElement>('a')].map((a) => [a.textContent?.trim(), a.getAttribute('href'), a.target, a.rel]);

describe('the Terms, Privacy and guidelines links', () => {
  it('sit next to privacy.html as extension pages', () => {
    expect(termsUrl()).toBe(TERMS_PAGE);
    expect(guidelinesUrl()).toBe(GUIDELINES_PAGE);
    expect([termsUrl(), privacyUrl(), guidelinesUrl()]).toEqual(['/terms.html', '/privacy.html', '/guidelines.html']);
  });

  it('the notice says it in one calm line, with both words as links that open in a new tab', async () => {
    const m = await mount(createElement(AgreeNotice));
    unmount = m.unmount;
    expect(m.container.textContent).toBe('By continuing you agree to the Terms and the Privacy policy and confirm you are 13 or older.');
    expect(links(m.container)).toEqual([
      ['Terms', '/terms.html', '_blank', 'noopener noreferrer'],
      ['Privacy policy', '/privacy.html', '_blank', 'noopener noreferrer'],
    ]);
    expect(m.container.querySelector('input')).toBeNull(); // a notice, not a checkbox
  });

  it('the sign-in card carries the notice and no checkbox stands in front of the sign-in buttons', async () => {
    const m = await mount(createElement(SignInCard));
    unmount = m.unmount;
    expect(m.container.querySelector('[data-agree-notice]')?.textContent).toContain('13 or older');
    expect(m.container.querySelector('input[type="checkbox"]')).toBeNull();
    expect([...m.container.querySelectorAll('button')].some((b) => b.textContent?.includes('Continue with GitHub') && !b.disabled)).toBe(true);
  });

  it('Settings → About has the Terms · Privacy · Community guidelines row', async () => {
    const m = await mount(createElement(AboutSection));
    unmount = m.unmount;
    const all = links(m.container).map((l) => l[1]);
    expect(all).toEqual(expect.arrayContaining(['/terms.html', '/privacy.html', '/guidelines.html']));
    const row = [...m.container.querySelectorAll('a')].filter((a) => ['Terms', 'Privacy', 'Community guidelines'].includes(a.textContent?.trim() ?? ''));
    expect(row.map((a) => a.target)).toEqual(['_blank', '_blank', '_blank']);
  });
});
