import { describe, expect, it, vi } from 'vitest';
import { jpegOrientation } from '@/features/tools/lib/pdf/exif';
import {
  AVATAR_PRESET,
  attempts,
  browserEnv,
  CHAT_IMAGE_PRESET,
  type Decoded,
  encodeWithinCaps,
  extensionFor,
  fitWithin,
  gifFrameCount,
  type ImageEnv,
  ImageResizeError,
  isAnimatedImage,
  orientationMatrix,
  orientedSize,
  renamedFor,
  resizeImage,
  withExifOrientation,
} from './imageResize';

// ── fixtures ─────────────────────────────────────────────────────────────────

/** A GIF with `frames` 1×1 image blocks and a graphic-control extension before each. */
function gif(frames: number): Uint8Array {
  const out: number[] = [...'GIF89a'].map((c) => c.charCodeAt(0));
  out.push(1, 0, 1, 0, 0x80, 0, 0); // 1×1, global colour table of 2 entries
  out.push(0, 0, 0, 255, 255, 255);
  for (let i = 0; i < frames; i++) {
    out.push(0x21, 0xf9, 4, 0, 10, 0, 0, 0); // graphic control extension
    out.push(0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0); // image descriptor, no local table
    out.push(2, 2, 0x44, 0x01, 0); // LZW min code size, one data sub-block, terminator
  }
  out.push(0x3b);
  return new Uint8Array(out);
}

/** A JPEG whose only content is an EXIF block carrying this orientation (enough for `jpegOrientation`). */
function jpegWithOrientation(o: number): Uint8Array {
  const tiff = [0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, o, 0, 0, 0, 0, 0, 0, 0];
  const body = [...'Exif'].map((c) => c.charCodeAt(0)).concat([0, 0], tiff);
  const size = body.length + 2;
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, size >> 8, size & 0xff, ...body, 0xff, 0xd9]);
}

const webp = (animated: boolean) => {
  const b = new Uint8Array(32);
  b.set(
    [...'RIFF'].map((c) => c.charCodeAt(0)),
    0,
  );
  b.set(
    [...'WEBPVP8X'].map((c) => c.charCodeAt(0)),
    8,
  );
  b[20] = animated ? 0x02 : 0;
  return b;
};

const png = (animated: boolean) => {
  const chunk = (name: string, len: number) => [0, 0, 0, len, ...[...name].map((c) => c.charCodeAt(0)), ...new Array(len + 4).fill(0)];
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', 13), ...(animated ? chunk('acTL', 8) : []), ...chunk('IDAT', 4)]);
};

const file = (bytes: Uint8Array | number, type: string, name = 'pic.jpg') =>
  new File([typeof bytes === 'number' ? new Uint8Array(bytes) : bytes.slice()], name, { type });

/** A decoder/encoder standing in for the canvas: the "encoded" size is the pixel count times a bytes-per-pixel the test sets. */
function fakeEnv(opts: { width: number; height: number; bytesPerPixel?: (quality: number) => number; webp?: boolean; failDecode?: boolean }) {
  const encoded: Array<{ w: number; h: number; type: string; q: number; flatten: boolean }> = [];
  const decodedWith: number[] = [];
  const env: ImageEnv = {
    async decode(_f, orientation) {
      if (opts.failDecode) throw new Error('corrupt');
      decodedWith.push(orientation);
      const size = orientedSize(opts.width, opts.height, orientation);
      return { width: size.width, height: size.height, draw: () => {}, close: vi.fn() } satisfies Decoded;
    },
    async encode(_d, w, h, type, q, flatten) {
      encoded.push({ w, h, type, q, flatten });
      if (type === 'image/webp' && opts.webp === false) return new Blob([new Uint8Array(10)], { type: 'image/png' }); // what a browser without WebP writes
      const bytes = Math.round(w * h * (opts.bytesPerPixel?.(q) ?? 0.2));
      return new Blob([new Uint8Array(bytes)], { type });
    },
  };
  return { env, encoded, decodedWith };
}

// ── the maths ────────────────────────────────────────────────────────────────

