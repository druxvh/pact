/**
 * The friends, drawn on small grids. `k` dark outline, `b` coat, `s` coat in shade, `w` light fur, `p` ears and nose, `.` nothing. Eyes, mouths and tails are
 * laid over the body, so that a blink or a wag needs no second drawing.
 */
export const KINDS = ['cat', 'dog', 'blob'] as const;
export type Kind = (typeof KINDS)[number];
export type Pose = 'idle' | 'happy' | 'sleep' | 'eat' | 'focus';
export type Ink = 'k' | 'b' | 's' | 'w' | 'p' | 'e';
type Grid = readonly string[];
type Bit = readonly [x: number, y: number, ink: Ink];

export const W = 20;
export const H = 17;

const AWAKE: Record<Kind, Grid> = {
  cat: [
    '....................',
    '...kk........kk.....',
    '...kbk......kbk.....',
    '...kbpkkkkkkpbk.....',
    '...kbbbbssbbbbk.....',
    '..kbbbbbssbbbbbk....',
    '..kbbbbbbbbbbbbk....',
    '..kbbbbbbbbbbbbk....',
    '..kbbbbwwwwbbbbk....',
    '...kbbbwwwwbbbk.....',
    '....kkbbbbbbkk......',
    '....kbbbwwbbbk......',
    '...kbbbwwwwbbbk.....',
    '...kbbbwwwwbbbk.....',
    '...kbbbwwwwbbbk.....',
    '...kwwkbbbbkwwk.....',
    '....kkkkkkkkkk......',
  ],
  dog: [
    '....................',
    '.....kkkkkkkk.......',
    '...kkbbbbbbbbkk.....',
    '..kssbbbbbbbbssk....',
    '.ksssbbbbbbbbsssk...',
    '.ksssbbbbbbbbsssk...',
    '.ksssbbbbbbbbsssk...',
    '.ksssbbwwwwbbsssk...',
    '..kskbwwwwwwbksk....',
    '...kkbwwwwwwbkk.....',
    '....kkbwwwwbkk......',
    '....kppppppppk......',
    '...kbbbwwwwbbbk.....',
    '...kbbbwwwwbbbk.....',
    '...kbbbwwwwbbbk.....',
    '...kwwkbbbbkwwk.....',
    '....kkkkkkkkkk......',
  ],
  blob: [
    '....................',
    '.........kk.........',
    '.........kpk........',
    '........kk..........',
    '......kkkkkkk.......',
    '....kkbbbbbbbkk.....',
    '...kbwwbbbbbbbbk....',
    '..kbwwbbbbbbbbbbk...',
    '..kbwbbbbbbbbbbbk...',
    '.kbbbbbbbbbbbbbbbk..',
    '.kbbbbbbbbbbbbbbbk..',
    '.kbbbbbbbbbbbbbbbk..',
    '.kbbbbbbbbbbbbbbbk..',
    '.kbbbbbbbbbbbbbbbk..',
    '.ksbbbbbbbbbbbbbsk..',
    '..kssbbbbbbbbbssk...',
    '...kkkkkkkkkkkkk....',
  ],
};

const ASLEEP: Record<Kind, Grid> = {
  cat: [
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '..kk......kk........',
    '..kbk....kbk........',
    '..kbpkkkkpbkkkkk....',
    '..kbbbssbbbbbbbbkk..',
    '.kbbbbssbbbbbbbbbbk.',
    '.kbbbbbbbbbbbbbsbbk.',
    '.kbkkbbbkkbbbbbbsbk.',
    '.kbbbwppwbbbbbbsbbk.',
    '.kbbbwwwwbbbkkkkkkk.',
    '..kbbbbbbbbkbbbbbbk.',
    '...kkkkkkkkkkkkkkk..',
  ],
  dog: [
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....kkkkkkk.........',
    '..kkbbbbbbbkkkkk....',
    '.kssbbbbbbbssbbbkk..',
    'ksssbbbbbbbsssbbbbk.',
    'ksssbbbbbbbsssbbbbk.',
    'ksskkbbbkkbsssbbbbk.',
    'kssbbwkkwbbsssbbbbk.',
    '.kkbwwwwwwbkkbbbbkkk',
    '..kbwwwwwwbkwwkbbbbk',
    '...kkkkkkkkkkkkkkkk.',
  ],
  blob: [
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '.........kk.........',
    '.........kpk........',
    '........kk..........',
    '.....kkkkkkkkk......',
    '...kkbbbbbbbbbkk....',
    '..kbwwbbbbbbbbbbk...',
    '.kbwbbbbbbbbbbbbbk..',
    '.kbbbkkbbbbkkbbbbk..',
    'kbbbbbbbkkbbbbbbbbk.',
    'kssbbbbbbbbbbbbbssk.',
    '.kkkkkkkkkkkkkkkkk..',
  ],
};

/** Left eye's place; the right one is `gap` to the right. */
const EYES: Record<Kind, { x: number; y: number; gap: number }> = { cat: { x: 5, y: 5, gap: 6 }, dog: { x: 5, y: 4, gap: 6 }, blob: { x: 6, y: 8, gap: 5 } };

export type Face = { /** −1, 0, 1: where the pointer is. */ look: -1 | 0 | 1; blink: boolean; wag: 0 | 1 | 2; pose: Pose; chew?: boolean };

