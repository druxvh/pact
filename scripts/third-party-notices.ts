/**
 * Writes (or checks) public/third-party-notices.txt: the licences of the open-source code, fonts and pictures pact ships.
 *
 *   bun run notices         regenerate the file from node_modules
 *   bun run notices:check   exit 1 when the file on disk differs from what the installed production dependencies produce
 *
 * Settings → About links to the file (it is served at /third-party-notices.txt from the extension). See scripts/release/notices.ts for what is
 * collected and why the output is reproducible. Run it after changing `dependencies` in package.json.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { STYLEWALL_CREDITS } from '../src/features/stylewall/credits';
import { ART_CREDITS } from '../src/features/ultramarine/credits';
import { collectProductionPackages, type NoticeExtras, nodeFs, renderNotices } from './release/notices';

const root = resolve(import.meta.dirname, '..');
export const NOTICES_PATH = resolve(root, 'public/third-party-notices.txt');

const credits = [...ART_CREDITS, ...STYLEWALL_CREDITS];

export const EXTRAS: NoticeExtras = {
  sections: [
    {
      title: 'pdf.js (pdfjs-dist)',
      body: [
        'The PDF tools use the “legacy” build of pdf.js (Apache License 2.0, listed below). That build has core-js (https://github.com/zloirock/core-js,',
        'MIT licence, by Denis Pushkarev) compiled into it, which fills in newer JavaScript features for older browsers; the MIT text below applies to it too.',
      ].join(' '),
    },
    {
      title: 'Icons and brand marks',
      body: [
        'Interface icons come from lucide-react (ISC). Brand logos come from simple-icons (CC0 1.0: the drawings are dedicated to the public domain).',
        'The logos still show other people’s trademarks (YouTube, Spotify, and so on); pact uses them only to name the service they stand for and is not',
        'affiliated with or endorsed by their owners.',
      ].join(' '),
    },
    {
      title: 'Fonts',
      body: [
        'The typefaces offered in Settings → Appearance are bundled from the Fontsource packages listed below (mostly the SIL Open Font License 1.1).',
        'They are served from the extension itself; nothing is loaded from a font service.',
      ].join(' '),
    },
    {
      title: 'Pictures',
      body: credits.length
        ? credits
            .map(
              (c) =>
                `- ${c.subject}: “${c.file}” by ${c.creator}, ${c.licence}${c.licenceUrl ? ` (${c.licenceUrl})` : ''}. ${c.sourceUrl}\n  Changes: ${c.changes}`,
            )
            .join('\n')
        : 'None.',
    },
  ],
};

export function generate(): { text: string; missing: string[]; count: number } {
  const { packages, missing } = collectProductionPackages(nodeFs, root);
  return { text: renderNotices(packages, EXTRAS), missing, count: packages.length };
}

if (import.meta.main) {
  const check = process.argv.includes('--check');
  const { text, missing, count } = generate();
  if (missing.length) {
    console.error(`Declared but not installed (run bun install): ${missing.join(', ')}`);
    process.exit(1);
  }
  if (check) {
    let current = '';
    try {
      current = readFileSync(NOTICES_PATH, 'utf8');
    } catch {
      /* missing: reported below */
    }
    if (current !== text) {
      console.error('public/third-party-notices.txt is out of date. Run: bun run notices');
      process.exit(1);
    }
    console.log(`third-party notices are current (${count} packages).`);
  } else {
    writeFileSync(NOTICES_PATH, text);
    console.log(`Wrote public/third-party-notices.txt (${count} packages, ${(text.length / 1024).toFixed(0)} KiB).`);
  }
}
