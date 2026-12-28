import { PdfError } from '@/features/tools/lib/pdf/errors';
import { MAX_PDF_PAGES } from '@/features/tools/limits';
import { pdfRunner } from '@/features/tools/pdf/pdfRunner';
import { formatBytes } from '@/lib/format';

export const MAX_FILE_BYTES = 150 * 1024 * 1024;
/**
 * Everything open in one tool at once. A file costs several times its size while open (our copy, pdf.js's copy, the worker's copy, the pages
 * drawn from it), so without a total, ten "fine" 140 MB files add up to a dead tab — which looks exactly like a crashed extension.
 */
export const MAX_TOTAL_BYTES = 400 * 1024 * 1024;

export type LoadedPdf = { id: string; name: string; bytes: Uint8Array; pages: number };

let counter = 0;
export const nextId = (prefix: string) => `${prefix}-${++counter}`;

/** Read PDF files. Returns the good ones and a human message for each one that couldn't be used. `alreadyOpen` is the bytes the tool already holds. */
export async function readPdfs(files: File[], alreadyOpen = 0): Promise<{ ok: LoadedPdf[]; problems: string[] }> {
  const ok: LoadedPdf[] = [];
  const problems: string[] = [];
  let held = alreadyOpen;
  for (const file of files) {
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
      problems.push(`${file.name}: not a PDF.`);
      continue;
    }
    if (file.size > MAX_FILE_BYTES) {
      problems.push(`${file.name}: ${formatBytes(file.size)} is over the ${formatBytes(MAX_FILE_BYTES)} limit.`);
      continue;
    }
    if (held + file.size > MAX_TOTAL_BYTES) {
      problems.push(
        `${file.name}: adding ${formatBytes(file.size)} would take this tool past ${formatBytes(MAX_TOTAL_BYTES)} of open files. Remove a file or do these in separate batches.`,
      );
      continue;
    }
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      // Parsing a big PDF takes a while; the worker does it so the page stays responsive.
      const { info } = await pdfRunner.run({ op: 'inspect', bytes });
      const pages = (info as { pages: number }).pages;
      if (pages < 1) {
        problems.push(`${file.name}: has no pages.`);
        continue;
      }
      if (pages > MAX_PDF_PAGES) {
        problems.push(
          `${file.name}: ${pages.toLocaleString()} pages is more than the ${MAX_PDF_PAGES.toLocaleString()} this tool can handle at once. Split it first.`,
        );
        continue;
      }
      held += file.size;
      ok.push({ id: nextId('pdf'), name: file.name, bytes, pages });
    } catch (err) {
      problems.push(`${file.name}: ${err instanceof PdfError ? err.message : 'couldn’t be read.'}`);
    }
  }
  return { ok, problems };
}

export const baseName = (name: string) => name.replace(/\.[^.]+$/, '');

/** A download-ready Blob. (Blob construction copies the bytes, so no extra `.slice()` is needed.) */
export const pdfBlob = (bytes: Uint8Array) => new Blob([bytes as BlobPart], { type: 'application/pdf' });
