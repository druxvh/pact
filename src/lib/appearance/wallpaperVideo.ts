/**
 * A video (live) wallpaper: checking a file, making its poster, storing it, reading it back.
 *
 * The video stays on this device. It is stored as it came (no re-encoding, so nothing is lost and nothing takes minutes), in IndexedDB next to a
 * poster frame and a small description (`StoredVideo`); it is never uploaded and never part of a backup (see lib/backup). What we do before saving:
 *  1. cheap checks on the File object only — size (so a 300 MB file is refused without reading a byte), declared type;
 *  2. read the first 16 bytes and recognise the container (mp4 / mov / webm) from them, never from the name;
 *  3. let the browser itself open it in an off-screen <video>: if it can't, the person is told so instead of getting a black wallpaper later;
 *  4. look at five frames: the poster is the first one that is not black, the brightness (for the "can I read text here" hint) comes from all of them.
 *
 * Everything that needs no browser (the checks, the choice of frames, the messages) is a pure function with a test beside this file.
 */
import { deleteAssets, getAsset, hasAsset, isQuotaError, putAssets } from '@/lib/assets';
import { formatBytes } from '@/lib/format';
import { averageLuminance, isTint, VIDEO_ASSET_ID, VIDEO_ASSET_IDS, VIDEO_META_ASSET_ID, VIDEO_POSTER_ASSET_ID, type VideoWallpaper } from './wallpaper';

/** Agreed with the owner: 40 MB per video. */
export const MAX_VIDEO_BYTES = 40 * 1024 * 1024;
export const MAX_VIDEO_LABEL = '40 MB';
/** The file picker's filter: by extension and by type, because neither alone is reliable (a .mov often arrives with no type). */
export const VIDEO_ACCEPT = '.mp4,.m4v,.webm,.mov,video/mp4,video/webm,video/quicktime';

/** The poster is shown full-bleed whenever the video isn't playing, so it is kept sharp but never bigger than this. */
const MAX_POSTER_SIDE = 1600;
const TINT_WIDTH = 32;
const OPEN_TIMEOUT_MS = 12_000;
const SEEK_TIMEOUT_MS = 4_000;

// ── messages (plain words, shown as they are) ────────────────────────────────

export const VIDEO_MESSAGES = {
  empty: 'That file is empty.',
  notVideo: 'That doesn’t look like a video pact can use. Choose an mp4, webm or mov file.',
  unplayable:
    'Your browser can’t play that video. An mp4 (H.264) or a webm file is the safest; some .mov files, such as phone or screen recordings, use a format browsers can’t open.',
  noPicture: 'That file has no picture, only sound.',
  timeout: 'That video took too long to open. It may be damaged, or too heavy for this computer.',
  storageUnavailable: 'The video couldn’t be stored on this device. Private windows and some browser settings block that.',
  tooBig: (bytes: number) =>
    `That video is ${formatBytes(bytes)}. The limit is ${MAX_VIDEO_LABEL}. Trim it or export it at a lower resolution, then try again.`,
  noRoom: (bytes: number) =>
    `There isn’t enough free space in this browser to keep a ${formatBytes(bytes)} video. Free up some disk space or choose a smaller one.`,
  cantPlayType: (what: string) => `This browser can’t play ${what} videos. Try a different format.`,
} as const;

/** Something to tell the person, as it is written. Anything else that goes wrong is a bug or the browser, and gets the generic line. */
export class VideoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VideoError';
  }
}

// ── pure: file checks ────────────────────────────────────────────────────────

export type VideoContainer = 'mp4' | 'quicktime' | 'webm';
export type FileCheck = { ok: true } | { ok: false; message: string };

/** What can be known without reading the file: its size and what the OS said it is. */
export function checkVideoFile(file: { size: number; type: string }): FileCheck {
  if (!(file.size > 0)) return { ok: false, message: VIDEO_MESSAGES.empty };
  if (file.size > MAX_VIDEO_BYTES) return { ok: false, message: VIDEO_MESSAGES.tooBig(file.size) };
  const type = file.type.toLowerCase();
  // an empty type is common (a .mov on some systems) and the bytes decide; a type that says "picture" or "document" is a wrong file
  if (type && !type.startsWith('video/') && type !== 'application/octet-stream') return { ok: false, message: VIDEO_MESSAGES.notVideo };
  return { ok: true };
}

