/** The three little worlds of Flow, as arithmetic: no canvas, no clock, chance handed in. draw.ts paints them. */
export type Rand = () => number;
export type Pointer = { x: number; y: number /** 0 … 1, eased: how much it is felt. */; force: number };

export const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

// ── flow field ───────────────────────────────────────────────────────────────

/** Points kept of each line; one is stored every `EVERY` steps. */
export const TRAIL = 26;
const EVERY = 3;

export type Particle = { x: number; y: number; age: number; span: number; hue: number; n: number; xs: Float32Array; ys: Float32Array };
export type Field = { w: number; h: number; t: number; tick: number; dots: Particle[] };

/**
 * The current at a point. It is the curl of a sum of sines, so nothing ever converges: lines run beside each other for ever instead of collapsing into a few
 * streams. The pointer is a slow eddy in it.
 */
export function current(x: number, y: number, t: number, p?: Pointer): [number, number] {
  const a = x * 0.0105 + t * 0.11;
  const b = y * 0.0135 - t * 0.09;
  const c = (x + y) * 0.0062 + t * 0.07;
  const d = (x - y * 1.4) * 0.0048 - t * 0.05;
  let vx = -Math.sin(a) * Math.sin(b) * 0.9 + Math.cos(c) * 0.55 - Math.cos(d) * 0.75;
  let vy = -Math.cos(a) * Math.cos(b) * 0.7 - Math.cos(c) * 0.55 - Math.cos(d) * 0.55;
  if (p && p.force > 0.01) {
    const dx = x - p.x;
    const dy = y - p.y;
    const pull = (p.force * 2.6 * Math.exp(-(dx * dx + dy * dy) / 5200)) / 48;
    vx -= dy * pull;
    vy += dx * pull;
  }
  return [vx, vy];
}

function born(f: Field, p: Particle, rand: Rand, x = rand() * (f.w + 80) - 40, y = rand() * (f.h + 80) - 40): void {
  p.x = x;
  p.y = y;
  p.age = 0;
  p.span = 5 + rand() * 8;
  p.n = 0;
}

export function newField(w: number, h: number, rand: Rand): Field {
  const f: Field = { w, h, t: rand() * 200, tick: 0, dots: [] };
  const count = Math.round(clamp(((w + 80) * (h + 80)) / 620, 36, 440));
  for (let i = 0; i < count; i++) {
    const p: Particle = { x: 0, y: 0, age: 0, span: 0, hue: i % 7, n: 0, xs: new Float32Array(TRAIL), ys: new Float32Array(TRAIL) };
    born(f, p, rand);
    p.age = rand() * p.span * 0.7; // not all at once
    f.dots.push(p);
  }
  return f;
}

export function stepField(f: Field, dt: number, rand: Rand, pointer?: Pointer): void {
  f.t += dt;
  f.tick++;
  const store = f.tick % EVERY === 0;
  for (const p of f.dots) {
    p.age += dt;
    const out = p.x < -60 || p.y < -60 || p.x > f.w + 60 || p.y > f.h + 60;
    if (p.age > p.span || out) born(f, p, rand);
    const [vx, vy] = current(p.x, p.y, f.t, pointer);
    p.x += vx * 34 * dt;
    p.y += vy * 34 * dt;
    if (store || p.n === 0) {
      p.xs.copyWithin(1, 0, TRAIL - 1);
      p.ys.copyWithin(1, 0, TRAIL - 1);
      p.xs[0] = p.x;
      p.ys[0] = p.y;
      p.n = Math.min(TRAIL, p.n + 1);
    }
  }
}
/** How many points of a line show: it grows out of its birthplace and is reeled in at the end, so nothing blinks in or out. */
export function reach(p: Pick<Particle, 'age' | 'span' | 'n'>): number {
  const env = Math.min(1, p.age / 1.4, Math.max(0, p.span - p.age) / 1.4);
  return Math.floor(p.n * env);
}
/** A tap: a ring of new lines grows where it landed. */
export function bloom(f: Field, x: number, y: number, rand: Rand, count = 28): void {
  const oldest = [...f.dots].sort((a, b) => b.age / b.span - a.age / a.span).slice(0, count);
  oldest.forEach((p, i) => {
    const a = (i / oldest.length) * Math.PI * 2;
    const r = 6 + rand() * 26;
    born(f, p, rand, x + Math.cos(a) * r, y + Math.sin(a) * r);
  });
}

// ── Conway's Game of Life, on a torus ────────────────────────────────────────

