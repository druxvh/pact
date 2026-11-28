import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { headingsOf } from '@/components/legal/legalDoc';
import { chunksMissingFromPage, RELEASE_CHECK, readRepoFile, renderedText, todoLines } from '@/components/legal/legalTestKit';
import { termsMarkdown, titleOf } from './document';
import { TermsPage } from './TermsPage';

const file = readRepoFile('TERMS.md');

describe('the terms text', () => {
  it('is the repo-root TERMS.md — one source for the store listing and the in-extension page', () => {
    expect(termsMarkdown).toBe(file.replace(/<!--[\s\S]*?-->\s*/g, '').trim());
  });

  it('keeps the publisher’s checklist out of what people read', () => {
    expect(file).toContain('OWNER CHECKLIST');
    expect(termsMarkdown).not.toContain('OWNER CHECKLIST');
    expect(termsMarkdown).not.toContain('<!--');
  });

  it('marks what only the owner can fill in as a visible TODO: dates, name, contact, copyright contact, governing law, liability cap, lawyer review', () => {
    const todos = termsMarkdown.match(/TODO\(owner\)/g) ?? [];
    expect(todos.length).toBeGreaterThanOrEqual(8);
    expect(termsMarkdown).toMatch(/Effective date/);
    expect(termsMarkdown).toMatch(/support@pact\.example/);
    expect(termsMarkdown).toMatch(/TODO\(owner\): have a lawyer review/);
    expect(termsMarkdown).toMatch(/TODO\(owner\): copyright contact/);
    expect(termsMarkdown).toMatch(/TODO\(owner\): country or state/);
  });

  it('covers who may use pact (13+), accounts, what pact is and is not, acceptable use, content, moderation, copyright, third parties, no warranty, ending, changes, law, contact', () => {
    const titles = headingsOf(termsMarkdown).map((h) => h.text.replace(/^\d+\.\s*/, ''));
    for (const t of [
      'Who can use pact',
      'Your account',
      "What pact is, and what it isn't",
      'Acceptable use',
      'Your content',
      'Moderation and reports',
      'Copyright and takedown',
      "Other companies' services",
      'The extension as it is',
      'Ending your use',
      'Changes',
      'Governing law',
      'Contact',
    ]) {
      expect(titles, t).toContain(t);
    }
    expect(titleOf(termsMarkdown)).toMatch(/Terms of Service/);
  });

  it('keeps the promises the rest of the product makes', () => {
    expect(termsMarkdown).toMatch(/\*\*13 or older\*\*/);
    expect(termsMarkdown).toMatch(/age at which you can use an online service/);
    // honest about what exists
    expect(termsMarkdown).toMatch(/friends in Direct messages are a local simulation/);
    expect(termsMarkdown).toMatch(/Nothing is end-to-end encrypted/);
    expect(termsMarkdown).toMatch(/free today/);
    // content rules
    expect(termsMarkdown).toMatch(/You keep your rights/);
    expect(termsMarkdown).toMatch(/not exclusive/);
    for (const word of ['harassment', 'hate', 'threats', 'doxxing', 'spam', 'malware', 'impersonation', 'copyright']) {
      expect(termsMarkdown.toLowerCase(), word).toContain(word);
    }
    expect(termsMarkdown).toMatch(/zero tolerance/i);
    expect(termsMarkdown).toMatch(/report it to the authorities as the law requires/);
    // moderation and ending
    expect(termsMarkdown).toMatch(/Only we read reports, and the person reported is never told who reported them/);
    expect(termsMarkdown).toMatch(/Settings → \*Delete my account\*/);
    expect(termsMarkdown).toMatch(/not affiliated with, endorsed by or sponsored by/);
    expect(termsMarkdown).toMatch(/as is/i);
    expect(termsMarkdown).toMatch(/Nothing in these terms limits what the law does not let us limit/);
  });

  it('links its sibling documents, which exist and link back', () => {
    expect(termsMarkdown).toContain('(PRIVACY.md)');
    expect(termsMarkdown).toContain('(COMMUNITY_GUIDELINES.md)');
    expect(readRepoFile('PRIVACY.md')).toContain('(TERMS.md)');
    expect(readRepoFile('COMMUNITY_GUIDELINES.md')).toContain('(TERMS.md)');
  });
});

describe('the terms page', () => {
  it('renders offline from the bundled text: heading, contents and anchors', () => {
    const html = renderToStaticMarkup(createElement(TermsPage));
    expect(html).toContain('Terms of Service');
    expect(html).toContain('On this page');
    expect(html).toContain('id="5-your-content"');
    expect(html).toContain('href="#5-your-content"');
    expect(html).toContain('href="/newtab.html"');
    expect(html).toContain('href="/privacy.html"');
    expect(html).not.toContain('OWNER CHECKLIST');
    expect(html).not.toContain('<!--');
  });

  it('shows every line of TERMS.md — the page stays in step with the file', () => {
    expect(chunksMissingFromPage(termsMarkdown)).toEqual([]);
    const text = renderedText(renderToStaticMarkup(createElement(TermsPage)));
    expect(text.toLowerCase()).toContain('zerotolerance');
  });
});

// Switched off by default (the placeholders are the owner's to fill). Before every store submission run:
//   PACT_RELEASE_CHECK=1 bunx vitest run src/entrypoints
describe('release readiness: TERMS.md', () => {
  it.skipIf(!RELEASE_CHECK)('has no TODO(owner) placeholder, no *.example address and no owner checklist left', () => {
    expect(todoLines(file), 'fill these in, then delete the OWNER CHECKLIST comment').toEqual([]);
    expect(file).not.toContain('OWNER CHECKLIST');
  });
});
