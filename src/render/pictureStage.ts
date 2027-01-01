import { createFullscreenQuad, createProgram, createTargetList, drawFullscreenQuad, type ColorTarget, type GLProgram } from "./gl.ts";

/**
 * The picture stage: what happens to a finished picture, whichever scene drew
 * it, after a crossfade's mix and before the held effects and the projector's
 * grade. compositor.ts runs it, and doesn't when nothing here is on: no pass,
 * no texture, the same pixels.
 *
 * It holds the house finish, one amount from 0 to 1 (sharedSettings.ts), so
 * that scenes made years apart look like they come from one place:
 *
 * - glow: the bright parts at a quarter size, blurred down and up a small
 *   pyramid, laid back over the picture. It only lifts what is darker than its
 *   surroundings, so light spills off an edge while a picture that is bright
 *   all over keeps its colour and contrast instead of fogging. That is also
 *   what takes the hard rim off a part that clips.
 * - highlights: the brightest values bend a little under full scale, hue kept.
 * - edges: slightly darker corners, of the whole picture when a room's screens
 *   share one.
 * - grain: fine, uncoloured, new 24 times a second. It also hides the steps an
 *   8-bit canvas shows in a slow dark gradient. True black gets none, or a
 *   projector would show it as a grey sheet.
 *
 * Light is added as light: a canvas value is squared before the glow is
 * blurred or added and rooted after, close enough to sRGB and cheap. The
 * pyramid stores the root, which keeps 8 bits enough for the dark end.
 *
 * Its size follows the canvas and the number of levels the quality preset, so
 * the glow is as wide on a phone as on a 4K wall.
 */

/** Brightness (0..1, the strongest channel) where the glow starts and where it is full. */
const GLOW_FROM = 0.4;
const GLOW_FULL = 0.9;
/** How much of each level is the wider one under it: higher is a wider, softer glow. */
const GLOW_SPREAD = 0.55;
const GLOW = 0.8;
/** Where highlights start to bend, and how much of the rest full scale loses. */
const SHOULDER = 0.8;
const BEND = 0.2;
/** Light taken off in the corners. */
const EDGE = 0.32;
const GRAIN = 0.045;
const GRAIN_PER_SEC = 24;

/** The first level is this much smaller than the canvas, each next one half of the last. */
const FIRST = 4;
const SMALLEST = 4;

/** Glow levels on a quality preset (`QualitySettings.bloomPasses`). 0: the
 *  preset draws no finish at all. */
export const glowLevels = (bloomPasses: number): number => (bloomPasses > 0 ? bloomPasses + 2 : 0);

/** Width and height of each level for a canvas, largest first. Stops early on
 *  a canvas too small to halve again. */
export function glowSizes(w: number, h: number, levels: number): [number, number][] {
  const sizes: [number, number][] = [];
  for (let i = 0; i < levels; i++) {
    const by = FIRST * 2 ** i;
    const size: [number, number] = [Math.round(w / by), Math.round(h / by)];
    if (i > 0 && Math.min(...size) < SMALLEST) break;
    sizes.push([Math.max(1, size[0]), Math.max(1, size[1])]);
  }
  return sizes;
}

/** A number as a GLSL float: `1` alone would be an int. */
const f = (x: number): string => x.toFixed(4);

