import localFont from 'next/font/local';

/** The page's own voice: one variable face, 200–900 and 75–125 % wide, which is what makes "nothing" thin and "something" heavy. */
export const mona = localFont({
  src: '../node_modules/@fontsource-variable/mona-sans/files/mona-sans-latin-standard-normal.woff2',
  variable: '--f-mona',
  weight: '200 900',
  declarations: [{ prop: 'font-stretch', value: '75% 125%' }],
  display: 'swap',
  adjustFontFallback: 'Arial',
});

// The display faces of pact's own styles. Each belongs to one tab further down, so none of them is worth a preload.
export const doto = localFont({
  src: '../node_modules/@fontsource-variable/doto/files/doto-latin-full-normal.woff2',
  variable: '--f-doto',
  weight: '100 900',
  display: 'swap',
  preload: false,
});
export const stencil = localFont({
  src: '../node_modules/@fontsource-variable/big-shoulders-stencil-display/files/big-shoulders-stencil-display-latin-wght-normal.woff2',
  variable: '--f-stencil',
  weight: '100 900',
  display: 'swap',
  preload: false,
});
export const nunito = localFont({
  src: '../node_modules/@fontsource-variable/nunito/files/nunito-latin-wght-normal.woff2',
  variable: '--f-nunito',
  weight: '200 1000',
  display: 'swap',
  preload: false,
});
export const fraunces = localFont({
  src: '../node_modules/@fontsource-variable/fraunces/files/fraunces-latin-soft-normal.woff2',
  variable: '--f-fraunces',
  weight: '100 900',
  display: 'swap',
  preload: false,
});
export const oswald = localFont({
  src: '../node_modules/@fontsource-variable/oswald/files/oswald-latin-wght-normal.woff2',
  variable: '--f-oswald',
  weight: '200 700',
  display: 'swap',
  preload: false,
});

export const fontVariables = [mona, doto, stencil, nunito, fraunces, oswald].map((f) => f.variable).join(' ');
