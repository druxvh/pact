/**
 * Makes pictures cheap BEFORE they leave the browser — Storage egress is the free tier's scarcest resource, and a phone photo
 * is 3–8 MB where the same picture at chat size is a few hundred KB.
 *
 *   • still images are decoded (JPEG EXIF orientation applied — by the browser, or by hand in an engine that doesn't — so a sideways
 *     phone photo lands upright), scaled so the
 *     long edge fits the preset, never enlarged, and re-encoded as WebP (JPEG only where the browser can't write WebP and the
 *     preset allows it). Re-encoding drops all metadata (EXIF/GPS, XMP, ICC), which is also a privacy win;
 *   • animated pictures (GIF, animated WebP / APNG / AVIF) are NOT re-encoded — a canvas would keep one frame — they pass through
 *     untouched, but a file over the animated cap is refused;
 *   • the result must fit the preset's hard byte cap: quality steps down, then size, and if it still doesn't fit the person is told
 *     so calmly (`ImageResizeError` with a message that is fit to show).
 *
 * Decoding and encoding sit behind `ImageEnv`, so the maths and the caps are tested without a canvas.
 */
import { jpegOrientation } from '@/features/tools/lib/pdf/exif';

export type ImagePreset = {
  /** Longest side, in pixels. */
  maxEdge: number;
  /** 0–1 WebP/JPEG quality to start from. */
  quality: number;
  /** The result must be no bigger than this. */
  maxBytes: number;
  /** An animated picture may pass through up to this size. */
  maxAnimatedBytes: number;
  /** Refuse (rather than fall back to JPEG) when the browser can't write WebP — the avatar bucket takes WebP only. */
  webpOnly?: boolean;
};

export const AVATAR_PRESET: ImagePreset = { maxEdge: 256, quality: 0.85, maxBytes: 200 * 1024, maxAnimatedBytes: 0, webpOnly: true };
/** Chat and community pictures: 1600 px on the long edge, quality ~0.82, 2 MB at most (typically 100–400 KB). */
export const CHAT_IMAGE_PRESET: ImagePreset = { maxEdge: 1600, quality: 0.82, maxBytes: 2 * 1024 * 1024, maxAnimatedBytes: 3 * 1024 * 1024 };

export type ImageResizeCode = 'not_image' | 'unreadable' | 'too_large' | 'unsupported';
export class ImageResizeError extends Error {
  constructor(
    readonly code: ImageResizeCode,
    message: string,
  ) {
    super(message);
    this.name = 'ImageResizeError';
  }
}

const MB = 1024 * 1024;
const fmtMb = (bytes: number) => `${Math.round((bytes / MB) * 10) / 10} MB`;

// ── pure helpers ─────────────────────────────────────────────────────────────

/** Scale (w, h) down so the long edge is at most `maxEdge`; never up. Whole pixels, at least 1. */
export function fitWithin(w: number, h: number, maxEdge: number): { width: number; height: number } {
  const long = Math.max(w, h);
  if (!(long > 0)) return { width: 1, height: 1 };
  if (long <= maxEdge) return { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) };
  const s = maxEdge / long;
  return { width: Math.max(1, Math.round(w * s)), height: Math.max(1, Math.round(h * s)) };
}

/** The size a picture shows at once its EXIF orientation (1–8) is applied: 5–8 are the quarter turns, which swap the sides. */
export function orientedSize(w: number, h: number, orientation: number): { width: number; height: number } {
  return orientation >= 5 && orientation <= 8 ? { width: h, height: w } : { width: w, height: h };
}

/**
 * The canvas matrix [a, b, c, d, e, f] (x' = ax + cy + e, y' = bx + dy + f) that draws an unrotated `sw`×`sh` picture the way its
 * EXIF orientation says it should be seen. Multiply by a scale to draw it smaller.
 */
