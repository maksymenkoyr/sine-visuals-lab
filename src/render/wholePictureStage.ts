import { createFullscreenQuad, createProgram, createTargetList, drawFullscreenQuad, type ColorTarget, type GLProgram, type TargetList } from "./gl.ts";
import type { Viewport } from "./scene.ts";
import type { WholeLook } from "./wholePicture.ts";

/**
 * The Whole picture sliders: the same seven moves on any scene's finished
 * picture, in this order: symmetry, tiles, twist, trails, hue, brightness,
 * vignette. compositor.ts runs them on a scene's own capture, before its
 * filter, so an LED wall keeps whole lamps over a folded picture, and before a
 * crossfade, so each of two scenes keeps its own. While all seven rest nothing
 * here runs: no pass, no texture, the same pixels.
 *
 * Which sliders there are is in sharedSettings.ts, where they stand now in
 * wholePicture.ts, the only file that may import this one: it loads after a
 * page's first paint.
 *
 * - Symmetry, tiles and twist move the place a pixel is read from, backwards
 *   (twist, then tiles, then symmetry), in a space where the picture is 1 high.
 *   Past an edge the picture goes on as its own mirror image, so nothing shows
 *   a cut or a black corner. Symmetry repeats the slice that points straight
 *   down: most scenes have more there than above, and a single figure stays
 *   whole. A screen that shows one part of a picture spread over several folds
 *   that part: it has no other.
 * - Trails keep the last picture: light comes at once and falls off slowly. A
 *   tail lies only over what is darker than itself, and as a whole colour: the
 *   brightest of each channel would turn a colourful picture white.
 *   They are kept before hue, brightness and vignette, or those would work on
 *   the same light again every frame. That makes trails two passes, all else is
 *   one.
 * - Hue drift swings the colours round and back on the wall clock, so that the
 *   laptop, the pop-out and a TV show the same ones. It turns them in OKLab,
 *   where one the screen can't show goes towards grey until it can, and then
 *   makes the colour shine as strongly as it did: a purple of the same lightness
 *   as a yellow would turn olive.
 *
 * A canvas value is squared to add or average light and rooted after, as in
 * pictureStage.ts.
 */

/** How far the middle turns at a Twist of 1, in radians. */
const TWIST = 4;
/** Seconds until about a third of a tail is left, at Trails 1. It grows with the square of the slider. */
const TRAIL_SEC = 1.6;
/** One swing of the colours to one side, to the other and back. */
const HUE_SEC = 48;
/** From this many tiles on, a pixel stands for so much of the picture that one tap would flicker. */
const FOUR_TAPS_FROM = 1.3;
/** A longer gap between two frames is a stall, not time a tail lived through. */
const MAX_STEP_MS = 100;
/** A tail nobody drew for this long is let go. Longer than any beat: a wire can
 *  let Trails rest between two hits, and making the textures anew each time
 *  would cost a frame. */
const FORGET_MS = 5000;

/** How much of a tail is left after `stepMs`. */
export const tailKept = (trails: number, stepMs: number): number =>
  trails > 0 ? Math.exp(-stepMs / 1000 / (TRAIL_SEC * trails * trails)) : 0;

/** How far the colours are turned at `wallMs`, in radians. */
export const hueTurn = (hue: number, wallMs: number): number => hue * Math.PI * Math.sin((2 * Math.PI * (wallMs / 1000)) / HUE_SEC);