describe('fitWithin', () => {
  it('scales the long edge down to the limit and keeps the proportions', () => {
    expect(fitWithin(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3000, 4000, 1600)).toEqual({ width: 1200, height: 1600 });
    expect(fitWithin(1000, 1000, 256)).toEqual({ width: 256, height: 256 });
  });
  it('never enlarges, never returns less than one pixel', () => {
    expect(fitWithin(800, 600, 1600)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(5000, 1, 1600)).toEqual({ width: 1600, height: 1 });
    expect(fitWithin(0, 0, 1600)).toEqual({ width: 1, height: 1 });
  });
});

describe('EXIF orientation', () => {
  it('quarter turns swap the sides, the others do not', () => {
    for (const o of [5, 6, 7, 8]) expect(orientedSize(400, 300, o)).toEqual({ width: 300, height: 400 });
    for (const o of [1, 2, 3, 4]) expect(orientedSize(400, 300, o)).toEqual({ width: 400, height: 300 });
  });

  it('every matrix puts the source corners inside the displayed rectangle (so nothing is cropped or left blank)', () => {
    const sw = 400;
    const sh = 300;
    for (let o = 1; o <= 8; o++) {
      const [a, b, c, d, e, f] = orientationMatrix(o, sw, sh);
      const out = orientedSize(sw, sh, o);
      for (const [x, y] of [
        [0, 0],
        [sw, 0],
        [0, sh],
        [sw, sh],
      ] as const) {
        const nx = a * x + c * y + e;
        const ny = b * x + d * y + f;
        expect(nx).toBeGreaterThanOrEqual(0);
        expect(nx).toBeLessThanOrEqual(out.width);
        expect(ny).toBeGreaterThanOrEqual(0);
        expect(ny).toBeLessThanOrEqual(out.height);
      }
    }
  });

  it('6 is a quarter turn clockwise: the top-left corner ends up top-right', () => {
    const [a, b, c, d, e, f] = orientationMatrix(6, 400, 300);
    expect([a * 0 + c * 0 + e, b * 0 + d * 0 + f]).toEqual([300, 0]);
    expect([a * 400 + c * 0 + e, b * 400 + d * 0 + f]).toEqual([300, 400]); // top-right → bottom-right
  });

  it('1 is the identity', () => {
    expect(orientationMatrix(1, 10, 20)).toEqual([1, 0, 0, 1, 0, 0]);
  });
});

describe('the EXIF probe', () => {
  it('splices a tag the PDF tools’ reader understands, for every orientation', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 2, 0xff, 0xd9]);
    for (let o = 1; o <= 8; o++) expect(jpegOrientation(withExifOrientation(jpeg, o))).toBe(o);
  });
});

describe('what moves', () => {
  it('counts GIF frames', () => {
    expect(gifFrameCount(gif(1))).toBe(1);
    expect(gifFrameCount(gif(3))).toBeGreaterThan(1);
    expect(gifFrameCount(new Uint8Array([1, 2, 3]))).toBe(0);
  });
  it('knows an animated GIF, WebP and PNG from a still one', () => {
    expect(isAnimatedImage(gif(5), 'image/gif')).toBe(true);
    expect(isAnimatedImage(gif(1), 'image/gif')).toBe(false);
    expect(isAnimatedImage(webp(true), 'image/webp')).toBe(true);
    expect(isAnimatedImage(webp(false), 'image/webp')).toBe(false);
    expect(isAnimatedImage(png(true), 'image/png')).toBe(true);
    expect(isAnimatedImage(png(false), 'image/png')).toBe(false);
    expect(isAnimatedImage(jpegWithOrientation(1), 'image/jpeg')).toBe(false);
  });
});

describe('names', () => {
  it('follows the new type', () => {
    expect(renamedFor('IMG_0042.HEIC', 'image/webp')).toBe('IMG_0042.webp');
    expect(renamedFor('holiday.jpeg', 'image/jpeg')).toBe('holiday.jpg');
    expect(renamedFor('', 'image/webp')).toBe('image.webp');
    expect(renamedFor('a.b.c.png', 'image/webp')).toBe('a.b.c.webp');
    expect(extensionFor('image/gif')).toBe('gif');
  });
  it('quality steps down, then size', () => {
    const a = attempts(0.82);
    expect(a[0]).toEqual({ scale: 1, quality: 0.82 });
    expect(a.map((x) => x.quality)).toEqual([0.82, 0.7, 0.58, 0.7, 0.7]);
    expect(a.map((x) => x.scale)).toEqual([1, 1, 1, 0.75, 0.5]);
    expect(a.at(-1)?.scale).toBe(0.5);
    expect(Math.min(...attempts(0.45).map((x) => x.quality))).toBeGreaterThanOrEqual(0.4);
  });
});

