import { useEffect, useRef, useState } from 'react';
import { closePdf, openPdf, type PdfDoc } from '@/features/tools/pdf/render';

/** pdf.js documents for a set of loaded files (opened once, released when a file is removed or the tool closes). */
export function useDocs(files: ReadonlyArray<{ id: string; bytes: Uint8Array }>): Map<string, PdfDoc> {
  const cache = useRef(new Map<string, PdfDoc>());
  const [, bump] = useState(0);
  /** Files asked for once, and the ones wanted right now. Refs, because `files` may be a new array on every render: a render must not throw away a file that is still opening and start it again. */
  const asked = useRef(new Set<string>());
  const live = useRef(new Set<string>());

  useEffect(() => {
    live.current = new Set(files.map((f) => f.id));
    for (const [id, doc] of cache.current) {
      if (!live.current.has(id)) {
        void closePdf(doc);
        cache.current.delete(id);
      }
    }
    for (const f of files) {
      if (asked.current.has(f.id)) continue;
      asked.current.add(f.id);
      void openPdf(f.bytes)
        .then((doc) => {
          if (!live.current.has(f.id) || cache.current.has(f.id)) return void closePdf(doc);
          cache.current.set(f.id, doc);
          bump((n) => n + 1);
        })
        .catch(() => {});
    }
  }, [files]);

  useEffect(
    () => () => {
      for (const doc of cache.current.values()) void closePdf(doc);
      cache.current.clear();
      asked.current.clear();
      live.current.clear();
    },
    [],
  );

  return cache.current;
}