const FRAG = `#version 300 es
precision highp float;
precision highp int;
in vec2 vUv;
uniform sampler2D uPic;
uniform sampler2D uTail;
uniform vec2 uSize;
uniform vec4 uFold; // symmetry, tiles, twist, taps
uniform vec2 uKeep; // how much of the tail stays, this frame's turn of the dither
uniform vec2 uHue; // the turn's cosine and sine
uniform vec2 uLight; // brightness, vignette
uniform vec4 uPart; // this screen's part of a picture spread over several
out vec4 o;

const float TAU = 6.28318531;
const vec2 TAPS[4] = vec2[4](vec2(-0.125, 0.375), vec2(0.375, 0.125), vec2(0.125, -0.375), vec2(-0.375, -0.125));

const float TAIL_SOFT = 0.06;

float peak(vec3 c) { return max(c.r, max(c.g, c.b)); }
// How bright a colour looks beside another one.
float shine(vec3 c) { return 0.5 * (peak(c) + dot(c, vec3(0.2126, 0.7152, 0.0722))); }

vec2 mirrored(vec2 uv) { return 1.0 - abs(1.0 - mod(uv, 2.0)); }

vec2 readFrom(vec2 uv) {
  vec2 shape = vec2(uSize.x / uSize.y, 1.0);
  vec2 p = (uv - 0.5) * shape;
  if (uFold.z != 0.0) {
    float near = 1.0 - length(p) / length(0.5 * shape);
    float a = uFold.z * ${TWIST.toFixed(1)} * near * near;
    p = mat2(cos(a), sin(a), -sin(a), cos(a)) * p;
  }
  p = (mirrored(p / shape * uFold.y + 0.5) - 0.5) * shape;
  if (uFold.x > 2.5) {
    float arm = TAU / uFold.x;
    float a = abs(mod(atan(p.x, p.y) + 0.5 * arm, arm) - 0.5 * arm);
    p = length(p) * vec2(sin(a), -cos(a));
  } else if (uFold.x > 1.5) {
    p = vec2(abs(p.x), -abs(p.y));
  } else if (uFold.x > 0.5) {
    p.x = abs(p.x);
  }
  return mirrored(p / shape + 0.5);
}

vec3 picture() {
  if (uFold.w < 2.0) return texture(uPic, readFrom(vUv)).rgb;
  vec3 light = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    vec3 c = texture(uPic, readFrom(vUv + TAPS[i] / uSize)).rgb;
    light += c * c;
  }
  return sqrt(light * 0.25);
}

float dither(ivec2 p) {
  uint h = uint(p.x) * 1597334677u ^ uint(p.y) * 3812015801u ^ uint(uKeep.y) * 2654435769u;
  h = (h ^ (h >> 15u)) * 2246822519u;
  h = (h ^ (h >> 13u)) * 3266489917u;
  return float((h ^ (h >> 16u)) & 65535u) / 65535.0;
}

vec3 turned(vec3 was) {
  vec3 c = was * was;
  vec3 lms = pow(mat3(0.4122214708, 0.2119034982, 0.0883024619, 0.5363325363, 0.6806995451, 0.2817188376, 0.0514459929, 0.1073969566, 0.6299787005) * c, vec3(1.0 / 3.0));
  vec3 lab = mat3(0.2104542553, 1.9779984951, 0.0259040371, 0.7936177850, -2.4285922050, 0.7827717662, -0.0040720468, 0.4505937099, -0.8086757660) * lms;
  lab.yz = mat2(uHue.x, uHue.y, -uHue.y, uHue.x) * lab.yz;
  lms = mat3(1.0, 1.0, 1.0, 0.3963377774, -0.1055613458, -0.0894841775, 0.2158037573, -0.0638541728, -1.2914855480) * lab;
  vec3 lin = mat3(4.0767416621, -1.2684380046, -0.0041960863, -3.3077115913, 2.6097574011, -0.7034186147, 0.2309699292, -0.3413193965, 1.7076147010) * (lms * lms * lms);
  float grey = clamp(dot(lin, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
  float over = peak(lin) - grey;
  float under = grey - min(lin.r, min(lin.g, lin.b));
  float fits = min(1.0, min((1.0 - grey) / max(over, 1e-5), grey / max(under, 1e-5)));
  vec3 now = sqrt(clamp(grey + (lin - grey) * fits, 0.0, 1.0));
  return now * peak(was) / max(peak(now), 1e-4);
}

void main() {
  vec3 c = picture();
  if (uKeep.x > 0.0) {
    vec3 old = texture(uTail, vUv).rgb;
    float over = shine(old) - shine(c);
    // The nearer a tail comes to what it lies over, the faster it goes: two colours of one brightness would speckle.
    float kept = over > 0.0 ? pow(uKeep.x, 1.0 + TAIL_SOFT / over) : 0.0;
    // The dither keeps a slow tail from standing still where an 8-bit step is larger than its fall.
    if (kept > 0.0) c = max(mix(c, old, kept) + (dither(ivec2(gl_FragCoord.xy)) - 0.5) / 255.0, 0.0);
  }
  if (uHue.x < 1.0) c = turned(c);
  c *= uLight.x > 1.0 ? uLight.x / (1.0 + peak(c) * (uLight.x - 1.0)) : uLight.x;
  vec2 q = (uPart.xy + vUv * uPart.zw) * 2.0 - 1.0;
  c *= 1.0 - uLight.y * smoothstep(0.15, 1.7, dot(q, q));
  o = vec4(c, 1.0);
}`;