export type Life = {
  cols: number;
  rows: number;
  cells: Uint8Array;
  /** Generations each living cell has been there. */
  age: Uint16Array;
  /** 0 … 1: how visible a cell is; the dead fade out. */
  glow: Float32Array;
  gen: number;
  /** Fingerprints of recent generations: seeing one again means it is going round in circles. */
  seen: number[];
};
const REMEMBER = 40;

export const newLife = (cols: number, rows: number): Life => ({
  cols,
  rows,
  cells: new Uint8Array(cols * rows),
  age: new Uint16Array(cols * rows),
  glow: new Float32Array(cols * rows),
  gen: 0,
  seen: [],
});

const at = (l: Life, x: number, y: number) => ((y + l.rows) % l.rows) * l.cols + ((x + l.cols) % l.cols);
export function put(l: Life, x: number, y: number, on = 1): void {
  const i = at(l, x, y);
  l.cells[i] = on;
  l.age[i] = 0;
  l.seen = [];
}
export const population = (l: Life): number => l.cells.reduce((n, c) => n + c, 0);

export function stepLife(l: Life): void {
  const { cols, rows, cells } = l;
  const next = new Uint8Array(cells.length);
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) n += cells[at(l, x + dx, y + dy)] as number;
      const i = y * cols + x;
      const alive = cells[i] === 1;
      next[i] = n === 3 || (alive && n === 2) ? 1 : 0;
      l.age[i] = next[i] ? (alive ? Math.min(60_000, (l.age[i] as number) + 1) : 0) : 0;
    }
  l.cells = next;
  l.gen++;
}

export function fingerprint(cells: Uint8Array): number {
  let h = 2166136261;
  for (let i = 0; i < cells.length; i++) h = Math.imul(h ^ ((cells[i] as number) + 1 + (i & 255)), 16777619);
  return h >>> 0;
}
/** Dead, nearly dead, or repeating itself. Call once per generation. */
export function stale(l: Life): boolean {
  const print = fingerprint(l.cells);
  const again = l.seen.includes(print);
  l.seen.push(print);
  if (l.seen.length > REMEMBER) l.seen.shift();
  return again || population(l) < Math.max(3, l.cells.length * 0.012);
}

/** Small things known to live long or travel; `#` is a living cell. */
const PATTERNS = [
  ['.#.', '..#', '###'], // glider
  ['.##', '##.', '.#.'], // R-pentomino: 1,103 generations on an open plane
  ['.#.....', '...#...', '##..###'], // acorn
  ['......#.', '##......', '.#...###'], // diehard
  ['.#..#', '#....', '#...#', '####.'], // spaceship
] as const;

export function stamp(l: Life, rand: Rand, cx = Math.floor(rand() * l.cols), cy = Math.floor(rand() * l.rows)): void {
  const pattern = PATTERNS[Math.floor(rand() * PATTERNS.length)] ?? PATTERNS[0];
  const flipX = rand() < 0.5;
  const flipY = rand() < 0.5;
  pattern.forEach((row, y) => {
    [...row].forEach((c, x) => {
      if (c === '#') put(l, cx + (flipX ? row.length - 1 - x : x), cy + (flipY ? pattern.length - 1 - y : y));
    });
  });
}
/** Fresh life among what is there: a few loose clouds of cells and a few known patterns. */
export function seedLife(l: Life, rand: Rand): void {
  const clouds = clamp(Math.round((l.cols * l.rows) / 260), 1, 8);
  for (let k = 0; k < clouds; k++) {
    const cx = rand() * l.cols;
    const cy = rand() * l.rows;
    const r = 2.5 + rand() * 4;
    for (let y = -Math.ceil(r); y <= r; y++)
      for (let x = -Math.ceil(r); x <= r; x++) if (x * x + y * y < r * r && rand() < 0.42) put(l, Math.floor(cx + x), Math.floor(cy + y));
  }
  for (let k = 0; k < Math.max(1, clouds / 2); k++) stamp(l, rand);
}
export function fadeLife(l: Life, dt: number): void {
  for (let i = 0; i < l.glow.length; i++) {
    const g = l.glow[i] as number;
    l.glow[i] = l.cells[i] ? Math.min(1, g + dt * 7) : Math.max(0, g - dt * 1.5);
  }
}

/** Whole cells that cover a box edge to edge, centred. */
export function gridFor(w: number, h: number): { cell: number; cols: number; rows: number; ox: number; oy: number } {
  const cell = clamp(Math.round(Math.min(w, h) / 18), 8, 13);
  const cols = Math.max(3, Math.ceil(w / cell));
  const rows = Math.max(3, Math.ceil(h / cell));
  return { cell, cols, rows, ox: (w - cols * cell) / 2, oy: (h - rows * cell) / 2 };
}

// ── orbits ───────────────────────────────────────────────────────────────────

