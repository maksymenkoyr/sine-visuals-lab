/**
 * Soap Film's fluid: the flow of a film that is stirred, punched and torn, and
 * the film carried by it.
 *
 * The method is stable fluids (Stam 1999): carry the velocity along itself,
 * add the forces, then take out its divergence with a pressure solved by
 * Jacobi steps. Velocity is in film heights per second, y up, on a coarse grid.
 * It has passes of its own instead of fluidSim.ts's because the film acts on
 * the flow: at every point thick film sinks and thin film rises, and
 * fluidSim.ts takes its forces only as a list of round splats; its dye also
 * only fades and is only ever added to, while here it is pulled to a level,
 * torn to nothing and laid anew.
 *
 * The film texture, on a finer grid:
 *   r  place: where the parcel belongs, 0 top to 1 bottom (film.ts), kept as
 *      how far that is from the height it is at (`+ 1.0 - uv.y` to read it).
 *      Half floats are far finer near 0: a slow film moves a parcel by less
 *      than one of their steps at 0.4, and the rounding combs the black's
 *      edge into hairs
 *   g  fresh: 1 where new film has come in (motion.ts)
 *   b  marble: fine unevenness, 0.5 is none; fresh streaks fade in all the
 *      time and the flow pulls them into threads
 * It is carried with a cubic lookup held inside its four nearest neighbours.
 * A plain bilinear lookup blurs a little on every step, and the
 * interference multiplies that into bands that melt together within seconds.
 *
 * Buoyancy acts on how far a parcel is from the height it belongs at, not on
 * its thickness: a level film pushes nothing, so the pressure only has to
 * solve for what moves.
 *
 * `resize` keeps the film: the quality governor changes the grids while a slow
 * device is already struggling, and a window is dragged through many widths.
 */

import { createColorTarget, createProgram, destroyTarget, drawFullscreenQuad, type ColorTarget, type GLProgram } from "../../gl.ts";
import { NOISE_HASH_GLSL, NOISE_MASK, wrapFlow } from "../../noiseHash.ts";
import { PATCHES, PUNCHES, punchShare, type Patch, type Punch } from "./motion.ts";

interface Tier {
  minDetail: number;
  velRows: number;
  filmRows: number;
  jacobi: number;
}
const TIERS: readonly Tier[] = [
  { minDetail: 0.9, velRows: 144, filmRows: 540, jacobi: 22 },
  { minDetail: 0.65, velRows: 128, filmRows: 432, jacobi: 18 },
  { minDetail: 0.35, velRows: 96, filmRows: 320, jacobi: 14 },
  { minDetail: 0, velRows: 72, filmRows: 240, jacobi: 10 },
];
/** Widths move in steps of this, so a canvas resized by a pixel keeps its film. */
const WIDTH_STEP = 16;

export interface FilmSize {
  velW: number;
  velH: number;
  filmW: number;
  filmH: number;
  jacobi: number;
}

export function filmSizeFor(detail: number, aspect: number): FilmSize {
  const t = TIERS.find((x) => detail >= x.minDetail) ?? TIERS[TIERS.length - 1];
  const wide = (rows: number) => Math.max(WIDTH_STEP, Math.round((rows * aspect) / WIDTH_STEP) * WIDTH_STEP);
  return { velW: wide(t.velRows), velH: t.velRows, filmW: wide(t.filmRows), filmH: t.filmRows, jacobi: t.jacobi };
}

/** Which noise the film is folded by. Tuned: the folds decide how clearly a kick stands
 *  out of the stirring, and scene-check's kick figure moves by half with this number alone. */
const LATTICE = 14;
/** Whatever grows with time goes through `wrapFlow` before it is added to `p` (noiseHash.ts). */
export const NOISE_GLSL = `
${NOISE_HASH_GLSL}
float corner(vec2 cell) { return hashCell(cell, ${NOISE_MASK}, ${LATTICE}u); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(corner(i), corner(i + vec2(1, 0)), f.x), mix(corner(i + vec2(0, 1)), corner(i + vec2(1, 1)), f.x), f.y);
}
`;

