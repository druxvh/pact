import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { headingsOf } from '@/components/legal/legalDoc';
import { chunksMissingFromPage, RELEASE_CHECK, readRepoFile, todoLines } from '@/components/legal/legalTestKit';
import { guidelinesMarkdown, titleOf } from './document';
import { GuidelinesPage } from './GuidelinesPage';

const file = readRepoFile('COMMUNITY_GUIDELINES.md');

describe('the community guidelines text', () => {
  it('is the repo-root COMMUNITY_GUIDELINES.md — one source for the store listing and the in-extension page', () => {
    expect(guidelinesMarkdown).toBe(file.replace(/<!--[\s\S]*?-->\s*/g, '').trim());
  });

  it('keeps the publisher’s checklist out of what people read', () => {
    expect(file).toContain('OWNER CHECKLIST');
    expect(guidelinesMarkdown).not.toContain('OWNER CHECKLIST');
    expect(guidelinesMarkdown).not.toContain('<!--');
  });

  it('marks what only the owner can fill in as a visible TODO: dates, contact, the reply times', () => {
    const todos = guidelinesMarkdown.match(/TODO\(owner\)/g) ?? [];
    expect(todos.length).toBeGreaterThanOrEqual(5);
    expect(guidelinesMarkdown).toMatch(/Effective date/);
    expect(guidelinesMarkdown).toMatch(/support@pact\.example/);
    expect(guidelinesMarkdown).toMatch(/reply time you can really keep/);
  });

  it('says what is welcome, what is not, how to report, what happens next and how to appeal', () => {
    const titles = headingsOf(guidelinesMarkdown).map((h) => h.text.replace(/^\d+\.\s*/, ''));
    for (const t of [
      'What is welcome',
      "What isn't allowed",
      'Moderators and the pact team',
      'How to report',
      'What happens next',
      'If you think we got it wrong (appeals)',
    ]) {
      expect(titles, t).toContain(t);
    }
    expect(titleOf(guidelinesMarkdown)).toMatch(/Community Guidelines/);
    const banned = guidelinesMarkdown.toLowerCase();
    for (const word of ['illegal', 'harassment', 'hate', 'threats', 'doxxing', 'spam', 'malware', 'impersonation', 'copyright', 'children'])
      expect(banned, word).toContain(word);
    expect(guidelinesMarkdown).toMatch(/Zero tolerance/);
    expect(guidelinesMarkdown).toMatch(/report(?:ed)? it to the authorities|tell the authorities/);
  });

  it('describes reports the same way the privacy policy does (retention, snapshot, never told who)', () => {
    const policy = readRepoFile('PRIVACY.md');
    for (const text of [guidelinesMarkdown, policy]) {
      expect(text).toContain('1,000 characters');
      expect(text).toContain('180 days');
      expect(text).toMatch(/never told that you reported them/);
    }
    expect(guidelinesMarkdown).toMatch(/reports you filed are deleted if you delete your account/);
  });

  it('links its sibling documents, which exist', () => {
    expect(guidelinesMarkdown).toContain('(TERMS.md)');
    expect(guidelinesMarkdown).toContain('(PRIVACY.md)');
    expect(readRepoFile('TERMS.md')).toContain('(COMMUNITY_GUIDELINES.md)');
    expect(readRepoFile('PRIVACY.md')).toContain('(COMMUNITY_GUIDELINES.md)');
  });
});

describe('the community guidelines page', () => {
  it('renders offline from the bundled text: heading, contents and anchors', () => {
    const html = renderToStaticMarkup(createElement(GuidelinesPage));
    expect(html).toContain('Community Guidelines');
    expect(html).toContain('On this page');
    expect(html).toContain('id="5-how-to-report"');
    expect(html).toContain('href="#5-how-to-report"');
    expect(html).toContain('href="/newtab.html"');
    expect(html).toContain('href="/terms.html"');
    expect(html).not.toContain('OWNER CHECKLIST');
    expect(html).not.toContain('<!--');
  });

  it('shows every line of COMMUNITY_GUIDELINES.md — the page stays in step with the file', () => {
    expect(chunksMissingFromPage(guidelinesMarkdown)).toEqual([]);
  });
});

// Switched off by default (the placeholders are the owner's to fill). Before every store submission run:
//   PACT_RELEASE_CHECK=1 bunx vitest run src/entrypoints
describe('release readiness: COMMUNITY_GUIDELINES.md', () => {
  it.skipIf(!RELEASE_CHECK)('has no TODO(owner) placeholder, no *.example address and no owner checklist left', () => {
    expect(todoLines(file), 'fill these in, then delete the OWNER CHECKLIST comment').toEqual([]);
    expect(file).not.toContain('OWNER CHECKLIST');
  });
});
