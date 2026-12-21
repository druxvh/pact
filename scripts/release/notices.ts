/**
 * Third-party notices: the licence of everything pact ships that somebody else wrote, generated from node_modules so it cannot drift from what
 * is installed. `bun run notices` (scripts/third-party-notices.ts) writes public/third-party-notices.txt, which the extension serves at
 * /third-party-notices.txt and Settings → About links to; a test fails when the file no longer matches the dependency tree.
 *
 * What counts: the PRODUCTION dependencies in package.json and, recursively, theirs (`dependencies` only). `optionalDependencies` are left out on
 * purpose: they are the per-platform native binaries (pdfjs-dist's Node-only @napi-rs/canvas) that are never bundled into the extension, and which
 * of them is installed depends on the machine — listing them would make the file differ between a Mac and CI.
 * Not dev tooling (WXT, Vite, Vitest, Biome, TypeScript, Tailwind's compiler) — none of it is in the extension.
 *
 * Reproducible on purpose: no dates, no absolute paths, a fixed sort, one copy of each distinct licence text (copyright lines are listed per
 * package, so e.g. 40 font packages share one SIL OFL text). The pure parts take a `FileSystem` so tests can run them on a fake tree.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';

export type PackageJson = {
  name?: string;
  version?: string;
  license?: string | { type?: string };
  licenses?: Array<{ type?: string }>;
  repository?: string | { url?: string };
  homepage?: string;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
};

export type FileSystem = {
  exists(path: string): boolean;
  readJson(path: string): PackageJson | null;
  readText(path: string): string | null;
  list(dir: string): string[];
  real(path: string): string;
};

export const nodeFs: FileSystem = {
  exists: (p) => existsSync(p),
  readJson: (p) => {
    try {
      return JSON.parse(readFileSync(p, 'utf8')) as PackageJson;
    } catch {
      return null;
    }
  },
  readText: (p) => {
    try {
      return readFileSync(p, 'utf8');
    } catch {
      return null;
    }
  },
  list: (d) => {
    try {
      return readdirSync(d);
    } catch {
      return [];
    }
  },
  real: (p) => {
    try {
      return realpathSync(p);
    } catch {
      return p;
    }
  },
};

export type Pkg = {
  name: string;
  version: string;
  /** SPDX-ish expression from package.json, or "UNKNOWN". */
  license: string;
  url: string;
  /** Lines of the licence file that name the copyright holder(s). */
  copyright: string[];
  /** The licence / notice file text (null when the package ships none). */
  text: string | null;
  /** Which files the text came from. */
  files: string[];
};

const LICENCE_FILE = /^(licen[sc]e|copying|notice|unlicense)(\.[a-z0-9]+)?$|^licen[sc]e[-_.]/i;

export function licenseOf(pkg: PackageJson): string {
  if (typeof pkg.license === 'string' && pkg.license) return pkg.license;
  if (pkg.license && typeof pkg.license === 'object' && pkg.license.type) return pkg.license.type;
  const many = pkg.licenses?.map((l) => l.type).filter((t): t is string => Boolean(t));
  return many?.length ? `(${many.join(' OR ')})` : 'UNKNOWN';
}