const HEAD = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform vec2 uGrid;
uniform float uAspect;
uniform float uDt;
`;

/** The last film on a new grid. A narrower one is cut out of its middle, a wider one stretched. */
const COPY_FRAG = `${HEAD}
uniform sampler2D uFrom;
uniform float uCut;
uniform float uGain;
void main() {
  outColor = vec4(texture(uFrom, vec2(0.5 + (vUv.x - 0.5) * uCut, vUv.y)).rgb * uGain, 1.0);
}`;

const CARRY_FRAG = `${HEAD}
uniform sampler2D uVel;
void main() {
  vec2 toUv = vec2(1.0 / uAspect, 1.0);
  vec2 mid = vUv - 0.5 * uDt * texture(uVel, vUv).xy * toUv;
  outColor = vec4(texture(uVel, vUv - uDt * texture(uVel, mid).xy * toUv).xy, 0.0, 1.0);
}`;

const FORCE_FRAG = `${HEAD}
${NOISE_GLSL}
uniform sampler2D uVel;
uniform sampler2D uFilm;
uniform float uStir;
uniform float uDrag;
uniform vec4 uPunch[${PUNCHES}];     // x, y in heights, size, speed added this step
uniform vec4 uPunchDir[${PUNCHES}];
uniform vec4 uDriftBig;   // how far the two noises of each size have moved
uniform vec4 uDriftSmall;
const float LEVEL_PULL = 5.0;
// Two sizes of stirring: swirls about half a frame wide, and a third of that.
float stream(vec2 p) {
  float a = vnoise(p * 1.7 + uDriftBig.xy) - vnoise(p * 1.7 + uDriftBig.zw);
  float b = vnoise(p * 4.6 + uDriftSmall.xy) - vnoise(p * 4.6 + uDriftSmall.zw);
  return a * 0.34 + b * 0.075;
}
void main() {
  vec2 v = texture(uVel, vUv).xy;
  vec2 p = vUv * vec2(uAspect, 1.0);
  const float E = 0.02;
  vec2 stir = vec2(stream(p + vec2(0, E)) - stream(p - vec2(0, E)), stream(p - vec2(E, 0)) - stream(p + vec2(E, 0))) / (2.0 * E);
  v += uDt * uStir * stir;
  v.y -= uDt * LEVEL_PULL * texture(uFilm, vUv).r;
  for (int i = 0; i < ${PUNCHES}; i++) {
    vec4 k = uPunch[i];
    if (k.w <= 0.0) continue;
    vec2 side = vec2(uPunchDir[i].y, -uPunchDir[i].x);
    vec2 a = (p - k.xy - side * k.z) / k.z;
    vec2 b = (p - k.xy + side * k.z) / k.z;
    v += k.w * (vec2(-a.y, a.x) * exp(-dot(a, a)) - vec2(-b.y, b.x) * exp(-dot(b, b)));
  }
  // A fast jet stops within a beat, a slow swirl turns on: what sets a kick apart from the stirring.
  v *= exp(-uDt * uDrag) / (1.0 + uDt * 9.0 * length(v));
  v = clamp(v, -4.0, 4.0);
  outColor = vec4(v, 0.0, 1.0);
}`;

const NEIGHBOURS = `
  ivec2 c = ivec2(gl_FragCoord.xy);
  ivec2 top = ivec2(uGrid) - 1;
  ivec2 l = max(c - ivec2(1, 0), ivec2(0)), r = min(c + ivec2(1, 0), top);
  ivec2 b = max(c - ivec2(0, 1), ivec2(0)), t = min(c + ivec2(0, 1), top);`;

const DIVERGENCE_FRAG = `${HEAD}
uniform sampler2D uVel;
void main() {${NEIGHBOURS}
  float d = texelFetch(uVel, r, 0).x - texelFetch(uVel, l, 0).x + texelFetch(uVel, t, 0).y - texelFetch(uVel, b, 0).y;
  outColor = vec4(0.5 * d, 0.0, 0.0, 1.0);
}`;

const PRESSURE_FRAG = `${HEAD}
uniform sampler2D uPressure;
uniform sampler2D uDivergence;
void main() {${NEIGHBOURS}
  float sum = texelFetch(uPressure, l, 0).x + texelFetch(uPressure, r, 0).x + texelFetch(uPressure, b, 0).x + texelFetch(uPressure, t, 0).x;
  outColor = vec4((sum - texelFetch(uDivergence, c, 0).x) * 0.25, 0.0, 0.0, 1.0);
}`;

const PROJECT_FRAG = `${HEAD}
uniform sampler2D uPressure;
uniform sampler2D uVel;
void main() {${NEIGHBOURS}
  vec2 grad = vec2(texelFetch(uPressure, r, 0).x - texelFetch(uPressure, l, 0).x, texelFetch(uPressure, t, 0).x - texelFetch(uPressure, b, 0).x);
  vec2 v = texelFetch(uVel, c, 0).xy - 0.5 * grad;
  if (c.x == 0 || c.x == top.x) v.x = 0.0;
  if (c.y == 0 || c.y == top.y) v.y = 0.0;
  outColor = vec4(v, 0.0, 1.0);
}`;

const FILM_FRAG = `${HEAD}
${NOISE_GLSL}
uniform sampler2D uVel;
uniform sampler2D uFilm;
uniform float uSeed;      // 1 lays the first film instead of carrying one
uniform float uLevel;     // how fast parcels are put back at their height
uniform float uStreaks;   // how fast new unevenness comes in
uniform float uWipe;
uniform float uFlowIn;    // fresh film from the edges, 0..1
uniform float uCurtain;   // height of the falling fresh film's edge
uniform vec4 uTear;       // x, y in heights, radius, push
uniform vec4 uPatch[${PATCHES}]; // x, y in heights, radius, thinning per second
uniform vec2 uStreakDrift;