const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.slice(from, to));
/** `ftyp` brands of pictures that share the mp4 container (HEIC photos, AVIF): not videos. */
const IMAGE_BRANDS = new Set(['heic', 'heix', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1', 'avif', 'avis']);
/** The first box of a QuickTime file that has no `ftyp` (older .mov). */
const OLD_MOV_BOXES = new Set(['moov', 'mdat', 'wide', 'free', 'skip', 'pnot']);

/** Which container a file is, from its first bytes (null = not a video container we take). */
export function sniffVideoContainer(head: Uint8Array): VideoContainer | null {
  if (head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return 'webm';
  if (head.length < 12) return null;
  const box = ascii(head, 4, 8);
  if (box === 'ftyp') {
    const brand = ascii(head, 8, 12);
    if (IMAGE_BRANDS.has(brand)) return null;
    return brand === 'qt  ' ? 'quicktime' : 'mp4';
  }
  return OLD_MOV_BOXES.has(box) ? 'quicktime' : null;
}

/** The MIME types to try, best first. A .mov plays as an mp4 in most browsers whatever the OS called it. */
export function mimeCandidates(container: VideoContainer): string[] {
  return container === 'webm' ? ['video/webm'] : container === 'quicktime' ? ['video/mp4', 'video/quicktime'] : ['video/mp4'];
}

/** What a person calls it, for "This browser can't play ___ videos". */
export const containerLabel = (c: VideoContainer): string => (c === 'webm' ? 'webm' : c === 'quicktime' ? 'mov' : 'mp4');

// ── pure: frames ─────────────────────────────────────────────────────────────

/** Where to look, as fractions of the duration, in order of preference for the poster: the middle first, the ends last (they are often black). */
const FRAME_FRACTIONS = [0.5, 0.3, 0.7, 0.1, 0.9] as const;
/** A frame darker than this (relative luminance) counts as black. */
const BLACK_FRAME = 0.02;

/** Seconds at which to sample frames. A video with no known length (some browser recordings) is looked at from its start. */
export function frameTimes(duration: number): number[] {
  if (!Number.isFinite(duration) || duration <= 0) return [0];
  const last = Math.max(0, duration - 0.05);
  return [...new Set(FRAME_FRACTIONS.map((f) => Math.round(Math.min(last, duration * f) * 1000) / 1000))];
}

/** Which sampled frame becomes the poster: the first that isn't black, else the brightest. */
export function pickPosterFrame(luminances: readonly number[]): number {
  const firstLit = luminances.findIndex((l) => l >= BLACK_FRAME);
  if (firstLit >= 0) return firstLit;
  let best = 0;
  luminances.forEach((l, i) => {
    if (l > (luminances[best] ?? 0)) best = i;
  });
  return best;
}

/**
 * How bright the video is, for the legibility hint. Text has to be readable over its brighter moments, not only on average, so
 * the figure sits halfway between the mean and the brightest sampled frame.
 */
export function videoLuminance(luminances: readonly number[]): number {
  const finite = luminances.filter(Number.isFinite);
  if (finite.length === 0) return 0.5;
  const mean = finite.reduce((a, b) => a + b, 0) / finite.length;
  return Math.min(1, Math.max(0, (mean + Math.max(...finite)) / 2));
}

/** More pixels than 1080p: it plays, but a laptop may stutter. Said once after saving (and in the picker's help text). */
export const isHeavyResolution = (width: number, height: number): boolean => Math.max(width, height) > 1920 || Math.min(width, height) > 1080;

/** The poster's size: the video's own, scaled down to `MAX_POSTER_SIDE`, never up. */
export function posterSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, MAX_POSTER_SIDE / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

// ── pure: when to play ───────────────────────────────────────────────────────

/**
 * Should the video be running right now? Only while the page is on screen (`visibilityState`, which the browser flips when the tab is in the
 * background, the window is minimised or something covers it), motion is allowed, and it hasn't failed. Window focus is deliberately NOT
 * part of it: a fresh new tab has the address bar focused, so "this page has focus" is false for a page you are looking at.
 */
export const shouldPlay = (s: { visible: boolean; still: boolean; failed: boolean }): boolean => s.visible && !s.still && !s.failed;

// ── what is stored next to the video ─────────────────────────────────────────

/** The saved description of the video: what the wallpaper setting holds, plus facts the picker shows. */
export type StoredVideo = { wallpaper: VideoWallpaper; width: number; height: number; bytes: number };

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Read the stored description back, trusting nothing (it is only ever written by us, but a half-written or old record must not throw). */
export function parseStoredVideo(raw: unknown): StoredVideo | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.name !== 'string' || !isNum(r.v) || !isNum(r.luminance)) return null;
  const wallpaper: VideoWallpaper = {
    kind: 'video',
    name: r.name.slice(0, 200) || 'Video',
    v: r.v,
    luminance: Math.min(1, Math.max(0, r.luminance)),
    ...(isTint(r.tint) ? { tint: r.tint } : {}),
  };
  return { wallpaper, width: isNum(r.width) ? r.width : 0, height: isNum(r.height) ? r.height : 0, bytes: isNum(r.bytes) ? r.bytes : 0 };
}

// ── the browser part ─────────────────────────────────────────────────────────

type Opened = { video: HTMLVideoElement; dispose: () => void };

/** Open a blob in an off-screen <video> and wait for its first frame. Rejects with a VideoError the person can read. */
function openVideo(blob: Blob): Promise<Opened> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    const url = URL.createObjectURL(blob);
    const dispose = () => {
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
    };
    const timer = window.setTimeout(() => {
      dispose();
      reject(new VideoError(VIDEO_MESSAGES.timeout));
    }, OPEN_TIMEOUT_MS);
    video.onloadeddata = () => {
      window.clearTimeout(timer);
      if (!video.videoWidth || !video.videoHeight) {
        dispose();
        reject(new VideoError(VIDEO_MESSAGES.noPicture));
        return;
      }
      resolve({ video, dispose });
    };
    video.onerror = () => {
      window.clearTimeout(timer);
      dispose();
      reject(new VideoError(VIDEO_MESSAGES.unplayable));
    };
    video.src = url;
  });
}

