/**
 * "Rooftop cat": the film the three screens are watching. Pixel art at 192 × 108, drawn from nothing but the time, so every screen that is told the same
 * second shows exactly the same picture. That is the whole demonstration.
 */
import { seeded } from '~/lib/gl';

export const FILM_W = 192;
export const FILM_H = 108;
export const FILM_LENGTH = 204; // 3:24

const SPEED = 52; // pixels of roof a second
const CAT_X = 66;

const CAT = [
  [
    '..................o..o..',
    '..................oooo..',
    'o.................oooko.',
    'oo................ooooop',
    '.oo....oodoodoodooooocc.',
    '..oo.oodoodoodoooooo....',
    '...oooooooooooooooo.....',
    '....oooccccccccoooo.....',
    '...ooo..........ooo.....',
    '..oo..............oo....',
    '.oo................oo...',
    'oo..................oo..',
  ],
  [
    '..................o..o..',
    '..................oooo..',
    '..................oooko.',
    '.oo...............ooooop',
    '..oo...oodoodoodooooocc.',
    '...oo.oodoodoodooooo....',
    '....ooooooooooooooo.....',
    '.....ooccccccccooo......',
    '......ooo.....ooo.......',
    '.......oo....oo.........',
    '........oo..oo..........',
    '........oo..oo..........',
  ],
  [
    '........................',
    '..................o..o..',
    '..................oooo..',
    '..................oooko.',
    '.ooo...oodoodoodooooooop',
    '...oo.oodoodoodoooooocc.',
    '....oooooooooooooooo....',
    '.....ooccccccccooo......',
    '.......ooo..ooo.........',
    '........oooooo..........',
    '.........oooo...........',
    '........oo..oo..........',
  ],
  [
    '..................o..o..',
    '..................oooo..',
    '.o................oooko.',
    '..oo..............ooooop',
    '...oo..oodoodoodooooocc.',
    '....oooodoodoodooooo....',
    '....ooooooooooooooo.....',
    '....ooccccccccooooo.....',
    '....ooo.......ooooo.....',
    '...oo...........ooo.....',
    '...oo.............oo....',
    '..oo...............oo...',
  ],
];
const PIGEON = [
  ['g......g..', 'gg....gg..', '.ggggggng.', '..gggggnny', '...ggggg..', '....gg....'],
  ['..........', '...gg..n..', '.ggggggng.', 'gggggggnny', '..gggggg..', '.gg..gg...'],
];
const INK: Record<string, string> = { o: '#ff8428', d: '#c9540e', c: '#ffe2bd', k: '#1a0d06', p: '#ff9db0', g: '#c9d3e6', n: '#6fb39b', y: '#ffb547' };

type Roof = { x: number; w: number; top: number; kind: number };
let roofs: Roof[] | null = null;
function city(): Roof[] {
  if (roofs) return roofs;
  const r = seeded(41);
  roofs = [];
  let x = -60;
  let top = 78;
  while (x < SPEED * (FILM_LENGTH + 10)) {
    const w = 62 + Math.floor(r() * 74);
    roofs.push({ x, w, top, kind: Math.floor(r() * 4) });
    x += w + 15 + Math.floor(r() * 13);
    top = Math.min(90, Math.max(62, top + Math.round((r() - 0.5) * 22)));
  }
  return roofs;
}

/** How high the cat's feet are at a point along the roofs, and whether it is in the air. */
function feet(x: number): { y: number; air: boolean } {
  const rs = city();
  let i = 0;
  while (i < rs.length - 2 && (rs[i + 1] as Roof).x <= x) i++;
  const a = rs[i] as Roof;
  const b = rs[i + 1] as Roof;
  const off = a.x + a.w - 9;
  const on = b.x + 7;
  if (x < off) return { y: a.top, air: false };
  const k = (x - off) / (on - off);
  if (k >= 1) return { y: b.top, air: false };
  const lift = 15 + Math.max(0, a.top - b.top) * 0.7;
  return { y: a.top + (b.top - a.top) * k - Math.sin(k * Math.PI) * lift, air: true };
}

function skyline(ctx: CanvasRenderingContext2D, shift: number, seed: number, base: number, tall: number, wall: string, lamp: string, lit: number) {
  const step = 17;
  const first = Math.floor(shift / step) - 1;
  for (let n = first; n < first + FILM_W / step + 3; n++) {
    const r = seeded((n * 7919 + seed) >>> 0);
    const w = step - Math.floor(r() * 5);
    const h = Math.floor(tall * (0.35 + 0.65 * r()));
    const x = Math.floor(n * step - shift);
    ctx.fillStyle = wall;
    ctx.fillRect(x, base - h, w, h + 40);
    if (r() < 0.3) ctx.fillRect(x + 4, base - h - 6, 1, 6);
    ctx.fillStyle = lamp;
    for (let wy = base - h + 4; wy < base - 3; wy += 6) for (let wx = x + 2; wx < x + w - 3; wx += 4) if (r() < lit) ctx.fillRect(wx, wy, 2, 3);
  }
}

function sprite(ctx: CanvasRenderingContext2D, rows: readonly string[], x: number, y: number) {
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const c = INK[row[i] as string];
      if (!c) continue;
      ctx.fillStyle = c;
      ctx.fillRect(x + i, y + j, 1, 1);
    }
  });
}

