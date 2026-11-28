import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MotionConfig } from 'motion/react';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { baseColor, deriveAccent } from '@/lib/appearance/accent';
import { themeStyleById } from '@/lib/appearance/themeStyle';
import { contrast, type Oklch, parseHex, rgbToOklch } from '@/lib/oklch';
import { mount } from '@/test/render';
import { DotWallClock } from './DotWallClock';
import { COMET_LENGTH, FACE_RADIUS, FIELD, RING } from './dotClock';

const at = (h: number, m = 0, s = 0) => new Date(2026, 10, 19, h, m, s);
type Props = Parameters<typeof DotWallClock>[0];
const props = (over: Partial<Props> = {}): Props => ({ now: at(22, 42, 17), showSeconds: false, hour12: false, readout: false, label: '10:42 PM', ...over });

let unmount: (() => Promise<void>) | null = null;
const show = async (over: Partial<Props> = {}, motion?: 'always' | 'never' | 'user') => {
  const el = createElement(DotWallClock, props(over));
  const m = await mount(motion ? createElement(MotionConfig, { reducedMotion: motion }, el) : el);
  unmount = m.unmount;
  return m.container;
};
afterEach(async () => {
  await unmount?.();
  unmount = null;
  document.body.innerHTML = '';
});

const fieldDots = (c: HTMLElement) => [...c.querySelectorAll('[data-layer="field"] > circle')];
const cometDots = (c: HTMLElement) => [...c.querySelectorAll('[data-layer="comet"] > circle')];
const cell = (n: Element) => `${n.getAttribute('cx')},${n.getAttribute('cy')}`;
const litCells = (c: HTMLElement) =>
  fieldDots(c)
    .filter((n) => n.hasAttribute('data-lit'))
    .map(cell);
const fieldMarkup = (c: HTMLElement) => c.querySelector('[data-layer="field"]')?.innerHTML ?? '';
const readout = (c: HTMLElement) => c.querySelector('[data-dotclock-readout]');

