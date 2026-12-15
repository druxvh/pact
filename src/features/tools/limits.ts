/**
 * How much each tool accepts. Every limit is a size at which the tool is still quick on an ordinary laptop; past it the tool says so
 * in plain words instead of freezing the page (a frozen new-tab page is indistinguishable from a crashed extension).
 */
import { formatBytes } from '@/lib/format';

/** Calculator: a longer expression is a paste accident, and it is re-evaluated on every keystroke. */
export const MAX_EXPRESSION_CHARS = 2_000;
/** Text tools: statistics and transforms run on the page on every change. */
export const MAX_TEXT_CHARS = 2_000_000;
/** Encode & format: base64/URL loops are per character; the output is shown in the page. */
export const MAX_ENCODE_CHARS = 1_000_000;
/** An output box shows at most this much (Copy still copies all of it) — a 10 MB `<pre>` freezes the tab. */
export const MAX_OUTPUT_SHOWN = 100_000;
/** Dice, coin & picker: every option becomes an animated chip. */
export const MAX_PICKER_OPTIONS = 300;
/** QR code: the biggest payload a version-40 code holds at the lowest error-correction level is 2,953 bytes. */
export const MAX_QR_BYTES = 2_953;
/** Images are decoded to 4 bytes per pixel: 64 megapixels is 256 MB of pixels, which is where tabs start to die. */
export const MAX_IMAGE_PIXELS = 64_000_000;
/** PDF: pages shown as thumbnails and processed in one go. */
export const MAX_PDF_PAGES = 2_000;

export const tooLong = (what: string, limit: number, unit = 'characters') => `${what} is limited to ${limit.toLocaleString()} ${unit} here.`;

export function imageTooBigMessage(width: number, height: number): string {
  return `That picture is ${width.toLocaleString()} × ${height.toLocaleString()} px (${Math.round((width * height) / 1_000_000)} megapixels) — more than a browser tab can safely open. Shrink it first (the limit is ${MAX_IMAGE_PIXELS / 1_000_000} megapixels).`;
}

export const bytesOver = (name: string, size: number, max: number) => `${name}: ${formatBytes(size)} is over the ${formatBytes(max)} limit.`;

/** Width and height from a file's header, without decoding it. PNG, JPEG, WebP, GIF; null when unknown (the browser then decides). */
export function imageSize(bytes: Uint8Array): { width: number; height: number } | null {
  const b = bytes;
  const u32 = (i: number) => ((b[i] ?? 0) * 2 ** 24 + ((b[i + 1] ?? 0) << 16) + ((b[i + 2] ?? 0) << 8) + (b[i + 3] ?? 0)) >>> 0;
  const u16be = (i: number) => ((b[i] ?? 0) << 8) | (b[i + 1] ?? 0);
  const u16le = (i: number) => (b[i] ?? 0) | ((b[i + 1] ?? 0) << 8);
  // PNG: signature, then IHDR (width, height as big-endian u32)
  if (b.length >= 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { width: u32(16), height: u32(20) };
  // GIF
  if (b.length >= 10 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return { width: u16le(6), height: u16le(8) };
  // JPEG: walk the segments to a start-of-frame marker
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = b[i + 1] ?? 0;
      if (marker === 0xff) {
        i++;
        continue;
      }
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { height: u16be(i + 5), width: u16be(i + 7) };
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) i += 2;
      else i += 2 + u16be(i + 2);
    }
    return null;
  }
  // WebP: RIFF....WEBP then VP8 (lossy), VP8L (lossless) or VP8X (extended)
  if (b.length >= 30 && b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) {
    const kind = String.fromCharCode(b[12] ?? 0, b[13] ?? 0, b[14] ?? 0, b[15] ?? 0);
    if (kind === 'VP8X')
      return { width: 1 + (b[24] ?? 0) + ((b[25] ?? 0) << 8) + ((b[26] ?? 0) << 16), height: 1 + (b[27] ?? 0) + ((b[28] ?? 0) << 8) + ((b[29] ?? 0) << 16) };
    if (kind === 'VP8 ') return { width: u16le(26) & 0x3fff, height: u16le(28) & 0x3fff };
    if (kind === 'VP8L') {
      const bits = (b[21] ?? 0) | ((b[22] ?? 0) << 8) | ((b[23] ?? 0) << 16) | ((b[24] ?? 0) << 24);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
  }
  return null;
}

/** Null when the picture is fine to open, else the sentence to show. Looks only at the first 512 KB of the file (a JPEG with a big embedded profile keeps its size marker well past the first 64 KB). */
export async function checkImageSize(file: Blob): Promise<string | null> {
  const head = new Uint8Array(await file.slice(0, 524_288).arrayBuffer());
  const size = imageSize(head);
  if (!size) return null;
  if (size.width * size.height > MAX_IMAGE_PIXELS) return imageTooBigMessage(size.width, size.height);
  return null;
}
