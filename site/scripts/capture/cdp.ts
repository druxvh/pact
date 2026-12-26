/** Drives chrome-headless-shell over the DevTools protocol: no window, a throwaway profile, nothing to install (Puppeteer's cached copy is used). */
import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';

/** What goes in and comes out is JSON whose shape depends on the method; a caller names the part it uses. */
type Json = Record<string, unknown>;
type Handler = (params: Json) => void;
type Reply = { id?: number; error?: { message: string; data?: string }; result?: Json; sessionId?: string; method?: string; params?: Json };
export type Rect = { x: number; y: number; width: number; height: number };

function findShell(): string {
  const root = path.join(homedir(), '.cache/puppeteer/chrome-headless-shell');
  const versions = existsSync(root) ? readdirSync(root).sort((a, b) => b.localeCompare(a, undefined, { numeric: true })) : [];
  for (const v of versions) {
    const dir = path.join(root, v);
    const build = v.endsWith('.zip') ? undefined : readdirSync(dir).find((d) => d.startsWith('chrome-headless-shell-'));
    const file = build && path.join(dir, build, 'chrome-headless-shell');
    if (file && existsSync(file)) return file;
  }
  throw new Error(`No chrome-headless-shell in ${root}. Get it with: bunx @puppeteer/browsers install chrome-headless-shell`);
}

export class Browser {
  private id = 0;
  private waits = new Map<number, { ok: (v: Json) => void; fail: (e: Error) => void }>();
  private handlers = new Map<string, Set<Handler>>();
  private constructor(
    private ws: WebSocket,
    private proc: ChildProcess,
    private dir: string,
  ) {
    ws.onmessage = (ev) => {
      const m = JSON.parse(String(ev.data)) as Reply;
      if (!m.id) {
        for (const h of this.handlers.get(`${m.sessionId ?? ''}:${m.method}`) ?? []) h(m.params ?? {});
        return;
      }
      const w = this.waits.get(m.id);
      this.waits.delete(m.id);
      if (m.error) w?.fail(new Error(`${m.error.message} ${m.error.data ?? ''}`));
      else w?.ok(m.result ?? {});
    };
  }

  static async launch(): Promise<Browser> {
    const dir = mkdtempSync(path.join(tmpdir(), 'pact-shots-'));
    const flags = ['--remote-debugging-port=0', `--user-data-dir=${dir}`, '--hide-scrollbars', '--mute-audio', '--force-color-profile=srgb', '--no-first-run'];
    const proc = spawn(findShell(), [...flags, '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', 'about:blank'], {
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    const url = await new Promise<string>((ok, fail) => {
      let said = '';
      const timer = setTimeout(() => fail(new Error(`no DevTools address: ${said}`)), 15_000);
      proc.stderr?.on('data', (d) => {
        said += d;
        const m = /DevTools listening on (ws:\S+)/.exec(said);
        if (!m?.[1]) return;
        clearTimeout(timer);
        ok(m[1]);
      });
    });
    const ws = new WebSocket(url);
    await new Promise<void>((ok, fail) => {
      ws.onopen = () => ok();
      ws.onerror = () => fail(new Error('could not connect to the browser'));
    });
    return new Browser(ws, proc, dir);
  }

  send<T = Json>(method: string, params: Json = {}, sessionId?: string): Promise<T> {
    const id = ++this.id;
    return new Promise<T>((ok, fail) => {
      this.waits.set(id, { ok: (v) => ok(v as T), fail });
      this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }
  on(method: string, h: Handler, sessionId = ''): () => void {
    const key = `${sessionId}:${method}`;
    const set = this.handlers.get(key) ?? new Set<Handler>();
    this.handlers.set(key, set.add(h));
    return () => void set.delete(h);
  }

  async page(o: { width: number; height: number; scale?: number; dark?: boolean; init?: string }): Promise<Page> {
    // its own context per page: pact keeps its settings in localStorage and follows other tabs, so pages must not share one
    const { browserContextId } = await this.send<{ browserContextId: string }>('Target.createBrowserContext');
    const { targetId } = await this.send<{ targetId: string }>('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await this.send<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true });
    const p = new Page(this, sessionId, targetId);
    await p.send('Page.enable');
    await p.send('Runtime.enable');
    await p.send('Emulation.setDeviceMetricsOverride', { width: o.width, height: o.height, deviceScaleFactor: o.scale ?? 2, mobile: false });
    await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: o.dark === false ? 'light' : 'dark' }] });
    if (o.init) await p.send('Page.addScriptToEvaluateOnNewDocument', { source: o.init });
    return p;
  }
  async close(): Promise<void> {
    await this.send('Browser.close').catch(() => {});
    this.ws.close();
    await Bun.sleep(300);
    this.proc.kill();
    rmSync(this.dir, { recursive: true, force: true });
  }
}

export class Page {
  /** Exceptions, console errors and warnings, in the order they came. */
  logs: string[] = [];
  constructor(
    private b: Browser,
    private session: string,
    private target: string,
  ) {
    type Thing = { value?: unknown; description?: string };
    this.on('Runtime.exceptionThrown', (p) => {
      const d = p.exceptionDetails as { text: string; exception?: Thing };
      this.logs.push(`exception ${d.exception?.description ?? d.text}`);
    });
    this.on('Runtime.consoleAPICalled', (p) => {
      if (p.type !== 'error' && p.type !== 'warning') return;
      const said = (p.args as Thing[]).map((a) => a.value ?? a.description ?? '').join(' ');
      this.logs.push(`${p.type} ${said.slice(0, 300)}`);
    });
  }
  on(method: string, h: Handler): () => void {
    return this.b.on(method, h, this.session);
  }
  send<T = Json>(method: string, params: Json = {}): Promise<T> {
    return this.b.send<T>(method, params, this.session);
  }
  async goto(url: string): Promise<void> {
    const loaded = new Promise<void>((ok) => {
      const off = this.on('Page.loadEventFired', () => {
        off();
        ok();
      });
    });
    await this.send('Page.navigate', { url });
    await loaded;
  }
  async eval<T = unknown>(expression: string): Promise<T> {
    const r = await this.send<{ result: { value: T }; exceptionDetails?: { text: string; exception?: { description?: string } } }>('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  }
  async until(condition: string, ms = 20_000): Promise<void> {
    for (const start = Date.now(); Date.now() - start < ms; await Bun.sleep(100)) if (await this.eval(`!!(${condition})`)) return;
    throw new Error(`timed out waiting for ${condition}`);
  }
  /** A picture of the page, or of one part of it. */
  async picture(format: 'png' | 'jpeg', o: { clip?: Rect; quality?: number } = {}): Promise<Buffer> {
    const clip = o.clip ? { ...o.clip, scale: 1 } : undefined;
    const r = await this.send<{ data: string }>('Page.captureScreenshot', { format, quality: o.quality, clip, optimizeForSpeed: format === 'png' });
    return Buffer.from(r.data, 'base64');
  }
  mouse(type: 'mouseMoved' | 'mousePressed' | 'mouseReleased', x: number, y: number, extra: Json = {}): Promise<Json> {
    const still = type === 'mouseMoved';
    return this.send('Input.dispatchMouseEvent', { type, x, y, button: still ? 'none' : 'left', clickCount: still ? 0 : 1, ...extra });
  }
  close(): Promise<Json> {
    return this.b.send('Target.closeTarget', { targetId: this.target });
  }
}
