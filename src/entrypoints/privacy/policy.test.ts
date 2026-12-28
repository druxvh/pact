import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { chunksMissingFromPage, manifestPermissions, manifestRequiredHosts, RELEASE_CHECK, todoLines } from '@/components/legal/legalTestKit';
import { COMMENT_MAX, MESSAGE_MAX, NOTE_MAX, NOTE_TTL_HOURS } from '@/features/activity/types';
import { CATALOG } from '@/features/home/canvas/catalog';
import { MUSIC_PAGE_HOSTS } from '@/features/nowplaying/sources';
import { EVENT_NAMES, propKeys } from '@/lib/analytics/events';
import { PrivacyPage } from './PrivacyPage';
import { headingsOf, policyMarkdown, slug, titleOf } from './policy';

const root = resolve(__dirname, '../../..');
const file = readFileSync(resolve(root, 'PRIVACY.md'), 'utf8');

describe('the policy text', () => {
  it('is the repo-root PRIVACY.md — one source for the store listing and the in-extension page', () => {
    expect(policyMarkdown).toBe(file.replace(/<!--[\s\S]*?-->\s*/g, '').trim());
  });

  it('keeps the publisher’s checklist out of what people read', () => {
    expect(file).toContain('OWNER CHECKLIST');
    expect(policyMarkdown).not.toContain('OWNER CHECKLIST');
    expect(policyMarkdown).not.toContain('<!--');
  });

  it('marks everything only the owner can fill in as a visible TODO (contact, dates, region, deletion process)', () => {
    const todos = policyMarkdown.match(/TODO\(owner\)/g) ?? [];
    expect(todos.length).toBeGreaterThanOrEqual(6);
    expect(policyMarkdown).toMatch(/privacy@pact\.example/);
    expect(policyMarkdown).toMatch(/Effective date/);
  });

  it('declares every permission the manifest asks for, with a reason', () => {
    const permissions = manifestPermissions();
    expect(permissions.length).toBeGreaterThanOrEqual(7);
    for (const p of permissions) expect(policyMarkdown, `permission ${p}`).toContain(`\`${p}\``);
    expect(policyMarkdown).toContain('www.youtube.com');
    const hosts = manifestRequiredHosts();
    expect(hosts).toContain('www.youtube.com');
    for (const host of hosts) expect(policyMarkdown, host).toContain(host);
  });

  it('covers what really leaves the device: accounts, sync, communities, GIFs, link previews, VibeParty — and the no-tracking promise', () => {
    for (const word of ['Supabase', 'GitHub', 'Google', 'KLIPY', 'Link previews', 'VibeParty', 'Communities', 'notes', 'row-level security', 'children']) {
      expect(policyMarkdown, word).toContain(word);
    }
    expect(policyMarkdown).toMatch(/never sell/i);
    // (pact does count its own usage — anonymously, and says so: see the next test — but it uses no third-party analytics)
    expect(policyMarkdown).toMatch(/No third-party analytics/);
    expect(policyMarkdown).not.toMatch(/We don.t run ads or analytics/);
    expect(policyMarkdown).not.toMatch(/makes no network requests of its own/);
  });

  it('names every service an online widget of the custom Home asks', () => {
    const online = CATALOG.filter((m) => m.online);
    expect(online.length).toBeGreaterThan(8);
    for (const m of online) for (const host of m.online?.hosts ?? []) expect(policyMarkdown, m.id).toContain(`\`${host}\``);
  });

  it('declares the optional music-site access Now playing asks for — every host, and that it is optional and off by default', () => {
    for (const host of MUSIC_PAGE_HOSTS) expect(policyMarkdown, host).toContain(`\`${host}\``);
    expect(policyMarkdown).toMatch(/Now playing \(optional, off by default\)/);
    expect(policyMarkdown).toMatch(/Optional access to/);
    expect(policyMarkdown).toMatch(/Not requested at install/);
  });

  it('says honestly what Now playing reads, when it is sent, who sees it, how long it exists and how to turn it off', () => {
    const section = /\*\*Now playing \(optional, off by default\)\.\*\*[\s\S]*?\n\*\*Link previews\./.exec(policyMarkdown)?.[0] ?? '';
    expect(section.length).toBeGreaterThan(1500);
    for (const phrase of [
      'track title, artist, album',
      'never sends the address or title of any tab',
      'Nothing is sent to us',
      'My communities',
      'Everyone',
      'about every 30 seconds',
      'no history',
      '2 minutes',
      'Turn it off',
      'Cover',
    ]) {
      expect(section, phrase).toContain(phrase);
    }
    expect(policyMarkdown).toContain('`scripting`');
  });

  it('says honestly what Activity stores: notes for 24 hours, hearts, comments, the inbox — who sees them, how long they last, how to turn it off', () => {
    const section = /\*\*Activity \(24-hour notes, hearts, comments and replies\)\.\*\*[\s\S]*?\n## 4\./.exec(policyMarkdown)?.[0] ?? '';
    expect(section.length).toBeGreaterThan(2500);
    for (const phrase of [
      `${NOTE_MAX} characters`,
      `${COMMENT_MAX} characters`,
      `${MESSAGE_MAX} characters`,
      `${NOTE_TTL_HOURS} hours`,
      'deleted from our database',
      'My communities',
      'Everyone',
      'Nobody',
      'Only the person who gave a heart and the owner',
      'activity message',
      'until the person who received them deletes them, or until either account is deleted',
      'only place a song someone was listening to can be kept',
      'still keeps no history',
      'plain text',
      'set by the server',
      'Turn it off',
    ]) {
      expect(section, phrase).toContain(phrase);
    }
    // the retention list and the choices list agree with it
    expect(policyMarkdown).toMatch(/An Activity note lasts 24 hours/);
    expect(policyMarkdown).toMatch(/Share less, or nothing, in Activity/);
    // and the places that said "notes" or "direct messages" before Activity existed no longer mislead
    expect(policyMarkdown).toMatch(/Likes, comments and replies from \*Activity\* are different/);
  });

  it('says exactly what the anonymous usage statistics collect, where they go, how long they live, who sees them, and how to turn them off', () => {
    const section = /## 3a\. Anonymous usage statistics[\s\S]*?\n## 3b\./.exec(policyMarkdown)?.[0] ?? '';
    expect(section.length).toBeGreaterThan(2500);
    for (const phrase of [
      'on by default',
      'nothing is counted or sent before that notice has been shown',
      'What is counted',
      'What is never counted',
      'anything you write or type',
      'your searches',
      'your IP address',
      'user-agent string',
      'install ID',
      'session ID',
      'time zone',
      'set by our server',
      'attaches your account ID',
      'no analytics company, no third-party script, no cookie',
      '90 days',
      '120 days',
      'deleted too',
      'Only the owner of this project',
      'infrastructure logs record each request',
      'Turn it off',
      'Anonymous usage statistics',
      'sign-in screen',
      'Erase everything',
      'legitimate interest',
    ]) {
      expect(section, phrase).toContain(phrase);
    }
    // the short version, the table of who sees what, the retention list and the choices list all agree with it
    expect(policyMarkdown).toMatch(/From a browser with no account pact sends two things only: anonymous usage counts/);
    expect(policyMarkdown).toMatch(/\| Supabase \| Always, unless you switch it off \|/);
    expect(policyMarkdown).toMatch(/Anonymous usage events: up to 90 days/);
    expect(policyMarkdown).toMatch(/Switch off anonymous usage statistics:/);
    expect(policyMarkdown).toMatch(/keep the random anonymous install ID for the usage counts/);
  });

  it('names the setting the way the app does, and every kind of event the catalog can send is covered by what the policy says is counted', () => {
    const settingsRow = readFileSync(resolve(root, 'src/features/settings/AnalyticsRow.tsx'), 'utf8');
    expect(settingsRow).toContain('Anonymous usage statistics');
    const notice = readFileSync(resolve(root, 'src/lib/analytics/AnalyticsNotice.tsx'), 'utf8');
    expect(notice).toContain('pact counts anonymous usage (no content; no IP address is stored).');
    expect(notice).toContain('Settings → Your data');
    // nothing in the catalog could hold text a person wrote: every key is one the policy's "never counted" list rules out
    for (const name of EVENT_NAMES)
      for (const key of propKeys(name)) expect(key, `${name}.${key}`).not.toMatch(/^(query|url|title|text|message|body|email|name|username)$/);
  });

  it('describes the capture popup and the main focus data it now stores on the device', () => {
    expect(policyMarkdown).toMatch(/Quick capture/);
    expect(policyMarkdown).toMatch(/main focus/i);
  });

  it('names the look and the sizes it keeps on the device, and says a video wallpaper stays on it and out of backups', () => {
    const row = (name: string) => new RegExp(`\\| ${name} \\|[^\\n]*`).exec(policyMarkdown)?.[0] ?? '';
    const appearance = row('Appearance and settings');
    for (const word of ['style', 'tone', 'accent colour', 'fonts', 'roundness', 'search bar effect', 'wallpaper', 'video', 'never uploaded', 'backup']) {
      expect(appearance, word).toContain(word);
    }
    expect(row('Home')).toContain('how big the clock and the search box are');
    expect(policyMarkdown).toMatch(/Export[^\n]*video wallpaper/);
    // …and the Activity row names the one thing the sheet keeps (what is new), which `pact-activity-seen` holds
    expect(row('Activity')).toContain('which notes the Activity sheet on Home has already shown you');
  });

  it('has a table of contents with unique anchors', () => {
    const toc = headingsOf(policyMarkdown);
    expect(toc.length).toBeGreaterThanOrEqual(10);
    expect(new Set(toc.map((h) => h.id)).size).toBe(toc.length);
    expect(titleOf(policyMarkdown)).toMatch(/Privacy Policy/);
    expect(slug('6. Permissions, and why')).toBe('6-permissions-and-why');
  });
});

