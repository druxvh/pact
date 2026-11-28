import { useState } from 'react';
import { useOnlineEpoch } from '@/lib/offlineHooks';

export type ImageFailure = { src: string; epoch: number } | null;

/**
 * Should the picture be drawn, or the fallback (initials, a placeholder) instead? The picture is dropped when it failed at this very
 * address — and given another chance once the connection has come back since (`epoch` changed), or the address is a different one.
 */
export function showImage(src: string | null | undefined, failed: ImageFailure, epoch: number): boolean {
  return !!src && !(failed !== null && failed.src === src && failed.epoch === epoch);
}

/**
 * A remote picture that never turns into a broken-image icon: `show` says whether to render the `<img>`, `onError` goes on it.
 * (A picture that is already in the browser's cache keeps loading offline; one that isn't falls back instead of showing a hole.)
 */
export function useImageFallback(src: string | null | undefined): { show: boolean; onError: () => void } {
  const epoch = useOnlineEpoch();
  const [failed, setFailed] = useState<ImageFailure>(null);
  return { show: showImage(src, failed, epoch), onError: () => src && setFailed({ src, epoch }) };
}