function eyes(kind: Kind, f: Face): Bit[] {
  const { x, y, gap } = EYES[kind];
  return [x, x + gap].flatMap((ex): Bit[] => {
    if (f.pose === 'happy' || f.pose === 'eat')
      return [
        [ex - 1, y + 1, 'e'],
        [ex, y, 'e'],
        [ex + 1, y, 'e'],
        [ex + 2, y + 1, 'e'],
      ];
    if (f.blink)
      return [
        [ex, y + 2, 'e'],
        [ex + 1, y + 2, 'e'],
      ];
    const sx = ex + f.look;
    // two pixels wide, three high, with a spark in the corner toward the light
    return [
      [sx, y, 'w'],
      [sx + 1, y, 'e'],
      [sx, y + 1, 'e'],
      [sx + 1, y + 1, 'e'],
      [sx, y + 2, 'e'],
      [sx + 1, y + 2, 'e'],
    ];
  });
}
/** Round reading glasses, for when you are concentrating. */
function glasses(kind: Kind): Bit[] {
  const { x, y, gap } = EYES[kind];
  const ring = (cx: number): Bit[] =>
    [
      [cx, y - 1],
      [cx + 1, y - 1],
      [cx - 1, y],
      [cx - 1, y + 1],
      [cx - 1, y + 2],
      [cx + 2, y],
      [cx + 2, y + 1],
      [cx + 2, y + 2],
      [cx, y + 3],
      [cx + 1, y + 3],
    ].map(([gx, gy]) => [gx as number, gy as number, 'w'] as Bit);
  const bridge: Bit[] = Array.from({ length: gap - 4 }, (_, i) => [x + 3 + i, y + 1, 'w'] as Bit);
  return [...ring(x), ...bridge, ...ring(x + gap)];
}
function mouth(kind: Kind, f: Face): Bit[] {
  const open = f.pose === 'happy' || (f.pose === 'eat' && f.chew);
  if (kind === 'blob')
    return open
      ? [
          [8, 12, 'e'],
          [9, 12, 'e'],
          [10, 12, 'e'],
          [9, 13, 'p'],
        ]
      : [
          [8, 11, 'e'],
          [9, 12, 'e'],
          [10, 11, 'e'],
        ];
  if (kind === 'cat')
    return [
      [8, 8, 'p'],
      [9, 8, 'p'],
      [8, 9, open ? 'k' : 'w'],
      [9, 9, open ? 'k' : 'w'],
    ];
  return [
    [8, 7, 'k'],
    [9, 7, 'k'],
    [8, 8, 'k'],
    [9, 8, 'k'],
    ...(open
      ? ([
          [7, 9, 'k'],
          [8, 9, 'p'],
          [9, 9, 'p'],
          [10, 9, 'k'],
          [8, 10, 'p'],
          [9, 10, 'p'],
        ] as Bit[])
      : ([
          [8, 9, 'k'],
          [9, 9, 'k'],
        ] as Bit[])),
  ];
}
const TAILS: Record<Kind, readonly Grid[]> = {
  // laid at the right of the body, columns 14 … 19, rows 8 … 16
  cat: [
    ['......', '......', '...kk.', '..kbbk', '...kbk', '...kbk', '.kkbbk', '.bbbk.', '.kkk..'],
    ['......', '..kk..', '.kbbk.', '..kbk.', '..kbbk', '...kbk', '.kkbbk', '.bbbk.', '.kkk..'],
    ['......', '......', '....kk', '...kbk', '...kbk', '..kbbk', '.kkbk.', '.bbbk.', '.kkk..'],
  ],
  dog: [
    ['......', '......', '......', '...kk.', '..kbbk', '..kbk.', '.kbbk.', '.bbk..', '.kk...'],
    ['......', '......', '..kk..', '..kbk.', '..kbk.', '..kbk.', '.kbbk.', '.bbk..', '.kk...'],
    ['......', '......', '......', '......', '...kkk', '..kbbk', '.kbbk.', '.bbk..', '.kk...'],
  ],
  blob: [[], [], []],
};

/** The whole picture, H rows of W letters, `.` for nothing. */
export function compose(kind: Kind, f: Face): string[] {
  if (f.pose === 'sleep') return [...ASLEEP[kind]];
  const px = AWAKE[kind].map((r) => [...r]);
  (TAILS[kind][f.wag] ?? []).forEach((row, y) => {
    [...row].forEach((c, x) => {
      const line = px[y + 8];
      if (c !== '.' && line && (line[x + 14] === '.' || line[x + 14] === 'k')) line[x + 14] = c;
    });
  });
  const put = ([x, y, ink]: Bit) => {
    const line = px[y];
    if (line && x >= 0 && x < W) line[x] = ink;
  };
  mouth(kind, f).forEach(put);
  eyes(kind, f).forEach(put);
  if (f.pose === 'focus') glasses(kind).forEach(put);
  return px.map((r) => r.join(''));
}

/** Neighbours of one ink in a row become one rectangle: a tenth of the elements. */
export function runs(grid: readonly string[]): Array<{ x: number; y: number; w: number; ink: Ink }> {
  return grid.flatMap((row, y) => {
    const out: Array<{ x: number; y: number; w: number; ink: Ink }> = [];
    [...row].forEach((c, x) => {
      const last = out.at(-1);
      if (c === '.') return;
      if (last && last.ink === c && last.x + last.w === x) last.w++;
      else out.push({ x, y, w: 1, ink: c as Ink });
    });
    return out;
  });
}

export const HEART = ['.kk.kk.', 'kkkkkkk', 'kkkkkkk', '.kkkkk.', '..kkk..', '...k...'] as const;
/** A biscuit. */
export const TREAT = ['.kkk...', 'kkkkk..', 'kkkkkkk', '..kkkkk', '...kkk.'] as const;
