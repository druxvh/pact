/** Files to open in the tools: a made-up zine as PDFs, and a few pictures painted by pact's own wallpaper scenes. Harness only. */
import { degrees, PDFDocument, type PDFPage, rgb, StandardFonts } from 'pdf-lib';
import { renderStill } from '@/features/stylewall/still';

const INK = rgb(0.07, 0.07, 0.07);
const PAPER = rgb(1, 0.99, 0.96);
const YELLOW = rgb(0.98, 0.79, 0.07);
const BLUE = rgb(0.23, 0.27, 0.95);
const PINK = rgb(0.95, 0.5, 0.66);
const RED = rgb(0.86, 0.13, 0.15);
const [W, H] = [420, 595];

async function zine(name: string, from: number, count: number): Promise<File> {
  const doc = await PDFDocument.create();
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const text = await doc.embedFont(StandardFonts.Helvetica);
  const lines = (p: PDFPage, x: number, y: number, w: number, n: number) => {
    for (let i = 0; i < n; i++)
      p.drawRectangle({ x, y: y - i * 13, width: w * (i === n - 1 ? 0.55 : 0.92 + ((i * 7) % 5) * 0.02), height: 3.2, color: INK, opacity: 0.62 });
  };
  for (let i = 0; i < count; i++) {
    const n = from + i;
    const p = doc.addPage([W, H]);
    const kind = n === 1 ? 'cover' : (['a', 'b', 'c', 'd', 'e'] as const)[n % 5];
    p.drawRectangle({ x: 0, y: 0, width: W, height: H, color: kind === 'cover' || kind === 'd' ? YELLOW : kind === 'b' ? BLUE : PAPER });
    if (kind === 'cover') {
      p.drawCircle({ x: 250, y: 330, size: 118, color: INK });
      p.drawText('look', { x: 26, y: 490, size: 104, font: bold, color: INK });
      p.drawText('up', { x: 26, y: 66, size: 104, font: bold, color: INK });
      p.drawText('issue 03: rooftops', { x: 30, y: 34, size: 15, font: text, color: INK });
    } else if (kind === 'a') {
      p.drawRectangle({ x: 26, y: 330, width: W - 52, height: 236, color: PINK });
      p.drawCircle({ x: 300, y: 420, size: 62, color: YELLOW });
      for (let k = 0; k < 6; k++) p.drawRectangle({ x: 26 + k * 61, y: 330, width: 52, height: 40 + ((k * 37) % 83), color: INK });
      lines(p, 26, 290, 172, 15);
      lines(p, 222, 290, 172, 13);
    } else if (kind === 'b') {
      p.drawText('“You turn up', { x: 28, y: 400, size: 46, font: bold, color: PAPER });
      p.drawText('at the same', { x: 28, y: 348, size: 46, font: bold, color: PAPER });
      p.drawText('time every', { x: 28, y: 296, size: 46, font: bold, color: PAPER });
      p.drawText('day.”', { x: 28, y: 244, size: 46, font: bold, color: YELLOW });
    } else if (kind === 'c') {
      p.drawText('The pigeon man', { x: 26, y: 520, size: 38, font: bold, color: INK });
      lines(p, 26, 486, 172, 28);
      lines(p, 222, 486, 172, 12);
      p.drawRectangle({ x: 222, y: 90, width: 172, height: 220, color: RED });
      p.drawCircle({ x: 308, y: 210, size: 54, color: PAPER });
    } else if (kind === 'd') {
      for (let k = 0; k < 7; k++) p.drawRectangle({ x: 40 + k * 52, y: 120, width: 30, height: 90 + ((k * 61) % 270), color: INK, rotate: degrees(0) });
      p.drawCircle({ x: 320, y: 480, size: 44, color: RED });
    } else {
      p.drawRectangle({ x: 26, y: 60, width: W - 52, height: 300, color: BLUE });
      p.drawCircle({ x: 130, y: 220, size: 70, color: PINK });
      p.drawText('4th floor', { x: 26, y: 470, size: 72, font: bold, color: INK });
      lines(p, 26, 430, 368, 4);
    }
    if (kind !== 'cover') p.drawText(String(n), { x: W - 66, y: 26, size: 34, font: bold, color: kind === 'b' ? PAPER : INK });
  }
  const bytes = await doc.save();
  return new File([bytes as BlobPart], name, { type: 'application/pdf' });
}

async function picture(scene: string, name: string, dark: boolean, t: number, plate?: string): Promise<File> {
  const still = await renderStill({ scene, w: 1200, h: 800, dark, t, plate });
  const img = new Image();
  img.src = still ?? '';
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 800;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0, 1200, 800);
  const blob = await new Promise<Blob>((r) => canvas.toBlob((x) => r(x as Blob), 'image/jpeg', 0.95));
  return new File([blob], name, { type: 'image/jpeg' });
}

const files: Record<string, () => Promise<File[]>> = {
  'pdf-merge': async () => [await zine('cover.pdf', 1, 1), await zine('pigeon-man.pdf', 2, 6), await zine('rooftops.pdf', 8, 5)],
  'pdf-split': async () => [await zine('zine-issue-03.pdf', 1, 12)],
  'pdf-pages': async () => [await zine('zine-issue-03.pdf', 1, 12)],
  'pdf-crop': async () => [await zine('zine-issue-03.pdf', 1, 12)],
  'pdf-sign': async () => [await zine('printer-agreement.pdf', 7, 2)],
  'pdf-watermark': async () => [await zine('zine-issue-03.pdf', 1, 12)],
  'pdf-compress': async () => [await zine('zine-issue-03.pdf', 1, 12)],
  'images-pdf': async () => [
    await picture('dusk', 'roof-1.jpg', false, 4),
    await picture('dusk', 'roof-2.jpg', true, 9),
    await picture('petal', 'sky.jpg', false, 5),
    await picture('ultramarine', 'poster.jpg', true, 12),
  ],
  image: async () => [await picture('dusk', 'washing-line-sunset.jpg', false, 12)],
};

/** Opens a tool's files the way dropping them on it would. */
export async function feed(tool: string): Promise<boolean> {
  const make = files[tool];
  const input = document.querySelector<HTMLInputElement>('main input[type=file]');
  if (!make || !input) return false;
  const dt = new DataTransfer();
  for (const f of await make()) dt.items.add(f);
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}