export function urlOf(pkg: PackageJson): string {
  const repo = typeof pkg.repository === 'string' ? pkg.repository : (pkg.repository?.url ?? '');
  const clean = repo
    .replace(/^git\+/, '')
    .replace(/^git:\/\//, 'https://')
    .replace(/^github:/, 'https://github.com/')
    .replace(/\.git$/, '');
  return pkg.homepage || (/^[\w-]+\/[\w.-]+$/.test(clean) ? `https://github.com/${clean}` : clean);
}

/** Lines that name who holds the copyright ("Copyright (c) 2016 …"), trimmed and de-duplicated. */
export function copyrightLines(text: string): string[] {
  const seen = new Set<string>();
  for (const raw of text.split('\n')) {
    const line = raw.trim().replace(/\s+/g, ' ');
    if (/^(copyright|\(c\)|©)/i.test(line) && !/^copyright (holder|notice|owner)s?\b/i.test(line) && line.length > 12) seen.add(line.slice(0, 220));
  }
  return [...seen].slice(0, 4);
}

/** The text with everything that is specific to a package removed — two packages with the same licence normalise to the same string. */
export function normalizeLicenseText(text: string): string {
  return text
    .split('\n')
    .filter((l) => !/copyright|\(c\)|©|reserved font name|^\s*portions/i.test(l))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Resolve `name` the way Node does: the nearest node_modules above `from`. */
export function resolvePackageDir(fs: FileSystem, from: string, name: string): string | null {
  let dir = from;
  for (let i = 0; i < 40; i++) {
    const candidate = join(dir, 'node_modules', name);
    if (fs.exists(join(candidate, 'package.json'))) return fs.real(candidate);
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

export type Collected = { packages: Pkg[]; missing: string[] };

/** Every production dependency of `root`, transitively. `missing` lists names that are declared but not installed. */
export function collectProductionPackages(fs: FileSystem, root: string): Collected {
  const rootPkg = fs.readJson(join(root, 'package.json'));
  const seen = new Map<string, Pkg>();
  const missing: string[] = [];
  const queue: Array<{ name: string; from: string }> = Object.keys(rootPkg?.dependencies ?? {}).map((name) => ({ name, from: root }));
  while (queue.length) {
    const { name, from } = queue.shift() as { name: string; from: string };
    const dir = resolvePackageDir(fs, from, name);
    if (!dir) {
      missing.push(name);
      continue;
    }
    const pkg = fs.readJson(join(dir, 'package.json'));
    if (!pkg?.name || !pkg.version) continue;
    const key = `${pkg.name}@${pkg.version}`;
    if (seen.has(key)) continue;
    const read = fs
      .list(dir)
      .filter((f) => LICENCE_FILE.test(f))
      .sort()
      .map((f) => ({ file: f, body: fs.readText(join(dir, f)) }))
      .filter((r): r is { file: string; body: string } => r.body !== null && r.body.trim() !== '');
    const text = read.length ? read.map((r) => r.body.trim()).join('\n\n') : null;
    seen.set(key, {
      name: pkg.name,
      version: pkg.version,
      license: licenseOf(pkg),
      url: urlOf(pkg),
      copyright: text ? copyrightLines(text) : [],
      text,
      files: read.map((r) => r.file),
    });
    for (const dep of Object.keys(pkg.dependencies ?? {})) queue.push({ name: dep, from: dir });
  }
  const packages = [...seen.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.version < b.version ? -1 : a.version > b.version ? 1 : 0));
  return { packages, missing: [...new Set(missing)].sort() };
}

export type NoticeExtras = {
  /** Plain paragraphs for things that are not npm packages or need a remark (bundled pdf.js internals, artwork, trademarks). */
  sections: Array<{ title: string; body: string }>;
};

const RULE = '='.repeat(78);

/** The file's text. Deterministic for a given tree. */
export function renderNotices(packages: Pkg[], extras: NoticeExtras): string {
  const out: string[] = [];
  out.push('pact — third-party notices');
  out.push(RULE);
  out.push('pact includes the open-source software listed below. Each item keeps its own licence; the full text of every distinct licence is at the end.');
  out.push('This file is generated from the installed production dependencies (bun run notices); do not edit it by hand.');
  out.push('It lists the licences of OTHER people’s work. It is not a licence for pact itself.');
  out.push('');
  for (const s of extras.sections) {
    out.push(s.title);
    out.push('-'.repeat(s.title.length));
    out.push(s.body.trim());
    out.push('');
  }

  // group identical licence texts
  const groups = new Map<string, { text: string; licences: Set<string>; members: string[] }>();
  const noText: Pkg[] = [];
  for (const p of packages) {
    if (!p.text) {
      noText.push(p);
      continue;
    }
    const key = createHash('sha256').update(normalizeLicenseText(p.text)).digest('hex');
    const g = groups.get(key) ?? { text: p.text.trim(), licences: new Set<string>(), members: [] };
    g.licences.add(p.license);
    g.members.push(`${p.name}@${p.version}`);
    groups.set(key, g);
  }
  const ordered = [...groups.entries()].sort(
    (a, b) => b[1].members.length - a[1].members.length || (a[1].members[0] as string).localeCompare(b[1].members[0] as string, 'en'),
  );
  const letter = new Map<string, number>(ordered.map(([key], i) => [key, i + 1]));

  out.push(`Packages (${packages.length})`);
  out.push('-'.repeat(`Packages (${packages.length})`.length));
  for (const p of packages) {
    const key = p.text ? createHash('sha256').update(normalizeLicenseText(p.text)).digest('hex') : null;
    out.push(`${p.name}@${p.version}`);
    out.push(`  licence: ${p.license}${key ? `  (text ${letter.get(key)} below)` : '  (no licence file in the package — identified by its package.json)'}`);
    if (p.url) out.push(`  source:  ${p.url}`);
    for (const c of p.copyright) out.push(`  ${c}`);
  }
  out.push('');
  out.push('Licence texts');
  out.push('-------------');
  for (const [key, g] of ordered) {
    out.push('');
    out.push(RULE);
    out.push(`Text ${letter.get(key)} — ${[...g.licences].sort().join(', ')} — used by ${g.members.length} package${g.members.length === 1 ? '' : 's'}:`);
    out.push(g.members.join(', '));
    out.push(`(Shown as shipped by ${g.members[0]}; the copyright line in it is that package's. Every package's own copyright line is in the list above.)`);
    out.push(RULE);
    out.push(g.text);
  }
  out.push('');
  return out.join('\n');
}
