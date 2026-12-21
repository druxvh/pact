import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, describe, expect, it } from 'vitest';
import { useSettingsStore } from '@/store/useSettingsStore';
import { AnalyticsRow } from './AnalyticsRow';

const squash = (s: string) => s.replace(/\s+/g, '');

/** What a person reads in the row, rendered for real (a server render would show the store's initial state, not the one a test sets). */
function text(): string {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(createElement(AnalyticsRow)));
  const out = squash(host.textContent ?? '');
  act(() => root.unmount());
  host.remove();
  return out;
}

describe('Settings → Your data → Anonymous usage statistics', () => {
  beforeEach(() => useSettingsStore.setState({ analytics: true }));

  it('says it is on by default and what a count carries, including the identifiers, instead of only "no content, no IP"', () => {
    const t = text();
    for (const phrase of [
      'On by default',
      'random install ID',
      'pact version',
      'browser type',
      'language',
      'time zone',
      'account ID',
      'never what you write, search or open',
      'server logs',
    ]) {
      expect(t, phrase).toContain(squash(phrase));
    }
  });

  it('does not claim "no IP" outright: pact stores none, but the hosting provider’s own logs see it', () => {
    const t = text();
    expect(t).toContain(squash('doesn’t store IP addresses'));
    expect(t).not.toContain(squash('no IP.'));
  });

  it('says plainly when it is off', () => {
    useSettingsStore.setState({ analytics: false });
    expect(text()).toContain(squash('It’s off: nothing is counted or sent.'));
  });

  it('names the other places a guest can turn it off, because a guest cannot open Settings (the row itself says where the notice and the switch live in the policy)', () => {
    expect(text()).toContain(squash('Details'));
  });
});
