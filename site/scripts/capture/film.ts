/** Records the harness one frame at a time (see vtime.js) with a drawn cursor, so a clip is as smooth as its frame rate whatever the machine is doing. */
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import type { Browser, Page, Rect } from './cdp';

export const HARNESS = 'http://localhost:3012/site/scripts/capture/harness.html';
/** Thursday 14 January 2027, 10:24 — every picture shows the same moment unless a shot says otherwise. */
export const MOMENT: Moment = [2027, 1, 14, 10, 24];
export type Moment = [number, number, number, number, number];
const VTIME = readFileSync(path.join(import.meta.dirname, 'vtime.js'), 'utf8');

export const initScript = ([y, mo, d, h, mi]: Moment = MOMENT): string =>
  `window.__T0 = new Date(${y}, ${mo - 1}, ${d}, ${h}, ${mi}, 20).getTime(); try { localStorage.clear(); } catch {}\n${VTIME}`;

const CURSOR = `(() => {
  const c = document.createElement('div');
  c.id = '__cursor';
  c.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;width:24px;height:24px;will-change:transform;filter:drop-shadow(0 1px 2px rgb(0 0 0/.45))';
  c.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24"><path d="M5 2.5v16.2l4.3-4 2.7 6.3 2.9-1.2-2.7-6.2 5.9-.4z" fill="#111" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>';
  document.documentElement.append(c);
  window.__cursorAt = (x, y, down) => { c.style.transform = 'translate(' + (x - 5) + 'px,' + (y - 2) + 'px) scale(' + (down ? 0.86 : 1) + ')'; };
})()`;

const ease = (k: number) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);

export class Film {
  x = 0;
  y = 0;
  n = 0;
  down = false;
  /** Photograph only this part of the page. */
  clip?: Rect;
  private constructor(
    public p: Page,
    public dir: string,
    public fps: number,
    private cursor: boolean,
  ) {}

  static async open(
    b: Browser,
    dir: string,
    o: {
      url: string;
      width: number;
      height: number;
      scale: number;
      fps?: number;
      settle?: number;
      cursor?: boolean;
      at?: [number, number];
      moment?: Moment;
      ready?: string;
    },
  ): Promise<Film> {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const p = await b.page({ width: o.width, height: o.height, scale: o.scale, dark: true, init: initScript(o.moment) });
    await p.goto(o.url);
    if (o.ready) await p.until(o.ready);
    await Bun.sleep(o.settle ?? 2600);
    const f = new Film(p, dir, o.fps ?? 30, o.cursor !== false);
    if (f.cursor) await p.eval(CURSOR);
    [f.x, f.y] = o.at ?? [o.width / 2, o.height * 0.82];
    await p.eval('window.__film.freeze()');
    if (f.cursor) await p.eval(`window.__cursorAt(${f.x}, ${f.y}, false)`);
    await f.p.mouse('mouseMoved', f.x, f.y);
    return f;
  }

  async frame() {
    await this.p.eval(
      `(async () => { ${this.cursor ? `window.__cursorAt(${this.x}, ${this.y}, ${this.down});` : ''} await window.__film.step(${1000 / this.fps}); })()`,
    );
    this.n += 1;
    await Bun.write(path.join(this.dir, `${String(this.n).padStart(5, '0')}.jpg`), await this.p.picture('jpeg', { clip: this.clip, quality: 94 }));
  }
  async wait(ms: number) {
    for (let i = 0; i < Math.round((ms / 1000) * this.fps); i++) await this.frame();
  }
  /** Glide to a point (or to the middle of the first element `find` returns), with a little arc so it doesn't look like a robot. */
  async move(to: [number, number] | string, ms = 600) {
    const [tx, ty] = typeof to === 'string' ? await this.at(to) : to;
    const [sx, sy] = [this.x, this.y];
    const steps = Math.max(1, Math.round((ms / 1000) * this.fps));
    const bend = Math.min(40, Math.hypot(tx - sx, ty - sy) * 0.08);
    for (let i = 1; i <= steps; i++) {
      const k = ease(i / steps);
      this.x = sx + (tx - sx) * k;
      this.y = sy + (ty - sy) * k - Math.sin(Math.PI * k) * bend;
      await this.p.mouse('mouseMoved', this.x, this.y, this.down ? { button: 'left', buttons: 1 } : {});
      await this.frame();
    }
  }
  async press() {
    this.down = true;
    await this.p.mouse('mousePressed', this.x, this.y, { buttons: 1 });
    await this.frame();
  }
  async release() {
    this.down = false;
    await this.p.mouse('mouseReleased', this.x, this.y);
    await this.frame();
  }
  async click() {
    await this.press();
    await this.frame();
    await this.release();
  }
  async type(text: string, msPerChar = 70) {
    for (const c of text) {
      await this.p.send('Input.insertText', { text: c });
      await this.wait(msPerChar);
    }
  }
  async key(key: string, code = key, vk = 0) {
    await this.p.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk });
    await this.p.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk });
    await this.frame();
  }
  /** Centre of an element: a CSS selector, or `text=…` for the smallest visible element with exactly that text. */
  async at(q: string): Promise<[number, number]> {
    const r = await this.p.eval<[number, number] | null>(`(() => {
      const q = ${JSON.stringify(q)};
      let el = null;
      if (q.startsWith('text=')) {
        const want = q.slice(5);
        const all = [...document.querySelectorAll('body *')].filter((e) => e.offsetParent !== null && (e.textContent || '').trim() === want);
        el = all.sort((a, b) => a.getBoundingClientRect().width * a.getBoundingClientRect().height - b.getBoundingClientRect().width * b.getBoundingClientRect().height)[0];
      } else el = [...document.querySelectorAll(q)].find((e) => e.offsetWidth > 0);
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return [b.x + b.width / 2, b.y + b.height / 2];
    })()`);
    if (!r) throw new Error(`nothing matches ${q}`);
    return r;
  }
}
