import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { collectProductionPackages, copyrightLines, type FileSystem, licenseOf, normalizeLicenseText, type PackageJson, renderNotices, urlOf } from './notices';

/** A fake node_modules: path → package.json object, path → text. */
function fakeFs(files: Record<string, string | PackageJson>): FileSystem {
  const get = (p: string) => files[p];
  return {
    exists: (p) => p in files || Object.keys(files).some((k) => k.startsWith(`${p}/`)),
    readJson: (p) => {
      const v = get(p);
      return v && typeof v === 'object' ? v : null;
    },
    readText: (p) => {
      const v = get(p);
      return typeof v === 'string' ? v : null;
    },
    list: (d) => [
      ...new Set(
        Object.keys(files)
          .filter((k) => k.startsWith(`${d}/`))
          .map((k) => k.slice(d.length + 1).split('/')[0] as string),
      ),
    ],
    real: (p) => p,
  };
}

const MIT = (holder: string) =>
  `MIT License\n\nCopyright (c) 2020 ${holder}\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software.\n`;

const tree = {
  '/app/package.json': { name: 'app', version: '1.0.0', dependencies: { a: '1', b: '1' }, devDependencies: { devtool: '1' } } as PackageJson,
  '/app/node_modules/a/package.json': {
    name: 'a',
    version: '1.0.0',
    license: 'MIT',
    dependencies: { c: '1' },
    optionalDependencies: { native: '1' },
  } as PackageJson,
  '/app/node_modules/a/LICENSE': MIT('Ann'),
  '/app/node_modules/b/package.json': { name: 'b', version: '2.0.0', license: 'MIT', repository: { url: 'git+https://github.com/x/b.git' } } as PackageJson,
  '/app/node_modules/b/LICENSE.md': MIT('Bob'),
  '/app/node_modules/c/package.json': { name: 'c', version: '3.1.0', license: 'ISC' } as PackageJson, // no licence file at all
  '/app/node_modules/native/package.json': { name: 'native', version: '1.0.0', license: 'MIT' } as PackageJson,
  '/app/node_modules/devtool/package.json': { name: 'devtool', version: '1.0.0', license: 'MIT' } as PackageJson,
};

describe('collecting the production dependency tree', () => {
  const { packages, missing } = collectProductionPackages(fakeFs(tree), '/app');

  it('follows dependencies transitively, sorted by name', () => {
    expect(packages.map((p) => `${p.name}@${p.version}`)).toEqual(['a@1.0.0', 'b@2.0.0', 'c@3.1.0']);
    expect(missing).toEqual([]);
  });

  it('leaves out dev dependencies and optional (per-platform, never bundled) ones', () => {
    const names = packages.map((p) => p.name);
    expect(names).not.toContain('devtool');
    expect(names).not.toContain('native');
  });

  it('reads the licence, its text, the copyright line and the source link', () => {
    const b = packages.find((p) => p.name === 'b');
    expect(b).toMatchObject({ license: 'MIT', url: 'https://github.com/x/b', copyright: ['Copyright (c) 2020 Bob'], files: ['LICENSE.md'] });
    expect(packages.find((p) => p.name === 'c')?.text).toBeNull();
  });

  it('reports a dependency that is declared but not installed instead of silently skipping it', () => {
    const lonely = { ...tree, '/app/package.json': { name: 'app', version: '1.0.0', dependencies: { ghost: '1' } } as PackageJson };
    expect(collectProductionPackages(fakeFs(lonely), '/app').missing).toEqual(['ghost']);
  });
});

describe('rendering', () => {
  const { packages } = collectProductionPackages(fakeFs(tree), '/app');
  const text = renderNotices(packages, { sections: [{ title: 'Pictures', body: 'None.' }] });

  it('is deterministic', () => {
    expect(renderNotices(packages, { sections: [{ title: 'Pictures', body: 'None.' }] })).toBe(text);
  });

  it('lists every package with its licence and copyright line, and prints one copy of a licence two packages share', () => {
    expect(text).toContain('a@1.0.0\n  licence: MIT  (text 1 below)');
    expect(text).toContain('Copyright (c) 2020 Ann');
    expect(text).toContain('Copyright (c) 2020 Bob');
    expect(text.match(/Permission is hereby granted/g)).toHaveLength(1);
    expect(text).toContain('used by 2 packages');
  });

  it('says plainly when a package ships no licence file, and never claims a licence for pact itself', () => {
    expect(text).toContain('c@3.1.0\n  licence: ISC  (no licence file in the package');
    expect(text).toContain('It is not a licence for pact itself.');
  });

  it('holds no absolute path or date (so it is the same on every machine and every day)', () => {
    expect(text).not.toMatch(/\/app\/|\/Users\/|20\d\d-\d\d-\d\d/);
  });
});

describe('small helpers', () => {
  it('licenseOf understands the old and the new package.json forms', () => {
    expect(licenseOf({ license: 'MIT' })).toBe('MIT');
    expect(licenseOf({ license: { type: 'ISC' } })).toBe('ISC');
    expect(licenseOf({ licenses: [{ type: 'MIT' }, { type: 'Apache-2.0' }] })).toBe('(MIT OR Apache-2.0)');
    expect(licenseOf({})).toBe('UNKNOWN');
  });

  it('urlOf prefers the homepage and tidies git URLs', () => {
    expect(urlOf({ homepage: 'https://h.example' })).toBe('https://h.example');
    expect(urlOf({ repository: 'git+https://github.com/a/b.git' })).toBe('https://github.com/a/b');
    expect(urlOf({ repository: 'a/b' })).toBe('https://github.com/a/b');
  });

  it('copyrightLines keeps who holds the copyright, and normalising makes two holders’ identical licences equal', () => {
    expect(copyrightLines(MIT('Ann'))).toEqual(['Copyright (c) 2020 Ann']);
    expect(normalizeLicenseText(MIT('Ann'))).toBe(normalizeLicenseText(MIT('Bob')));
    expect(normalizeLicenseText(MIT('Ann'))).not.toBe(normalizeLicenseText('Apache License, Version 2.0'));
  });
});

/** The committed file must match what `bun run notices` produces from the installed tree (skipped where node_modules is not installed). */
describe('public/third-party-notices.txt', () => {
  const root = resolve(__dirname, '../..');
  const installed = existsSync(resolve(root, 'node_modules/react/package.json'));
  const file = resolve(root, 'public/third-party-notices.txt');

  it('exists and says it is not a licence for pact', () => {
    expect(existsSync(file)).toBe(true);
    expect(readFileSync(file, 'utf8')).toContain('It is not a licence for pact itself.');
  });

  it.skipIf(!installed)('is current: matches the installed production dependencies (run: bun run notices)', async () => {
    const { generate } = await import('../third-party-notices');
    const { text, missing } = generate();
    expect(missing).toEqual([]);
    expect(readFileSync(file, 'utf8')).toBe(text);
  });

  it('covers the bundled fonts, pdf.js and the brand icons, and the About page links it', () => {
    const t = readFileSync(file, 'utf8');
    for (const name of ['@fontsource-variable/inter@', '@fontsource/roboto@', 'pdfjs-dist@', 'simple-icons@', 'lucide-react@', 'pdf-lib@', 'react@']) {
      expect(t, name).toContain(name);
    }
    expect(readFileSync(resolve(root, 'src/features/settings/AboutSection.tsx'), 'utf8')).toContain('third-party-notices.txt');
  });
});
