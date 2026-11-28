import { useEffect, useState } from 'react';
import { cn } from '@/lib/cn';
import { useAppearanceStore } from '@/store/useAppearanceStore';
import { accentHex } from './accentHex';
import { renderStill } from './still';

/**
 * A small picture of a style's wallpaper — the real scene's still frame at the current light/dark (see still.ts). It fills its parent;
 * until the frame is ready (the scene is a lazy chunk) the parent's own background shows through.
 */
export function StyleWallThumb({
  scene,
  dark,
  plate,
  accent: accentProp,
  tone: toneProp,
  width = 240,
  height = 160,
  className,
}: {
  scene: string;
  dark: boolean;
  plate?: string;
  /** `#rrggbb`; by default the accent the person has chosen — the live wallpaper follows it, so a picture of it must too (the Style picker passes each style's own). */
  accent?: string;
  /** The style's tone: by default the one that is on (the picker passes each style's own: only the style in use has a chosen tone, the others show their first). */
  tone?: string;
  /** CSS pixels the frame is drawn for (it is then scaled to cover its parent). */
  width?: number;
  height?: number;
  className?: string;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const chosen = useAppearanceStore((s) => s.accent);
  const chosenTone = useAppearanceStore((s) => s.styleTone);
  const accent = accentProp ?? accentHex(chosen, dark);
  const tone = toneProp ?? chosenTone;
  useEffect(() => {
    let cancelled = false;
    // after the picker has painted: building a still is a few tens of ms of canvas work
    const id = window.setTimeout(() => {
      void renderStill({ scene, w: width, h: height, dark, plate, accent, tone }).then((u) => {
        if (!cancelled) setUrl(u);
      });
    }, 30);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [scene, dark, plate, accent, tone, width, height]);
  if (!url) return null;
  return <img src={url} alt="" aria-hidden="true" draggable={false} className={cn('absolute inset-0 size-full object-cover', className)} />;
}
