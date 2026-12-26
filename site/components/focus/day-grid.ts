/**
 * Today as 1,440 squares, one per minute, read like text from midnight. The minutes that are gone are burnt; the rest are still yellow. Twenty-five of them can
 * be lifted out of the grid and stacked into a 5 × 5 block (a focus session), which then burns down square by square.
 */
import { clamp, lerp, seeded } from '~/lib/gl';

export type GridLook = { left: string; leftLine: string | null; gone: string; hot: string; ember: string };
type Spark = { x: number; y: number; vx: number; vy: number; life: number; size: number };

const DAY = 1440;
export const TAKE = 25;
const PAIRS: Array<[number, number]> = [
  [60, 24],
  [48, 30],
  [45, 32],
  [40, 36],
  [36, 40],
  [32, 45],
  [30, 48],
  [24, 60],
  [20, 72],
];
const outCubic = (k: number) => 1 - (1 - k) ** 3;
const inOut = (k: number) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);

export class DayGrid {
  /** Minutes burnt so far (runs up to the time of day). */
  burnt = 0;
  /** 0 = the 25 are in the grid, 1 = stacked in the block. */
  gather = 0;
  /** How many of the 25 have burnt (0 … 25, fractions allowed). */
  spent = 0;
  /** 1 = the grid as it is, 0 = faded back. */
  fade = 1;
  /** The block's place on the canvas, in CSS pixels. */
  block = { x: 0, y: 0, size: 0 };
  private ctx: CanvasRenderingContext2D;
  private w = 1;
  private h = 1;
  private cols = 48;
  private rows = 30;
  private t = 0;
  private sparks: Spark[] = [];
  private rand = seeded(5);
  private order = Array.from({ length: TAKE }, (_, i) => i);
  private look: GridLook = { left: '#f5c400', leftLine: null, gone: '#1b1b18', hot: '#fff3b0', ember: '#ff8a1f' };

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    for (let i = TAKE - 1; i > 0; i--) {
      const j = Math.floor(this.rand() * (i + 1));
      [this.order[i], this.order[j]] = [this.order[j] as number, this.order[i] as number];
    }
  }
  setLook(look: GridLook): void {
    this.look = look;
  }
  resize(w: number, h: number, dpr: number): void {
    this.w = w;
    this.h = h;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // the pair of factors of 1,440 that gives the squarest squares
    let best = Number.POSITIVE_INFINITY;
    for (const [c, r] of PAIRS) {
      const off = Math.abs(Math.log(w / c / (h / r)));
      if (off < best) {
        best = off;
        this.cols = c;
        this.rows = r;
      }
    }
  }
  private cell(i: number): [number, number, number, number] {
    const cw = this.w / this.cols;
    const ch = this.h / this.rows;
    return [(i % this.cols) * cw, Math.floor(i / this.cols) * ch, cw, ch];
  }

  /** `still`: no blinking, no sparks. */
  frame(dt: number, still = false): void {
    this.t += still ? 0 : dt;
    const { ctx, look, w, h } = this;
    ctx.clearRect(0, 0, w, h);
    const now = this.burnt;
    const head = Math.floor(now);
    const cw = w / this.cols;
    const ch = h / this.rows;
    const gap = Math.max(1.5, Math.min(cw, ch) * 0.13);
    const lift = Math.min(DAY - TAKE, head + 1);
    ctx.globalAlpha = lerp(0.24, 1, this.fade);

    // burnt
    ctx.fillStyle = look.gone;
    for (let i = 0; i < head && i < DAY; i++) {
      const [x, y] = this.cell(i);
      ctx.fillRect(x + gap / 2, y + gap / 2, cw - gap, ch - gap);
    }
    // still there
    ctx.fillStyle = look.left;
    ctx.strokeStyle = look.leftLine ?? look.left;
    ctx.lineWidth = Math.max(1, gap * 0.4);
    for (let i = head; i < DAY; i++) {
      if (this.gather > 0 && i >= lift && i < lift + TAKE) continue;
      const [x, y] = this.cell(i);
      if (look.leftLine) ctx.strokeRect(x + gap / 2 + ctx.lineWidth / 2, y + gap / 2 + ctx.lineWidth / 2, cw - gap - ctx.lineWidth, ch - gap - ctx.lineWidth);
      else ctx.fillRect(x + gap / 2, y + gap / 2, cw - gap, ch - gap);
    }
    // the minute you are in, and a few still glowing behind it
    for (let k = 0; k < 26 && head - k >= 0; k++) {
      const [x, y] = this.cell(head - k);
      const heat = (1 - k / 26) ** 2;
      const beat = k === 0 && !still ? 0.55 + 0.45 * Math.sin(this.t * 6.3) : 1;
      ctx.globalAlpha = lerp(0.24, 1, this.fade) * heat * beat;
      ctx.fillStyle = k < 3 ? look.hot : look.ember;
      ctx.fillRect(x + gap / 2, y + gap / 2, cw - gap, ch - gap);
    }
    if (!still) this.drawSparks(dt, head, cw, ch);
    ctx.globalAlpha = 1;
    if (this.gather > 0) this.drawBlock(lift, cw, ch, gap);
  }

  private drawBlock(lift: number, cw: number, ch: number, gap: number): void {
    const { ctx, look, block } = this;
    const step = block.size / 5;
    const g = step * 0.1;
    for (let k = 0; k < TAKE; k++) {
      // each square leaves a little after the last and arrives in its own seat
      const seat = this.order[k] as number;
      const p = clamp((this.gather - (k / TAKE) * 0.45) / 0.55, 0, 1);
      const e = inOut(p);
      const [gx, gy] = this.cell(lift + k);
      const x = lerp(gx + gap / 2, block.x + (seat % 5) * step + g / 2, e);
      const arc = Math.sin(p * Math.PI) * -this.h * (0.1 + (k % 5) * 0.022);
      const y = lerp(gy + gap / 2, block.y + Math.floor(seat / 5) * step + g / 2, e) + arc;
      const sw = lerp(cw - gap, step - g, e);
      const sh = lerp(ch - gap, step - g, e);
      const spent = clamp(this.spent - seat, 0, 1);
      const spin = Math.sin(p * Math.PI) * (k % 2 ? 1 : -1) * 0.9;
      ctx.save();
      ctx.translate(x + sw / 2, y + sh / 2);
      ctx.rotate(spin);
      // printed-plate shadow, then the square; a burning one shrinks to ash from the top down
      if (p > 0.6) {
        ctx.fillStyle = look.gone;
        ctx.globalAlpha = (p - 0.6) / 0.4;
        ctx.fillRect(-sw / 2 + step * 0.07, -sh / 2 + step * 0.07, sw, sh);
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = look.leftLine ? '#fff7d1' : look.left;
      ctx.fillRect(-sw / 2, -sh / 2, sw, sh);
      if (look.leftLine) {
        ctx.strokeStyle = look.leftLine;
        ctx.lineWidth = 2;
        ctx.strokeRect(-sw / 2 + 1, -sh / 2 + 1, sw - 2, sh - 2);
      }
      if (spent > 0) {
        const cut = sh * outCubic(spent);
        ctx.fillStyle = look.gone;
        ctx.fillRect(-sw / 2 - 0.5, -sh / 2 - 0.5, sw + 1, cut + 1);
        if (spent < 1) {
          ctx.fillStyle = look.ember;
          ctx.fillRect(-sw / 2, -sh / 2 + cut - 3, sw, 6);
        }
      }
      ctx.restore();
    }
  }

  private drawSparks(dt: number, head: number, cw: number, ch: number): void {
    const { ctx, look } = this;
    if (head > 0 && head < DAY && this.sparks.length < 46 && this.rand() < dt * 26) {
      const [x, y] = this.cell(head - Math.floor(this.rand() * Math.min(head, 18)));
      this.sparks.push({
        x: x + cw * this.rand(),
        y,
        vx: (this.rand() - 0.4) * 26,
        vy: -30 - this.rand() * 70,
        life: 1,
        size: Math.max(2, ch * 0.09 * (1 + this.rand())),
      });
    }
    ctx.fillStyle = look.ember;
    this.sparks = this.sparks.filter((s) => {
      s.life -= dt * 0.62;
      s.x += (s.vx + Math.sin(this.t * 3 + s.y * 0.05) * 16) * dt;
      s.y += s.vy * dt;
      if (s.life <= 0) return false;
      ctx.globalAlpha = lerp(0.24, 1, this.fade) * s.life;
      ctx.fillRect(s.x, s.y, s.size, s.size);
      return true;
    });
  }
}