describe('DotWallClock', () => {
  it('is a picture with a name when it is the whole clock, and only a picture when the digits come with it', async () => {
    const analog = await show({ readout: false });
    const svg = analog.querySelector('svg');
    expect(svg?.getAttribute('role')).toBe('img');
    expect(svg?.getAttribute('aria-label')).toBe('10:42 PM');
    expect(svg?.hasAttribute('aria-hidden')).toBe(false); // the dial on its own is never hidden from assistive tech
    expect(readout(analog)).toBeNull();
    await unmount?.();

    const digital = await show({ readout: true });
    expect(digital.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true'); // the page heading says the time instead
    expect(readout(digital)?.getAttribute('aria-hidden')).toBe('true');
  });

  it('draws the whole matrix, the whole ring and a face', async () => {
    const c = await show();
    expect(fieldDots(c)).toHaveLength(FIELD.length);
    expect(c.querySelectorAll('[data-layer="ring"] > circle')).toHaveLength(RING.length);
    expect(c.querySelector('svg > circle')?.getAttribute('r')).toBe(String(FACE_RADIUS));
    // every field dot sits where the model says
    fieldDots(c).forEach((n, i) => {
      expect(n.getAttribute('cx')).toBe(String(FIELD[i]?.col));
      expect(n.getAttribute('cy')).toBe(String(FIELD[i]?.row));
    });
  });

  it('lights the dots of the two hands for the time: 3:00 is an L', async () => {
    const lit = new Set(litCells(await show({ now: at(3, 0), showSeconds: false })));
    for (const k of [1, 2, 3, 4, 5, 6]) expect(lit.has(`${k},0`), `hour hand ${k}`).toBe(true);
    for (const k of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) expect(lit.has(`0,${-k}`), `minute hand ${k}`).toBe(true);
    expect(lit.has('0,0')).toBe(true);
    for (const off of ['-6,0', '0,8', '8,8', '-5,-5']) expect(lit.has(off), off).toBe(false);
  });

  it('is a 12-hour dial: 15:00 is drawn exactly like 03:00', async () => {
    const three = fieldMarkup(await show({ now: at(3, 0) }));
    await unmount?.();
    expect(fieldMarkup(await show({ now: at(15, 0) }))).toBe(three);
  });

  it('puts the hands on the whole minute when seconds are hidden, and lets them creep when they are shown', async () => {
    const whole = fieldMarkup(await show({ now: at(10, 42, 0), showSeconds: false }));
    await unmount?.();
    expect(fieldMarkup(await show({ now: at(10, 42, 45), showSeconds: false }))).toBe(whole);
    await unmount?.();
    const creeping = fieldMarkup(await show({ now: at(10, 42, 45), showSeconds: true }));
    expect(creeping).not.toBe(whole);
  });

  it('draws the seconds as a red head on the second’s dot with a fading trail behind it', async () => {
    const c = await show({ now: at(10, 42, 17), showSeconds: true });
    const comet = cometDots(c);
    expect(comet).toHaveLength(RING.length);
    expect(c.querySelector('[data-layer="comet"]')?.getAttribute('class')).toContain('fill-brand');
    const glowing = comet.map((n, i) => [i, n.getAttribute('data-lit')] as const).filter(([, v]) => v !== null);
    expect(glowing).toEqual([
      [14, '0.25'],
      [15, '0.5'],
      [16, '0.75'],
      [17, '1'],
    ]);
    expect(glowing).toHaveLength(COMET_LENGTH);
    // the head is on its ring dot, full size and strength; a dot that is not glowing is gone
    const head = comet[17] as Element;
    expect(head.getAttribute('cx')).toBe(String(RING[17]?.x));
    expect(head.getAttribute('cy')).toBe(String(RING[17]?.y));
    expect(head.getAttribute('style')).toContain('scale(1)');
    expect(head.getAttribute('style')).toContain('opacity: 1');
    expect(comet[30]?.getAttribute('style')).toContain('scale(0)');
    expect(comet[30]?.getAttribute('style')).toContain('opacity: 0');
  });

  it('puts the head back at the top on the minute', async () => {
    const c = await show({ now: at(10, 43, 0), showSeconds: true });
    expect(cometDots(c).findIndex((n) => n.getAttribute('data-lit') === '1')).toBe(0);
  });

  it('has the red 12 marker only when there are no seconds to be red', async () => {
    const quiet = await show({ showSeconds: false });
    expect(quiet.querySelector('[data-layer="comet"]')).toBeNull();
    const twelve = (c: HTMLElement) => c.querySelectorAll('[data-layer="ring"] > circle')[0]?.getAttribute('class') ?? '';
    expect(twelve(quiet)).toContain('fill-brand');
    expect([...quiet.querySelectorAll('[data-layer="ring"] > circle')].filter((n) => n.getAttribute('class')?.includes('fill-brand'))).toHaveLength(1);
    await unmount?.();
    const ticking = await show({ showSeconds: true });
    expect(twelve(ticking)).toContain('fill-foreground');
    expect(ticking.querySelectorAll('[data-layer="ring"] .fill-brand')).toHaveLength(0);
  });

  it('keeps the same dots from one tick to the next, changing only what they show (so the transitions can ease them)', async () => {
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    const render = (now: Date) =>
      act(async () => {
        root.render(createElement(DotWallClock, props({ now, showSeconds: true })));
      });
    await render(at(10, 42, 17));
    const before = cometDots(container);
    const head17 = before[17] as Element;
    const next18 = before[18] as Element;
    expect(head17.getAttribute('data-lit')).toBe('1');
    expect(next18.hasAttribute('data-lit')).toBe(false);

    await render(at(10, 42, 18));
    const after = cometDots(container);
    expect(after[17]).toBe(head17); // the very same elements…
    expect(after[18]).toBe(next18);
    expect(head17.getAttribute('data-lit')).toBe('0.75'); // …now the trail
    expect(next18.getAttribute('data-lit')).toBe('1'); // …and the new head
    expect(fieldDots(container)).toHaveLength(FIELD.length);
    await act(async () => root.unmount());
    container.remove();
  });

  describe('the digits', () => {
    it('are 24-hour with two digits of everything, and no period', async () => {
      const c = await show({ now: at(22, 42, 17), readout: true, hour12: false });
      expect(readout(c)?.textContent).toBe('22:42');
    });

    it('are 12-hour with AM/PM', async () => {
      expect(readout(await show({ now: at(22, 42, 17), readout: true, hour12: true }))?.textContent).toBe('10:42PM');
      await unmount?.();
      expect(readout(await show({ now: at(0, 5), readout: true, hour12: true }))?.textContent).toBe('12:05AM');
    });

    it('show the seconds only when seconds are shown', async () => {
      expect(readout(await show({ now: at(22, 42, 7), readout: true, showSeconds: true }))?.textContent).toBe('22:42:07');
      await unmount?.();
      expect(readout(await show({ now: at(22, 42, 7), readout: true, showSeconds: false }))?.textContent).toBe('22:42');
    });

    it('are set in the style’s dot-matrix face (the style hooks on data-display) and keep their width from 09:59 to 10:00', async () => {
      const a = readout(await show({ now: at(9, 59, 59), readout: true, showSeconds: true }));
      expect(a?.hasAttribute('data-display')).toBe(true);
      const widthBefore = a?.textContent?.length;
      await unmount?.();
      const b = readout(await show({ now: at(10, 0, 0), readout: true, showSeconds: true }));
      expect(b?.textContent?.length).toBe(widthBefore);
    });

    it('are left out for the analog clock', async () => {
      expect(readout(await show({ readout: false }))).toBeNull();
    });
  });

  describe('motion', () => {
    it('eases the dots normally, and says so for the stylesheet', async () => {
      expect((await show({}, 'never')).querySelector('svg')?.getAttribute('data-motion')).toBe('on');
      await unmount?.();
      expect((await show()).querySelector('svg')?.getAttribute('data-motion')).toBe('on');
    });

    it('just changes the dots at the tick when animations are off', async () => {
      expect((await show({}, 'always')).querySelector('svg')?.getAttribute('data-motion')).toBe('off');
    });
  });

  it('sizes the dial by how much room Home leaves it', async () => {
    const side = async (room?: Props['room']) => (await show({ room })).querySelector('[data-dotclock-block]')?.getAttribute('class') ?? '';
    expect(await side('tight')).toContain('[--dial:clamp(160px,min(22vw,20vh),200px)]');
    await unmount?.();
    expect(await side()).toContain('[--dial:clamp(160px,min(26vw,25vh),260px)]'); // normal by default
    await unmount?.();
    expect(await side('roomy')).toContain('[--dial:clamp(176px,min(32vw,30vh),280px)]');
  });

  it('paints with theme tokens only — no literal colour anywhere in what it draws', async () => {
    const c = await show({ readout: true, showSeconds: true, hour12: true });
    expect(c.innerHTML).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(|hsl\(|oklch\(/i);
    const fills = new Set(
      [...c.querySelectorAll('[class*="fill-"]')].flatMap((n) => (n.getAttribute('class') ?? '').split(/\s+/).filter((k) => k.startsWith('fill-'))),
    );
    expect([...fills].sort()).toEqual(['fill-brand', 'fill-card', 'fill-foreground']);
  });
});

describe('Dot Matrix wall clock styles (styles/dotmatrix.css)', () => {
  const css = readFileSync(resolve(__dirname, '../../styles/dotmatrix.css'), 'utf8');

  it('styles every hook the component renders, and only inside Dot Matrix', () => {
    for (const hook of [
      '[data-dotclock] circle',
      "[data-dotclock][data-motion='on'] [data-layer='field'] > circle",
      "[data-dotclock][data-motion='on'] [data-layer='comet'] > circle",
      '[data-dotclock-readout]',
    ]) {
      expect(css, hook).toContain(`html[data-style='dotmatrix'] ${hook}`);
    }
    // every rule that mentions the clock is scoped to the style
    for (const [, selector] of css.matchAll(/^([^\n{}]*data-dotclock[^\n{}]*)\{/gm)) expect(selector, selector).toContain("html[data-style='dotmatrix']");
  });

  it('only eases the dots when motion is on — and has no transition when it is off', () => {
    const transitions = [...css.matchAll(/([^\n{}]+)\{[^}]*transition:/g)].map((m) => m[1] as string).filter((s) => s.includes('data-dotclock'));
    expect(transitions.length).toBeGreaterThan(0);
    for (const s of transitions) expect(s, s).toContain("[data-motion='on']");
  });

  /** The custom properties declared in the block that starts with `selector` (as in themeStyle.test.ts). */
  const tokens = (selector: string): Record<string, string> => {
    const start = css.indexOf(`${selector} {`);
    const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start));
    return Object.fromEntries([...body.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1] as string, (m[2] as string).trim()]));
  };
  const hex = (h: string): Oklch => rgbToOklch(parseHex(h) as NonNullable<ReturnType<typeof parseHex>>);
  const parse = (s: string): Oklch => {
    const m = /oklch\(([\d.]+) ([\d.]+) ([\d.]+)/.exec(s) as RegExpExecArray;
    return { l: Number(m[1]), c: Number(m[2]), h: Number(m[3]) };
  };

  for (const [mode, selector] of [
    ['light', "html[data-style='dotmatrix']:root"],
    ['dark', "html.dark[data-style='dotmatrix']"],
  ] as const) {
    it(`${mode}: the dial reads on its face — ink and the red dot clearly, the unlit dots faintly`, () => {
      const t = tokens(selector);
      const face = hex(t['--card'] as string);
      const ink = hex(t['--foreground'] as string);
      const brand = parse(deriveAccent(baseColor(themeStyleById('dotmatrix').bundle.accent, mode), mode)['--brand']);
      expect(contrast(ink, face)).toBeGreaterThanOrEqual(12); // the hands and the hour dots
      expect(contrast(brand, face)).toBeGreaterThanOrEqual(3); // the seconds dot / the 12 marker (a graphic, not text)
      // an unlit dot is the ink at 22 % over the face: seen, but nowhere near a lit one
      const mix = (a: number, b: number) => Math.round(a * 0.78 + b * 0.22);
      const f = parseHex(t['--card'] as string) as NonNullable<ReturnType<typeof parseHex>>;
      const i = parseHex(t['--foreground'] as string) as NonNullable<ReturnType<typeof parseHex>>;
      const quiet = rgbToOklch({ r: mix(f.r, i.r), g: mix(f.g, i.g), b: mix(f.b, i.b) });
      expect(contrast(quiet, face)).toBeGreaterThanOrEqual(1.4);
      expect(contrast(ink, face) / contrast(quiet, face)).toBeGreaterThan(5);
    });
  }
});