export function orientationMatrix(orientation: number, sw: number, sh: number): [number, number, number, number, number, number] {
  switch (orientation) {
    case 2:
      return [-1, 0, 0, 1, sw, 0];
    case 3:
      return [-1, 0, 0, -1, sw, sh];
    case 4:
      return [1, 0, 0, -1, 0, sh];
    case 5:
      return [0, 1, 1, 0, 0, 0];
    case 6:
      return [0, 1, -1, 0, sh, 0];
    case 7:
      return [0, -1, -1, 0, sh, sw];
    case 8:
      return [0, -1, 1, 0, 0, sw];
    default:
      return [1, 0, 0, 1, 0, 0];
  }
}

/** Number of frames in a GIF (counted from its image blocks; a damaged file counts what was readable). */
export function gifFrameCount(bytes: Uint8Array): number {
  if (bytes.length < 13 || bytes[0] !== 0x47 || bytes[1] !== 0x49 || bytes[2] !== 0x46) return 0;
  const flags = bytes[10] ?? 0;
  let p = 13 + (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  let frames = 0;
  const skipSubBlocks = () => {
    while (p < bytes.length) {
      const n = bytes[p++] ?? 0;
      if (n === 0) return;
      p += n;
    }
  };
  while (p < bytes.length) {
    const b = bytes[p++];
    if (b === 0x3b) break;
    if (b === 0x21) {
      p += 1; // extension label
      skipSubBlocks();
    } else if (b === 0x2c) {
      frames += 1;
      if (frames > 1) return frames; // that is all we need to know
      const f = bytes[p + 8] ?? 0;
      p += 9 + (f & 0x80 ? 3 * 2 ** ((f & 7) + 1) : 0) + 1; // descriptor, local colour table, LZW minimum code size
      skipSubBlocks();
    } else {
      break; // not a block we know: stop
    }
  }
  return frames;
}

const ascii = (bytes: Uint8Array, at: number, text: string) => text.split('').every((c, i) => bytes[at + i] === c.charCodeAt(0));

/** Does this file move? Looks at the bytes, not at the name or the claimed type. */
export function isAnimatedImage(bytes: Uint8Array, type: string): boolean {
  if (type === 'image/gif' || ascii(bytes, 0, 'GIF8')) return gifFrameCount(bytes) > 1;
  // WebP: RIFF....WEBPVP8X, flags byte at 20, bit 1 = animation
  if (ascii(bytes, 0, 'RIFF') && ascii(bytes, 8, 'WEBP')) return ascii(bytes, 12, 'VP8X') && ((bytes[20] ?? 0) & 0x02) !== 0;
  // PNG: an `acTL` chunk before the image data makes it an APNG
  if (bytes[0] === 0x89 && ascii(bytes, 1, 'PNG')) {
    let p = 8;
    while (p + 8 <= bytes.length) {
      const len = ((bytes[p] ?? 0) << 24) | ((bytes[p + 1] ?? 0) << 16) | ((bytes[p + 2] ?? 0) << 8) | (bytes[p + 3] ?? 0);
      if (ascii(bytes, p + 4, 'acTL')) return true;
      if (ascii(bytes, p + 4, 'IDAT') || len < 0) return false;
      p += 12 + len;
    }
    return false;
  }
  // AVIF image sequence: the `ftyp` major brand is `avis`
  return ascii(bytes, 4, 'ftyp') && ascii(bytes, 8, 'avis');
}

const EXT: Record<string, string> = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/avif': 'avif' };
export const extensionFor = (type: string): string => EXT[type] ?? 'bin';

/** The picture's own name with the extension of what it has become (`IMG_0042.HEIC` → `IMG_0042.webp`). */
export function renamedFor(name: string, type: string): string {
  const base = name.replace(/\.[A-Za-z0-9]{1,5}$/, '').trim() || 'image';
  return `${base}.${extensionFor(type)}`;
}

/** The sequence of (scale, quality) attempts made to fit a byte cap, best first. */
export function attempts(quality: number): Array<{ scale: number; quality: number }> {
  const q = (d: number) => Math.max(0.4, Math.round((quality - d) * 100) / 100);
  return [
    { scale: 1, quality: q(0) },
    { scale: 1, quality: q(0.12) },
    { scale: 1, quality: q(0.24) },
    { scale: 0.75, quality: q(0.12) },
    { scale: 0.5, quality: q(0.12) },
  ];
}

// ── decoding / encoding (the part that needs a browser) ──────────────────────

/** A decoded picture, already in display orientation: `draw` paints all of it into `w`×`h`. */
export type Decoded = {
  width: number;
  height: number;
  draw(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, w: number, h: number): void;
  close?(): void;
};

export type ImageEnv = {
  decode(file: Blob, orientation: number): Promise<Decoded>;
  /** Paint `decoded` at `width`×`height` and encode it. `null` when the browser can't. `flatten`: white background (JPEG has no alpha). */
  encode(decoded: Decoded, width: number, height: number, type: 'image/webp' | 'image/jpeg', quality: number, flatten: boolean): Promise<Blob | null>;
};

/**
 * A JPEG with an EXIF orientation block spliced in right after its first marker (what a phone camera writes). Used to find out what
 * this browser does with the tag, and exported for the tests.
 */
export function withExifOrientation(jpeg: Uint8Array, orientation: number): Uint8Array {
  const tiff = [0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, orientation, 0, 0, 0, 0, 0, 0, 0];
  const body = [...'Exif'].map((c) => c.charCodeAt(0)).concat([0, 0], tiff);
  const size = body.length + 2;
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, size >> 8, size & 0xff, ...body, ...jpeg.subarray(2)]);
}

