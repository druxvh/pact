import { FileWarning } from 'lucide-react';
import { type SyntheticEvent, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui';
import { useImageFallback } from '@/lib/offlineImage';
import type { Attachment } from './types';
import { useAttachmentUrl } from './useAttachmentUrl';

/**
 * A member-only file, fetched through a short-lived signed URL (good for an hour). Images and GIFs open full-size on click. A picture or
 * clip that fails to load — most often because the tab has been open long enough for its address to expire — is asked for again with a
 * new address, once, before the "couldn't be loaded" note shows.
 */
export function AttachmentView({ attachment }: { attachment: Attachment }) {
  const { url, failed, onMediaError } = useAttachmentUrl(attachment.path);
  const [open, setOpen] = useState(false);
  /** Where a clip was when its address expired: it carries on from there with the new one. */
  const resumeAt = useRef<{ time: number; playing: boolean } | null>(null);

  const isVideo = attachment.type.startsWith('video/');
  const img = useImageFallback(url);
  const imageError = () => {
    if (!onMediaError()) img.onError();
  };
  const videoError = (e: SyntheticEvent<HTMLVideoElement>) => {
    const v = e.currentTarget;
    resumeAt.current = { time: v.currentTime, playing: !v.paused };
    if (!onMediaError()) resumeAt.current = null;
  };
  const videoReady = (e: SyntheticEvent<HTMLVideoElement>) => {
    const back = resumeAt.current;
    resumeAt.current = null;
    if (!back) return;
    e.currentTarget.currentTime = back.time;
    if (back.playing) void e.currentTarget.play().catch(() => {});
  };
  const ratio = attachment.width && attachment.height ? attachment.width / attachment.height : null;
  const box = ratio ? { aspectRatio: String(ratio), maxHeight: 320, maxWidth: Math.min(420, 320 * ratio) } : { maxHeight: 320, maxWidth: 420 };

  if (failed || (url && !isVideo && !img.show)) {
    return (
      <span className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg border border-dashed px-3 py-2 text-xs text-muted-foreground">
        <FileWarning className="size-4" aria-hidden="true" /> {attachment.name} couldn’t be loaded
      </span>
    );
  }
  if (!url)
    return (
      <div className="mt-1.5 h-40 w-64 animate-pulse rounded-lg bg-muted/50" style={ratio ? { aspectRatio: String(ratio) } : undefined} aria-hidden="true" />
    );

  if (isVideo) {
    return (
      // biome-ignore lint/a11y/useMediaCaption: member-uploaded clips have no caption track to offer
      <video
        src={url}
        controls
        preload="metadata"
        className="mt-1.5 w-full rounded-lg bg-black"
        style={box}
        aria-label={attachment.name}
        onError={videoError}
        onLoadedMetadata={videoReady}
      />
    );
  }
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-1.5 block overflow-hidden rounded-lg border outline-offset-2"
        style={box}
        aria-label={`Open ${attachment.name}`}
      >
        <img
          src={url}
          onError={imageError}
          alt={attachment.name}
          width={attachment.width ?? undefined}
          height={attachment.height ?? undefined}
          loading="lazy"
          decoding="async"
          className="size-full object-cover"
        />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="xl" className="bg-black/90 p-2">
          <DialogTitle className="sr-only">{attachment.name}</DialogTitle>
          <img src={url} alt={attachment.name} onError={imageError} className="mx-auto max-h-[80vh] max-w-full rounded-md object-contain" />
        </DialogContent>
      </Dialog>
    </>
  );
}
