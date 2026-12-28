/** The style's colours as a canvas can use them, read from the CSS variables where the drawing stands. */
export type Rgb = readonly [number, number, number];
export type Palette = {
  ink: Rgb;
  quiet: Rgb;
  /** Three voices of the accent, for variety without leaving the style. */
  tones: readonly [Rgb, Rgb, Rgb];
  card: Rgb;
  brand: Rgb;
  /** The accent is about as light as the card: a filled shape in it wants an outline. */
  faint: boolean;
  /** Dot Matrix draws in dots, the square styles in squares. */
  shape: 'dot' | 'round' | 'square';
  dark: boolean;
};

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => Math.round((a[i] as number) * (1 - t) + (b[i] as number) * t)) as unknown as Rgb;
export const css = ([r, g, b]: Rgb, a = 1): string => `rgb(${r} ${g} ${b} / ${a})`;
const light = ([r, g, b]: Rgb) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

/** Any CSS colour → sRGB bytes, by painting one pixel with it (the browser knows oklch and color-mix; we needn't). */
function reader(): (value: string, or: Rgb) => Rgb {
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  return (value, or) => {
    if (!ctx || !value) return or;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = '#010203';
    ctx.fillStyle = value;
    ctx.fillRect(0, 0, 1, 1);
    const [r = 0, g = 0, b = 0, a = 0] = ctx.getImageData(0, 0, 1, 1).data;
    return a === 0 ? or : [r, g, b];
  };
}

export function readPalette(el: Element): Palette {
  const read = reader();
  const vars = getComputedStyle(el);
  const get = (name: string, or: Rgb) => read(vars.getPropertyValue(name).trim(), or);
  const root = document.documentElement;
  const dark = root.classList.contains('dark');
  const ink = get('--foreground', dark ? [250, 250, 250] : [20, 20, 20]);
  const card = get('--card', dark ? [20, 20, 20] : [255, 255, 255]);
  const quiet = get('--muted-foreground', [120, 120, 120]);
  const brand = get('--brand', [255, 105, 0]);
  const text = get('--brand-text', brand);
  const style = root.dataset.style;
  // a pale accent on a pale card (Grind's yellow, Petal's pink) needs its text cut to be seen as a hairline
  const faint = Math.abs(light(brand) - light(card)) < 0.28;
  const tones: Palette['tones'] =
    style === 'dotmatrix' || style === 'grind' || style === 'stark'
      ? [faint ? mix(brand, ink, 0.12) : brand, ink, quiet] // these speak in ink, with a little colour
      : [faint ? mix(brand, text, 0.55) : brand, text, mix(brand, ink, 0.45)];
  return { ink, quiet, tones, card, brand, faint, dark, shape: style === 'dotmatrix' ? 'dot' : style === 'grind' || style === 'stark' ? 'square' : 'round' };
}

/** Calls back (once per frame at most) when the style, tone, theme or accent changed: they are attributes and a class of <html>, and a stylesheet in <head>. */
export function watchPalette(changed: () => void): () => void {
  let raf = 0;
  const mo = new MutationObserver(() => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(changed);
  });
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-style', 'data-tone'] });
  mo.observe(document.head, { childList: true, subtree: true, characterData: true });
  return () => {
    cancelAnimationFrame(raf);
    mo.disconnect();
  };
}
