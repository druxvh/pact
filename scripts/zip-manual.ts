/**
 * `bun run zip:manual` — the hand-install build: the Chrome build WITH the pinned `key`, zipped as `.output/pact-manual-<version>.zip`.
 *
 * Why it exists: `bun run zip` (the store zip) deliberately has no `key`, so an unpacked copy of it gets a different extension ID on every
 * machine and the sign-in redirect (`https://<id>.chromiumapp.org/`, registered at Supabase) stops matching. A beta tester who loads the zip
 * by hand (chrome://extensions → Developer mode → Load unpacked) needs the pinned ID, so this build keeps the key. NEVER upload this zip to
 * a store. See BUILD.md → "Two kinds of build".
 */
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { zip } from 'wxt';

// The store scripts set WXT_OMIT_KEY=1 (package.json). This one must not, even if the variable is exported in the shell.
// (WXT_EXTENSION_KEY, if set, is honoured: it is how a key other than the default is pinned.)
delete process.env.WXT_OMIT_KEY;

const files = await zip({ zip: { artifactTemplate: 'pact-manual-{{packageVersion}}.zip' } });
const archive = files.find((f) => /pact-manual-.*\.zip$/.test(f));
if (!archive) throw new Error('wxt did not produce pact-manual-<version>.zip');

const manifest = JSON.parse(execFileSync('unzip', ['-p', archive, 'manifest.json'], { encoding: 'utf8' })) as { key?: string };
if (!manifest.key) {
  console.error('\nzip:manual FAILED: the zip has no `key` in its manifest (is WXT_OMIT_KEY set in wxt.config.ts?).');
  process.exit(1);
}
console.log(`\nManual-install build: ${resolve(archive)}`);
console.log('  • Has the pinned `key` → the extension ID is the same on every machine (see wxt.config.ts for the ID).');
console.log('  • For hand-installing a beta ONLY. Do not upload it to the Chrome Web Store or Edge Add-ons: use `bun run zip` / `zip:edge`.');
console.log('  • Check it:  bun run release:check:manual');
