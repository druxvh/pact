import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (rel: string) => readFileSync(resolve(__dirname, rel), 'utf8');
const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
/** The declarations of the first rule whose selector is exactly `selector`. */
const rule = (css: string, selector: string): string => {
  const at = css.indexOf(`${selector} {`);
  if (at < 0) throw new Error(`no rule for ${selector}`);
  return css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at));
};

describe('the Activity sheet’s stylesheet', () => {
  const css = strip(read('./activitySheet.css'));

  it('the "Listening now" strip snaps to its padded edge, so its first chip rests under the heading rather than 16px left of it', () => {
    // The strip is `-mx-4 … px-4` (ActivityFeed.tsx) with `scroll-snap-align: start` chips. A strip that overflows is snapped the moment it is
    // laid out, and without a scroll padding the snap position is the scrollport's bare edge: the 16px of padding scrolled out of sight and the
    // first chip flush against the sheet, out of line with every card (found on a 420px window with two people listening).
    const strip = rule(css, '.act-strip');
    expect(strip).toMatch(/scroll-snap-type:\s*x\b/);
    expect(strip).toMatch(/scroll-padding-inline:\s*1rem;/);
    expect(read('./ActivityFeed.tsx')).toContain("'act-strip -mx-4 flex gap-2.5 overflow-x-auto px-4 py-1'");
  });

  it('draws no focus ring on the title or on the sheet, which hold focus without being controls — and out-ranks the styles’ own rings', () => {
    // Stark, Ultramarine and Grind draw `outline: 2px solid …` on `html[data-style] :focus-visible` (specificity 0,3,2 for the widest), unlayered,
    // so the markup's `outline-none` utility loses and a keyboard open boxed the whole "Activity" line.
    const stops = rule(css, 'html:root [data-activity-sheet][tabindex]:focus-visible,\nhtml:root [data-activity-sheet] h2[tabindex]:focus-visible');
    expect(stops).toMatch(/outline:\s*none;/);
    // (0,4,x) beats the widest of those rings, (0,3,2): html + :root + the data attribute + [tabindex] + :focus-visible is four classes' worth
    const sheet = read('./ActivitySheet.tsx');
    expect(sheet).toContain('data-activity-sheet=""');
    expect(sheet).toMatch(/<h2 ref=\{headingRef\} id=\{headingId\} tabIndex=\{-1\}/);
    for (const style of ['stark', 'ultramarine']) {
      const ring = strip(read(`../../styles/${style}.css`)).match(
        new RegExp(`html\\[data-style='${style}'\\] :focus-visible:not\\([^{]*\\)\\s*\\{[^}]*outline:\\s*2px solid`),
      );
      expect(ring, `${style} draws a 2px ring on :focus-visible`).not.toBeNull();
    }
  });
});
