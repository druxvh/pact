import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { manifestPermissions, readRepoFile, repoRoot } from '@/components/legal/legalTestKit';
import { MUSIC_PAGE_HOSTS } from '@/features/nowplaying/sources';

/** The shipping documents (docs/STORE_LISTING, COMPLIANCE, LAUNCH, ACQUISITION, OWNER_TODO) and the README stay true to the repo. */
const doc = (name: string) => readRepoFile(`docs/${name}.md`);
const listing = doc('STORE_LISTING');
const compliance = doc('COMPLIANCE');
const launch = doc('LAUNCH');
const acquisition = doc('ACQUISITION');
const ownerTodo = doc('OWNER_TODO');
const readme = readRepoFile('README.md');
const scripts = Object.keys((JSON.parse(readRepoFile('package.json')) as { scripts: Record<string, string> }).scripts);

/** Backticked repo paths (no globs, no placeholders) in a document. */
const pathsIn = (text: string): string[] =>
  [...text.matchAll(/`((?:src|supabase|scripts|docs|public)\/[A-Za-z0-9_./@-]*[A-Za-z0-9_])`/g)].map((m) => m[1] as string);
const bunRuns = (text: string): string[] => [...text.matchAll(/bun run ([a-z][a-z0-9:-]*)/g)].map((m) => m[1] as string);

