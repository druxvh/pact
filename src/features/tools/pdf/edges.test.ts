import { afterEach, describe, expect, it, vi } from 'vitest';
import { JPEG, PNG } from '../lib/pdf/fixtures';
import { readPdfs } from './files';
import { prepareImage } from './images';
import { type PdfDoc, renderPage } from './render';

vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({ GlobalWorkerOptions: {}, getDocument: vi.fn() }));
vi.mock('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url', () => ({ default: '' }));

afterEach(() => vi.unstubAllGlobals());

describe('prepareImage', () => {
  it('goes by what a picture is, not by its name: a “.jpg” that is a PNG made the whole PDF fail', async () => {
    vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1, close() {} }));
    const kind = async (bytes: Uint8Array, name: string, type: string) => (await prepareImage(new File([bytes as BlobPart], name, { type }))).input.kind;
    expect(await kind(PNG, 'photo.jpg', 'image/jpeg')).toBe('png');
    expect(await kind(JPEG, 'photo.png', 'image/png')).toBe('jpg');
    expect(await kind(JPEG, 'photo.jpg', 'image/jpeg')).toBe('jpg');
  });
});

describe('readPdfs', () => {
  it('says so when a PDF has no pages', async () => {
    const none = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF';
    expect(await readPdfs([new File([none], 'none.pdf', { type: 'application/pdf' })])).toEqual({ ok: [], problems: ['none.pdf: has no pages.'] });
  });
});

describe('renderPage', () => {
  it('canceled while the page is being fetched: it does not start drawing on a canvas that is no longer its own', async () => {
    let arrive = (_: unknown) => {};
    const render = vi.fn(() => ({ promise: Promise.resolve(), cancel() {} }));
    const doc = { getPage: () => new Promise((r) => (arrive = r)) } as unknown as PdfDoc;
    const ac = new AbortController();
    const drawing = renderPage(doc, 0, document.createElement('canvas'), 100, ac.signal);
    ac.abort();
    arrive({ getViewport: () => ({ width: 10, height: 10 }), render, cleanup() {} });
    await expect(drawing).rejects.toThrow('Canceled');
    expect(render).not.toHaveBeenCalled();
  });
});
