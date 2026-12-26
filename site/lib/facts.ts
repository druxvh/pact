/**
 * What the page says about pact, in one place. ../../scripts/site/facts.test.ts holds it against the extension's own code: if pact gains a tool, renames a style
 * or changes what needs an account, that test fails until this page says so too.
 */
import type { StyleId } from './shots';

/** What people type into a search engine, and the pact tool that ends the search. The ids are pact's own (src/features/tools/registry.ts). */
export const TOOLS: ReadonlyArray<{ id: string; search: string; name: string }> = [
  { id: 'pdf-merge', search: 'merge pdf free no sign up', name: 'Merge PDFs' },
  { id: 'qr', search: 'qr code generator that doesn’t expire', name: 'QR codes' },
  { id: 'image', search: 'compress jpg to under 5mb', name: 'Image compressor' },
  { id: 'pdf-sign', search: 'sign pdf without printing it', name: 'Sign PDF' },
  { id: 'convert', search: 'how many km is 26 miles', name: 'Unit converter' },
  { id: 'password', search: 'strong password generator', name: 'Passwords & IDs' },
  { id: 'pdf-pages', search: 'rotate pdf page and save', name: 'Organise PDF pages' },
  { id: 'text', search: 'word counter', name: 'Text tools' },
  { id: 'random', search: 'flip a coin', name: 'Dice, coin & picker' },
  { id: 'pdf-compress', search: 'make pdf smaller for email', name: 'Compress PDF' },
  { id: 'color', search: 'hex to rgb', name: 'Colour & contrast' },
  { id: 'images-pdf', search: 'jpg to pdf', name: 'Images to PDF' },
  { id: 'calc', search: 'calculator with percentages', name: 'Calculator' },
  { id: 'pdf-split', search: 'split pdf online', name: 'Split PDF' },
  { id: 'encode', search: 'json formatter', name: 'Encode & format' },
  { id: 'pdf-crop', search: 'crop pdf margins', name: 'Crop PDF' },
  { id: 'pdf-watermark', search: 'add watermark to pdf', name: 'Watermark PDF' },
];

/** pact's styles, in the order they hang on the rail ("Seven ways to wear it"). `ink` recolours the engraving behind them while that one is in front. */
export const STYLES: ReadonlyArray<{ id: StyleId; name: string; line: string; ink: string }> = [
  { id: 'dusk', name: 'Dusk', line: 'Plum and rose after sunset. In light mode it’s dawn.', ink: '#de5a84' },
  { id: 'grind', name: 'Grind', line: 'Safety yellow, stencil digits, a day that burns down.', ink: '#d9a900' },
  { id: 'petal', name: 'Petal', line: 'Blush pink, baby blue, the odd drifting heart.', ink: '#ec6f9f' },
  { id: 'ultramarine', name: 'Ultramarine', line: 'Engraved line art and electric blue. This one.', ink: '#3a3aff' },
  { id: 'dotmatrix', name: 'Dot Matrix', line: 'Black, white and one red dot.', ink: '#d71921' },
  { id: 'default', name: 'Default', line: 'Soft, quiet, orange.', ink: '#ff6b12' },
  { id: 'stark', name: 'Stark', line: 'Black or white. That’s it.', ink: '#7a7a7a' },
];

/** The search-bar effects, by pact's own names. */
export const EFFECTS = [
  { id: 'fire', label: 'Fire' },
  { id: 'electric', label: 'Electric' },
  { id: 'lava', label: 'Lava' },
  { id: 'aurora', label: 'Aurora' },
  { id: 'matrix', label: 'Matrix' },
  { id: 'neon', label: 'Neon' },
  { id: 'stardust', label: 'Stardust' },
  { id: 'haze', label: 'Haze' },
  { id: 'beam', label: 'Beam' },
] as const;

/** Questions pact answers on the spot: what the board asks itself while you scroll, what the buttons under the box ask, and what the empty box suggests. */
export const ASKS = {
  board: ['15% of 240', 'time in tokyo', '20 c in f', 'flip a coin', '200+10%'],
  tries: ['2 cups in ml', 'days until friday', 'roll 2d6', 'pick sushi, tacos, pizza'],
  hint: '6 ft in cm',
} as const;

/** The parts of pact a guest can open. The page's words for it: "Search and tools need no account"; notes, tasks, the timer, styles and people do. */
export const WITHOUT_ACCOUNT = ['home', 'tools'];
