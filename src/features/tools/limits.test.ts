import { describe, expect, it } from 'vitest';
import { evaluate } from '@/features/tools/lib/calc';
import { checkImageSize, imageSize, MAX_EXPRESSION_CHARS, MAX_IMAGE_PIXELS } from '@/features/tools/limits';
import { isToolId } from '@/features/tools/registry';

const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const png = (w: number, h: number) =>
  new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, ...u32(w), ...u32(h), 8, 2, 0, 0, 0]);
const jpeg = (w: number, h: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 0, 0, 0]);
const gif = (w: number, h: number) => new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, w & 255, w >> 8, h & 255, h >> 8, 0, 0]);
const webpX = (w: number, h: number) => {
  const b = new Uint8Array(30);
  b.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58]);
  const w1 = w - 1;
  const h1 = h - 1;
  b.set([w1 & 255, (w1 >> 8) & 255, (w1 >> 16) & 255, h1 & 255, (h1 >> 8) & 255, (h1 >> 16) & 255], 24);
  return b;
};

describe('image size from the header', () => {
  it('reads PNG, JPEG, GIF and WebP dimensions without decoding', () => {
    expect(imageSize(png(20000, 10))).toEqual({ width: 20000, height: 10 });
    expect(imageSize(jpeg(4000, 3000))).toEqual({ width: 4000, height: 3000 });
    expect(imageSize(gif(300, 200))).toEqual({ width: 300, height: 200 });
    expect(imageSize(webpX(5000, 4000))).toEqual({ width: 5000, height: 4000 });
  });
  it('returns null for things it does not know', () => {
    expect(imageSize(new Uint8Array([1, 2, 3]))).toBeNull();
    expect(imageSize(new TextEncoder().encode('not an image at all, just text'))).toBeNull();
  });
  it('refuses a 20,000 x 20,000 picture but accepts a normal photo', async () => {
    const huge = new Blob([png(20000, 20000) as BlobPart]);
    expect(await checkImageSize(huge)).toMatch(/20,000 × 20,000/);
    expect(20000 * 20000).toBeGreaterThan(MAX_IMAGE_PIXELS);
    expect(await checkImageSize(new Blob([png(4000, 3000) as BlobPart]))).toBeNull();
    expect(await checkImageSize(new Blob([new Uint8Array([9, 9, 9])]))).toBeNull(); // unknown format: the browser decides
  });
});

describe('calculator input limit', () => {
  it('answers a normal expression and refuses a wall of text quickly', () => {
    expect(evaluate('2+2')).toEqual({ ok: true, value: 4 });
    const t0 = performance.now();
    const r = evaluate('1+'.repeat(MAX_EXPRESSION_CHARS) + '1');
    expect(r.ok).toBe(false);
    expect(performance.now() - t0).toBeLessThan(50);
    const nested = evaluate('('.repeat(1500) + '1' + ')'.repeat(1500));
    expect(typeof nested.ok).toBe('boolean'); // deep nesting is an answer or an error, never a thrown RangeError
  });
});

describe('tool ids', () => {
  it('only real tools are tool ids (not Object.prototype names)', () => {
    expect(isToolId('qr')).toBe(true);
    for (const bad of ['constructor', 'toString', '__proto__', 'hasOwnProperty', '', null]) expect(isToolId(bad)).toBe(false);
  });
});
