import { describe, expect, it } from 'vitest';
import { isTint } from './wallpaper';
import {
  checkVideoFile,
  containerLabel,
  frameTimes,
  isHeavyResolution,
  MAX_VIDEO_BYTES,
  mimeCandidates,
  parseStoredVideo,
  pickPosterFrame,
  posterSize,
  shouldPlay,
  sniffVideoContainer,
  VIDEO_MESSAGES,
  videoLuminance,
} from './wallpaperVideo';

const MB = 1024 * 1024;
const bytes = (...b: number[]) => Uint8Array.from(b);
const text = (s: string) => [...s].map((c) => c.charCodeAt(0));
/** `size` bytes of box header + `ftyp` + brand */
const ftyp = (brand: string) => bytes(0, 0, 0, 0x18, ...text('ftyp'), ...text(brand), 0, 0, 0, 0);

describe('checkVideoFile: what can be known before reading a byte', () => {
  it('takes a video of ordinary size, whatever the OS called it', () => {
    expect(checkVideoFile({ size: 12 * MB, type: 'video/mp4' })).toEqual({ ok: true });
    expect(checkVideoFile({ size: 1, type: 'video/webm' })).toEqual({ ok: true });
    expect(checkVideoFile({ size: 5 * MB, type: 'video/quicktime' })).toEqual({ ok: true });
    expect(checkVideoFile({ size: 5 * MB, type: '' })).toEqual({ ok: true }); // a .mov often arrives with no type; the bytes decide
    expect(checkVideoFile({ size: 5 * MB, type: 'application/octet-stream' })).toEqual({ ok: true });
  });

  it('the cap is 40 MB: exactly 40 MB is fine, one byte more is refused with the size in the message', () => {
    expect(MAX_VIDEO_BYTES).toBe(40 * MB);
    expect(checkVideoFile({ size: 40 * MB, type: 'video/mp4' })).toEqual({ ok: true });
    const over = checkVideoFile({ size: 52.3 * MB, type: 'video/mp4' });
    expect(over.ok).toBe(false);
    if (!over.ok) {
      expect(over.message).toContain('52.3 MB');
      expect(over.message).toContain('40 MB');
    }
    expect(checkVideoFile({ size: 40 * MB + 1, type: 'video/mp4' }).ok).toBe(false);
    expect(checkVideoFile({ size: 3000 * MB, type: 'video/mp4' }).ok).toBe(false);
  });

  it('refuses an empty file and anything that says it is not a video', () => {
    expect(checkVideoFile({ size: 0, type: 'video/mp4' })).toEqual({ ok: false, message: VIDEO_MESSAGES.empty });
    expect(checkVideoFile({ size: 10, type: 'image/png' })).toEqual({ ok: false, message: VIDEO_MESSAGES.notVideo });
    expect(checkVideoFile({ size: 10, type: 'application/pdf' })).toEqual({ ok: false, message: VIDEO_MESSAGES.notVideo });
    expect(checkVideoFile({ size: 10, type: 'text/html' }).ok).toBe(false);
  });

  it('the size is judged first, so a huge wrong file gets the size message and is never read', () => {
    const r = checkVideoFile({ size: 90 * MB, type: 'image/png' });
    expect(r.ok === false && r.message).toContain('90.0 MB');
  });
});

describe('sniffVideoContainer: what a file is, from its first bytes (never its name)', () => {
  it('recognises mp4 by its ftyp box, mov by the qt brand, webm by the EBML header', () => {
    expect(sniffVideoContainer(ftyp('isom'))).toBe('mp4');
    expect(sniffVideoContainer(ftyp('mp42'))).toBe('mp4');
    expect(sniffVideoContainer(ftyp('M4V '))).toBe('mp4');
    expect(sniffVideoContainer(ftyp('qt  '))).toBe('quicktime');
    expect(sniffVideoContainer(bytes(0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 1, 0x42, 0xf7, 0x81))).toBe('webm');
  });

  it('knows an old QuickTime file that starts with a bare moov / mdat / wide box', () => {
    for (const box of ['moov', 'mdat', 'wide', 'free']) expect(sniffVideoContainer(bytes(0, 0, 0, 8, ...text(box), 0, 0, 0, 0)), box).toBe('quicktime');
  });

  it('refuses pictures that share the mp4 container (HEIC, AVIF) and everything else', () => {
    for (const brand of ['heic', 'mif1', 'avif', 'avis']) expect(sniffVideoContainer(ftyp(brand)), brand).toBeNull();
    expect(sniffVideoContainer(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0))).toBeNull(); // PNG
    expect(sniffVideoContainer(bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1))).toBeNull(); // JPEG
    expect(sniffVideoContainer(bytes(...text('RIFF'), 0, 0, 0, 0, ...text('AVI ')))).toBeNull(); // avi
    expect(sniffVideoContainer(bytes(0x1a, 0x45))).toBeNull(); // too short to say
    expect(sniffVideoContainer(new Uint8Array(0))).toBeNull();
  });

  it('a .mov is tried as an mp4 first, then as itself', () => {
    expect(mimeCandidates('mp4')).toEqual(['video/mp4']);
    expect(mimeCandidates('webm')).toEqual(['video/webm']);
    expect(mimeCandidates('quicktime')).toEqual(['video/mp4', 'video/quicktime']);
    expect(['mp4', 'quicktime', 'webm'].map((c) => containerLabel(c as 'mp4'))).toEqual(['mp4', 'mov', 'webm']);
  });
});