export type Planet = { /** Semi-major axis as a share of the reach. */ r: number; size: number; at: number; tone: number; moon: boolean; ring: boolean };
export type Comet = { x: number; y: number; vx: number; vy: number; age: number; xs: number[]; ys: number[] };
export type Orbits = {
  w: number;
  h: number;
  planets: Planet[];
  stars: Array<{ x: number; y: number; s: number }>;
  comets: Comet[] /** Eased lean toward the pointer. */;
  lean: number;
  t: number;
};

export function newOrbits(w: number, h: number, rand: Rand): Orbits {
  const count = Math.min(w, h) < 90 ? 3 : Math.min(w, h) < 170 ? 5 : 7;
  return {
    w,
    h,
    t: 0,
    lean: 0,
    comets: [],
    planets: Array.from({ length: count }, (_, i) => ({
      r: 0.2 + 0.8 * ((i + 0.6) / count) ** 1.15,
      size: [2.2, 3.4, 3, 5.6, 4.6, 3.2, 2.6][i] as number,
      at: rand() * Math.PI * 2,
      tone: i % 3,
      moon: i === 3 || i === 5,
      ring: i === 4,
    })),
    stars: Array.from({ length: Math.round(clamp((w * h) / 2600, 6, 90)) }, () => ({ x: rand() * w, y: rand() * h, s: 0.4 + rand() * 0.8 })),
  };
}
/** Shape of the system in a box: the sun, the length of the longest orbit, how flat it looks and its tilt. It lies along the box's long side. */
export function system(o: Pick<Orbits, 'w' | 'h' | 'lean'>) {
  const upright = o.h > o.w * 1.25;
  const long = Math.max(o.w, o.h);
  const short = Math.min(o.w, o.h);
  const base = clamp((short / long) * 0.78, 0.15, 0.5);
  const flat = clamp(base * (1 + o.lean * 0.4), 0.1, 0.7);
  const lie = -0.38 * base;
  // the outer orbit runs a little past the edges: the picture is a window on something larger
  return { cx: o.w / 2, cy: o.h / 2, reach: long * 0.57, flat, tilt: upright ? Math.PI / 2 + lie : lie };
}
export function place(o: Pick<Orbits, 'w' | 'h' | 'lean'>, r: number, angle: number): { x: number; y: number /** −1 far … 1 near */; near: number } {
  const s = system(o);
  const x = Math.cos(angle) * r * s.reach;
  const y = Math.sin(angle) * r * s.reach * s.flat;
  const c = Math.cos(s.tilt);
  const n = Math.sin(s.tilt);
  return { x: s.cx + x * c - y * n, y: s.cy + x * n + y * c, near: Math.sin(angle) };
}
/** Kepler's third law, near enough: the inner ones hurry. */
export const speedOf = (r: number): number => 0.16 / r ** 1.5;

export function stepOrbits(o: Orbits, dt: number, pointer?: Pointer): void {
  o.t += dt;
  const want = pointer ? ((pointer.y - o.h / 2) / (o.h / 2)) * pointer.force : 0;
  o.lean += (want - o.lean) * Math.min(1, dt * 1.6);
  for (const p of o.planets) p.at = (p.at + speedOf(p.r) * dt) % (Math.PI * 2);
  for (const c of o.comets) {
    const dx = o.w / 2 - c.x;
    const dy = o.h / 2 - c.y;
    const d2 = Math.max(500, dx * dx + dy * dy);
    const g = 260_000 / d2 / Math.sqrt(d2);
    c.vx += dx * g * dt;
    c.vy += dy * g * dt;
    c.x += c.vx * dt;
    c.y += c.vy * dt;
    c.age += dt;
    c.xs.unshift(c.x);
    c.ys.unshift(c.y);
    c.xs.length = Math.min(c.xs.length, 40);
    c.ys.length = Math.min(c.ys.length, 40);
  }
  o.comets = o.comets.filter((c) => c.age < 14 && c.x > -200 && c.y > -200 && c.x < o.w + 200 && c.y < o.h + 200);
}
/** A tap sends a comet from there, thrown sideways so that it swings round the sun. */
export function launch(o: Orbits, x: number, y: number): void {
  const dx = o.w / 2 - x;
  const dy = o.h / 2 - y;
  const d = Math.hypot(dx, dy) || 1;
  const v = Math.min(95, Math.sqrt(260_000 / Math.max(30, d)) * 0.8);
  if (o.comets.length >= 6) o.comets.shift();
  o.comets.push({ x, y, vx: (-dy / d) * v, vy: (dx / d) * v, age: 0, xs: [x], ys: [y] });
}