float streaks(vec2 p) {
  vec2 q = p + 0.12 * vec2(vnoise(p * 3.0 + 9.0), vnoise(p * 3.0 + 40.0));
  float a = vnoise(q * vec2(5.0, 19.0) + vec2(0.0, uStreakDrift.x)) - 0.5;
  float b = vnoise(q * vec2(13.0, 58.0) + vec2(uStreakDrift.y, 0.0)) - 0.5;
  return 0.5 + 0.7 * a + 0.75 * b;
}
vec4 cubic(vec2 uv) {
  vec2 x = uv * uGrid - 0.5;
  vec2 i = floor(x), f = x - i;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  vec2 w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2;
  vec2 t0 = (i - 0.5) / uGrid, t12 = (i + 0.5 + w2 / w12) / uGrid, t3 = (i + 2.5) / uGrid;
  vec4 s = texture(uFilm, vec2(t12.x, t0.y)) * w12.x * w0.y
    + texture(uFilm, vec2(t0.x, t12.y)) * w0.x * w12.y
    + texture(uFilm, t12) * w12.x * w12.y
    + texture(uFilm, vec2(t3.x, t12.y)) * w3.x * w12.y
    + texture(uFilm, vec2(t12.x, t3.y)) * w12.x * w3.y;
  s /= w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
  ivec2 lo = clamp(ivec2(i), ivec2(0), ivec2(uGrid) - 1), hi = min(lo + 1, ivec2(uGrid) - 1);
  vec4 a = texelFetch(uFilm, lo, 0), b = texelFetch(uFilm, ivec2(hi.x, lo.y), 0), c = texelFetch(uFilm, ivec2(lo.x, hi.y), 0), d = texelFetch(uFilm, hi, 0);
  return clamp(s, min(min(a, b), min(c, d)), max(max(a, b), max(c, d)));
}
void main() {
  vec2 scale = vec2(uAspect, 1.0);
  vec2 p = vUv * scale;
  float level = 1.0 - vUv.y;
  if (uSeed > 0.5) {
    // Folded as if it had been flowing for a while, so the first seconds have less to do.
    vec2 w = 0.55 * vec2(vnoise(p * 1.6), vnoise(p * 1.6 + 20.0)) - 0.27;
    vec2 q = p + w + 0.16 * (vec2(vnoise((p + w) * 4.2 + 5.0), vnoise((p + w) * 4.2 + 60.0)) - 0.5);
    outColor = vec4(clamp(1.0 - q.y + 0.02, 0.0, 1.0) - level, 0.0, streaks(q), 1.0);
    return;
  }
  vec2 mid = vUv - 0.5 * uDt * texture(uVel, vUv).xy / scale;
  vec2 v = texture(uVel, mid).xy;
  vec2 fromTear = p - uTear.xy;
  float tr = length(fromTear);
  float wobble = 0.94 + 0.12 * vnoise(fromTear / max(tr, 1e-3) * 2.5 + 11.0);
  // The rim sweeps the film ahead of it, more weakly the further out.
  if (uTear.w > 0.0) v += fromTear / max(tr, 0.02) * uTear.w * wobble * smoothstep(uTear.z + 0.3, uTear.z, tr);
  vec2 from = vUv - uDt * v / scale;
  vec4 film = cubic(from);
  // A trace of real spreading, in the place only. Holding the lookup to its neighbours leaves steps a grid cell
  // wide, and the black film's edge, one level drawn sharp, shows them as fur once the flow is slow: so slow film spreads more.
  vec2 cell = 1.0 / uGrid;
  float around = texture(uFilm, from + vec2(cell.x, 0)).r + texture(uFilm, from - vec2(cell.x, 0)).r + texture(uFilm, from + vec2(0, cell.y)).r + texture(uFilm, from - vec2(0, cell.y)).r;
  film.r += min(0.2, uDt * mix(5.0, 1.5, smoothstep(0.03, 0.15, length(v)))) * (0.25 * around - film.r);
  film.r += 1.0 - from.y;

  film.r += (level - film.r) * min(1.0, uDt * uLevel);
  film.b += (streaks(p) - film.b) * min(1.0, uDt * uStreaks);
  for (int i = 0; i < ${PATCHES}; i++) {
    vec4 k = uPatch[i];
    if (k.w <= 0.0) continue;
    vec2 d = p - k.xy;
    float r = length(d * vec2(0.75, 1.0)) * (0.75 + 0.5 * vnoise(d * 14.0 + k.xy * 40.0));
    film.r -= film.r * min(1.0, uDt * k.w) * smoothstep(k.z, k.z * 0.1, r);
  }
  if (uWipe > 0.5) film.g = 0.0;
  if (uFlowIn > 0.0) {
    float side = min(min(p.x, uAspect - p.x), vUv.y * 1.2);
    float reach = uFlowIn * (max(uAspect * 0.5, 0.6) + 0.45) - 0.12 + 0.3 * (vnoise(p * 2.6 + 3.0) - 0.5);
    film.g = max(film.g, smoothstep(reach + 0.05, reach - 0.05, side));
  }
  if (uTear.z > 0.0) {
    float edge = uTear.z * wobble;
    // The rim gathers the film it sweeps, so what lies against it is never the black film.
    if (uTear.w > 0.0) film.r = mix(film.r, max(film.r, 0.62), min(1.0, uDt * 25.0) * smoothstep(edge + 0.07, edge + 0.01, tr));
    film.r *= smoothstep(edge - 0.006, edge + 0.006, tr);
  }
  float curtain = uCurtain + 0.09 * (vnoise(vec2(p.x * 2.3, 4.0)) - 0.5) + 0.03 * (vnoise(vec2(p.x * 7.0, 1.0)) - 0.5);
  float laid = smoothstep(curtain - 0.004, curtain + 0.004, vUv.y);
  if (laid > 0.0) {
    float held = laid;
    // The bands come down with the film: a sheet laid at its own height would be black at the top, over a black hole.
    // Folded like the first film, or a flat ruled sheet would follow every drop. The fold hangs on uTear.xy, which stays
    // put while the curtain falls.
    vec2 w = 0.5 * vec2(vnoise(p * 1.6 + uTear.xy * 7.0), vnoise(p * 1.6 + 20.0 + uTear.xy * 7.0)) - 0.25;
    vec2 q = p + w + 0.2 * (vec2(vnoise((p + w) * 4.2 + 5.0), vnoise((p + w) * 4.2 + 60.0)) - 0.5);
    film.r = mix(film.r, 1.0 - q.y + 0.02 + 0.6 * max(0.0, uCurtain), held);
    film.b = mix(film.b, mix(0.5, streaks(q), 0.45), held);
    film.g = max(film.g, laid);
  }
  film.rgb = clamp(film.rgb, 0.0, 1.0);
  outColor = vec4(film.r - level, film.gb, 1.0);
}`;

interface FilmStep {
  dt: number;
  clock: number;
  stir: number;
  drag: number;
  level: number;
  streaks: number;
  punches: readonly Punch[];
  patches: readonly Patch[];
  wipe: boolean;
  flowIn: number;
  curtain: number;
  tear: { x: number; y: number; r: number; push: number };
}

export interface FilmSim {
  readonly size: FilmSize;
  film(): WebGLTexture;
  step(s: FilmStep): void;
  /** Carries the film and its flow over into grids of another size. */
  resize(size: FilmSize, aspect: number): void;
  dispose(): void;
}

interface Pair {
  read: ColorTarget;
  write: ColorTarget;
}

export function createFilmSim(gl: WebGL2RenderingContext, quad: WebGLVertexArrayObject, firstSize: FilmSize, firstAspect: number): FilmSim {
  let size = firstSize;
  let aspect = firstAspect;
  const copy = createProgram(gl, COPY_FRAG);
  const carry = createProgram(gl, CARRY_FRAG);
  const force = createProgram(gl, FORCE_FRAG);
  const divergence = createProgram(gl, DIVERGENCE_FRAG);
  const pressure = createProgram(gl, PRESSURE_FRAG);
  const project = createProgram(gl, PROJECT_FRAG);
  const film = createProgram(gl, FILM_FRAG);
  const programs = [copy, carry, force, divergence, pressure, project, film];
  const target = (w: number, h: number, internalFormat: number, format: number) => {
    const t = createColorTarget(gl, w, h, { internalFormat, format, type: gl.HALF_FLOAT, label: "soapfilm" });
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return t;
  };
  const pair = (w: number, h: number, i: number, f: number): Pair => ({ read: target(w, h, i, f), write: target(w, h, i, f) });
  const makeGrids = () => ({
    vel: pair(size.velW, size.velH, gl.RG16F, gl.RG),
    pres: pair(size.velW, size.velH, gl.R16F, gl.RED),
    div: target(size.velW, size.velH, gl.R16F, gl.RED),
    layer: pair(size.filmW, size.filmH, gl.RGBA16F, gl.RGBA),
  });
  const freeGrids = (g: ReturnType<typeof makeGrids>) => {
    for (const t of [g.vel.read, g.vel.write, g.pres.read, g.pres.write, g.div, g.layer.read, g.layer.write]) destroyTarget(gl, t);
  };
  let grids = makeGrids();
  const swap = (p: Pair) => {
    [p.read, p.write] = [p.write, p.read];
  };
  const punchBuf = new Float32Array(PUNCHES * 4);
  const dirBuf = new Float32Array(PUNCHES * 4);
  const patchBuf = new Float32Array(PATCHES * 4);

  function pass(prog: GLProgram, to: ColorTarget, textures: Record<string, WebGLTexture>, set?: (p: GLProgram) => void) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo);
    gl.viewport(0, 0, to.w, to.h);
    prog.use();
    prog.setV2("uGrid", to.w, to.h);
    prog.setF("uAspect", aspect);
    Object.entries(textures).forEach(([name, tex], i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      prog.setI(name, i);
    });
    set?.(prog);
    drawFullscreenQuad(gl, quad);
  }

  gl.disable(gl.BLEND);
  pass(film, grids.layer.write, { uVel: grids.vel.read.tex, uFilm: grids.layer.read.tex }, (p) => {
    p.setF("uSeed", 1);
    p.setV2("uStreakDrift", 0, 0);
  });
  swap(grids.layer);

  return {
    get size() {
      return size;
    },
    film: () => grids.layer.read.tex,
    resize(to, toAspect) {
      const old = grids;
      const cut = Math.min(1, toAspect / aspect);
      // Pressure is counted in cells: the same flow needs more of it on a finer grid.
      const finer = to.velH / size.velH;
      size = to;
      aspect = toAspect;
      grids = makeGrids();
      gl.disable(gl.BLEND);
      const over = (from: ColorTarget, into: ColorTarget, gain: number) =>
        pass(copy, into, { uFrom: from.tex }, (p) => {
          p.setF("uCut", cut);
          p.setF("uGain", gain);
        });
      over(old.layer.read, grids.layer.read, 1);
      over(old.vel.read, grids.vel.read, 1);
      over(old.pres.read, grids.pres.read, finer);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      freeGrids(old);
    },
    step(s) {
      const { vel, pres, div, layer } = grids;
      const t = s.clock;
      gl.disable(gl.BLEND);
      pass(carry, vel.write, { uVel: vel.read.tex }, (p) => p.setF("uDt", s.dt));
      swap(vel);
      s.punches.forEach((k, i) => {
        punchBuf.set([k.x, k.y, k.size, k.power * punchShare(k.age, s.dt)], i * 4);
        dirBuf.set([k.dx, k.dy, 0, 0], i * 4);
      });
      pass(force, vel.write, { uVel: vel.read.tex, uFilm: layer.read.tex }, (p) => {
        p.setF("uDt", s.dt);
        p.setV4("uDriftBig", wrapFlow(0.13 * t), wrapFlow(-0.07 * t), wrapFlow(31.4 - 0.09 * t), wrapFlow(17 + 0.11 * t));
        p.setV4("uDriftSmall", wrapFlow(7 - 0.21 * t), wrapFlow(0.17 * t), wrapFlow(0.19 * t), wrapFlow(53 + 0.23 * t));
        p.setF("uStir", s.stir);
        p.setF("uDrag", s.drag);
        p.setV4v("uPunch", punchBuf);
        p.setV4v("uPunchDir", dirBuf);
      });
      swap(vel);
      pass(divergence, div, { uVel: vel.read.tex });
      for (let i = 0; i < size.jacobi; i++) {
        pass(pressure, pres.write, { uPressure: pres.read.tex, uDivergence: div.tex });
        swap(pres);
      }
      pass(project, vel.write, { uPressure: pres.read.tex, uVel: vel.read.tex });
      swap(vel);
      s.patches.forEach((k, i) => {
        const lived = k.age / k.life;
        patchBuf.set([k.x, k.y, k.r, lived < 1 ? k.depth * Math.sin(Math.PI * lived) : 0], i * 4);
      });
      pass(film, layer.write, { uVel: vel.read.tex, uFilm: layer.read.tex }, (p) => {
        p.setF("uSeed", 0);
        p.setF("uDt", s.dt);
        p.setV2("uStreakDrift", wrapFlow(0.15 * t), wrapFlow(-0.2 * t));
        p.setF("uLevel", s.level);
        p.setF("uStreaks", s.streaks);
        p.setF("uWipe", s.wipe ? 1 : 0);
        p.setF("uFlowIn", s.flowIn);
        p.setF("uCurtain", s.curtain);
        p.setV4("uTear", s.tear.x, s.tear.y, s.tear.r, s.tear.push);
        p.setV4v("uPatch", patchBuf);
      });
      swap(layer);
      for (let i = 1; i >= 0; i--) {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, null);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    },
    dispose() {
      freeGrids(grids);
      for (const p of programs) p.dispose();
    },
  };
}
