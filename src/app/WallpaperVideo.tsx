import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useStill } from '@/features/stylewall/StyleWallpaper';
import { useVideoWallpaperStatus } from '@/lib/appearance/videoStatus';
import { VIDEO_ASSET_ID, VIDEO_POSTER_ASSET_ID, type VideoWallpaper } from '@/lib/appearance/wallpaper';
import { shouldPlay } from '@/lib/appearance/wallpaperVideo';
import { getAsset } from '@/lib/assets';
import { useAppearanceStore } from '@/store/useAppearanceStore';

const subscribeVisible = (cb: () => void) => {
  document.addEventListener('visibilitychange', cb);
  return () => document.removeEventListener('visibilitychange', cb);
};
const isVisible = () => document.visibilityState === 'visible';

/** An object URL for a stored asset, revoked when it changes or the component goes. `enabled` false = not read at all. */
function useStoredUrl(id: string, enabled: boolean, onMissing: () => void): string | null {
  const [url, setUrl] = useState<string | null>(null);
  const missing = useRef(onMissing);
  missing.current = onMissing;
  useEffect(() => {
    if (!enabled) {
      setUrl(null);
      return;
    }
    let cancelled = false;
    let made: string | null = null;
    getAsset(id)
      .then((blob) => {
        if (cancelled) return;
        if (!blob) {
          missing.current();
          return;
        }
        made = URL.createObjectURL(blob);
        setUrl(made);
      })
      .catch(() => {
        if (!cancelled) missing.current();
      });
    return () => {
      cancelled = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [id, enabled]);
  return url;
}

/**
 * A live wallpaper: the user's own video, behind everything. Renders nothing unless the wallpaper is a video.
 *
 * The poster frame (stored beside the video) is always the bottom layer: it paints at once, offline, and stays under reduced motion, when
 * the video isn't even read from storage. The <video> fades in over it only when it is really playing, so a refused autoplay or a
 * file that won't decode simply leaves the poster there. It pauses whenever the page isn't on screen and is not loaded at all by a
 * tab that was opened in the background and never shown. A dim layer of the page colour (the Dim slider, same as for a picture) keeps text readable.
 */
export function WallpaperVideo() {
  const wallpaper = useAppearanceStore((s) => s.wallpaper);
  // `v` changes when a new video replaces the old one: start over instead of playing a file that has been swapped underneath
  return wallpaper.kind === 'video' ? <Layer key={wallpaper.v} wallpaper={wallpaper} /> : null;
}

function Layer({ wallpaper }: { wallpaper: VideoWallpaper }) {
  const still = useStill();
  const visible = useSyncExternalStore(subscribeVisible, isVisible, () => true);
  const report = useVideoWallpaperStatus((s) => s.report);
  const clear = useVideoWallpaperStatus((s) => s.clear);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [armed, setArmed] = useState(visible); // the video is read from storage once the page has been on screen
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    if (visible) setArmed(true);
  }, [visible]);
  // a fresh problem report for a fresh video; the report is gone when the wallpaper is
  // biome-ignore lint/correctness/useExhaustiveDependencies: `wallpaper.v` is the trigger (the component is keyed on it anyway), not a value read here
  useEffect(() => {
    clear();
    return clear;
  }, [clear, wallpaper.v]);

  const posterUrl = useStoredUrl(
    VIDEO_POSTER_ASSET_ID,
    true,
    useCallback(() => report('missing'), [report]),
  );
  const videoUrl = useStoredUrl(
    VIDEO_ASSET_ID,
    armed && !still,
    useCallback(() => report('missing'), [report]),
  );

  const fail = useCallback(() => {
    setFailed(true);
    setPlaying(false);
    report('unplayable');
  }, [report]);

  const play = shouldPlay({ visible, still, failed });
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !videoUrl) return;
    if (!play) {
      el.pause();
      return;
    }
    el.play().catch((err: unknown) => {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError')
        setBlocked(true); // autoplay refused: the poster stays; one try again at the first touch
      else if (name !== 'AbortError') fail(); // AbortError = paused while it was starting, which is fine
    });
  }, [play, videoUrl, fail]);

  useEffect(() => {
    if (!blocked) return;
    const retry = () => {
      setBlocked(false);
      void videoRef.current?.play().catch(() => {});
    };
    window.addEventListener('pointerdown', retry, { once: true });
    window.addEventListener('keydown', retry, { once: true });
    return () => {
      window.removeEventListener('pointerdown', retry);
      window.removeEventListener('keydown', retry);
    };
  }, [blocked]);

  // `muted` set as a property: React's attribute is not reliable, and a video that isn't muted may not autoplay
  const attach = useCallback((el: HTMLVideoElement | null) => {
    videoRef.current = el;
    if (el) {
      el.muted = true;
      el.defaultMuted = true;
    }
  }, []);

  return (
    <>
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-20 overflow-hidden" data-wallpaper-video="">
        <div
          className="absolute inset-0 bg-cover bg-center transition-opacity duration-700 motion-reduce:transition-none"
          style={{ backgroundImage: posterUrl ? `url(${posterUrl})` : undefined, opacity: posterUrl ? 1 : 0 }}
        />
        {videoUrl && !failed && (
          <video
            ref={attach}
            src={videoUrl}
            autoPlay
            loop
            muted
            playsInline
            preload="auto"
            tabIndex={-1}
            disablePictureInPicture
            disableRemotePlayback
            onPlaying={() => setPlaying(true)}
            onError={fail}
            className="absolute inset-0 size-full object-cover transition-opacity duration-700"
            style={{ opacity: playing ? 1 : 0 }}
          />
        )}
      </div>
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 bg-background" style={{ opacity: 'var(--wp-dim, 0)' }} />
    </>
  );
}