let appliesExif: Promise<boolean> | undefined;
/**
 * Does `createImageBitmap` already turn a photo upright by its EXIF tag? Current Chrome and Firefox do (whatever `imageOrientation`
 * says); older engines don't. Asked once, with a 2×1 picture tagged "rotate 90°": an answer 1 pixel wide means it did.
 */
function browserAppliesExif(): Promise<boolean> {
  appliesExif ??= (async () => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 2;
      canvas.height = 1;
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
      if (!blob) return true;
      const probe = await createImageBitmap(new Blob([withExifOrientation(new Uint8Array(await blob.arrayBuffer()), 6) as BlobPart], { type: 'image/jpeg' }));
      const turned = probe.width === 1;
      probe.close();
      return turned;
    } catch {
      return true;
    }
  })();
  return appliesExif;
}

export const browserEnv: ImageEnv = {
  async decode(file, orientation) {
    let source: ImageBitmap | HTMLImageElement;
    let manual = 1; // an <img> and a modern createImageBitmap both come back upright already
    if (typeof createImageBitmap === 'function') {
      source = await createImageBitmap(file);
      if (orientation > 1 && !(await browserAppliesExif())) manual = orientation; // …an old engine doesn't: do it here, from the EXIF tag
    } else {
      source = await new Promise<HTMLImageElement>((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
          URL.revokeObjectURL(url);
          resolve(img);
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error('decode'));
        };
        img.src = url;
      });
    }
    const sw = 'naturalWidth' in source ? source.naturalWidth : source.width;
    const sh = 'naturalHeight' in source ? source.naturalHeight : source.height;
    const size = orientedSize(sw, sh, manual);
    return {
      width: size.width,
      height: size.height,
      draw(ctx, w, h) {
        // each side by its own scale: whole pixels round the two differently, and on a long thin picture one scale left an empty strip
        const [sx, sy] = [w / size.width, h / size.height];
        const [a, b, c, d, e, f] = orientationMatrix(manual, sw, sh);
        ctx.setTransform(a * sx, b * sy, c * sx, d * sy, e * sx, f * sy);
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(source, 0, 0);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
      },
      close: () => ('close' in source ? source.close() : undefined),
    };
  },

  async encode(decoded, width, height, type, quality, flatten) {
    const paint = (ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null) => {
      if (!ctx) return false;
      if (flatten) {
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, width, height);
      }
      decoded.draw(ctx, width, height);
      return true;
    };
    if (typeof OffscreenCanvas === 'function') {
      const canvas = new OffscreenCanvas(width, height);
      if (!paint(canvas.getContext('2d'))) return null;
      return canvas.convertToBlob({ type, quality }).catch(() => null);
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    if (!paint(canvas.getContext('2d'))) return null;
    return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  },
};

