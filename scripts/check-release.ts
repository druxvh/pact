/**
 * Release gate: `bun run release:check` (store builds) / `bun run release:check:manual` (hand-installed beta).
 *
 * Reads what is on disk — the built `.output/<target>/` folders, any zips beside them, the legal documents — and fails (exit 1) when
 * something would get the extension rejected or removed. The rules are in scripts/release/checks.ts (with tests); this file only does I/O.
 *
 *   store   (default)  no `key` in the manifests or in the store zips; Firefox gecko id is real; the documents have no TODO(owner).
 *   manual  `--kind=manual`  Chrome build only; the pinned `key` IS present (and in pact-manual-<version>.zip). TODO(owner) in the documents is a warning, not an error.
 *
 *   --targets=chrome-mv3,edge-mv3,firefox-mv2   which builds to check (default: every one that exists in .output, at least one).
 *
 * Always: permissions equal scripts/permissions.audit.json, store limits (name / description / icons), no dev hook, source map, secret key or
 * remote code in the output, and the AMO sources zip (if there is one) holds what a reviewer needs and nothing private.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import {
  checkDevLeaks,
  checkFirefoxManifest,
  checkKey,
  checkManifestBasics,
  checkOwnerTodos,
  checkPermissions,
  checkRemoteCode,
  checkSecrets,
  checkSourcesZip,
  type Finding,
  hasErrors,
  type Kind,
  type Manifest,
  OWNER_DOCS,
  type PermissionAudit,
} from './release/checks';

const ROOT = resolve(import.meta.dirname, '..');
const OUT = join(ROOT, '.output');
const ALL_TARGETS = ['chrome-mv3', 'edge-mv3', 'firefox-mv2'] as const;
const TEXT_FILE = /\.(m?js|html|css|json|svg|txt|map)$/;

const arg = (name: string): string | undefined => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const kindArg = arg('kind') ?? 'store';
if (kindArg !== 'store' && kindArg !== 'manual') {
  console.error(`--kind must be "store" or "manual" (got "${kindArg}")`);
  process.exit(2);
}
const kind: Kind = kindArg;

const findings: Finding[] = [];
const notes: string[] = [];
const add = (f: Finding[]) => findings.push(...f);

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
}
const readJson = (path: string): Manifest => JSON.parse(readFileSync(path, 'utf8')) as Manifest;
const packageVersion = (readJson(join(ROOT, 'package.json')).version as string | undefined) ?? undefined;
const audit = readJson(join(ROOT, 'scripts/permissions.audit.json')) as unknown as PermissionAudit;

const have = (cmd: string): boolean => {
  try {
    execFileSync('which', [cmd], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};
const zipEntries = (zip: string): string[] => execFileSync('unzip', ['-Z1', zip], { encoding: 'utf8', maxBuffer: 64 << 20 }).split('\n').filter(Boolean);
const zipManifest = (zip: string): Manifest => JSON.parse(execFileSync('unzip', ['-p', zip, 'manifest.json'], { encoding: 'utf8' })) as Manifest;

// 1 ─ documents
const docs: Record<string, string | null> = {};
for (const name of OWNER_DOCS) docs[name] = existsSync(join(ROOT, name)) ? readFileSync(join(ROOT, name), 'utf8') : null;
// A hand-installed beta is not a store submission: unfinished legal placeholders are reported, not blocking.
add(checkOwnerTodos(docs).map((f): Finding => (kind === 'manual' ? { ...f, level: 'warn' } : f)));
notes.push(`documents: ${OWNER_DOCS.join(', ')}`);

// 2 ─ builds
const requested = arg('targets')?.split(',').filter(Boolean);
// A manual build is the Chrome build only (`zip:manual`); store checks cover every build that exists.
const targets = requested ?? (kind === 'manual' ? ['chrome-mv3'] : ALL_TARGETS.filter((t) => existsSync(join(OUT, t, 'manifest.json'))));
if (targets.length === 0) findings.push({ level: 'error', code: 'no-build', message: 'No build in .output/. Run bun run zip (Chrome), zip:edge, zip:firefox or zip:manual first.' });

for (const target of targets) {
  const dir = join(OUT, target);
  if (!existsSync(join(dir, 'manifest.json'))) {
    findings.push({ level: 'error', code: 'no-build', message: `${target}: .output/${target}/manifest.json does not exist.` });
    continue;
  }
  const manifest = readJson(join(dir, 'manifest.json'));
  const files = walk(dir).map((p) => ({ path: relative(dir, p), text: TEXT_FILE.test(p) && statSync(p).size < 40 << 20 ? readFileSync(p, 'utf8') : null }));
  add(checkKey(manifest, kind, target));
  add(checkPermissions(manifest, audit[target], target));
  add(checkManifestBasics(manifest, { target, packageVersion, fileExists: (p) => existsSync(join(dir, p)) }));
  add(checkDevLeaks(files));
  add(checkSecrets(files));
  add(checkRemoteCode(files));
  if (target.startsWith('firefox')) add(checkFirefoxManifest(manifest));
  notes.push(`${target}: ${files.length} files, manifest v${String(manifest.manifest_version)}, ${kind} build`);
}

// 3 ─ zips beside the builds (what actually gets uploaded)
const zips = existsSync(OUT) ? readdirSync(OUT).filter((f) => f.endsWith('.zip')) : [];
if (zips.length && !have('unzip')) findings.push({ level: 'error', code: 'no-unzip', message: '`unzip` is not installed, so the zips in .output/ cannot be inspected.' });
else {
  for (const z of zips) {
    const path = join(OUT, z);
    if (/-sources\.zip$/.test(z)) {
      const docsInRepo = OWNER_DOCS.filter((d) => docs[d] !== null);
      add(checkSourcesZip(zipEntries(path), { requireDocs: [...docsInRepo] }));
      notes.push(`${z}: sources zip inspected`);
      continue;
    }
    const manual = /^pact-manual-/.test(z);
    if (manual !== (kind === 'manual')) continue; // only the zips of the kind being checked
    const target = /-firefox\.zip$/.test(z) ? 'firefox-mv2' : /-edge\.zip$/.test(z) ? 'edge-mv3' : 'chrome-mv3';
    const manifest = zipManifest(path);
    add(checkKey(manifest, kind, `${z} (${target})`));
    add(checkPermissions(manifest, audit[target], `${z} (${target})`));
    if (target === 'firefox-mv2') add(checkFirefoxManifest(manifest));
    notes.push(`${z}: manifest inspected`);
  }
}
if (targets.some((t) => t.startsWith('firefox')) && !zips.some((z) => /-sources\.zip$/.test(z)))
  findings.push({ level: 'warn', code: 'no-sources-zip', message: 'No AMO sources zip in .output/ (bun run zip:firefox makes it) — nothing to inspect.' });

// report
const errors = findings.filter((f) => f.level === 'error');
const warnings = findings.filter((f) => f.level === 'warn');
console.log(`release:check (${kind} build) — ${notes.join('; ')}`);
for (const f of warnings) console.log(`  warn   [${f.code}] ${f.message}`);
for (const f of errors) console.log(`  ERROR  [${f.code}] ${f.message}`);
console.log(hasErrors(findings) ? `\nFAILED: ${errors.length} error(s), ${warnings.length} warning(s).` : `\nOK: ${warnings.length} warning(s), no errors.`);
process.exit(hasErrors(findings) ? 1 : 0);
