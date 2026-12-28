/** The pictures themselves: into IndexedDB, out of it as object URLs (each one revoked), and away. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getAsset, hasAsset, isQuotaError, putAsset } from '@/lib/assets';
import { type ImagePreset, ImageResizeError, resizeImage } from '@/lib/imageResize';
import { notify } from '@/lib/toast';
import { dropUnusedAssets, newAssetId } from '../../data';
import { type Album, backIn, MAX_PICTURES, picturesIn, without } from './logic';

export type SetAlbum = (next: (now: Album) => Album) => void;

/** Sharp at any size a widget gets, and thirty of them stay a few MB. */
const PRESET: ImagePreset = { maxEdge: 1600, quality: 0.84, maxBytes: 2 * 1024 * 1024, maxAnimatedBytes: 4 * 1024 * 1024 };

/** Swappable, because a test has no canvas. */
export const shrink = { run: async (file: File): Promise<Blob> => (await resizeImage(file, PRESET)).file };

export function useAdder(
  set: SetAlbum,
  preview: boolean,
): { busy: { at: number; of: number } | null; add: (files: readonly File[], onFirst?: (id: string) => void, lost?: readonly string[]) => Promise<void> } {
  const [busy, setBusy] = useState<{ at: number; of: number } | null>(null);
  const last = useRef<Promise<void>>(Promise.resolve());
  const add = useCallback(
    async (files: readonly File[], onFirst?: (id: string) => void, lost: readonly string[] = []) => {
      if (preview || files.length === 0) return;
      const pictures = picturesIn(files);
      if (!pictures.length) {
        notify.error('Those aren’t pictures', 'Pick JPEG, PNG, WebP, AVIF or GIF files.');
        return;
      }
      // a drop while another is still being added waits for its turn
      const before = last.current;
      let done = () => {};
      last.current = new Promise((r) => {
        done = r;
      });
      await before;
      let failed = '';
      let bad = 0;
      let full = false;
      try {
        let first = true;
        for (const [i, file] of pictures.entries()) {
          setBusy({ at: i + 1, of: pictures.length });
          const id = newAssetId();
          try {
            await putAsset(id, await shrink.run(file));
          } catch (e) {
            if (isQuotaError(e)) {
              notify.error(
                'There’s no room left for pictures',
                'This browser’s storage is full. Remove some pictures, or free some space on the disk, and try again.',
              );
              break;
            }
            bad++;
            failed ||= e instanceof ImageResizeError ? e.message : 'This browser couldn’t store it. In a private window, pictures can’t be kept.';
            continue;
          }
          const lead = first;
          set((now) => {
            const kept = lost.reduce(without, now); // names without a file make room
            full = kept.assets.length >= MAX_PICTURES;
            return full ? now : { ...kept, assets: [...kept.assets, id], last: lead ? id : kept.last };
          });
          if (full) {
            dropUnusedAssets([id]);
            notify.info(`A frame holds ${MAX_PICTURES} pictures`, 'Remove one to add another.');
            break;
          }
          if (first) onFirst?.(id);
          first = false;
        }
        if (bad) notify.error(bad === 1 ? 'One picture couldn’t be added' : `${bad} pictures couldn’t be added`, failed);
      } finally {
        setBusy(null);
        done();
      }
    },
    [set, preview],
  );
  return { busy, add };
}

/** Takes a picture away with its file. Undo puts both back, from a copy in memory. */
export async function removePicture(album: Album, id: string, set: SetAlbum): Promise<void> {
  const at = album.assets.indexOf(id);
  if (at < 0) return;
  const kept = await getAsset(id)
    .then(async (b) => (b ? new Blob([await b.arrayBuffer()], { type: b.type }) : null))
    .catch(() => null);
  set((now) => without(now, id));
  dropUnusedAssets([id]);
  if (!kept) return;
  notify.undo('Picture removed', () => {
    putAsset(id, kept).then(
      () => {
        set((now) => backIn(now, id, at));
        dropUnusedAssets([id]); // the frame may have filled up meanwhile
      },
      () => notify.error('The picture couldn’t be put back', 'This browser’s storage is full.'),
    );
  });
}

/** Names whose file is not on this device (a backup carries the names only). A read that fails says nothing about that. */
export async function missingOf(assets: readonly string[]): Promise<string[]> {
  const there = await Promise.all(assets.map((a) => hasAsset(a).catch(() => true)));
  return assets.filter((_, i) => !there[i]);
}

const FADE = 700;
export type Layer = { id: string; url: string };
export type Trouble = { id: string; missing: boolean };

/** The picture `id`, on top of the one it replaces while it fades in. It is decoded first, so that a crossfade never fades to a blank. */
export function useLayers(id: string): { layers: readonly Layer[]; trouble: Trouble | null } {
  const [layers, setLayers] = useState<readonly Layer[]>([]);
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const urls = useRef(new Set<string>());

  useEffect(() => {
    if (!id) {
      setLayers([]);
      return;
    }
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    getAsset(id).then(
      async (blob) => {
        if (!alive) return;
        if (!blob) {
          setTrouble({ id, missing: true });
          return;
        }
        const url = URL.createObjectURL(blob);
        const img = new Image();
        img.src = url;
        await img.decode?.().catch(() => {});
        if (!alive) {
          URL.revokeObjectURL(url);
          return;
        }
        urls.current.add(url);
        setTrouble(null);
        setLayers((l) => [...l.slice(-1), { id, url }]);
        timer = setTimeout(() => setLayers((l) => l.slice(-1)), FADE + 100);
      },
      () => {
        if (!alive) return;
        setTrouble({ id, missing: false });
        setLayers([]); // else the buttons would act on a picture one doesn't see
      },
    );
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [id]);

  useEffect(() => {
    const shown = new Set(layers.map((l) => l.url));
    for (const url of urls.current) {
      if (shown.has(url)) continue;
      URL.revokeObjectURL(url);
      urls.current.delete(url);
    }
  }, [layers]);
  useEffect(() => {
    const mine = urls.current;
    return () => {
      for (const url of mine) URL.revokeObjectURL(url);
      mine.clear();
    };
  }, []);
  return { layers, trouble };
}

/** One picture's URL, for the thumbnails in the settings. null: not there. */
export function useAssetUrl(id: string): string | null | undefined {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    let mine = '';
    getAsset(id).then(
      (blob) => {
        if (!alive) return;
        mine = blob ? URL.createObjectURL(blob) : '';
        setUrl(mine || null);
      },
      () => alive && setUrl(null),
    );
    return () => {
      alive = false;
      if (mine) URL.revokeObjectURL(mine);
    };
  }, [id]);
  return url;
}
