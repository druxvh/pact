import { beforeEach, describe, expect, it, vi } from 'vitest';

const tabs = vi.hoisted(() => ({ update: vi.fn(async () => {}), create: vi.fn(async () => {}) }));
vi.mock('wxt/browser', () => ({ browser: { tabs, runtime: { id: 'x' } } }));

import { openUrl } from './ext';

beforeEach(() => vi.clearAllMocks());

describe('openUrl', () => {
  it('sends every address a page may not open itself through the tabs API, however it is typed', () => {
    for (const url of ['chrome://settings', 'Chrome://settings', 'view-source:https://a.dev', 'file:///tmp/a.html', 'about:blank']) {
      openUrl(url);
      expect(tabs.update).toHaveBeenLastCalledWith({ url });
    }
  });
});
