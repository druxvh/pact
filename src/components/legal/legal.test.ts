import { describe, expect, it } from 'vitest';
import { headingsOf, slug, stripOwnerComment, titleOf } from './legalDoc';
import { chunksMissingFromPage, readableChunks, renderedText, renderLegal } from './legalTestKit';

describe('the legal page renderer is a tiny, safe markdown subset', () => {
  const hostile = [
    '# T',
    '## 1. Section',
    'Plain <script>alert(1)</script> and <img src=x onerror=alert(2)> and <b>bold?</b>.',
    '',
    '[bad](javascript:alert(3)) [data](data:text/html,x) [ok](https://example.com/a?b=1&c=2) [mail](mailto:a@b.example) [rel](./evil.html)',
    '',
    '<iframe src="https://evil.example"></iframe>',
    '',
    '[terms](TERMS.md) [privacy](PRIVACY.md) [guidelines](COMMUNITY_GUIDELINES.md)',
  ].join('\n');
  const html = renderLegal(hostile);

  it('never turns source text into elements: raw HTML is shown as text', () => {
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<iframe');
    expect(html).not.toMatch(/<img[^>]*onerror/i);
    expect(html).not.toContain('<b>bold?</b>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('makes only http(s) and mailto links clickable; javascript:, data: and relative links stay plain text', () => {
    expect(html).not.toMatch(/href="javascript:/i);
    expect(html).not.toMatch(/href="data:/i);
    expect(html).not.toContain('href="./evil.html"');
    expect(html).toContain('href="https://example.com/a?b=1&amp;c=2"');
    expect(html).toContain('href="mailto:a@b.example"');
    expect(html).toContain('rel="noreferrer noopener"');
  });

  it('maps the three document file names to their bundled pages — and nothing else', () => {
    expect(html).toContain('<a href="/terms.html">terms</a>');
    expect(html).toContain('<a href="/privacy.html">privacy</a>');
    expect(html).toContain('<a href="/guidelines.html">guidelines</a>');
  });

  it('has a table of contents, anchors on every ## heading and links to the sibling documents', () => {
    expect(html).toContain('On this page');
    expect(html).toContain('id="1-section"');
    expect(html).toContain('href="#1-section"');
    expect(html).toContain('href="/newtab.html"');
    expect(html).toContain('aria-label="Other documents"');
  });

  it('wraps tables so they scroll sideways instead of stretching the page', () => {
    const table = renderLegal('# T\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n');
    expect(table).toContain('<div class="overflow-x-auto"><table>');
  });

  it('helper functions', () => {
    expect(stripOwnerComment('x <!-- hi\nthere --> y')).toBe('x y');
    expect(slug('6. Permissions, and why')).toBe('6-permissions-and-why');
    expect(headingsOf('# T\n## a b\n### c\n## d')).toEqual([
      { id: 'a-b', text: 'a b' },
      { id: 'd', text: 'd' },
    ]);
    expect(titleOf('no title', 'Fallback')).toBe('Fallback');
    expect(renderedText('<p>a &amp; b &quot;c&quot;</p>')).toBe('a&b"c"');
  });

  it('the in-step check really detects a page that has drifted from its markdown', () => {
    expect(chunksMissingFromPage('# T\n\nHello **world**, see [this](https://example.com).\n- one\n- two\n\n| a | b |\n| --- | --- |\n| c | d |\n')).toEqual(
      [],
    );
    const page = renderedText(renderLegal('# T\n\nold text'));
    expect(readableChunks('# T\n\nnew text').every((c) => page.includes(c))).toBe(false);
  });
});
