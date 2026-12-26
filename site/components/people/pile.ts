/**
 * Message bubbles with weight: horizontal pills that fall, stack, squash and can be thrown. Small enough to write by hand, so no physics library is shipped
 * for one scene. Positions are centres, in CSS pixels.
 */
export type Pill = {
  el: HTMLElement;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Half of the straight part, and the radius. */
  a: number;
  r: number;
  m: number;
  squash: number;
  held: boolean;
  /** Seconds until it drops in. */
  wait: number;
  asleep: number;
};

const G = 2300;

export class Pile {
  w = 1;
  h = 1;
  /** Up is negative: 1 = normal weight, 0 = weightless. */
  gravity = 1;
  pointer: { x: number; y: number } | null = null;
  constructor(public pills: Pill[]) {}

  step(dt: number): void {
    const n = 3;
    const s = dt / n;
    for (let i = 0; i < n; i++) this.sub(s);
  }

  private sub(dt: number): void {
    const { pills, w, h } = this;
    for (const p of pills) {
      if (p.wait > 0) {
        p.wait -= dt;
        continue;
      }
      if (p.held) continue;
      p.vy += G * this.gravity * dt;
      p.vx *= 1 - 0.5 * dt;
      p.vy *= 1 - 0.18 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const left = p.a + p.r;
      if (p.x < left) {
        p.x = left;
        p.vx = Math.abs(p.vx) * 0.35;
      } else if (p.x > w - left) {
        p.x = w - left;
        p.vx = -Math.abs(p.vx) * 0.35;
      }
      if (p.y > h - p.r) {
        if (p.vy > 260) p.squash = Math.max(p.squash, Math.min(0.32, p.vy / 5200));
        p.y = h - p.r;
        p.vy = -Math.abs(p.vy) * 0.22;
        p.vx *= 1 - 5 * dt;
      }
    }
    for (let i = 0; i < pills.length; i++) {
      const A = pills[i] as Pill;
      if (A.wait > 0) continue;
      for (let j = i + 1; j < pills.length; j++) {
        const B = pills[j] as Pill;
        if (B.wait > 0) continue;
        const dx = B.x - A.x;
        const flat = Math.max(0, Math.abs(dx) - A.a - B.a) * Math.sign(dx || 1);
        const dy = B.y - A.y;
        const min = A.r + B.r;
        const d2 = flat * flat + dy * dy;
        if (d2 >= min * min) continue;
        const d = Math.sqrt(d2) || 0.01;
        // pills lying across each other still slide off to the side a little
        const nx = flat / d || Math.sign(dx || 1) * 0.04;
        const ny = dy / d;
        const push = (min - d) * 0.5;
        const ka = A.held ? 0 : B.held ? 1 : B.m / (A.m + B.m);
        const kb = B.held ? 0 : A.held ? 1 : A.m / (A.m + B.m);
        A.x -= nx * push * 2 * ka;
        A.y -= ny * push * 2 * ka;
        B.x += nx * push * 2 * kb;
        B.y += ny * push * 2 * kb;
        const rel = (B.vx - A.vx) * nx + (B.vy - A.vy) * ny;
        if (rel < 0) {
          const imp = -rel * 1.16;
          A.vx -= nx * imp * ka;
          A.vy -= ny * imp * ka;
          B.vx += nx * imp * kb;
          B.vy += ny * imp * kb;
          if (-rel > 340) {
            const q = Math.min(0.26, -rel / 5600);
            A.squash = Math.max(A.squash, q);
            B.squash = Math.max(B.squash, q);
          }
          // a little friction, so piles hold
          const tx = -ny;
          const ty = nx;
          const slide = ((B.vx - A.vx) * tx + (B.vy - A.vy) * ty) * 0.06;
          A.vx += tx * slide * ka;
          A.vy += ty * slide * ka;
          B.vx -= tx * slide * kb;
          B.vy -= ty * slide * kb;
        }
      }
      A.squash *= Math.exp(-dt * 9);
    }
  }
}
