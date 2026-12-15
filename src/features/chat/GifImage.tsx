import { useState } from 'react';
import { cn } from '@/lib/cn';

/**
 * A GIF in a conversation. The picture is the provider's own file, loaded straight from it (no referrer sent), lazily, at most 15 rem wide and 14 rem
 * tall, with its corners rounded and no bubble round it. If it can't be loaded (offline, taken down) a quiet tile stands in for it instead of a broken
 * image icon, and nothing about the conversation moves.
 */
export function GifImage({ url, className }: { url: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (failed)
    return (
      <span
        role="img"
        aria-label="GIF (couldn’t load)"
        className={cn('grid h-24 w-40 place-items-center rounded-lg bg-muted text-xs text-muted-foreground', className)}
      >
        GIF unavailable
      </span>
    );
  return (
    <img
      src={url}
      alt="GIF"
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      draggable={false}
      // (no `object-cover`: the Grind / Stark / Ultramarine rules that turn a story cover or a photo grey match `img[referrerpolicy=no-referrer][class*=object-cover]`,
      // and a GIF someone sent keeps its colours)
      onError={() => setFailed(true)}
      className={cn('block h-auto max-h-56 min-h-16 w-auto min-w-32 max-w-60 rounded-lg bg-muted', className)}
    />
  );
}
