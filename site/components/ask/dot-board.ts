/**
 * A wall of LEDs (one GL point each). It holds a question in small letters and its answer as big as it will go; dots light up in a wave from the left,
 * swell under the pointer, and a ring runs out across the board when an answer lands.
 */
import { clamp, type GL, program, rgb, seeded, uniforms } from '~/lib/gl';
import { drawText, measure } from './dot-font';

const FLOATS = 4; // level, role (0 question … 1 answer), swell, seed

const VERT = `#version 300 es
layout(location=0) in vec2 aAt;
layout(location=1) in vec4 aDot;
uniform vec2 uSize;
uniform float uPitch, uTime;
out float vLevel, vRole, vSwell;
out float vScale;
void main() {
  float breathe = 0.5 + 0.5 * sin(aAt.x * 0.0061 + aAt.y * 0.0093 + uTime * 0.55 + sin(aAt.y * 0.004 - uTime * 0.23) * 2.0);
  vLevel = aDot.x;
  vRole = aDot.y;
  vSwell = aDot.z + breathe * 0.12;
  vScale = 2.6;
  gl_Position = vec4(aAt / uSize * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);
  gl_PointSize = uPitch * vScale;
}`;
const FRAG = `#version 300 es
precision highp float;
uniform vec3 uOff, uAsk, uAnswer;
uniform float uGlow, uPitch;
in float vLevel, vRole, vSwell, vScale;
out vec4 o;
void main() {
  float d = length(gl_PointCoord - 0.5) * vScale; // in pitches
  float aa = 1.3 / uPitch;
  float r = mix(0.12 + 0.17 * clamp(vSwell, 0.0, 1.0), 0.41, vLevel);
  float disc = 1.0 - smoothstep(r - aa, r + aa * 0.5, d);
  vec3 lit = mix(uAsk, uAnswer, vRole);
  vec3 col = mix(uOff * (1.0 + vSwell * 0.9), lit, vLevel);
  float halo = uGlow * vLevel * exp(-d * d * 3.4) * 0.5;
  vec3 c = col * disc + lit * halo * (1.0 - disc);
  float a = max(disc, halo);
  if (a < 0.003) discard;
  o = vec4(c, a);
}`;

export type Look = { off: string; ask: string; answer: string; glow: number };

