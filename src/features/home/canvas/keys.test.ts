import { beforeEach, describe, expect, it, vi } from 'vitest';
import { checkKey, looksLikeKey, maskKey, PROVIDER_IDS, PROVIDERS, useKeysStore } from './keys';

const GOOD = {
  openweather: 'a'.repeat(32),
  finnhub: 'c'.repeat(20),
  coingecko: `CG-${'x'.repeat(24)}`,
  github: `ghp_${'x'.repeat(36)}`,
  todoist: 'b'.repeat(40),
  tmdb: 'd'.repeat(32),
} as const;
const reply = (status: number) => vi.fn(async () => new Response('{}', { status })) as unknown as typeof fetch & ReturnType<typeof vi.fn>;

beforeEach(() => useKeysStore.setState({ keys: {} }));

describe('api keys', () => {
  it.each(PROVIDER_IDS)('%s: accepts its kind of key, refuses a web address and an empty one', (id) => {
    expect(looksLikeKey(id, ` ${GOOD[id]} `)).toBe(true);
    for (const bad of ['', 'https://example.com/keys', 'my password', '<script>']) expect(looksLikeKey(id, bad)).toBe(false);
    expect(PROVIDERS[id].url).toMatch(/^https:/);
    expect(PROVIDERS[id].test(GOOD[id]).url).toMatch(/^https:/);
  });

  it('keeps a trimmed key and forgets it', () => {
    const { setKey, removeKey } = useKeysStore.getState();
    setKey('todoist', ` ${GOOD.todoist}\n`);
    setKey('tmdb', 'nonsense here');
    expect(useKeysStore.getState().keys).toEqual({ todoist: GOOD.todoist });
    removeKey('todoist');
    expect(useKeysStore.getState().keys).toEqual({});
  });

  it('shows only the end of one', () => expect(maskKey('secret-1234')).toBe('••••••••1234'));

  it('checks without cookies or a referrer, and reads the answer', async () => {
    for (const [status, says] of [
      [200, 'ok'],
      [429, 'ok'],
      [401, 'refused'],
      [403, 'refused'],
      [500, 'unreachable'],
    ] as const) {
      const f = reply(status);
      expect(await checkKey('finnhub', GOOD.finnhub, f)).toBe(says);
      expect(f.mock.calls[0]?.[1]).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' });
    }
    expect(
      await checkKey('finnhub', GOOD.finnhub, (async () => {
        throw new TypeError('x');
      }) as typeof fetch),
    ).toBe('unreachable');
  });
});