describe('docs/STORE_LISTING.md', () => {
  const summary = /Summary[^\n]*\n\n```\n([^\n]+)\n```/.exec(listing)?.[1] ?? '';
  // what a person reads in the store: the summary and the detailed description (the rest of the file is instructions to the owner)
  const beforeDoNot = listing.slice(listing.indexOf('### Detailed description'), listing.indexOf('**Single-purpose statement**'));

  it('has a summary that fits Chrome’s 132 characters and reads honestly', () => {
    expect(summary.length).toBeGreaterThan(60);
    expect(summary.length).toBeLessThanOrEqual(132);
    expect(summary).not.toMatch(/\b(best|#1|number one|fastest|friends online)\b/i);
  });

  it('justifies every permission the manifest asks for, and every optional music host, in a table row', () => {
    for (const p of manifestPermissions()) expect(listing, p).toMatch(new RegExp(`\\| \`${p}\` \\|`));
    expect(listing).toContain('https://www.youtube.com/*');
    for (const host of MUSIC_PAGE_HOSTS) expect(listing, host).toContain(host);
    expect(listing).toMatch(/optional/i);
  });

  it('answers the privacy tab truthfully: remote code no, data categories, three certifications, Limited Use', () => {
    expect(listing).toContain('No, I am not using remote code');
    for (const c of ['Personally identifiable information', 'Authentication information', 'Personal communications', 'User activity', 'Website content']) {
      expect(listing, c).toMatch(new RegExp(`\\| ${c} \\| \\*\\*Yes\\*\\*`));
    }
    expect(listing.match(/I do not (sell|use)/g)?.length).toBeGreaterThanOrEqual(3);
    expect(listing).toMatch(/Limited Use/);
  });

  it('makes no claim it must not make, outside the “do not say” list', () => {
    expect(beforeDoNot).not.toMatch(/(?<!not )end-to-end encrypted/i);
    expect(beforeDoNot).not.toMatch(/\b(best|#1|number one|fastest|most popular|award-winning)\b/i);
    expect(beforeDoNot).toMatch(/13\+|13 and over/);
    expect(beforeDoNot).toMatch(/local demo|local simulation/);
    expect(beforeDoNot).toMatch(/Not affiliated with or endorsed by/);
    expect(beforeDoNot).toMatch(/no paid features|free/i);
  });

  it('gives reviewers test instructions and a Firefox build recipe that match the repo’s scripts', () => {
    expect(listing).toContain('Test accounts');
    expect(listing).toContain('bun install --frozen-lockfile');
    expect(listing).toContain('WXT_GECKO_ID');
    for (const s of bunRuns(listing)) expect(scripts, `bun run ${s}`).toContain(s);
  });

  it('lists the six screenshots at 1280×800', () => {
    expect(listing).toContain('1280×800');
    expect((listing.match(/^\| [1-6] \| /gm) ?? []).length).toBe(6);
  });
});

describe('the shipping documents', () => {
  it('only name files and scripts that exist', () => {
    const missing: string[] = [];
    for (const [name, text] of Object.entries({
      STORE_LISTING: listing,
      COMPLIANCE: compliance,
      LAUNCH: launch,
      ACQUISITION: acquisition,
      OWNER_TODO: ownerTodo,
    })) {
      for (const p of pathsIn(text)) if (!existsSync(resolve(repoRoot, p))) missing.push(`${name}: ${p}`);
      for (const s of bunRuns(text)) if (!scripts.includes(s)) missing.push(`${name}: bun run ${s}`);
    }
    expect(missing).toEqual([]);
  });

  it('COMPLIANCE.md is dated, cites the official pages and uses its status words', () => {
    expect(compliance).toMatch(/Last checked against the official pages: \d{4}-\d{2}-\d{2}/);
    for (const url of [
      'developer.chrome.com/docs/webstore/program-policies',
      'extensionworkshop.com/documentation/publish/add-on-policies',
      'learn.microsoft.com/en-us/legal/microsoft-edge/extensions/developer-policies',
    ]) {
      expect(compliance, url).toContain(url);
    }
    for (const word of ['**done**', '**owner action**', '**open**']) expect(compliance, word).toContain(word);
    for (const area of [
      'Single purpose',
      'Permissions',
      'Limited Use',
      'Remote hosted code',
      'Minimum functionality',
      'Spam and repetitive',
      'Metadata',
      'User-generated content',
      'Monetisation',
      'Deceptive',
      'New-tab override',
      'Impersonation',
      'data_collection_permissions',
      'Source code submission',
      'EU trader',
    ]) {
      expect(compliance.toLowerCase(), area).toContain(area.toLowerCase());
    }
    expect(compliance).toContain('What could not be confirmed');
  });

  it('LAUNCH.md has every phase, the manual-build explanation and the numbers that match the SQL', () => {
    for (const phase of ['Phase 0', 'Phase 1', 'Phase 2', 'Phase 3', 'Phase 4', 'Phase 5', 'Phase 6']) expect(launch, phase).toContain(phase);
    expect(launch).toMatch(/bun run zip:manual/);
    expect(launch).toMatch(/not\*?\*? ?\n?`bun run zip`|\*\*not\*\*\s+`bun run zip`/i);
    expect(launch).toMatch(/WXT_OMIT_KEY=1/);
    expect(launch).toMatch(/redirect URL not allowed/);
    expect(launch).toContain('pending-setup.sql');
    // the retention the guidelines and the policy promise
    expect(launch).toContain('180 days');
    // the Supabase limits quoted are labelled as needing verification
    expect(launch).toMatch(/verify on the live page/i);
  });

  it('ACQUISITION.md makes no promise about price and says its ranges are rules of thumb', () => {
    expect(acquisition).toMatch(/rule of thumb|rules of thumb/i);
    expect(acquisition).toMatch(/uncertain/i);
    expect(acquisition).not.toMatch(/\$\s?\d{2,}[\d,]*\s*(k|m|million|thousand)?\s+(sale|valuation|exit)/i);
    expect(acquisition).toMatch(/not legal, tax or financial advice/);
  });

  it('OWNER_TODO.md names every file that still holds an owner placeholder, with exact lines for the legal documents and the store listing', () => {
    const marker = 'TODO(owner)';
    const owned = ['PRIVACY.md', 'TERMS.md', 'COMMUNITY_GUIDELINES.md', 'docs/STORE_LISTING.md'];
    const named = ['docs/METRICS.md', 'wxt.config.ts', 'scripts/release/manifest.ts', 'scripts/release/checks.ts'];
    for (const f of [...owned, ...named]) {
      expect(readRepoFile(f), f).toContain(marker);
      expect(ownerTodo, f).toContain(`\`${f}:`);
    }
    const section = ownerTodo.slice(ownerTodo.indexOf('<!-- todo-lines:start -->'), ownerTodo.indexOf('<!-- todo-lines:end -->'));
    const listed = new Set([...section.matchAll(/`([\w./-]+):(\d+)`/g)].map((m) => `${m[1]}:${m[2]}`));
    const actual: string[] = [];
    for (const f of owned) {
      const lines = readRepoFile(f).split('\n');
      for (let i = 0; i < lines.length; i++) if (lines[i]?.includes(marker)) actual.push(`${f}:${i + 1}`);
    }
    const stale = actual.filter((k) => !listed.has(k));
    const wrong = [...listed].filter((k) => owned.some((f) => k.startsWith(`${f}:`)) && !actual.includes(k));
    expect({ stale, wrong }, 'a placeholder moved: regenerate the table at the end of docs/OWNER_TODO.md').toEqual({ stale: [], wrong: [] });
    // and the ordering promise: blockers first
    expect(ownerTodo.indexOf('## A.')).toBeLessThan(ownerTodo.indexOf('## B.'));
    expect(ownerTodo.indexOf('## D.')).toBeLessThan(ownerTodo.indexOf('## E.'));
    for (const phrase of [
      '2-Step Verification',
      '$5',
      'app_admins',
      'pending-setup.sql',
      'In production',
      'lawyer',
      'Rotate every secret',
      'Pro',
      'zip:manual',
    ]) {
      expect(ownerTodo, phrase).toContain(phrase);
    }
    expect(ownerTodo.split(marker).length - 1, 'OWNER_TODO.md describes the marker in prose only; its own rows are file:line').toBeLessThanOrEqual(3);
  });

  it('the README links every new document and page, and those exist', () => {
    for (const f of [
      'docs/OWNER_TODO.md',
      'docs/LAUNCH.md',
      'docs/STORE_LISTING.md',
      'docs/COMPLIANCE.md',
      'docs/ACQUISITION.md',
      'TERMS.md',
      'COMMUNITY_GUIDELINES.md',
      'PRIVACY.md',
    ]) {
      expect(readme, f).toContain(`(${f})`);
      expect(existsSync(resolve(repoRoot, f)), f).toBe(true);
    }
    for (const page of ['privacy.html', 'terms.html', 'guidelines.html']) expect(readme).toContain(page);
    for (const s of bunRuns(readme)) expect(scripts, `README: bun run ${s}`).toContain(s);
    expect(readme).toMatch(/Direct messages with the demo friends/);
  });

  it('the three legal pages are entrypoints (WXT builds each folder with an index.html as <name>.html)', () => {
    for (const dir of ['privacy', 'terms', 'guidelines']) {
      const files = readdirSync(resolve(repoRoot, 'src/entrypoints', dir));
      expect(files, dir).toContain('index.html');
      expect(files, dir).toContain('main.tsx');
    }
  });
});