// ── the one entry point ──────────────────────────────────────────────────────

export type ResizedImage = {
  file: File;
  width: number | null;
  height: number | null;
  /** False when the file went through untouched (an animated picture within its cap). */
  reencoded: boolean;
};

const tooBig = (preset: ImagePreset, kind: 'still' | 'animated') =>
  new ImageResizeError(
    'too_large',
    kind === 'animated'
      ? `That animation is over ${fmtMb(preset.maxAnimatedBytes)}. Pick a shorter or smaller one.`
      : `That picture is still over ${fmtMb(preset.maxBytes)} after shrinking it. Try a smaller one.`,
  );

/**
 * Encode `decoded` so that it fits the preset (size, then bytes), trying WebP first. Returns the smallest attempt that fits.
 * Exposed for pictures that were already cropped on a canvas (the profile photo).
 */
export async function encodeWithinCaps(
  decoded: Decoded,
  preset: ImagePreset,
  env: ImageEnv = browserEnv,
): Promise<{ blob: Blob; width: number; height: number }> {
  const base = fitWithin(decoded.width, decoded.height, preset.maxEdge);
  let type: 'image/webp' | 'image/jpeg' = 'image/webp';
  for (const step of attempts(preset.quality)) {
    const w = Math.max(1, Math.round(base.width * step.scale));
    const h = Math.max(1, Math.round(base.height * step.scale));
    let blob: Blob | null = null;
    if (type === 'image/webp') {
      blob = await env.encode(decoded, w, h, 'image/webp', step.quality, false);
      if (blob && blob.type !== 'image/webp') blob = null; // browsers answer PNG when they can't write WebP
      if (!blob) {
        if (preset.webpOnly) throw new ImageResizeError('unsupported', 'This browser can’t prepare that kind of image.');
        type = 'image/jpeg';
      }
    }
    if (type === 'image/jpeg') blob = await env.encode(decoded, w, h, 'image/jpeg', step.quality, true);
    if (!blob) throw new ImageResizeError('unreadable', 'That image couldn’t be read.');
    if (blob.size <= preset.maxBytes) return { blob, width: w, height: h };
  }
  throw tooBig(preset, 'still');
}

/** Shrink a picked image for upload. Throws `ImageResizeError` (with a message fit to show) when it can't be made to fit. */
export async function resizeImage(file: File, preset: ImagePreset = CHAT_IMAGE_PRESET, env: ImageEnv = browserEnv): Promise<ResizedImage> {
  if (!file.type.startsWith('image/')) throw new ImageResizeError('not_image', 'That isn’t an image.');

  // Animated pictures keep every frame: untouched, but capped.
  const head = new Uint8Array(await file.slice(0, file.type === 'image/gif' ? file.size : 64 * 1024).arrayBuffer());
  if (isAnimatedImage(head, file.type)) {
    if (file.size > preset.maxAnimatedBytes) throw tooBig(preset, 'animated');
    return { file, width: null, height: null, reencoded: false };
  }

  const orientation = file.type === 'image/jpeg' ? jpegOrientation(new Uint8Array(await file.slice(0, 128 * 1024).arrayBuffer())) : 1;
  let decoded: Decoded;
  try {
    decoded = await env.decode(file, orientation);
  } catch {
    throw new ImageResizeError('unreadable', 'That image couldn’t be read.');
  }
  try {
    const { blob, width, height } = await encodeWithinCaps(decoded, preset, env);
    return { file: new File([blob], renamedFor(file.name, blob.type), { type: blob.type, lastModified: Date.now() }), width, height, reencoded: true };
  } finally {
    decoded.close?.();
  }
}

/** A short, content-based name stem (first 16 hex digits of SHA-256) so the same picture always gets the same object path. */
export async function contentName(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest).slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
}
