import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { manifestPermissions, readRepoFile, repoRoot } from '@/components/legal/legalTestKit';
import { MUSIC_PAGE_HOSTS } from '@/features/nowplaying/sources';
import { LISTING_DOC, OWNER_DOCS } from '../../../scripts/release/checks';

/**
 * The shipping documents that ARE in the repository (docs/STORE_LISTING, COMPLIANCE, METRICS) and the README stay true to the repo.
 *
 * The owner's private notes (LAUNCH, ACQUISITION, OWNER_TODO) are NOT in the public repository: they live in the git-ignored `.internal/docs/`
 * (or, in a working tree from before they were moved, in `docs/`). A clone does not have them, so every test about them is skipped when they are
 * absent, and nothing public may point at them (see "the public documents").
 */
const doc = (name: string) => readRepoFile(`docs/${name}.md`);
const listing = doc('STORE_LISTING');
const compliance = doc('COMPLIANCE');
const metrics = doc('METRICS');
const readme = readRepoFile('README.md');
const scripts = Object.keys((JSON.parse(readRepoFile('package.json')) as { scripts: Record<string, string> }).scripts);

/** The owner's private note `name`, or null where it is not on this machine. */
const privateDoc = (name: string): string | null => {
  for (const dir of ['.internal/docs', 'docs']) {
    const path = resolve(repoRoot, dir, `${name}.md`);
    if (existsSync(path)) return readFileSync(path, 'utf8');
  }
  return null;
};
const launch = privateDoc('LAUNCH');
const acquisition = privateDoc('ACQUISITION');
const ownerTodo = privateDoc('OWNER_TODO');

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
    const docs: Record<string, string | null> = {
      STORE_LISTING: listing,
      COMPLIANCE: compliance,
      METRICS: metrics,
      LAUNCH: launch,
      ACQUISITION: acquisition,
      OWNER_TODO: ownerTodo,
    };
    for (const [name, text] of Object.entries(docs)) {
      if (text === null) continue; // a private note that is not on this machine
      // a private note refers to its siblings as docs/<NAME>.md: they sit in .internal/ for as long as they are private
      for (const p of pathsIn(text)) if (!existsSync(resolve(repoRoot, p)) && !existsSync(resolve(repoRoot, '.internal', p))) missing.push(`${name}: ${p}`);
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

  it.skipIf(launch === null)('LAUNCH.md has every phase, the manual-build explanation and the numbers that match the SQL', () => {
    if (launch === null) return;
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

  it.skipIf(acquisition === null)('ACQUISITION.md makes no promise about price and says its ranges are rules of thumb', () => {
    if (acquisition === null) return;
    expect(acquisition).toMatch(/rule of thumb|rules of thumb/i);
    expect(acquisition).toMatch(/uncertain/i);
    expect(acquisition).not.toMatch(/\$\s?\d{2,}[\d,]*\s*(k|m|million|thousand)?\s+(sale|valuation|exit)/i);
    expect(acquisition).toMatch(/not legal, tax or financial advice/);
  });

  it.skipIf(ownerTodo === null)('OWNER_TODO.md keeps its order (blockers first) and still carries the items that matter', () => {
    if (ownerTodo === null) return;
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
    // The decisions that only the owner can take are written down, with the facts needed to take them.
    for (const phrase of ['KLIPY', 'redirect', 'licence']) expect(ownerTodo.toLowerCase(), phrase).toContain(phrase.toLowerCase());
  });

  /**
   * Placeholders (`TODO(owner)`) are the owner's job and are DESIRED to disappear. No test may require one to still exist or pin its line
   * number — that is how a test used to fail the moment the owner did the work. `bun run release:check` is what finds the ones that are left
   * (scripts/release/checks.ts, tested in scripts/release/checks.test.ts); this only checks the files it reads are the ones that can hold them.
   */
  it('the release check reads every document that can still hold an owner placeholder', () => {
    expect([...OWNER_DOCS].sort()).toEqual(['COMMUNITY_GUIDELINES.md', 'PRIVACY.md', 'TERMS.md']);
    expect(LISTING_DOC).toBe('docs/STORE_LISTING.md');
    for (const f of [...OWNER_DOCS, LISTING_DOC]) expect(existsSync(resolve(repoRoot, f)), f).toBe(true);
  });

  it('the README links the documents that are in the repository, and those exist', () => {
    for (const f of ['docs/STORE_LISTING.md', 'docs/COMPLIANCE.md', 'docs/METRICS.md', 'TERMS.md', 'COMMUNITY_GUIDELINES.md', 'PRIVACY.md', 'BUILD.md']) {
      expect(readme, f).toContain(`(${f})`);
      expect(existsSync(resolve(repoRoot, f)), f).toBe(true);
    }
    for (const page of ['privacy.html', 'terms.html', 'guidelines.html']) expect(readme).toContain(page);
    for (const s of bunRuns(readme)) expect(scripts, `README: bun run ${s}`).toContain(s);
    expect(readme).toMatch(/Direct messages with the demo friends/);
  });

  it('the README and the listing say the source is public WITHOUT claiming an open-source licence, and point at the third-party notices', () => {
    expect(readme).toMatch(/source code is public on GitHub/);
    expect(readme).toMatch(/carries no licence yet/);
    expect(readme).toContain('public/third-party-notices.txt');
    for (const [name, text] of Object.entries({
      README: readme,
      STORE_LISTING: listing,
      PRIVACY: readRepoFile('PRIVACY.md'),
      TERMS: readRepoFile('TERMS.md'),
    })) {
      expect(text, `${name} claims a licence it does not have`).not.toMatch(
        /\b(MIT|Apache|GPL|AGPL|BSD|MPL)[- ]?(licen[cs]ed?|licen[cs]e)\b|released under the|is open[- ]source\b|pact is open source|open-source file/i,
      );
    }
    expect(listing).not.toMatch(/closed source/i);
  });

  /**
   * The repository is public. The owner's launch plan, to-do list and business notes are not: they live in the git-ignored `.internal/`. A tracked
   * document may not link to them or describe what is in them (an incident, a sale), because a link to a file nobody can open is a hint about it.
   */
  it('the public documents do not point at the private notes or describe incidents or sales', () => {
    const publicDocs: Record<string, string> = {
      'README.md': readme,
      'BUILD.md': readRepoFile('BUILD.md'),
      'PRIVACY.md': readRepoFile('PRIVACY.md'),
      'TERMS.md': readRepoFile('TERMS.md'),
      'COMMUNITY_GUIDELINES.md': readRepoFile('COMMUNITY_GUIDELINES.md'),
      'docs/STORE_LISTING.md': listing,
      'docs/COMPLIANCE.md': compliance,
      'docs/METRICS.md': metrics,
      'docs/OFFLINE.md': doc('OFFLINE'),
    };
    const hits: string[] = [];
    for (const [name, text] of Object.entries(publicDocs)) {
      for (const re of [/OWNER_TODO/, /docs\/LAUNCH/, /ACQUISITION/, /compromised/i, /info-?stealer/i, /laptop-compromise/i, /\.internal\/docs/]) {
        if (re.test(text)) hits.push(`${name}: ${re}`);
      }
    }
    expect(hits).toEqual([]);
    // the one mention of the private folder is the README's layout line, which says it is not in the repository
    expect(readme).toMatch(/\.internal\/\s+the owner's private notes — git-ignored/);
  });

  it('.gitignore keeps the private notes, env files and keys out of the repository', () => {
    const ignore = readRepoFile('.gitignore')
      .split('\n')
      .map((l) => l.trim());
    for (const rule of ['.internal/', '.env', '.env.*', '!.env.example', '*.pem', '*.key', '.output', '.wxt', 'coverage']) expect(ignore, rule).toContain(rule);
  });

  it('the three legal pages are entrypoints (WXT builds each folder with an index.html as <name>.html)', () => {
    for (const dir of ['privacy', 'terms', 'guidelines']) {
      const files = readdirSync(resolve(repoRoot, 'src/entrypoints', dir));
      expect(files, dir).toContain('index.html');
      expect(files, dir).toContain('main.tsx');
    }
  });
});
