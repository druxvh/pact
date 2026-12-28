import { type Field, gridFor, type Life, type Orbits, place, reach, speedOf, system, TRAIL } from './logic';
import { css, type Palette } from './palette';

type Ctx = CanvasRenderingContext2D;

// ── flow field ───────────────────────────────────────────────────────────────

const PARTS = 4;
/** Tail to head: [width, opacity]. */
const TAPER = [
  [2.1, 0.95],
  [1.8, 0.6],
  [1.4, 0.32],
  [1, 0.14],
] as const;
/** Which of the three tones each seventh of the lines has: mostly the accent. */
const TONE_OF = [0, 0, 1, 0, 2, 0, 1] as const;
const TONE_OF_INK = [1, 2, 1, 2, 0, 2, 1] as const;

/** Everything of one tone and one part of the tail is a single path, so a few hundred lines cost a dozen strokes. */
export function drawField(ctx: Ctx, f: Field, p: Palette): void {
  const of = p.shape === 'round' ? TONE_OF : TONE_OF_INK;
  const chunk = Math.ceil(TRAIL / PARTS);
  ctx.lineCap = p.shape === 'square' ? 'butt' : 'round';
  ctx.lineJoin = 'round';
  for (let part = PARTS - 1; part >= 0; part--) {
    const [width, alpha] = TAPER[part] as readonly [number, number];
    for (let tone = 0; tone < 3; tone++) {
      ctx.beginPath();
      for (const d of f.dots) {
        if (of[d.hue] !== tone) continue;
        const n = reach(d);
        const from = part * chunk;
        const to = Math.min(n - 1, from + chunk);
        if (p.shape === 'dot') {
          for (let i = from; i < Math.min(n, from + chunk); i += 2) {
            const x = d.xs[i] as number;
            const y = d.ys[i] as number;
            ctx.moveTo(x + width * 0.72, y);
            ctx.arc(x, y, width * 0.72, 0, 7);
          }
        } else if (to > from) {
          ctx.moveTo(d.xs[from] as number, d.ys[from] as number);
          for (let i = from + 1; i <= to; i++) ctx.lineTo(d.xs[i] as number, d.ys[i] as number);
        }
      }
      const c = css(p.tones[tone] as Palette['ink'], alpha);
      if (p.shape === 'dot') {
        ctx.fillStyle = c;
        ctx.fill();
      } else {
        ctx.strokeStyle = c;
        ctx.lineWidth = width;
        ctx.stroke();
      }
    }
  }
}

// ── life ─────────────────────────────────────────────────────────────────────

function cellPath(ctx: Ctx, x: number, y: number, size: number, shape: Palette['shape']) {
  if (shape === 'dot') {
    ctx.moveTo(x + size, y + size / 2);
    ctx.arc(x + size / 2, y + size / 2, size / 2, 0, 7);
  } else if (shape === 'round') ctx.roundRect(x, y, size, size, size * 0.3);
  else ctx.rect(x, y, size, size);
}

export function drawLife(ctx: Ctx, l: Life, w: number, h: number, p: Palette): void {
  const { cell, ox, oy } = gridFor(w, h);
  const box = cell - Math.max(1.5, cell * 0.16);
  const pad = (cell - box) / 2;
  // the empty board, barely there
  ctx.beginPath();
  for (let y = 0; y < l.rows; y++) for (let x = 0; x < l.cols; x++) ctx.rect(ox + (x + 0.5) * cell - 0.6, oy + (y + 0.5) * cell - 0.6, 1.2, 1.2);
  ctx.fillStyle = css(p.ink, p.dark ? 0.13 : 0.12);
  ctx.fill();

  // newborns in the accent, settled ones calmer; the dead shrink and fade
  const groups = new Map<string, number[]>();
  for (let i = 0; i < l.cells.length; i++) {
    const g = l.glow[i] as number;
    if (g <= 0.02) continue;
    const age = l.age[i] as number;
    const tone = l.cells[i] ? (age < 4 ? 0 : age < 24 ? 1 : 2) : 0;
    const level = Math.ceil(g * 5);
    const key = `${l.cells[i]}${tone}${level}`;
    const list = groups.get(key);
    if (list) list.push(i);
    else groups.set(key, [i]);
  }
  for (const [key, list] of groups) {
    const alive = key[0] === '1';
    const level = Number(key[2]) / 5;
    const size = alive ? box * (0.6 + 0.4 * level) : box * (0.35 + 0.5 * level);
    ctx.beginPath();
    for (const i of list) {
      const x = ox + (i % l.cols) * cell + pad + (box - size) / 2;
      const y = oy + Math.floor(i / l.cols) * cell + pad + (box - size) / 2;
      cellPath(ctx, x, y, size, p.shape);
    }
    ctx.fillStyle = css(p.tones[Number(key[1])] as Palette['ink'], alive ? 0.35 + 0.65 * level : 0.3 * level);
    ctx.fill();
  }
}

// ── orbits ───────────────────────────────────────────────────────────────────