function seek(video: HTMLVideoElement, t: number): Promise<void> {
  if (Math.abs(video.currentTime - t) < 0.001 && video.readyState >= 2) return Promise.resolve();
  return new Promise((resolve) => {
    // a seek that never lands (a damaged file) is not worth failing for: the frame that is there is used
    const timer = window.setTimeout(done, SEEK_TIMEOUT_MS);
    function done() {
      window.clearTimeout(timer);
      video.removeEventListener('seeked', done);
      resolve();
    }
    video.addEventListener('seeked', done);
    video.currentTime = t;
  });
}

/** A recording made in a browser often has no length in its header (`Infinity`); asking for a time far past the end makes the browser work it out. */
async function settleDuration(video: HTMLVideoElement): Promise<number> {
  if (Number.isFinite(video.duration)) return video.duration;
  await new Promise<void>((resolve) => {
    const timer = window.setTimeout(done, SEEK_TIMEOUT_MS);
    function done() {
      window.clearTimeout(timer);
      video.removeEventListener('durationchange', check);
      video.removeEventListener('seeked', check);
      resolve();
    }
    function check() {
      if (Number.isFinite(video.duration)) done();
    }
    video.addEventListener('durationchange', check);
    video.addEventListener('seeked', check);
    video.currentTime = 1e9;
  });
  await seek(video, 0);
  return video.duration;
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

async function encodePoster(canvas: HTMLCanvasElement): Promise<Blob> {
  const webp = await toBlob(canvas, 'image/webp', 0.82);
  // a browser without a WebP encoder hands back a PNG, which is several times the size
  if (webp && webp.type === 'image/webp') return webp;
  const jpeg = await toBlob(canvas, 'image/jpeg', 0.85);
  if (jpeg) return jpeg;
  throw new VideoError(VIDEO_MESSAGES.unplayable);
}

/** A 32-px-wide blurred JPEG of the poster, as a data URL. Undefined if it didn't come out in the allowed shape. */
function makeTint(poster: HTMLCanvasElement): string | undefined {
  const c = document.createElement('canvas');
  c.width = TINT_WIDTH;
  c.height = Math.max(2, Math.round((TINT_WIDTH * poster.height) / Math.max(1, poster.width)));
  const ctx = c.getContext('2d');
  if (!ctx) return undefined;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(poster, 0, 0, c.width, c.height);
  const url = c.toDataURL('image/jpeg', 0.6);
  return isTint(url) ? url : undefined;
}

type Measured = { poster: Blob; tint?: string; luminance: number; width: number; height: number; duration: number };

async function measure(video: HTMLVideoElement): Promise<Measured> {
  const duration = await settleDuration(video);
  const times = frameTimes(duration);
  const lums: number[] = [];
  for (const t of times) {
    await seek(video, t);
    lums.push(averageLuminance(video));
  }
  const at = times[pickPosterFrame(lums)] ?? 0;
  await seek(video, at);
  const size = posterSize(video.videoWidth, video.videoHeight);
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new VideoError(VIDEO_MESSAGES.unplayable);
  ctx.drawImage(video, 0, 0, size.width, size.height);
  return {
    poster: await encodePoster(canvas),
    tint: makeTint(canvas),
    luminance: videoLuminance(lums),
    width: video.videoWidth,
    height: video.videoHeight,
    duration,
  };
}

/** Can this browser play at least one of the types a container might be served as? (`canPlayType` is "" for "no", and guesses for the rest.) */
function browserCanPlay(container: VideoContainer): boolean {
  const probe = document.createElement('video');
  return mimeCandidates(container).some((mime) => probe.canPlayType(mime) !== '');
}

export type SavedVideo = StoredVideo & { heavy: boolean };

/**
 * Check, open, look at and store a video as the wallpaper. Throws a `VideoError` whose message is fit to show; resolves once the video, its poster
 * and its description are all stored (together, or not at all). Nothing is written if anything before that fails.
 */
export async function saveWallpaperVideo(file: File, now = Date.now()): Promise<SavedVideo> {
  const pre = checkVideoFile(file);
  if (!pre.ok) throw new VideoError(pre.message);

  const container = sniffVideoContainer(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
  if (!container) throw new VideoError(VIDEO_MESSAGES.notVideo);
  if (!browserCanPlay(container)) throw new VideoError(VIDEO_MESSAGES.cantPlayType(containerLabel(container)));

  let opened: Opened | null = null;
  let stored: Blob | null = null;
  let failure: VideoError | null = null;
  for (const mime of mimeCandidates(container)) {
    const blob = file.slice(0, file.size, mime);
    try {
      opened = await openVideo(blob);
      stored = blob;
      break;
    } catch (err) {
      failure = err instanceof VideoError ? err : new VideoError(VIDEO_MESSAGES.unplayable);
      // only "can't play it as this type" is worth another try; a file with no picture or a timeout won't improve
      if (failure.message !== VIDEO_MESSAGES.unplayable) break;
    }
  }
  if (!opened || !stored) throw failure ?? new VideoError(VIDEO_MESSAGES.unplayable);

  let measured: Measured;
  try {
    measured = await measure(opened.video);
  } finally {
    opened.dispose();
  }

  const description: StoredVideo = {
    wallpaper: {
      kind: 'video',
      name: (file.name || 'Video').slice(0, 200),
      v: now,
      luminance: measured.luminance,
      ...(measured.tint ? { tint: measured.tint } : {}),
    },
    width: measured.width,
    height: measured.height,
    bytes: file.size,
  };
  const meta = new Blob([JSON.stringify({ ...description.wallpaper, width: description.width, height: description.height, bytes: description.bytes })], {
    type: 'application/json',
  });
  try {
    await putAssets([
      [VIDEO_ASSET_ID, stored],
      [VIDEO_POSTER_ASSET_ID, measured.poster],
      [VIDEO_META_ASSET_ID, meta],
    ]);
  } catch (err) {
    throw new VideoError(isQuotaError(err) ? VIDEO_MESSAGES.noRoom(file.size) : VIDEO_MESSAGES.storageUnavailable);
  }
  return { ...description, heavy: isHeavyResolution(measured.width, measured.height) };
}

/** The video saved on this device, if there is one (it can be there while another wallpaper is chosen: switching back is instant). */
export async function readStoredVideo(): Promise<StoredVideo | null> {
  try {
    const meta = await getAsset(VIDEO_META_ASSET_ID);
    if (!meta || !(await hasAsset(VIDEO_ASSET_ID))) return null;
    return parseStoredVideo(JSON.parse(await meta.text()));
  } catch {
    return null;
  }
}

/** Delete the video, its poster and its description. */
export const removeStoredVideo = (): Promise<void> => deleteAssets(VIDEO_ASSET_IDS);