// ── the caps ─────────────────────────────────────────────────────────────────

describe('resizeImage', () => {
  it('shrinks a big photo to the long-edge limit as WebP at the preset quality, and renames it', async () => {
    const { env, encoded } = fakeEnv({ width: 4032, height: 3024 });
    const r = await resizeImage(file(5_000_000, 'image/jpeg', 'IMG_1.JPG'), CHAT_IMAGE_PRESET, env);
    expect(r).toMatchObject({ width: 1600, height: 1200, reencoded: true });
    expect(r.file.type).toBe('image/webp');
    expect(r.file.name).toBe('IMG_1.webp');
    expect(encoded[0]).toEqual({ w: 1600, h: 1200, type: 'image/webp', q: 0.82, flatten: false });
    expect(r.file.size).toBeLessThan(CHAT_IMAGE_PRESET.maxBytes);
  });

  it('never enlarges a small picture', async () => {
    const { env } = fakeEnv({ width: 300, height: 200 });
    expect(await resizeImage(file(40_000, 'image/png', 'a.png'), CHAT_IMAGE_PRESET, env)).toMatchObject({ width: 300, height: 200 });
  });

  it('hands the EXIF orientation of a JPEG to the decoder (so a sideways phone photo is drawn upright) — and only for JPEGs', async () => {
    const jpeg = fakeEnv({ width: 4000, height: 3000 });
    const r = await resizeImage(file(jpegWithOrientation(6), 'image/jpeg'), CHAT_IMAGE_PRESET, jpeg.env);
    expect(jpeg.decodedWith).toEqual([6]);
    expect(r).toMatchObject({ width: 1200, height: 1600 }); // the displayed (portrait) size is what is fitted
    const other = fakeEnv({ width: 400, height: 300 });
    await resizeImage(file(webp(false), 'image/webp', 'a.webp'), CHAT_IMAGE_PRESET, other.env);
    expect(other.decodedWith).toEqual([1]);
  });

  it('steps quality down, then size, to get under the byte cap — and reports calmly when nothing fits', async () => {
    // 1600×1200 at 0.5 bytes/pixel/quality-unit would be way over 2 MB until size drops
    const tight = fakeEnv({ width: 4000, height: 3000, bytesPerPixel: (q) => q * 2 });
    const r = await resizeImage(file(8_000_000, 'image/jpeg'), CHAT_IMAGE_PRESET, tight.env);
    expect(r.file.size).toBeLessThanOrEqual(CHAT_IMAGE_PRESET.maxBytes);
    expect(tight.encoded.length).toBeGreaterThan(1);

    const hopeless = fakeEnv({ width: 4000, height: 3000, bytesPerPixel: () => 50 });
    const err = await resizeImage(file(8_000_000, 'image/jpeg'), CHAT_IMAGE_PRESET, hopeless.env).catch((e) => e);
    expect(err).toBeInstanceOf(ImageResizeError);
    expect(err.code).toBe('too_large');
    expect(err.message).toMatch(/still over 2 MB after shrinking/);
    expect(hopeless.encoded).toHaveLength(attempts(CHAT_IMAGE_PRESET.quality).length);
  });

  it('falls back to JPEG (on a white background) when the browser cannot write WebP, unless WebP is required', async () => {
    const noWebp = fakeEnv({ width: 800, height: 600, webp: false });
    const r = await resizeImage(file(300_000, 'image/png', 'shot.png'), CHAT_IMAGE_PRESET, noWebp.env);
    expect(r.file.type).toBe('image/jpeg');
    expect(r.file.name).toBe('shot.jpg');
    expect(noWebp.encoded.at(-1)).toMatchObject({ type: 'image/jpeg', flatten: true });
    const strict = await resizeImage(file(300_000, 'image/png'), { ...CHAT_IMAGE_PRESET, webpOnly: true }, noWebp.env).catch((e) => e);
    expect(strict).toMatchObject({ code: 'unsupported' });
  });

  it('lets an animated GIF through untouched — never re-encoded — but refuses one over the animated cap', async () => {
    const { env, encoded } = fakeEnv({ width: 10, height: 10 });
    const small = file(gif(4), 'image/gif', 'dance.gif');
    const r = await resizeImage(small, CHAT_IMAGE_PRESET, env);
    expect(r.file).toBe(small);
    expect(r.reencoded).toBe(false);
    expect(encoded).toEqual([]);

    // a large animated GIF: pad the bytes after the trailer so it is big but still parses as 4 frames
    const padded = new Uint8Array(gif(4).length + 3_500_000);
    padded.set(gif(4));
    const err = await resizeImage(file(padded, 'image/gif', 'huge.gif'), CHAT_IMAGE_PRESET, env).catch((e) => e);
    expect(err).toMatchObject({ code: 'too_large' });
    expect(err.message).toMatch(/animation is over 3 MB/);
  });

  it('a still GIF is treated as a picture (re-encoded), animated WebP and APNG pass through', async () => {
    const { env, encoded } = fakeEnv({ width: 100, height: 100 });
    expect((await resizeImage(file(gif(1), 'image/gif', 'still.gif'), CHAT_IMAGE_PRESET, env)).reencoded).toBe(true);
    expect((await resizeImage(file(webp(true), 'image/webp', 'a.webp'), CHAT_IMAGE_PRESET, env)).reencoded).toBe(false);
    expect((await resizeImage(file(png(true), 'image/png', 'a.png'), CHAT_IMAGE_PRESET, env)).reencoded).toBe(false);
    expect(encoded).toHaveLength(1);
  });

  it('refuses what is not an image, and what cannot be decoded', async () => {
    const { env } = fakeEnv({ width: 1, height: 1, failDecode: true });
    await expect(resizeImage(file(10, 'video/mp4', 'a.mp4'), CHAT_IMAGE_PRESET, env)).rejects.toMatchObject({ code: 'not_image' });
    await expect(resizeImage(file(10, 'image/png', 'a.png'), CHAT_IMAGE_PRESET, env)).rejects.toMatchObject({ code: 'unreadable' });
  });

  it('closes the decoded picture when it is done', async () => {
    const close = vi.fn();
    const env: ImageEnv = {
      decode: async () => ({ width: 10, height: 10, draw: () => {}, close }),
      encode: async (_d, w, h, type) => new Blob([new Uint8Array(w * h)], { type }),
    };
    await resizeImage(file(100, 'image/png', 'a.png'), CHAT_IMAGE_PRESET, env);
    expect(close).toHaveBeenCalledTimes(1);
  });
});