export function drawFilm(ctx: CanvasRenderingContext2D, time: number): void {
  const t = ((time % FILM_LENGTH) + FILM_LENGTH) % FILM_LENGTH;
  const cam = t * SPEED;
  // night in six flat steps
  const sky = ['#0c1440', '#121c55', '#1c2a6b', '#2b3d80', '#40548f', '#5d6f9c'];
  sky.forEach((c, i) => {
    ctx.fillStyle = c;
    ctx.fillRect(0, i * 16, FILM_W, 17);
    if (i > 0) for (let x = i % 2; x < FILM_W; x += 2) ctx.fillRect(x, i * 16 - 1, 1, 1);
  });
  // stars
  const s = seeded(3);
  for (let i = 0; i < 46; i++) {
    const x = Math.floor(s() * FILM_W);
    const y = Math.floor(s() ** 1.6 * 58);
    ctx.fillStyle = Math.sin(t * (0.7 + s() * 1.5) + i) > 0.1 ? '#f3f0ff' : '#8f9bd0';
    ctx.fillRect(x, y, 1, 1);
  }
  // the moon
  const mx = 146 - (t / FILM_LENGTH) * 60;
  for (let y = -15; y <= 15; y++) {
    const w = Math.floor(Math.sqrt(15 * 15 - y * y));
    ctx.fillStyle = '#ffeebb';
    ctx.fillRect(Math.floor(mx) - w, 26 + y, w * 2, 1);
  }
  ctx.fillStyle = '#f2d793';
  for (const [x, y, w, h] of [
    [-6, 20, 5, 3],
    [3, 29, 6, 4],
    [-9, 31, 3, 2],
    [5, 17, 3, 2],
  ] as const)
    ctx.fillRect(Math.floor(mx) + x, y, w, h);

  skyline(ctx, cam * 0.09, 101, 82, 38, '#1a2560', '#4a5da8', 0.3);
  skyline(ctx, cam * 0.26, 707, 94, 34, '#10173f', '#ffc061', 0.34);

  // roofs
  const left = cam - CAT_X;
  for (const r of city()) {
    const x = Math.floor(r.x - left);
    if (x > FILM_W || x + r.w < 0) continue;
    ctx.fillStyle = '#070a1f';
    ctx.fillRect(x, r.top, r.w, FILM_H);
    ctx.fillStyle = '#2c3a78';
    ctx.fillRect(x - 1, r.top, r.w + 2, 2);
    ctx.fillStyle = '#070a1f';
    if (r.kind === 0) {
      // a chimney, with smoke
      ctx.fillRect(x + r.w - 26, r.top - 11, 7, 11);
      ctx.fillStyle = '#7885bd';
      for (let k = 0; k < 4; k++) {
        const a = (t * 0.7 + k * 0.25) % 1;
        ctx.globalAlpha = 1 - a;
        ctx.fillRect(x + r.w - 25 + Math.round(a * 7), r.top - 13 - Math.round(a * 16), 2 + Math.round(a * 3), 2);
      }
      ctx.globalAlpha = 1;
    } else if (r.kind === 1) {
      // washing on a line
      ctx.fillStyle = '#9aa6d6';
      ctx.fillRect(x + 12, r.top - 15, 34, 1);
      ctx.fillRect(x + 12, r.top - 15, 1, 15);
      ctx.fillRect(x + 45, r.top - 15, 1, 15);
      const sway = Math.round(Math.sin(t * 2.2));
      ctx.fillStyle = '#ff8fb0';
      ctx.fillRect(x + 17 + sway, r.top - 14, 6, 8);
      ctx.fillStyle = '#ffe9b8';
      ctx.fillRect(x + 26 + sway, r.top - 14, 5, 6);
      ctx.fillStyle = '#a9d6ff';
      ctx.fillRect(x + 34 + sway, r.top - 14, 7, 9);
    } else if (r.kind === 2) {
      // a dish
      ctx.fillRect(x + 20, r.top - 9, 2, 9);
      ctx.fillStyle = '#9aa6d6';
      ctx.fillRect(x + 15, r.top - 13, 3, 2);
      ctx.fillRect(x + 17, r.top - 11, 5, 3);
    }
    ctx.fillStyle = '#ffc061';
    const w = seeded((r.x * 31 + 7) >>> 0);
    for (let wx = x + 7; wx < x + r.w - 8; wx += 12) if (w() < 0.5) ctx.fillRect(wx, r.top + 8, 5, 6);
  }

  // Gerald
  const px = 120 + Math.round(Math.sin(t * 0.6) * 22);
  const py = 34 + Math.round(Math.sin(t * 1.3 + 1) * 7);
  sprite(ctx, PIGEON[Math.floor(t * 7) % 2] as string[], px, py);

  // the cat
  const f = feet(cam);
  const pose = f.air ? 0 : Math.floor(t * 11) % 4;
  sprite(ctx, CAT[pose] as string[], CAT_X - 14, Math.round(f.y) - 12);
}

export const clock = (t: number): string => {
  const s = Math.floor(((t % FILM_LENGTH) + FILM_LENGTH) % FILM_LENGTH);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