describe('which frames to look at', () => {
  it('five frames from the middle outwards, never past the end', () => {
    expect(frameTimes(10)).toEqual([5, 3, 7, 1, 9]);
    const short = frameTimes(0.04);
    expect(Math.max(...short)).toBeLessThanOrEqual(0.04);
    expect(short.every((t) => t >= 0)).toBe(true);
    expect(new Set(short).size).toBe(short.length); // no frame twice
    expect(frameTimes(0.3).at(-1)).toBeLessThan(0.3);
  });

  it('a video with no known length (a browser recording) is looked at from its start', () => {
    expect(frameTimes(Number.POSITIVE_INFINITY)).toEqual([0]);
    expect(frameTimes(Number.NaN)).toEqual([0]);
    expect(frameTimes(0)).toEqual([0]);
  });

  it('the poster is the first frame that is not black, else the brightest', () => {
    expect(pickPosterFrame([0.3, 0.5, 0.1])).toBe(0);
    expect(pickPosterFrame([0, 0.001, 0.4, 0.6])).toBe(2); // the middle was a fade from black: take the next lit one
    expect(pickPosterFrame([0, 0.01, 0.005, 0])).toBe(1); // all black: the least black
    expect(pickPosterFrame([])).toBe(0);
  });

  it('brightness for the legibility hint leans toward the brightest frame, because text must survive the bright scenes', () => {
    expect(videoLuminance([0.2, 0.2, 0.2])).toBeCloseTo(0.2);
    expect(videoLuminance([0.1, 0.1, 0.1, 0.1, 0.9])).toBeGreaterThan(0.1 + 0.1);
    expect(videoLuminance([0.1, 0.1, 0.1, 0.1, 0.9])).toBeLessThan(0.9);
    expect(videoLuminance([])).toBe(0.5);
    expect(videoLuminance([Number.NaN, 0.4])).toBeCloseTo(0.4);
    expect(videoLuminance([2, 3])).toBe(1);
  });
});

describe('resolution and poster size', () => {
  it('up to 1080p is fine in either orientation; more than that is flagged', () => {
    expect(isHeavyResolution(1920, 1080)).toBe(false);
    expect(isHeavyResolution(1280, 720)).toBe(false);
    expect(isHeavyResolution(1080, 1920)).toBe(false);
    expect(isHeavyResolution(2560, 1440)).toBe(true);
    expect(isHeavyResolution(3840, 2160)).toBe(true);
    expect(isHeavyResolution(1080, 2400)).toBe(true);
  });

  it('the poster is the video’s own size scaled down to 1600 px, never up', () => {
    expect(posterSize(640, 360)).toEqual({ width: 640, height: 360 });
    expect(posterSize(3840, 2160)).toEqual({ width: 1600, height: 900 });
    expect(posterSize(1080, 2400)).toEqual({ width: 720, height: 1600 });
    expect(posterSize(0, 0)).toEqual({ width: 1, height: 1 });
  });
});

describe('when the video runs', () => {
  it('only while the page is visible, motion is allowed and it has not failed', () => {
    expect(shouldPlay({ visible: true, still: false, failed: false })).toBe(true);
    expect(shouldPlay({ visible: false, still: false, failed: false })).toBe(false); // hidden tab: paused
    expect(shouldPlay({ visible: true, still: true, failed: false })).toBe(false); // reduced motion: the poster
    expect(shouldPlay({ visible: true, still: false, failed: true })).toBe(false); // couldn't decode: the poster
  });
});

describe('the description stored beside the video', () => {
  const TINT = `data:image/jpeg;base64,${'A'.repeat(64)}`;
  it('reads back what was written, clamped', () => {
    const r = parseStoredVideo({ kind: 'video', name: 'beach.mp4', v: 1700000000000, luminance: 0.4, tint: TINT, width: 1920, height: 1080, bytes: 5 * MB });
    expect(r).toEqual({
      wallpaper: { kind: 'video', name: 'beach.mp4', v: 1700000000000, luminance: 0.4, tint: TINT },
      width: 1920,
      height: 1080,
      bytes: 5 * MB,
    });
    expect(parseStoredVideo({ name: 'x', v: 1, luminance: 9 })?.wallpaper.luminance).toBe(1);
    expect(parseStoredVideo({ name: 'x'.repeat(500), v: 1, luminance: 0.5 })?.wallpaper.name).toHaveLength(200);
  });

  it('drops a tint that is not exactly a small base64 JPEG (it ends up inside a stylesheet)', () => {
    for (const tint of ['url(x)', 'data:image/svg+xml;base64,AAAA', `${TINT}");}body{display:none`, 'data:image/jpeg;base64,', 5]) {
      const r = parseStoredVideo({ name: 'x', v: 1, luminance: 0.5, tint });
      expect(r?.wallpaper, String(tint)).not.toHaveProperty('tint');
    }
    expect(isTint(TINT)).toBe(true);
  });

  it('is null for anything that is not a description, so a half-written record is "nothing saved"', () => {
    for (const bad of [null, 'x', 7, [], {}, { name: 'x' }, { name: 'x', v: 'now', luminance: 0.5 }, { name: 4, v: 1, luminance: 0.5 }])
      expect(parseStoredVideo(bad)).toBeNull();
  });
});
