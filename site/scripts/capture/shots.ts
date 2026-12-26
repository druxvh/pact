/**
 * The still pictures: Home in every style, and every tool, in light and dark.   bun scripts/capture/shots.ts [home|tools] …   (needs the harness server)
 * Each becomes public/shots/<name>.avif (1440 px), <name>@2x.avif and a .webp for browsers without AVIF.
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { Browser } from './cdp';
import { HARNESS, initScript } from './film';

const OUT = path.join(import.meta.dirname, '../../public/shots');
mkdirSync(OUT, { recursive: true });
const STYLES = ['default', 'dotmatrix', 'ultramarine', 'dusk', 'grind', 'petal', 'stark'];
const TOOLS = [
  'calc',
  'convert',
  'text',
  'encode',
  'color',
  'qr',
  'image',
  'password',
  'random',
  'pdf-merge',
  'pdf-split',
  'pdf-pages',
  'pdf-crop',
  'pdf-sign',
  'pdf-watermark',
  'pdf-compress',
  'images-pdf',
];
const THEMES = ['dark', 'light'] as const;

type Job = {
  name: string;
  url: string;
  w: number;
  h: number;
  out: number;
  q?: number;
  before?: string;
  settle?: number;
};
const want = new Set(process.argv.slice(2));
const jobs: Job[] = [];
for (const theme of THEMES) {
  if (!want.size || want.has('home'))
    for (const s of STYLES) jobs.push({ name: `home-${s}-${theme}`, url: `${HARNESS}?style=${s}&theme=${theme}#/`, w: 1440, h: 848, out: 1440 });
  if (!want.size || want.has('tools'))
    for (const t of TOOLS)
      jobs.push({ name: `tool-${t}-${theme}`, url: `${HARNESS}?style=stark&theme=${theme}#/tools/${t}`, w: 1120, h: 760, out: 960, before: TOOL_STATE(t) });
}

/** A tool with something in it is worth more than an empty one. Types into the first field the way a person would. */
function TOOL_STATE(t: string): string | undefined {
  const type = (sel: string, text: string) =>
    `(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return 'no ${sel.replace(/['"]/g, '')}'; const p = e instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(p, 'value').set.call(e, ${JSON.stringify(text)}); e.dispatchEvent(new Event('input', { bubbles: true })); })()`;
  if (t === 'calc') return type('main input', '(1440-25*4)/60');
  if (t === 'text') return type('main textarea', 'look up more\nlook up more\nLook Up More, Again\n');
  if (t === 'encode') return type('main textarea', 'https://example.com/zine?issue=03&theme=roof tops');
  if (t === 'qr') return type('main textarea, main input', 'Folding night. Thursday, 7 pm. Bring snacks.');
  if (t === 'random')
    return `(async () => { const roll = [...document.querySelectorAll('main button')].find((b) => /roll/i.test(b.textContent || '')); roll?.click(); await new Promise((r) => setTimeout(r, 1600)); })()`;
  if (t.includes('pdf') || t === 'image')
    return `(async () => { if (!(await window.__feed('${t}'))) return 'nothing to open'; await new Promise((r) => setTimeout(r, ${t === 'image' ? 2600 : 3400})); })()`;
  return undefined;
}

const only = process.env.ONLY?.split(',');
if (only) jobs.splice(0, jobs.length, ...jobs.filter((j) => only.some((o) => j.name.includes(o))));
const b = await Browser.launch();
const run = async (j: Job) => {
  const p = await b.page({ width: j.w, height: j.h, scale: 2, dark: j.name.endsWith('dark'), init: initScript() });
  await p.goto(j.url);
  await Bun.sleep(j.settle ?? 2400);
  if (j.before) {
    const r = await p.eval(j.before);
    if (r) console.log(j.name, r);
    await Bun.sleep(500);
  }
  const src = await p.picture('png');
  if (p.logs.length) console.log(j.name, p.logs[0]?.slice(0, 160));
  await p.close();
  const at = (w: number) => sharp(src).resize(w);
  const [a, big, webp] = await Promise.all([
    at(j.out)
      .avif({ quality: j.q ?? 56, effort: 4 })
      .toFile(path.join(OUT, `${j.name}.avif`)),
    at(Math.round(j.out * 1.5))
      .avif({ quality: (j.q ?? 56) - 6, effort: 4 })
      .toFile(path.join(OUT, `${j.name}@2x.avif`)),
    at(j.out)
      .webp({ quality: 78 })
      .toFile(path.join(OUT, `${j.name}.webp`)),
  ]);
  return `${j.name} ${(a.size / 1024) | 0}/${(big.size / 1024) | 0}/${(webp.size / 1024) | 0} KB`;
};
const queue = [...jobs];
const done: string[] = [];
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let j = queue.shift(); j; j = queue.shift()) done.push(await run(j));
  }),
);
console.log(done.sort().join('\n'));
await b.close();
