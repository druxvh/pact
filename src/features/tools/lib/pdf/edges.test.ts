// Files whose structure used to leak pages, or put things in the wrong place.
import { type PDFArray, PDFDict, PDFDocument, PDFName, type PDFPage, PDFString, StandardFonts } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { lastImageBox, PNG, pageContent } from './fixtures';
import { assemble, cropPdf, mergePdfs, signPdf, visibleBox } from './ops';
import { splitPdf } from './split';
import { watermarkPdf } from './watermark';

const first = <T>(list: readonly T[]): T => {
  if (list[0] === undefined) throw new Error('empty');
  return list[0];
};
/** Every dictionary in the file with this /Type. */
async function objects(bytes: Uint8Array, type: string): Promise<number> {
  const doc = await PDFDocument.load(bytes);
  return doc.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFDict && o.lookup(PDFName.of('Type')) === PDFName.of(type)).length;
}

describe('pages left out of a copy are really gone', () => {
  /** Two pages sharing one form field, and a second field, with an answer, on page 2 only; both fields under one parent when `nested`. */
  async function form(nested: boolean) {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const [a, b] = [doc.addPage([200, 200]), doc.addPage([200, 200])];
    a.drawText('PUBLIC', { font });
    b.drawText('PRIVATE', { font });
    const name = nested ? 'form.name' : 'name';
    const shared = doc.getForm().createTextField(name);
    shared.setText('Ada');
    shared.addToPage(a, { y: 50 });
    shared.addToPage(b, { y: 50 });
    const secret = doc.getForm().createTextField(nested ? 'form.secret' : 'secret');
    secret.setText('HUNTER2');
    secret.addToPage(b, { y: 100 });
    return doc.save({ useObjectStreams: false });
  }
  const holds = async (bytes: Uint8Array, needle: string) => {
    const doc = await PDFDocument.load(bytes);
    const hex = Array.from(needle, (c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('');
    return doc.context.enumerateIndirectObjects().some(([, o]) => new RegExp(`${needle}|00${hex.match(/../g)?.join('00')}`, 'i').test(o.toString()));
  };

  for (const nested of [false, true])
    it(`a ${nested ? 'nested' : 'flat'} form does not bring the other page or its answers along`, async () => {
      const src = await form(nested);
      expect(await holds(src, 'HUNTER2')).toBe(true); // the check can see it
      for (const out of [first(await splitPdf(src, [{ from: 1, to: 1 }])), await assemble([src], [{ source: 0, page: 0, rotate: 0 }])]) {
        expect(await objects(out, 'Page')).toBe(1);
        expect(await holds(out, 'HUNTER2')).toBe(false);
        // the box on the kept page still knows what it is and what it says
        const doc = await PDFDocument.load(out);
        const box = doc.context.lookup(first((doc.getPage(0).node.Annots() as PDFArray).asArray()), PDFDict);
        expect(box.lookup(PDFName.of('FT'))).toBe(PDFName.of('Tx'));
        expect(box.has(PDFName.of('V'))).toBe(true);
        expect(box.has(PDFName.of('AP'))).toBe(true);
      }
    });

  it('neither does a “next page” button or an article thread', async () => {
    const doc = await PDFDocument.create();
    const [a, b] = [doc.addPage(), doc.addPage()];
    const go = doc.context.obj({
      Type: 'Annot',
      Subtype: 'Widget',
      FT: 'Btn',
      T: PDFString.of('next'),
      Rect: [0, 0, 9, 9],
      A: { S: 'GoTo', D: [b.ref, 'Fit'] },
    });
    a.node.set(PDFName.of('Annots'), doc.context.obj([doc.context.register(go)]));
    const bead2 = doc.context.register(doc.context.obj({ P: b.ref, R: [0, 0, 9, 9] }));
    a.node.set(PDFName.of('B'), doc.context.obj([doc.context.register(doc.context.obj({ P: a.ref, N: bead2, R: [0, 0, 9, 9] }))]));
    expect(await objects(first(await splitPdf(await doc.save(), [{ from: 1, to: 1 }])), 'Page')).toBe(1);
  });

  it('merging keeps every page once', async () => {
    const src = await form(false);
    const out = await mergePdfs([src, src]);
    expect(await objects(out, 'Page')).toBe(4);
    expect((await PDFDocument.load(out)).getPageCount()).toBe(4);
  });
});

describe('page boxes as viewers read them', () => {
  const page = async (set: (p: PDFPage, doc: PDFDocument) => void) => {
    const doc = await PDFDocument.create();
    const p = doc.addPage([600, 800]);
    set(p, doc);
    return doc.save();
  };
  const at = { left: 0.1, top: 0.1, width: 0.2, height: 0.15 }; // square on 600 × 800

  it('corners in the other order, and a CropBox larger than the page, change nothing', async () => {
    const swapped = await page((p, doc) => p.node.set(PDFName.of('MediaBox'), doc.context.obj([600, 800, 0, 0])));
    const oversized = await page((p) => p.setCropBox(-100, -100, 800, 1000));
    for (const src of [swapped, oversized]) {
      expect(visibleBox((await PDFDocument.load(src)).getPage(0))).toEqual({ x: 0, y: 0, width: 600, height: 800 });
      const signed = await pageContent(await signPdf(src, [{ page: 0, rect: at, png: PNG }]), 0);
      expect(lastImageBox(signed).width).toBeCloseTo(120);
      expect(lastImageBox(signed).height).toBeCloseTo(120);
      expect(signed).toContain('1 0 0 1 60 600 cm');
      const cropped = (await PDFDocument.load(await cropPdf(src, [{ left: 0.1, top: 0.1, width: 0.5, height: 0.5 }]))).getPage(0).getCropBox();
      expect(cropped.x).toBeCloseTo(60);
      expect(cropped.y).toBeCloseTo(320);
      expect(cropped.width).toBeCloseTo(300);
      expect(cropped.height).toBeCloseTo(400);
    }
  });

  it('a page that counts in bigger units (/UserUnit) gets the watermark at the size that was chosen', async () => {
    const options = { text: 'X', size: 60, bold: false, color: '#000000', opacity: 1, rotation: 0, layout: 'single', position: 'center', pages: null } as const;
    const plain = await page(() => {});
    const scaled = await page((p, doc) => {
      p.setSize(300, 400);
      p.node.set(PDFName.of('UserUnit'), doc.context.obj(2));
    });
    const read = async (src: Uint8Array) => {
      const c = await pageContent(await watermarkPdf(src, { ...options }), 0);
      const tf = Number(/ ([\d.]+) Tf/.exec(c)?.[1]);
      const tm = /([-\d.]+) ([-\d.]+) Tm/.exec(c);
      return [tf, Number(tm?.[1]), Number(tm?.[2])];
    };
    const [size, x, y] = await read(plain);
    const small = await read(scaled);
    expect(small[0]).toBeCloseTo((size ?? 0) / 2);
    expect(small[1]).toBeCloseTo((x ?? 0) / 2);
    expect(small[2]).toBeCloseTo((y ?? 0) / 2);
  });

  it('an accent that is a character of its own is drawn as the letter it belongs to', async () => {
    const src = await page(() => {});
    const opts = { size: 40, bold: true, color: '#000000', opacity: 1, rotation: 0, layout: 'single', position: 'center', pages: null } as const;
    await expect(watermarkPdf(src, { ...opts, text: 'Cafe\u0301' })).resolves.toBeInstanceOf(Uint8Array);
  });
});