describe('the profile photo', () => {
  it('is at most 256 px, within 200 KB, WebP only', async () => {
    const { env, encoded } = fakeEnv({ width: 256, height: 256 });
    const { blob, width, height } = await encodeWithinCaps({ width: 256, height: 256, draw: () => {} }, AVATAR_PRESET, env);
    expect([width, height]).toEqual([256, 256]);
    expect(blob.type).toBe('image/webp');
    expect(blob.size).toBeLessThanOrEqual(AVATAR_PRESET.maxBytes);
    expect(encoded[0]?.q).toBe(0.85);
  });

  it('a bigger source is brought down to 256 px, and a browser without WebP is told so rather than uploading something the bucket refuses', async () => {
    const big = fakeEnv({ width: 2000, height: 2000 });
    expect((await encodeWithinCaps({ width: 2000, height: 2000, draw: () => {} }, AVATAR_PRESET, big.env)).width).toBe(256);
    const none = fakeEnv({ width: 256, height: 256, webp: false });
    await expect(encodeWithinCaps({ width: 256, height: 256, draw: () => {} }, AVATAR_PRESET, none.env)).rejects.toMatchObject({ code: 'unsupported' });
  });
});

describe('drawing a decoded picture', () => {
  it('fills the whole canvas, also for a long thin screenshot whose short side was rounded', async () => {
    vi.stubGlobal('createImageBitmap', async () => ({ width: 104, height: 16_000, close: () => {} }));
    const size = fitWithin(104, 16_000, 1600); // 10.4 px wide → 10
    const setTransform = vi.fn();
    const ctx = { setTransform, drawImage: vi.fn() } as unknown as CanvasRenderingContext2D;
    (await browserEnv.decode(new Blob(), 1)).draw(ctx, size.width, size.height);
    vi.unstubAllGlobals();
    const [a, , , d] = setTransform.mock.calls[0] as number[];
    expect([104 * (a as number), 16_000 * (d as number)]).toEqual([10, 1600]);
  });
});