export class DotBoard {
  pointer: { x: number; y: number } | null = null;
  private gl: GL;
  private prog: WebGLProgram;
  private u: ReturnType<typeof uniforms>;
  private vao: WebGLVertexArrayObject;
  private place: WebGLBuffer;
  private live: WebGLBuffer;
  private cols = 0;
  private rows = 0;
  private pitch = 16;
  private w = 1;
  private h = 1;
  private dots = new Float32Array(0);
  private goal = new Uint8Array(0); // 0 off, 1 question, 2 answer
  private wait = new Float32Array(0);
  private t = 0;
  private ring = -9;
  private look: Look = { off: '#331013', ask: '#ffffff', answer: '#ff2a33', glow: 1 };
  private said: [string, string] = ['', ''];
  /** The part of the board text may use, in fractions of its height. */
  private area: [number, number] = [0.05, 0.66];

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true });
    if (!gl) throw new Error('no webgl2');
    this.gl = gl;
    this.prog = program(gl, VERT, FRAG);
    this.u = uniforms(gl, this.prog);
    this.vao = gl.createVertexArray() as WebGLVertexArrayObject;
    gl.bindVertexArray(this.vao);
    this.place = gl.createBuffer() as WebGLBuffer;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.place);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.live = gl.createBuffer() as WebGLBuffer;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.live);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  setLook(look: Look): void {
    this.look = look;
  }
  setArea(from: number, to: number): void {
    this.area = [from, to];
    this.write(...this.said, true);
  }

  resize(w: number, h: number, dpr: number): void {
    this.w = w;
    this.h = h;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    const pitch = clamp(w / 92, 6.6, 22);
    const cols = Math.ceil(w / pitch) + 1;
    const rows = Math.ceil(h / pitch) + 1;
    if (cols === this.cols && rows === this.rows && pitch === this.pitch) return;
    this.pitch = pitch;
    this.cols = cols;
    this.rows = rows;
    const n = cols * rows;
    const at = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      at[i * 2] = ((i % cols) + 0.5) * pitch;
      at[i * 2 + 1] = (Math.floor(i / cols) + 0.5) * pitch;
    }
    this.dots = new Float32Array(n * FLOATS);
    this.goal = new Uint8Array(n);
    this.wait = new Float32Array(n);
    const r = seeded(11);
    for (let i = 0; i < n; i++) this.dots[i * FLOATS + 3] = r();
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.place);
    gl.bufferData(gl.ARRAY_BUFFER, at, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.live);
    gl.bufferData(gl.ARRAY_BUFFER, this.dots.byteLength, gl.DYNAMIC_DRAW);
    this.write(...this.said, true);
  }

  /** Puts a question and an answer on the board. `now` skips the wave. */
  write(ask: string, answer: string, now = false): void {
    const fresh = answer !== '' && answer !== this.said[1];
    this.said = [ask, answer];
    const { cols, rows } = this;
    if (!cols) return;
    const next = new Uint8Array(cols * rows);
    const put = (role: number) => (c: number, r: number) => {
      if (c >= 0 && c < cols && r >= 0 && r < rows) next[r * cols + c] = role;
    };
    const left = Math.max(2, Math.round((cols * 0.046 * 92) / 92));
    const room = cols - left * 2;
    const top = Math.round(rows * this.area[0]);
    const bottom = Math.round(rows * this.area[1]);
    // the question: as much of its end as fits, the way a full search box shows it
    let q = ask;
    while (q.length > 1 && measure(q) > room) q = q.slice(1);
    drawText(q, left, top, 1, put(1));
    // the answer: the biggest size that fits, on two lines if it must
    const height = bottom - top - 11;
    let lines = [answer];
    let size = 0;
    for (let s = Math.max(1, Math.floor(height / 7)); s >= 1 && !size; s--) if (measure(answer) * s <= room) size = s;
    if (answer && !size) {
      size = 1;
      lines = [];
      let line = '';
      for (const ch of answer) {
        if (measure(line + ch) > room) {
          lines.push(line);
          line = '';
        }
        line += ch;
      }
      lines.push(line);
      lines = lines.slice(0, Math.max(1, Math.floor(height / 9)));
    }
    lines.forEach((l, i) => {
      drawText(l, left, top + 11 + i * 9 * size, size, put(2));
    });
    for (let i = 0; i < next.length; i++) {
      if (next[i] === this.goal[i]) continue;
      this.goal[i] = next[i] as number;
      const seed = this.dots[i * FLOATS + 3] as number;
      this.wait[i] = now ? 0 : ((i % cols) / cols) * 0.34 + seed * 0.12;
      if (now) this.dots[i * FLOATS] = next[i] ? 1 : 0;
      if (now && next[i]) this.dots[i * FLOATS + 1] = next[i] === 2 ? 1 : 0;
    }
    if (fresh && !now) this.ring = this.t + 0.18;
  }

  /** `still`: everything at its final brightness, nothing breathing. */
  frame(dt: number, still = false): void {
    this.t += dt;
    if (still) {
      for (let i = 0; i < this.goal.length; i++) {
        const o = i * FLOATS;
        this.wait[i] = 0;
        this.dots[o] = this.goal[i] ? 1 : 0;
        this.dots[o + 1] = this.goal[i] === 2 ? 1 : 0;
        this.dots[o + 2] = 0;
      }
      this.ring = -9;
    }
    const { dots, goal, wait, cols, pitch, t } = this;
    const p = this.pointer;
    const ring = still ? -1 : (t - this.ring) * 1500;
    const [ox, oy] = [this.w * 0.2, this.h * (this.area[0] + this.area[1]) * 0.5];
    const fall = Math.exp(-dt / 0.42);
    for (let i = 0; i < goal.length; i++) {
      const o = i * FLOATS;
      const x = ((i % cols) + 0.5) * pitch;
      const y = (Math.floor(i / cols) + 0.5) * pitch;
      const w = wait[i] as number;
      if (w > 0) wait[i] = w - dt;
      else {
        const want = goal[i] ? 1 : 0;
        const now = dots[o] as number;
        // on with a snap, off with a little afterglow
        dots[o] = now + (want - now) * Math.min(1, dt * (want ? 17 : 8));
        if (want) dots[o + 1] = (dots[o + 1] as number) + ((goal[i] === 2 ? 1 : 0) - (dots[o + 1] as number)) * Math.min(1, dt * 20);
      }
      let swell = (dots[o + 2] as number) * fall;
      if (p) {
        const d = Math.hypot(x - p.x, y - p.y) / (pitch * 7);
        if (d < 1) swell = Math.max(swell, (1 - d) ** 1.4);
      }
      if (ring > 0 && ring < 2600) {
        const d = Math.abs(Math.hypot(x - ox, (y - oy) * 1.1) - ring);
        if (d < pitch * 4) swell = Math.max(swell, (1 - d / (pitch * 4)) * 0.8 * (1 - ring / 2600));
      }
      dots[o + 2] = swell;
    }
    const { gl, u } = this;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    // biome-ignore lint/correctness/useHookAtTopLevel: WebGL's useProgram, not a React hook
    gl.useProgram(this.prog);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.live);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, dots);
    gl.uniform2f(u('uSize'), this.w, this.h);
    gl.uniform1f(u('uPitch'), pitch * (this.canvas.width / this.w));
    gl.uniform1f(u('uTime'), still ? 0 : t);
    gl.uniform1f(u('uGlow'), this.look.glow);
    gl.uniform3fv(u('uOff'), rgb(this.look.off));
    gl.uniform3fv(u('uAsk'), rgb(this.look.ask));
    gl.uniform3fv(u('uAnswer'), rgb(this.look.answer));
    gl.drawArrays(gl.POINTS, 0, goal.length);
    gl.bindVertexArray(null);
  }

  dispose(): void {
    const { gl } = this;
    gl.deleteProgram(this.prog);
    gl.deleteBuffer(this.place);
    gl.deleteBuffer(this.live);
    gl.deleteVertexArray(this.vao);
  }
}
