/**
 * The hero's wall: about 1,400 empty browser tabs that turn over, card-stunt style, until together they show a real pact tab.
 *
 * Every tile is a thin box. Its front shows one picture (or nothing: a blank tab), its back the next one; when a tile should show something else it does one
 * half turn. Which tiles should show the picture is decided by a wavy border that `reach` moves across the wall (0 = all blank, 1 = all picture), by the
 * pointer (tiles near it turn for a moment), and by a ripple that spreads when the picture changes. `flat` brings the leaning wall square to the screen and
 * closes the gaps, until it is exactly the picture, full bleed.
 */
import { clamp, type GL, lerp, program, rgb, seeded, smooth, uniforms } from '~/lib/gl';

const LAYERS = 8;
const TEX_W = 1280;
const TEX_H = 754;
export const PICTURE_ASPECT = 1440 / 848;
const FLOATS = 6; // per tile: angle, from, to, lift, sideways lean, glow
const FOV = (30 * Math.PI) / 180;
const DIST = 1 / Math.tan(FOV / 2);

const VERT = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in float aFace;
layout(location=2) in vec2 iCell;
layout(location=3) in vec4 iState;
layout(location=4) in vec2 iMore;
uniform mat4 uModel;
uniform vec2 uPlane, uTile;
uniform float uAspect, uGap, uDepth;
out vec2 vLocal;
out vec2 vUv;
flat out float vFace, vLayer;
out float vTurn, vGlow, vAcross, vOut;
void main() {
  float a = iState.x, c = cos(a), s = sin(a);
  vec2 size = uTile * (1.0 - uGap);
  vec3 p = vec3(aPos.xy * size, aPos.z * uDepth);
  p = vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c);
  float ly = iMore.x, cy = cos(ly), sy = sin(ly);
  p = vec3(p.x * cy + p.z * sy, p.y, -p.x * sy + p.z * cy);
  vec2 at = (iCell - 0.5) * vec2(uPlane.x, -uPlane.y);
  p += vec3(at, iState.w);
  vec4 w = uModel * vec4(p, 1.0);
  w.z -= ${DIST.toFixed(6)};
  float n = 0.1, f = 20.0, k = ${DIST.toFixed(6)};
  gl_Position = vec4(w.x * k / uAspect, w.y * k, (w.z * (f + n) + 2.0 * f * n) / (n - f), -w.z);
  float flip = aFace > 0.5 && aFace < 1.5 ? -1.0 : 1.0;
  vLocal = aPos.xy * vec2(1.0, flip);
  vUv = iCell + vec2(aPos.x, -aPos.y * flip) * uTile / uPlane * (1.0 - uGap);
  vFace = aFace;
  vLayer = aFace > 0.5 ? iState.z : iState.y;
  vTurn = a;
  vGlow = iMore.y;
  vAcross = iCell.x;
  vec2 far = abs(iCell - 0.5);
  vOut = step(0.5, max(far.x, far.y));
}`;

const FRAG = `#version 300 es
precision highp float;
precision highp sampler2DArray;
uniform sampler2DArray uPics;
uniform vec3 uBlank, uBlankLine, uEdge;
uniform vec2 uTilePx;
uniform float uRadius, uFlat, uRim, uDim, uTall, uHeight, uClear;
in vec2 vLocal, vUv;
flat in float vFace, vLayer;
in float vTurn, vGlow, vAcross, vOut;
out vec4 o;
float box(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
void main() {
  // the wall melts away under the words: to the left on a wide screen, upwards on a tall one
  float up = gl_FragCoord.y / uHeight;
  float fade = mix(mix(smoothstep(-0.02, 0.5, vAcross), 1.0 - smoothstep(uClear - 0.15, uClear - 0.02, up), uTall), 1.0, uFlat);
  // once flat, only the picture itself is left
  fade *= 1.0 - vOut * uFlat;
  // edges stay dark at rest and flash the brand colour while a tile turns
  if (vFace > 1.5) { o = vec4(mix(uBlankLine * uRim, uEdge, smoothstep(0.05, 0.5, abs(sin(vTurn)))), 1.0) * fade; return; }
  vec2 px = vLocal * uTilePx;
  float d = box(px, uTilePx * 0.5, uRadius);
  float aa = fwidth(d) + 1e-4;
  float cover = mix(1.0 - smoothstep(-aa, 0.0, d), 1.0, uFlat);
  if (cover < 0.004) discard;
  float c = abs(cos(vTurn));
  float shade = mix(uDim, 1.0, c);
  vec3 col;
  if (vLayer < 0.5) {
    // an empty tab: a sheet, a hairline, and one faint little tab with nothing in it
    float line = 1.0 - smoothstep(0.0, aa * 1.2, abs(d + 0.7) - 0.45);
    vec2 q = px - vec2(-uTilePx.x * 0.24, uTilePx.y * 0.285);
    float ear = 1.0 - smoothstep(-0.5, 0.5, box(q, vec2(uTilePx.x * 0.14, uTilePx.y * 0.045), uTilePx.y * 0.045));
    col = mix(uBlank, uBlankLine, max(line, ear * 0.85));
    col = mix(col, uEdge, vGlow * 0.16);
  } else {
    col = texture(uPics, vec3(vUv, vLayer - 1.0)).rgb;
    col += vGlow * 0.05;
  }
  float turning = 1.0 - c;
  col *= shade;
  col += vec3(1.0, 0.94, 0.86) * pow(turning, 3.0) * 0.16 * step(0.5, vLayer);
  float al = cover * fade;
  o = vec4(col * al, al);
}`;

type Vec3 = [number, number, number];

export class FlipWall {
  /** 0 = nothing but blank tabs, 1 = the whole picture. */
  reach = 0;
  /** 0 = leaning, full of gaps; 1 = square to the screen, seamless. */
  flat = 0;
  /** Where the picture ends up when the wall is flat, in CSS pixels of the canvas: all of it (cropped) on a wide screen, the clip's frame on a tall one. */
  rect = { x: 0, y: 0, w: 1, h: 1 };
  /** On a tall screen: how far down the words reach, 0..1. The wall stays below that. */
  words = 0.5;
  /** Pointer in the canvas, 0..1 (null = away). */
  pointer: { x: number; y: number } | null = null;
  private gl: GL;
  private prog: WebGLProgram;
  private u: ReturnType<typeof uniforms>;
  private tex: WebGLTexture;
  private vao: WebGLVertexArrayObject;
  private dynamic: WebGLBuffer;
  private cells: WebGLBuffer;
  private n = 0;
  private state = new Float32Array(0);
  private want = new Uint8Array(0); // the layer a turning tile is heading for
  private heat = new Float32Array(0);
  private jitter = new Float32Array(0);
  private cell = new Float32Array(0);
  private cols = 0;
  private rows = 0;
  private w = 1;
  private h = 1;
  private t = 0;
  private lean: [number, number] = [0, 0];
  private layers: Array<string | null> = Array(LAYERS).fill(null);
  private used: number[] = Array(LAYERS).fill(0);
  private now = 0; // layer + 1 on show
  private before = 0;
  private ripple = { x: 1, y: 0.5, at: -99 };
  private blank: Vec3 = [0.08, 0.075, 0.07];
  private line: Vec3 = [0.17, 0.16, 0.15];
  private rim = 0.35;
  private dim = 0.34;
  private edge: Vec3 = rgb('#ff6b12');

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
    if (!gl) throw new Error('no webgl2');
    this.gl = gl;
    this.prog = program(gl, VERT, FRAG);
    this.u = uniforms(gl, this.prog);
    this.tex = gl.createTexture() as WebGLTexture;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.tex);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 5, gl.RGBA8, TEX_W, TEX_H, LAYERS);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    if (aniso) gl.texParameterf(gl.TEXTURE_2D_ARRAY, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);

    this.vao = gl.createVertexArray() as WebGLVertexArrayObject;
    gl.bindVertexArray(this.vao);
    const box = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, box);
    gl.bufferData(gl.ARRAY_BUFFER, boxMesh(), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 16, 12);
    this.cells = gl.createBuffer() as WebGLBuffer;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cells);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 8, 0);
    gl.vertexAttribDivisor(2, 1);
    this.dynamic = gl.createBuffer() as WebGLBuffer;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.dynamic);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, FLOATS * 4, 0);
    gl.vertexAttribDivisor(3, 1);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 2, gl.FLOAT, false, FLOATS * 4, 16);
    gl.vertexAttribDivisor(4, 1);
    gl.bindVertexArray(null);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  resize(w: number, h: number, dpr: number): void {
    this.w = Math.max(1, w);
    this.h = Math.max(1, h);
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    const tall = this.tall;
    const cols = tall ? 21 : this.w < 1100 ? 26 : 32;
    if (cols !== this.cols) this.build(cols, tall);
  }

  get tall(): boolean {
    return this.w / this.h < 0.95;
  }

  setTheme(dark: boolean): void {
    this.blank = dark ? [0.092, 0.086, 0.081] : [1, 1, 1];
    this.line = dark ? [0.25, 0.235, 0.22] : [0.85, 0.825, 0.8];
    this.rim = dark ? 0.35 : 0.92;
    this.dim = dark ? 0.34 : 0.68;
  }

  /** Puts a decoded picture in a free layer under `key`. */
  add(key: string, bitmap: ImageBitmap): void {
    if (this.layers.includes(key)) return;
    let slot = this.layers.indexOf(null);
    if (slot < 0) {
      // reuse the layer shown longest ago that no tile still shows
      const busy = new Set<number>([this.now - 1, this.before - 1]);
      for (let i = 0; i < this.n; i++) busy.add((this.state[i * FLOATS + 1] as number) - 1).add((this.state[i * FLOATS + 2] as number) - 1);
      slot =
        this.used
          .map((at, i) => ({ at, i }))
          .filter((x) => !busy.has(x.i))
          .sort((a, b) => a.at - b.at)[0]?.i ?? 0;
    }
    this.layers[slot] = key;
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.tex);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, slot, TEX_W, TEX_H, 1, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
  }
  has(key: string): boolean {
    return this.layers.includes(key);
  }

  /** Shows a picture that was added; the change spreads out from (x, y) on the wall, 0..1. */
  show(key: string, x = 1, y = 0.4): void {
    const slot = this.layers.indexOf(key);
    if (slot < 0 || slot + 1 === this.now) return;
    this.before = this.now;
    this.now = slot + 1;
    this.used[slot] = this.t;
    this.ripple = { x, y, at: this.before === 0 ? -99 : this.t };
  }

  /** True while anything is still moving (the caller may stop drawing otherwise). */
  frame(dt: number): boolean {
    const { gl, u } = this;
    this.t += dt;
    const aspect = this.w / this.h;
    const tall = this.tall;
    const flat = smooth(0, 1, this.flat);

    // the picture's plane: exactly its frame on the screen when flat (one unit = half the canvas height)
    const unit = 2 / this.h;
    const pw = this.rect.w * unit;
    const ph = this.rect.h * unit;
    const tw = pw / this.cols;
    const th = ph / this.rows;
    const home: Vec3 = [(this.rect.x + this.rect.w / 2) * unit - aspect, 1 - (this.rect.y + this.rect.h / 2) * unit, 0];

    // the leaning pose
    const px = this.pointer ? this.pointer.x - 0.5 : 0;
    const py = this.pointer ? this.pointer.y - 0.5 : 0;
    this.lean[0] += (px - this.lean[0]) * Math.min(1, dt * 2.4);
    this.lean[1] += (py - this.lean[1]) * Math.min(1, dt * 2.4);
    const k = 1 - flat;
    const drift = Math.sin(this.t * 0.21) * 0.018;
    const ry = k * ((tall ? -0.3 : -0.52) + this.lean[0] * 0.1 + drift);
    const rx = k * ((tall ? -0.34 : -0.2) + this.lean[1] * 0.07);
    const rz = k * (tall ? 0.06 : 0.075);
    const scale = lerp(tall ? 1.34 : 1.12, 1, flat);
    const away: Vec3 = tall ? [aspect * 0.1, home[1] + 0.02, 0.06] : [aspect * 0.3, home[1] - 0.05, 0.12];
    const move: Vec3 = [lerp(away[0], home[0], flat), lerp(away[1], home[1], flat), lerp(away[2], home[2], flat)];
    const model = compose(rx, ry, rz, scale, move);

    const active = this.simulate(dt, model, aspect, [pw, ph], tw, th, flat, tall);

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    // biome-ignore lint/correctness/useHookAtTopLevel: WebGL's useProgram, not a React hook
    gl.useProgram(this.prog);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.dynamic);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.state);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.tex);
    gl.uniformMatrix4fv(u('uModel'), false, model);
    gl.uniform2f(u('uPlane'), pw, ph);
    gl.uniform2f(u('uTile'), tw, th);
    gl.uniform1f(u('uAspect'), aspect);
    gl.uniform1f(u('uGap'), 0.1 * k);
    gl.uniform1f(u('uDepth'), Math.max(0.0005, 0.02 * k));
    gl.uniform3fv(u('uBlank'), this.blank);
    gl.uniform3fv(u('uBlankLine'), this.line);
    gl.uniform3fv(u('uEdge'), this.edge);
    const cssTile = (th / 2) * this.h;
    gl.uniform2f(u('uTilePx'), (tw / th) * cssTile * (1 - 0.1 * k), cssTile * (1 - 0.1 * k));
    gl.uniform1f(u('uRadius'), cssTile * 0.17 * k);
    gl.uniform1f(u('uFlat'), flat);
    gl.uniform1f(u('uTall'), tall ? 1 : 0);
    gl.uniform1f(u('uHeight'), this.canvas.height);
    gl.uniform1f(u('uClear'), 1 - this.words);
    gl.uniform1f(u('uRim'), this.rim);
    gl.uniform1f(u('uDim'), this.dim);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, this.n);
    gl.bindVertexArray(null);
    return active || k > 0;
  }

  private simulate(dt: number, model: Float32Array, aspect: number, plane: [number, number], tw: number, th: number, flat: number, tall: boolean): boolean {
    const hit = this.pointer && flat < 0.9 ? toPlane(model, (this.pointer.x * 2 - 1) * aspect, 1 - this.pointer.y * 2) : null;
    const S = this.state;
    const t = this.t;
    let busy = false;
    const reach = this.reach;
    const cool = Math.exp(-dt / 0.55);
    const rip = this.ripple;
    const since = (t - rip.at) * 1.15;
    for (let i = 0; i < this.n; i++) {
      const o = i * FLOATS;
      const cu = this.cell[i * 2] as number;
      const cv = this.cell[i * 2 + 1] as number;
      const j = this.jitter[i] as number;
      let heat = (this.heat[i] as number) * cool;
      let leanTo = 0;
      if (hit) {
        const dx = (cu - 0.5) * plane[0] - hit[0];
        const dy = -(cv - 0.5) * plane[1] - hit[1];
        const d = Math.hypot(dx, dy) / (th * 3.1);
        if (d < 1) {
          const push = (1 - d) ** 1.5;
          heat = Math.max(heat, push);
          leanTo = clamp(dx / (tw * 3), -1, 1) * push * 0.5;
        }
      }
      this.heat[i] = heat;

      // which side of the border is this tile on?
      const wave = 0.05 * Math.sin(cv * 7.3 + t * 0.7) + 0.032 * Math.sin(cv * 17 - t * 1.1 + 2) + (j - 0.5) * 0.12;
      const border = 1.5 - reach * 1.95;
      // (on a tall screen the wall is much taller than the picture: above and below it the tabs stay empty)
      const inside = cu + wave > border && (!tall || (cv > 0 && cv < 1 && cu > 0 && cu < 1));
      const late = Math.hypot((cu - rip.x) * PICTURE_ASPECT, cv - rip.y) + j * 0.14;
      const picture = since > late ? this.now : this.before || this.now;
      const target = this.now === 0 ? 0 : inside || (heat > 0.42 && flat < 0.5 && !tall && cu > 0.36) ? picture : 0;

      let a = S[o] as number;
      if (a === 0) {
        if (target !== (S[o + 1] as number)) {
          this.want[i] = target;
          S[o + 2] = target;
          a = 0.0001;
        }
      }
      if (a > 0) {
        busy = true;
        // quick through the middle, soft at both ends
        const v = 2.2 + 9.5 * Math.sin(Math.min(Math.PI, a));
        a += v * dt * (0.85 + j * 0.4);
        if (a >= Math.PI) {
          a = 0;
          S[o + 1] = this.want[i] as number;
          S[o + 2] = S[o + 1] as number;
        }
      }
      S[o] = a;
      const up = Math.sin(a) * th * 0.75 + heat * th * 0.55 * (1 - flat);
      S[o + 3] = up;
      S[o + 4] = lerp(S[o + 4] as number, leanTo * (1 - flat), Math.min(1, dt * 9));
      S[o + 5] = heat * (1 - flat);
      if (heat > 0.01) busy = true;
    }
    return busy || since < 2.6;
  }

  private build(cols: number, tall: boolean): void {
    const rows = Math.round((cols / PICTURE_ASPECT) * 1.42);
    this.cols = cols;
    this.rows = rows;
    // blank tiles beyond the picture's edges, so the leaning wall runs out of the frame
    const padX = Math.round(cols * 0.34);
    const padY = Math.round(rows * (tall ? 1.15 : 0.34));
    const list: number[] = [];
    for (let y = -padY; y < rows + padY; y++) for (let x = -padX; x < cols + padX; x++) list.push((x + 0.5) / cols, (y + 0.5) / rows);
    this.cell = new Float32Array(list);
    this.n = list.length / 2;
    this.state = new Float32Array(this.n * FLOATS);
    this.want = new Uint8Array(this.n);
    this.heat = new Float32Array(this.n);
    const r = seeded(7);
    this.jitter = Float32Array.from({ length: this.n }, r);
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cells);
    gl.bufferData(gl.ARRAY_BUFFER, this.cell, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.dynamic);
    gl.bufferData(gl.ARRAY_BUFFER, this.state.byteLength, gl.DYNAMIC_DRAW);
  }

  /** Jump every tile to where it is going (reduced motion, or a page restored half way down). */
  settle(): void {
    this.ripple.at = -99;
    for (let i = 0; i < 40; i++) this.simulate(1 / 20, compose(0, 0, 0, 1, [0, 0, 0]), this.w / this.h, [2, 2], 1, 1, 0, this.tall);
  }

  dispose(): void {
    const { gl } = this;
    gl.deleteTexture(this.tex);
    gl.deleteProgram(this.prog);
    gl.deleteBuffer(this.cells);
    gl.deleteBuffer(this.dynamic);
    gl.deleteVertexArray(this.vao);
    // (the context itself is left to the canvas: React mounts twice in development, and a context that was thrown away can't be had again)
  }
}

/** 36 vertices: x, y, z, face (0 front, 1 back, 2 edge). */
function boxMesh(): Float32Array {
  const v: number[] = [];
  const quad = (a: Vec3, b: Vec3, c: Vec3, d: Vec3, f: number) => {
    for (const p of [a, b, c, a, c, d]) v.push(...p, f);
  };
  const h = 0.5;
  quad([-h, -h, h], [h, -h, h], [h, h, h], [-h, h, h], 0);
  quad([h, -h, -h], [-h, -h, -h], [-h, h, -h], [h, h, -h], 1);
  quad([-h, h, h], [h, h, h], [h, h, -h], [-h, h, -h], 2);
  quad([-h, -h, -h], [h, -h, -h], [h, -h, h], [-h, -h, h], 2);
  quad([h, -h, h], [h, -h, -h], [h, h, -h], [h, h, h], 2);
  quad([-h, -h, -h], [-h, -h, h], [-h, h, h], [-h, h, -h], 2);
  return new Float32Array(v);
}

/** Rotation z·y·x, uniform scale, then a move; column-major. */
function compose(rx: number, ry: number, rz: number, s: number, m: Vec3): Float32Array {
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(rx), Math.sin(rx), Math.cos(ry), Math.sin(ry), Math.cos(rz), Math.sin(rz)];
  return new Float32Array([
    s * cy * cz,
    s * cy * sz,
    s * -sy,
    0,
    s * (sx * sy * cz - cx * sz),
    s * (sx * sy * sz + cx * cz),
    s * sx * cy,
    0,
    s * (cx * sy * cz + sx * sz),
    s * (cx * sy * sz - sx * cz),
    s * cx * cy,
    0,
    m[0],
    m[1],
    m[2],
    1,
  ]);
}

/** Where a ray through the screen point (x in −aspect…aspect, y in −1…1) meets the wall, in the wall's own coordinates. */
function toPlane(m: Float32Array, x: number, y: number): [number, number] | null {
  const s2 = (m[0] as number) ** 2 + (m[1] as number) ** 2 + (m[2] as number) ** 2;
  const inv = (vx: number, vy: number, vz: number): Vec3 => [
    ((m[0] as number) * vx + (m[1] as number) * vy + (m[2] as number) * vz) / s2,
    ((m[4] as number) * vx + (m[5] as number) * vy + (m[6] as number) * vz) / s2,
    ((m[8] as number) * vx + (m[9] as number) * vy + (m[10] as number) * vz) / s2,
  ];
  const o = inv(-(m[12] as number), -(m[13] as number), DIST - (m[14] as number));
  const d = inv(x, y, -DIST);
  if (Math.abs(d[2]) < 1e-5) return null;
  const k = -o[2] / d[2];
  return k > 0 ? [o[0] + d[0] * k, o[1] + d[1] * k] : null;
}