describe('the policy page', () => {
  it('renders offline from the bundled text: heading, contents, permission table and anchors', () => {
    const html = renderToStaticMarkup(createElement(PrivacyPage));
    expect(html).toContain('Privacy Policy');
    expect(html).toContain('On this page');
    expect(html).toContain('<table>');
    expect(html).toContain('id="6-permissions-and-why"');
    expect(html).toContain('href="#6-permissions-and-why"');
    expect(html).toContain('href="/newtab.html"');
    expect(html).not.toContain('OWNER CHECKLIST');
  });
});

/** The migration that creates the reports table (written by the SQL helper); the checks that compare the policy with it run once it exists. */
const migrationsDir = resolve(root, 'supabase/migrations');
const reportsMigration = readdirSync(migrationsDir).find((f) =>
  readFileSync(resolve(migrationsDir, f), 'utf8').includes('create table if not exists public.content_reports'),
);
const reportsSql = reportsMigration ? readFileSync(resolve(migrationsDir, reportsMigration), 'utf8') : '';
const sectionOf = (heading: RegExp): string => {
  const start = policyMarkdown.search(heading);
  if (start < 0) return '';
  const rest = policyMarkdown.slice(start + 3);
  const next = rest.search(/\n## /);
  return policyMarkdown.slice(start, next < 0 ? undefined : start + 3 + next);
};

describe('the policy on deletion, reports and feature switches', () => {
  it('says how to delete your account in the app, what goes with it, what you must do first, and that it cannot be undone', () => {
    const choices = sectionOf(/## 8\. Your choices/);
    expect(choices).toContain('Delete my account');
    for (const phrase of [
      'Your messages in communities are erased, not just hidden',
      'a deleted message',
      'typing your @username',
      'the files you uploaded',
      'your Activity',
      'your mute and block list',
      'the reports you filed',
      'anonymous usage events attached to your account',
      "erases pact's data on that browser",
      'admin of a Community that has other members',
      'hand the admin role to another member first',
      'queued',
      "it can't be undone",
      'does not touch your GitHub or Google account',
    ]) {
      expect(choices, phrase).toContain(phrase);
    }
    // the stale placeholder that asked the owner to describe deletion is gone — deletion is a fact now
    expect(policyMarkdown).not.toContain('describe how (an in-app button');
    expect(policyMarkdown).toMatch(/removed from our live database at once/);
    expect(policyMarkdown).toMatch(/database backup/);
  });

  it('says honestly what a report holds, who reads it, who is never told, and how long it is kept', () => {
    const reports = sectionOf(/## 3b\. Reports and moderation/);
    expect(reports.length).toBeGreaterThan(1200);
    for (const phrase of [
      'Report',
      'at most **1,000 characters**',
      'up to 500 characters',
      'not deleted when you delete your account',
      'only we do',
      'never told that you reported them',
      'deleted after 180 days',
      'still open is kept until we have handled it',
      'Reports you filed are deleted with your account',
      'sexual content involving children',
    ]) {
      expect(reports, phrase).toContain(phrase);
    }
    // the short version, the retention list and the deletion list agree with it
    expect(policyMarkdown).toMatch(/\*\*Reports are private\.\*\*/);
    expect(sectionOf(/## 7\. How long we keep things/)).toMatch(/resolved is deleted after 180 days/);
    expect(sectionOf(/## 8\. Your choices/)).toContain('the reports you filed');
  });

  it.skipIf(!reportsMigration)('uses the numbers the reports migration really enforces (retention days, snapshot and note length)', () => {
    const sweep = /delete from public\.content_reports where status <> 'open' and resolved_at < now\(\) - interval '(\d+) days'/.exec(reportsSql)?.[1];
    expect(sweep, 'the sweep in the SQL').toBe('180');
    expect(policyMarkdown).toContain(`deleted after ${sweep} days`);
    expect(reportsSql).toMatch(/char_length\(snapshot\) <= 1000/);
    expect(policyMarkdown).toContain('1,000 characters');
    expect(reportsSql).toMatch(/char_length\(details\) <= 500/);
    expect(policyMarkdown).toContain('up to 500 characters');
    // open reports are never swept automatically
    expect(reportsSql).toMatch(/status <> 'open'/);
  });

  it.skipIf(!reportsMigration)('names the same feature switches the database knows', () => {
    const keys = /known keys only — ([^`]*?) — `true`/.exec(reportsSql.replace(/--\s*/g, ' ').replace(/\s+/g, ' '))?.[1] ?? '';
    expect(keys).toContain('signUps');
    const flags = sectionOf(/## 3c\. Feature switches/);
    expect(flags).toContain('whether new sign-ups are open');
    for (const word of ['Communities', 'Activity', 'GIFs', 'Discover', 'watch parties', 'Now playing']) expect(flags, word).toContain(word);
  });

  it('describes the public feature-switch table: no personal data, no code, read at start-up with or without an account', () => {
    const flags = sectionOf(/## 3c\. Feature switches/);
    for (const phrase of [
      'public list of on/off switches',
      'at most every 10 minutes while a pact page is visible',
      'anonymous request',
      'no personal data',
      'same for everyone',
      '`pact-flags`',
      '`flags:cache`',
      'never downloads or runs code',
      'only turns features on or off in the interface',
      'with or without an account',
    ]) {
      expect(flags, phrase).toContain(phrase);
    }
    // the names and the interval the policy gives are the ones the code uses
    const store = readFileSync(resolve(root, 'src/lib/flags/store.ts'), 'utf8');
    expect(store).toContain("FLAGS_CACHE_KEY = 'pact-flags'");
    expect(store).toMatch(/FLAGS_REFRESH_MS = 10 \* 60_000/);
    expect(readFileSync(resolve(root, 'src/lib/flags/extension.ts'), 'utf8')).toContain("FLAGS_EXT_KEY = 'flags:cache'");
    expect(flags).toContain('Erase everything');
    expect(policyMarkdown).toMatch(/\| Supabase \| When pact starts, and at most every 10 minutes while a pact page is visible \|/);
    expect(policyMarkdown).toMatch(/Data comes from the network[^.]*never instructions or scripts to run/);
  });

  it('keeps Direct messages honest (a local simulation) and says what a GIF does there', () => {
    expect(policyMarkdown).toMatch(/Direct messages with the demo friends are a local simulation/);
    expect(policyMarkdown).toMatch(/Real conversations happen in Communities and in private replies/);
    expect(policyMarkdown).toMatch(
      /In Direct messages with the demo friends[^.]*the GIF stays on your device, but your own browser still loads the image from KLIPY/,
    );
    expect(policyMarkdown).toContain('PG-13');
    expect(policyMarkdown).not.toMatch(/end-to-end encrypted:? (yes|true)/i);
    expect(policyMarkdown).toContain('pact is not end-to-end encrypted');
  });

  it('covers rights, legal bases and international transfers, with the owner-only facts left as visible TODOs', () => {
    const rights = sectionOf(/## 8a\. Your rights/);
    for (const phrase of [
      'access',
      'correct',
      'delete',
      'object',
      'move it to another service',
      'withdraw consent',
      'complain',
      'legitimate interest',
      'legal obligation',
      'Your consent',
      'Standard Contractual Clauses',
    ]) {
      expect(rights, phrase).toContain(phrase);
    }
    expect(rights).toMatch(/TODO\(owner\): country/);
    expect(rights).toMatch(/TODO\(owner\): region/);
    expect(policyMarkdown).toMatch(/Export[^\n]*write to the contact address/);
  });

  it('says 13 and over, the limited-use promise, what happens in a sale, and when changes are announced', () => {
    expect(sectionOf(/## 10\. Children/)).toMatch(/\*\*13 or older\*\*/);
    expect(policyMarkdown).toMatch(/Chrome Web Store User Data Policy, including its Limited Use requirements/);
    expect(policyMarkdown).toMatch(/If pact is ever sold or merged/);
    expect(sectionOf(/## 11\. Changes/)).toMatch(/\*\*before\*\* the change applies to you/);
    expect(policyMarkdown).toMatch(/pact has no paid features or ads today/);
  });

  it('links its two sibling documents, which exist', () => {
    expect(policyMarkdown).toContain('(TERMS.md)');
    expect(policyMarkdown).toContain('(COMMUNITY_GUIDELINES.md)');
    expect(existsSync(resolve(root, 'TERMS.md'))).toBe(true);
    expect(existsSync(resolve(root, 'COMMUNITY_GUIDELINES.md'))).toBe(true);
  });

  it('the page shows every line of the text — nothing in the markdown is silently dropped by the renderer', () => {
    expect(chunksMissingFromPage(policyMarkdown)).toEqual([]);
  });
});

// Switched off by default (the placeholders are the owner's to fill). Before every store submission run:
//   PACT_RELEASE_CHECK=1 bunx vitest run src/entrypoints
describe('release readiness: PRIVACY.md', () => {
  it.skipIf(!RELEASE_CHECK)('has no TODO(owner) placeholder, no *.example address and no owner checklist left', () => {
    expect(todoLines(file), 'fill these in, then delete the OWNER CHECKLIST comment').toEqual([]);
    expect(file).not.toContain('OWNER CHECKLIST');
  });
});