const HEAD = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uB;
uniform sampler2D uA;
uniform vec2 uTexel;
out vec4 o;
`;

// Four taps between the texels cover the sixteen this pixel stands for.
const BRIGHT_FRAG = `${HEAD}
uniform float uMix;
vec3 light(float x, float y) {
  vec2 p = vUv + uTexel * vec2(x, y);
  vec3 c = texture(uB, p).rgb;
  if (uMix < 1.0) c = mix(texture(uA, p).rgb, c, uMix);
  return c * c * smoothstep(${f(GLOW_FROM)}, ${f(GLOW_FULL)}, max(c.r, max(c.g, c.b)));
}
void main() {
  o = vec4(sqrt((light(-1.0, -1.0) + light(1.0, -1.0) + light(-1.0, 1.0) + light(1.0, 1.0)) * 0.25), 1.0);
}`;

const DOWN_FRAG = `${HEAD}
vec3 at(float x, float y) {
  vec3 c = texture(uB, vUv + uTexel * vec2(x, y)).rgb;
  return c * c;
}
void main() {
  o = vec4(sqrt((at(0.0, 0.0) * 4.0 + at(-1.0, -1.0) + at(1.0, -1.0) + at(-1.0, 1.0) + at(1.0, 1.0)) / 8.0), 1.0);
}`;

// uA is this level on the way down, uB the finished one under it.
const UP_FRAG = `${HEAD}
vec3 at(float x, float y) {
  vec3 c = texture(uB, vUv + uTexel * vec2(x, y)).rgb;
  return c * c;
}
void main() {
  vec3 wide = at(-1.0, 0.0) + at(1.0, 0.0) + at(0.0, -1.0) + at(0.0, 1.0)
    + (at(-0.5, -0.5) + at(0.5, -0.5) + at(-0.5, 0.5) + at(0.5, 0.5)) * 2.0;
  vec3 here = texture(uA, vUv).rgb;
  o = vec4(sqrt(mix(here * here, wide / 12.0, ${f(GLOW_SPREAD)})), 1.0);
}`;

/** For the compositor's own shader: `vec3 houseFinish(vec3 c)` and the uniforms it reads.
 *  The grain's hash needs whole 32-bit ints; a phone's default has 16 (noiseHash.ts). */
export const FINISH_GLSL = `
precision highp int;
uniform float uFinish;
uniform sampler2D uGlow;
uniform vec2 uGrain; // its size in pixels, its turn
uniform vec4 uPart; // this screen's part of a picture spread over several
float grainAt(ivec2 p) {
  uint h = uint(p.x) * 1597334677u ^ uint(p.y) * 3812015801u ^ uint(uGrain.y) * 2654435769u;
  h = (h ^ (h >> 15u)) * 2246822519u;
  h = (h ^ (h >> 13u)) * 3266489917u;
  return float((h ^ (h >> 16u)) & 65535u) / 65535.0;
}
vec3 houseFinish(vec3 c) {
  vec3 light = c * c;
  vec3 glow = texture(uGlow, vUv).rgb;
  glow *= glow;
  light += ${f(GLOW)} * max(glow - light, 0.0);
  vec2 q = (uPart.xy + vUv * uPart.zw) * 2.0 - 1.0;
  light *= 1.0 - ${f(EDGE)} * smoothstep(0.4, 2.0, dot(q, q));
  vec3 d = sqrt(light);
  float peak = max(d.r, max(d.g, d.b));
  float over = max(peak - ${f(SHOULDER)}, 0.0);
  d *= 1.0 - ${f(BEND / (1 - SHOULDER))} * over * over / max(peak, 1e-4);
  float l = dot(d, vec3(0.2126, 0.7152, 0.0722));
  float grain = grainAt(ivec2(gl_FragCoord.xy / uGrain.x)) - 0.5;
  d += ${f(GRAIN)} * grain * smoothstep(0.0, 0.06, l) * (0.45 + 2.2 * l * (1.0 - l));
  return mix(c, d, uFinish);
}
`;

export interface PictureStage {
  /** Blurs the bright parts of `a` mixed into `b` by `mix`, both `w` x `h`.
   *  Leaves its own program, viewport and framebuffer bound: the caller sets
   *  its own next. Expects BLEND, DEPTH_TEST, SCISSOR_TEST and CULL_FACE off. */
  glow(a: WebGLTexture, b: WebGLTexture, mix: number, w: number, h: number, levels: number): ColorTarget;
  /** `uGrain` for a pass that calls houseFinish over a picture `h` pixels tall. */
  grain(h: number, nowMs: number): [number, number];
  dispose(): void;
}

export function createPictureStage(gl: WebGL2RenderingContext): PictureStage {
  const targets = createTargetList();
  let down: ColorTarget[] = [];
  let up: ColorTarget[] = [];
  let builtFor = "";
  let programs: { bright: GLProgram; down: GLProgram; up: GLProgram } | null = null;
  let vao: WebGLVertexArrayObject | null = null;

  function build(w: number, h: number, levels: number): void {
    const key = `${w}x${h}x${levels}`;
    if (key === builtFor) return;
    targets.freeAll(gl);
    const sizes = glowSizes(w, h, levels);
    down = sizes.map(([sw, sh]) => targets.add(gl, sw, sh, { label: "picture stage" }));
    up = sizes.slice(0, -1).map(([sw, sh]) => targets.add(gl, sw, sh, { label: "picture stage" }));
    builtFor = key;
  }

  function compiled() {
    if (programs) return programs;
    const make = (frag: string): GLProgram => {
      const p = createProgram(gl, frag);
      p.use();
      p.setI("uB", 0);
      p.setI("uA", 1);
      return p;
    };
    vao = createFullscreenQuad(gl);
    programs = { bright: make(BRIGHT_FRAG), down: make(DOWN_FRAG), up: make(UP_FRAG) };
    return programs;
  }

  function draw(p: GLProgram, into: ColorTarget, b: WebGLTexture, a: WebGLTexture | null, texelW: number, texelH: number): void {
    gl.bindFramebuffer(gl.FRAMEBUFFER, into.fbo);
    gl.viewport(0, 0, into.w, into.h);
    p.setV2("uTexel", 1 / texelW, 1 / texelH);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, a);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, b);
    drawFullscreenQuad(gl, vao!);
  }

  return {
    glow(a, b, mix, w, h, levels) {
      const p = compiled();
      build(w, h, levels);
      p.bright.use();
      p.bright.setF("uMix", mix);
      draw(p.bright, down[0], b, a, w, h);
      p.down.use();
      for (let i = 1; i < down.length; i++) draw(p.down, down[i], down[i - 1].tex, null, down[i - 1].w, down[i - 1].h);
      p.up.use();
      let under = down[down.length - 1];
      for (let i = up.length - 1; i >= 0; i--) {
        draw(p.up, up[i], under.tex, down[i].tex, under.w, under.h);
        under = up[i];
      }
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0);
      return under;
    },
    grain: (h, nowMs) => [Math.max(1, Math.round(h / 1080)), Math.floor((nowMs / 1000) * GRAIN_PER_SEC) % 4096],
    dispose() {
      targets.freeAll(gl);
      down = [];
      up = [];
      builtFor = "";
      if (programs) for (const p of Object.values(programs)) p.dispose();
      programs = null;
      if (vao) gl.deleteVertexArray(vao);
      vao = null;
    },
  };
}