export interface WholeFrame {
  /** Whose picture it is: a tail belongs to one scene. */
  sceneId: string;
  nowMs: number;
  part: Viewport;
}

export interface WholeStage {
  /** Draws `from`, a picture of `w` x `h`, through `look` into `into` (null =
   *  the canvas). Leaves its own program, viewport and framebuffer bound.
   *  Expects BLEND, DEPTH_TEST, SCISSOR_TEST and CULL_FACE off. */
  draw(look: WholeLook, frame: WholeFrame, from: WebGLTexture, w: number, h: number, into: WebGLFramebuffer | null): void;
  /** Lets go of tails nobody draws any more. Once a frame, before any draw. */
  sweep(nowMs: number): void;
  dispose(): void;
}

interface Tail {
  targets: TargetList;
  now: ColorTarget;
  next: ColorTarget;
  atMs: number;
  /** It missed a frame: what it holds is of another moment. */
  old: boolean;
}

export function createWholeStage(gl: WebGL2RenderingContext): WholeStage {
  const tails = new Map<string, Tail>();
  let program: GLProgram | null = null;
  let vao: WebGLVertexArrayObject | null = null;
  let turn = 0;
  let sweptMs = 0;

  function drop(sceneId: string): void {
    tails.get(sceneId)?.targets.freeAll(gl);
    tails.delete(sceneId);
  }

  function tailFor(sceneId: string, w: number, h: number, nowMs: number): Tail {
    const known = tails.get(sceneId);
    if (known && known.now.w === w && known.now.h === h) return known;
    drop(sceneId);
    const targets = createTargetList();
    const add = (): ColorTarget => targets.add(gl, w, h, { label: "whole picture" });
    const tail = { targets, now: add(), next: add(), atMs: nowMs, old: false };
    tails.set(sceneId, tail);
    return tail;
  }

  function bind(unit: number, tex: WebGLTexture | null): void {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
  }

  return {
    draw(look, { sceneId, nowMs, part }, from, w, h, into) {
      vao ??= createFullscreenQuad(gl);
      if (!program) {
        program = createProgram(gl, FRAG);
        program.use();
        program.setI("uPic", 0);
        program.setI("uTail", 1);
      }
      const p = program;
      const pass = (to: WebGLFramebuffer | null, pic: WebGLTexture, folds: boolean, kept: number, tones: boolean): void => {
        bind(0, pic);
        gl.bindFramebuffer(gl.FRAMEBUFFER, to);
        gl.viewport(0, 0, w, h);
        if (folds) p.setV4("uFold", Math.round(look.symmetry), look.tiles, look.twist, look.tiles > FOUR_TAPS_FROM ? 4 : 1);
        else p.setV4("uFold", 0, 1, 0, 1);
        p.setV2("uKeep", kept, turn);
        const angle = tones ? hueTurn(look.hue, Date.now()) : 0;
        p.setV2("uHue", Math.cos(angle), Math.sin(angle));
        p.setV2("uLight", tones ? look.brightness : 1, tones ? look.vignette : 0);
        drawFullscreenQuad(gl, vao!);
      };
      p.use();
      p.setV2("uSize", w, h);
      p.setV4("uPart", part.x, part.y, part.w, part.h);
      turn = (turn + 1) % 4096;
      if (look.trails <= 0) {
        bind(1, null);
        pass(into, from, true, 0, true);
      } else {
        const tail = tailFor(sceneId, w, h, nowMs);
        const step = Math.min(MAX_STEP_MS, Math.max(0, nowMs - tail.atMs));
        tail.atMs = nowMs;
        bind(1, tail.now.tex);
        pass(tail.next.fbo, from, true, tail.old ? 0 : tailKept(look.trails, step), false);
        tail.old = false;
        bind(1, null);
        pass(into, tail.next.tex, false, 0, true);
        [tail.now, tail.next] = [tail.next, tail.now];
      }
      bind(0, null);
    },
    sweep(nowMs) {
      for (const [id, tail] of tails) {
        if (nowMs - tail.atMs > FORGET_MS) drop(id);
        else if (tail.atMs < sweptMs) tail.old = true;
      }
      sweptMs = nowMs;
    },
    dispose() {
      for (const id of [...tails.keys()]) drop(id);
      program?.dispose();
      program = null;
      if (vao) gl.deleteVertexArray(vao);
      vao = null;
    },
  };
}
