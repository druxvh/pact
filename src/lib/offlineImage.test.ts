import { describe, expect, it } from 'vitest';
import { showImage } from './offlineImage';

describe('showImage (a remote picture or its fallback)', () => {
  it('shows the picture when there is an address and nothing has failed', () => {
    expect(showImage('https://x.test/a.webp', null, 0)).toBe(true);
  });

  it('falls back when there is no address at all', () => {
    expect(showImage(undefined, null, 0)).toBe(false);
    expect(showImage(null, null, 0)).toBe(false);
    expect(showImage('', null, 0)).toBe(false);
  });

  it('falls back once that address failed', () => {
    expect(showImage('https://x.test/a.webp', { src: 'https://x.test/a.webp', epoch: 0 }, 0)).toBe(false);
  });

  it('tries a different address straight away', () => {
    expect(showImage('https://x.test/b.webp', { src: 'https://x.test/a.webp', epoch: 0 }, 0)).toBe(true);
  });

  it('tries the same address again once the connection has come back since it failed', () => {
    expect(showImage('https://x.test/a.webp', { src: 'https://x.test/a.webp', epoch: 0 }, 1)).toBe(true);
  });
});
