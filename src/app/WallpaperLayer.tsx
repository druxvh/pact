import { useEffect, useRef, useState } from 'react';
import { getAsset } from '@/lib/assets';
import { useAppearanceStore } from '@/store/useAppearanceStore';

/**
 * Paints an *image* wallpaper (colours/gradients/meshes are painted by CSS on <body>, so they appear instantly).
 * The image is shown once decoded; a dim layer of the page background colour sits over it so text stays legible.
 */
export function WallpaperLayer() {
  const wallpaper = useAppearanceStore((s) => s.wallpaper);
  const blur = useAppearanceStore((s) => s.blur);
  const imageId = wallpaper.kind === 'image' ? wallpaper.id : null;
  const [url, setUrl] = useState<string | null>(null);
  const shown = useRef<{ url: string; blob: Blob } | null>(null);

  // Every image is stored under the same id, so a new picture is a new `wallpaper` object, not a new id. The one on screen stays until the next
  // is decoded; the same picture (another tab saved some other setting) is left alone.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `wallpaper` is the trigger, see above
  useEffect(() => {
    if (!imageId) {
      if (shown.current) URL.revokeObjectURL(shown.current.url);
      shown.current = null;
      setUrl(null);
      return;
    }
    let cancelled = false;
    let loading: string | null = null;
    void getAsset(imageId)
      .then((blob) => {
        if (cancelled || !blob) return;
        const old = shown.current;
        if (old && old.blob.size === blob.size && old.blob.type === blob.type) return;
        const next = URL.createObjectURL(blob);
        loading = next;
        const img = new Image();
        img.onload = () => {
          if (cancelled) return;
          if (old) URL.revokeObjectURL(old.url);
          loading = null;
          shown.current = { url: next, blob };
          setUrl(next);
        };
        img.src = next;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (loading) URL.revokeObjectURL(loading);
    };
  }, [imageId, wallpaper]);
  useEffect(
    () => () => {
      if (shown.current) URL.revokeObjectURL(shown.current.url);
      shown.current = null;
    },
    [],
  );

  if (!imageId || !url) return null;
  return (
    <>
      <div
        aria-hidden="true"
        className="fixed inset-0 -z-20 bg-cover bg-center"
        style={{ backgroundImage: `url(${url})`, ...(blur ? { filter: `blur(${blur}px)`, transform: 'scale(1.08)' } : null) }}
      />
      <div aria-hidden="true" className="fixed inset-0 -z-10 bg-background" style={{ opacity: 'var(--wp-dim, 0)' }} />
    </>
  );
}