function disc(ctx: Ctx, x: number, y: number, r: number, fill: string) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 7);
  ctx.fillStyle = fill;
  ctx.fill();
}

const unitOf = (o: Orbits) => Math.max(0.75, Math.min(1.9, Math.min(o.w, o.h) / 210));

/** What hardly ever changes: the stars, the lines of the orbits, the glow. The widget keeps it as a picture and paints it again only when the view leans. */
export function drawOrbitsBack(ctx: Ctx, o: Orbits, p: Palette): void {
  const s = system(o);
  const unit = unitOf(o);
  ctx.beginPath();
  for (const star of o.stars) {
    ctx.moveTo(star.x + star.s, star.y);
    ctx.arc(star.x, star.y, star.s, 0, 7);
  }
  ctx.fillStyle = css(p.ink, 0.28);
  ctx.fill();

  for (const pl of o.planets) {
    const rx = pl.r * s.reach;
    ctx.beginPath();
    ctx.ellipse(s.cx, s.cy, rx, rx * s.flat, s.tilt, 0, Math.PI * 2);
    ctx.strokeStyle = css(p.ink, p.shape === 'dot' ? 0.3 : 0.14);
    ctx.lineCap = 'round';
    if (p.shape === 'dot') ctx.setLineDash([0.1, 5]);
    ctx.lineWidth = p.shape === 'dot' ? 1.6 : 1;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  const sun = 11 * unit;
  const glow = ctx.createRadialGradient(s.cx, s.cy, sun * 0.6, s.cx, s.cy, sun * 4.2);
  glow.addColorStop(0, css(p.tones[0], p.shape === 'round' ? 0.4 : 0.16));
  glow.addColorStop(1, css(p.tones[0], 0));
  disc(ctx, s.cx, s.cy, sun * 4.2, glow as unknown as string);
}

export function drawOrbits(ctx: Ctx, o: Orbits, p: Palette): void {
  const s = system(o);
  const unit = unitOf(o);
  for (const pl of o.planets) {
    const rx = pl.r * s.reach;
    // where it has just been
    const tail = Math.min(2.2, speedOf(pl.r) * 6);
    const pieces = 9;
    for (let i = 0; i < pieces; i++) {
      ctx.beginPath();
      ctx.ellipse(s.cx, s.cy, rx, rx * s.flat, s.tilt, pl.at - (tail * (i + 1)) / pieces, pl.at - (tail * i) / pieces);
      ctx.strokeStyle = css(p.tones[pl.tone] as Palette['ink'], 0.7 * (1 - i / pieces) ** 1.6);
      ctx.lineWidth = Math.max(1, pl.size * unit * 0.62 * (1 - i / pieces));
      ctx.lineCap = 'butt';
      ctx.stroke();
    }
  }

  const drawPlanet = (pl: Orbits['planets'][number]) => {
    const { x, y, near } = place(o, pl.r, pl.at);
    const r = pl.size * unit * (1 + near * 0.22);
    const tone = p.tones[pl.tone] as Palette['ink'];
    disc(ctx, x, y, r + 1.5, css(p.card)); // lifts it off its own trail
    disc(ctx, x, y, r, css(tone));
    if (pl.ring) {
      ctx.beginPath();
      ctx.ellipse(x, y, r * 1.95, r * 0.6, -0.4, 0, Math.PI * 2);
      ctx.strokeStyle = css(p.ink, 0.6);
      ctx.lineWidth = Math.max(1, unit);
      ctx.stroke();
    }
    if (pl.moon) {
      const a = o.t * 1.1 + pl.r * 9;
      disc(ctx, x + Math.cos(a) * (r + 5 * unit), y + Math.sin(a) * (r + 5 * unit) * 0.5, Math.max(1, unit * 1.1), css(p.ink, 0.8));
    }
  };
  for (const pl of o.planets) if (Math.sin(pl.at) < 0) drawPlanet(pl);

  const sun = 11 * unit;
  disc(ctx, s.cx, s.cy, sun + Math.sin(o.t * 0.8) * unit * 0.5, css(p.brand));
  if (p.faint) {
    ctx.strokeStyle = css(p.ink);
    ctx.lineWidth = p.shape === 'square' ? 2 : 1;
    ctx.stroke();
  }

  for (const pl of o.planets) if (Math.sin(pl.at) >= 0) drawPlanet(pl);

  for (const c of o.comets) {
    const fade = Math.min(1, (14 - c.age) / 2);
    for (let i = c.xs.length - 2; i >= 0; i--) {
      const k = 1 - i / c.xs.length;
      ctx.beginPath();
      ctx.moveTo(c.xs[i + 1] as number, c.ys[i + 1] as number);
      ctx.lineTo(c.xs[i] as number, c.ys[i] as number);
      ctx.strokeStyle = css(p.ink, 0.75 * k * k * fade);
      ctx.lineWidth = 2.4 * k * unit;
      ctx.stroke();
    }
    disc(ctx, c.x, c.y, 2 * unit, css(p.ink, fade));
  }
}
