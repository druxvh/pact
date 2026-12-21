import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Switch } from '@/components/ui/Switch';
import { contrast, type Oklch } from '@/lib/oklch';
import { type Mounted, mount } from '@/test/render';

const css = readFileSync(resolve(__dirname, '../../styles/globals.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** The `oklch(L C H)` token `name` declared in the block that starts with `selector` (the page's default light and dark themes). */
function token(selector: string, name: string): Oklch {
  const start = css.indexOf(`\n${selector} {`);
  expect(start, selector).toBeGreaterThanOrEqual(0);
  const body = css.slice(start, css.indexOf('\n}', start));
  const m = new RegExp(`${name}:\\s*oklch\\(([\\d.]+) ([\\d.]+) ([\\d.]+)\\)`).exec(body);
  expect(m, `${selector} ${name}`).not.toBeNull();
  return { l: Number(m?.[1]), c: Number(m?.[2]), h: Number(m?.[3]) };
}

let view: Mounted | null = null;
afterEach(async () => {
  await view?.unmount();
  view = null;
});

describe('Switch', () => {
  it('draws an off switch with a track that is visible against the card and the thumb (3:1, WCAG 1.4.11), in both themes', () => {
    const white: Oklch = { l: 1, c: 0, h: 0 };
    for (const theme of [':root', '.dark']) {
      const track = token(theme, '--subtle-foreground');
      for (const surface of ['--card', '--background']) {
        expect(contrast(track, token(theme, surface)), `${theme} track on ${surface}`).toBeGreaterThanOrEqual(3);
      }
      expect(contrast(track, white), `${theme} thumb on track`).toBeGreaterThanOrEqual(3);
    }
  });

  it('uses that track when off and the brand colour when on — not the faint input wash', async () => {
    view = await mount(createElement(Switch, { 'aria-label': 'Demo' }));
    const root = view.container.querySelector('[role="switch"]');
    expect(root?.className).toContain('bg-subtle-foreground');
    expect(root?.className).not.toMatch(/(^|\s)bg-input(\s|$)/);
    expect(root?.className).toContain('data-[checked]:bg-brand');
    expect(root?.getAttribute('aria-label')).toBe('Demo');
  });
});
