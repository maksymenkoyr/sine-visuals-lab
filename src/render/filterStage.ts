import type { FilterLook } from "./filterLook.ts";
import { FILTER_SHADERS } from "./filters/index.ts";
import { createFullscreenQuad, createProgram, createTargetList, drawFullscreenQuad, type ColorTarget, type ColorTargetOptions, type GLProgram } from "./gl.ts";
import { NOISE_HASH_GLSL, NOISE_MASK } from "./noiseHash.ts";
import { deferProgramChecks } from "./programCache.ts";
import type { FilterName } from "./sharedSettings.ts";

/**
 * The picture filters: a scene's finished picture drawn again in another
 * material (columns, paper, ink, glass, lamps). compositor.ts runs one on a
 * scene's own capture, before a crossfade mixes it with the next and before
 * the finish, so each scene keeps its own filter and the finish, the held
 * effects and the grade lie over it as they do over a plain scene. With no
 * filter picked nothing here runs.
 *
 * Which filter a scene has, how big, how much and how hard a hit moves it are
 * shared settings (sharedSettings.ts), read by filterLook.ts. The shaders are
 * in filters/, one file each. All of this loads after a page's first paint:
 * import it nowhere but through filterLook.ts's `loadFilters`.
 *
 * First the stage makes a small copy of the picture with all its smaller sizes
 * (mipmaps), so a filter reads the light of a whole cell in one tap and a thin
 * line in the cell still counts. The copy has the same height on every screen,
 * so a filter looks the same on a phone and on a 4K wall. Then the filter
 * draws. What it needs many times for every pixel (the height of a column, the
 * edge of a sheet) it works out once, in a pass of its own as big as the copy:
 * its `first`, which its `body` reads back. Without that the costly ones took
 * five to fifteen times as long.
 *
 * More than three flashes a second over a quarter of the picture can set off a
 * seizure (WCAG 2.3.1), and on a white scene a filter that moves does flash. So
 * a hit that comes sooner than HIT_GAP_SEC after the last one is left out
 * (stepFilterHit), and a shader may make any one place lighter or darker only
 * once per hit: let what a hit does run through the picture with `ring`, or
 * keep a move shorter than the pattern it moves.
 *
 * What a filter does while the scene stands still runs on `uTime`, which only
 * runs while music plays: in silence a filter stands still. It starts over
 * after FILTER_CLOCK_SEC. That can't be seen as long as a shader takes it only
 * inside a sine or cosine, at a rate with at most two decimals, or as the seed
 * of a flicker.
 */

const SMALL_H = 640;
/** A 16:9 picture's shape: there a size of 1 means what the filters' own numbers say. */
const REFERENCE_ASPECT = 16 / 9;
/** A whole number of turns for every rate of 0.01 radians a second. */
const FILTER_CLOCK_SEC = 200 * Math.PI;
/** A longer gap between two frames is a stall, not time the filters lived through. */
const MAX_STEP_MS = 100;
/** Below this much music (AnimSong.playing) the filters stand still, and they get going again over the rest. */
const MOVES_FROM = 0.3;

/** Shortest time between two hits a filter answers. Over a third of a second, so that no second holds four
 *  even where one ring arrives late and the next early; at 157 BPM and below every kick is still answered. */
const HIT_GAP_SEC = 0.38;
/** A rise smaller than this isn't a new hit. */
const HIT_RISE = 0.1;
/** How long a hit may still grow: a smoothed wire takes a few frames to climb. */
const LANDING_SEC = 0.12;
/** A hit fades at least this fast, a second, or a wire that stays up would leave its ring standing in the picture. */
const SLOWEST_FADE = 1;

/** The hit a filter answers, and what stepFilterHit needs to know the next one by. */
export interface FilterHit {
  /** 1 as it comes, then to 0 as fast as the wire falls: how far its ring has run. */
  left: number;
  /** How hard it was, 0..1. */
  force: number;
  /** Hits answered so far, for a filter that moves another way each time. */
  count: number;
  /** When it came, in seconds. */
  at: number;
  /** It has only just come and the wire hasn't fallen since, so what the wire still climbs is part of it. */
  landing: boolean;
  /** The wire's last reading and its time, and the reading that a new rise counts from. */
  wire: number;
  seen: number;
  from: number;
}

export const NO_HIT: FilterHit = { left: 0, force: 0, count: 0, at: -HIT_GAP_SEC, landing: false, wire: 0, seen: 0, from: 0 };

/** `was` a moment later, at `now` seconds, with the wire at `reading`. */
export function stepFilterHit(was: FilterHit, reading: number, now: number): FilterHit {
  const fell = reading < was.wire;
  const landing = was.landing && !fell && now - was.at < LANDING_SEC;
  const next = { ...was, landing, wire: reading, seen: now, from: fell || landing ? reading : was.from };
  if (landing) return { ...next, left: 1, force: Math.max(was.force, reading) };
  if (reading - next.from >= HIT_RISE && now - was.at >= HIT_GAP_SEC) {
    return { ...next, left: 1, force: reading, count: was.count + 1, at: now, landing: true, from: reading };
  }
  const fade = Math.exp(-Math.max(0, now - was.seen) * SLOWEST_FADE);
  return { ...next, left: was.left * (fell ? Math.min(fade, reading / was.wire) : fade) };
}

/** How far from the middle a hit may strike, as a share of the picture. The further apart two strikes, the
 *  later or earlier their rings reach a spot, and HIT_GAP_SEC has to leave room for that: at 0.15 the
 *  kick's slow fall let two rings through the LED wall's edges almost at once. */
const STRIKE_SPREAD = 0.06;

/** Where hit number `count` strikes, as shares of the picture from its middle. Steps of these two
 *  sizes (the R2 sequence) spread the points evenly, so two hits in a row are never close. */
export function strikePoint(count: number): [number, number] {
  const spread = (step: number): number => (((0.5 + count * step) % 1) * 2 - 1) * STRIKE_SPREAD;
  return [spread(0.7548776662), spread(0.569840291)];
}

/** One filter's GLSL; the head below it is shared. */
export interface FilterShader {
  /** `vec4 first(vec2 at)` for each whole texel `at` of uFirst, a picture as big as the small copy. All
   *  four values have to lie between 0 and 1: a device that can't draw into half floats stores bytes. */
  first?: string;
  /** How big uFirst is next to the small copy, for a soft one that needs less. */
  firstScale?: number;
  /** `vec3 filtered(vec2 uv)`, the filtered picture's colour. */
  body: string;
}

/** How fast the filters' clock runs for a reading of AnimSong.playing. */
export const filterPace = (playing: number): number => Math.min(1, Math.max(0, (playing - MOVES_FROM) / (1 - MOVES_FROM)));

/** `size` for a picture of this shape. A cell keeps its share of the picture's area, so an upright
 *  phone doesn't get half as many as the same phone on its side; a very wide picture keeps its rows. */
export const filterSize = (size: number, aspect: number): number => size * Math.min(1, Math.sqrt(aspect / REFERENCE_ASPECT));

// Averages light, not screen values, or a bright line one pixel wide would
// all but vanish in a cell. The copy stores the square and lets the texture
// format root it, so 8 bits are enough in the dark.
const SMALL_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uPic;
uniform vec2 uStep;
out vec4 o;
vec3 light(float x, float y) { vec3 c = texture(uPic, vUv + uStep * vec2(x, y)).rgb; return c * c; }
void main() { o = vec4((light(-0.25, -0.25) + light(0.25, -0.25) + light(-0.25, 0.25) + light(0.25, 0.25)) * 0.25, 1.0); }`;

const HEAD = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uPic;
uniform sampler2D uSmall;
uniform highp sampler2D uFirst;
// The picture's size and uFirst's, in pixels.
uniform vec2 uRes, uFirstSize;
uniform float uTime, uSize, uAmount;
// How far the last hit has faded (1 to 0), the same times its strength and the Punch slider, and which hit it was.
uniform float uHit, uPunch, uCount;
// Where it struck, in picture heights from the middle.
uniform vec2 uStruck;
out vec4 o;
#define ASPECT (uRes.x / uRes.y)
${NOISE_HASH_GLSL}
float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float peak(vec3 c) { return max(c.r, max(c.g, c.b)); }
// How much a colour stands out: a full red or blue does far more than its luminance says.
float bright(vec3 c) { return 0.5 * (lum(c) + peak(c)); }
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
// Past the edge the picture goes on as its own mirror image.
vec2 fold(vec2 p) { return 1.0 - abs(1.0 - mod(p, 2.0)); }
// The picture at p, sharp.
vec3 pic(vec2 p) { return textureLod(uPic, fold(p), 0.0).rgb; }
// The light around p, averaged over a square this many picture heights wide.
vec3 area(vec2 p, float tall) {
  return sqrt(textureLod(uSmall, fold(p), log2(max(tall * float(textureSize(uSmall, 0).y), 1.0))).rgb);
}
// The same without the straight pieces a plain tap has between its texels, for whoever draws a line along it.
vec3 areaSoft(vec2 p, float tall) {
  float level = log2(max(tall * float(textureSize(uSmall, 0).y), 1.0));
  vec2 size = vec2(textureSize(uSmall, int(level + 0.5)));
  vec2 at = fold(p) * size - 0.5, i = floor(at), f = at - i, r = 1.0 - f;
  vec2 b = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0, d = f * f * f / 6.0;
  vec2 low = r * r * r / 6.0 + b, high = 1.0 - low;
  vec2 lo = (i - 0.5 + b / low) / size, hi = (i + 1.5 + d / high) / size;
  return sqrt(low.y * (low.x * textureLod(uSmall, lo, level).rgb + high.x * textureLod(uSmall, vec2(hi.x, lo.y), level).rgb)
    + high.y * (low.x * textureLod(uSmall, vec2(lo.x, hi.y), level).rgb + high.x * textureLod(uSmall, hi, level).rgb));
}
float noise(vec2 p) {
  vec2 i = floor(p), f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hashCell(i, ${NOISE_MASK}, 9u), hashCell(i + vec2(1.0, 0.0), ${NOISE_MASK}, 9u), f.x),
    mix(hashCell(i + vec2(0.0, 1.0), ${NOISE_MASK}, 9u), hashCell(i + vec2(1.0, 1.0), ${NOISE_MASK}, 9u), f.x), f.y);
}
// The ring a hit sends outwards, thinner the sharper, at a place given in picture
// heights from the middle.
float ring(vec2 at, float sharp) {
  float x = (length(at - uStruck) - (1.0 - uHit) * 1.5) * sharp;
  return min(uPunch, 1.6) * exp(-x * x);
}
`;

/** One filter's whole fragment shaders, its first pass (if it has one) before the one that draws the picture. */
export const filterShaders = ({ first, body }: FilterShader): string[] => [
  ...(first ? [`${HEAD}${first}
void main() { o = first(floor(gl_FragCoord.xy)); }`] : []),
  `${HEAD}${body}
void main() { o = vec4(mix(pic(vUv), clamp(filtered(vUv), 0.0, 1.0), uAmount), 1.0); }`,
];

/** The moment a filter is drawn for. */
export interface FilterFrame {
  /** Whose hits these are: two scenes are drawn during a crossfade. */
  sceneId: string;
  nowMs: number;
  /** AnimSong.playing. */
  playing: number;
}

export interface FilterStage {
  /** Draws the `w` x `h` picture `from` through `look` into `into` (null: the canvas).
   *  Expects BLEND, DEPTH_TEST, SCISSOR_TEST and CULL_FACE off; leaves its
   *  program, viewport and framebuffer bound. */
  draw(look: FilterLook, frame: FilterFrame, from: WebGLTexture, w: number, h: number, into: WebGLFramebuffer | null): void;
  dispose(): void;
}

export function createFilterStage(gl: WebGL2RenderingContext): FilterStage {
  const targets = createTargetList();
  const programs = new Map<FilterName, GLProgram[]>();
  const hits = new Map<string, FilterHit>();
  let small: ColorTarget | null = null;
  /** By firstScale. */
  const firsts = new Map<number, ColorTarget>();
  let shrink: GLProgram | null = null;
  let vao: WebGLVertexArrayObject | null = null;
  let clock = 0;
  let lastMs = 0;

  function smallFor(w: number, h: number): ColorTarget {
    const sh = Math.min(h, SMALL_H);
    const sw = Math.max(1, Math.round((w * sh) / h));
    if (small && small.w === sw && small.h === sh) return small;
    targets.freeAll(gl);
    firsts.clear();
    small = targets.add(gl, sw, sh, { internalFormat: gl.SRGB8_ALPHA8, minFilter: gl.LINEAR_MIPMAP_LINEAR, mipmap: true, label: "filter stage" });
    return small;
  }

  function firstFor(copy: ColorTarget, scale: number): ColorTarget {
    const known = firsts.get(scale);
    if (known) return known;
    const [w, h] = [Math.ceil(copy.w * scale), Math.ceil(copy.h * scale)];
    const add = (opts: ColorTargetOptions): ColorTarget => targets.add(gl, w, h, { ...opts, label: "filter stage" });
    let t: ColorTarget | null = null;
    if (gl.getExtension("EXT_color_buffer_float") ?? gl.getExtension("EXT_color_buffer_half_float")) {
      try {
        t = add({ internalFormat: gl.RGBA16F, type: gl.HALF_FLOAT });
      } catch {
        // Some devices name the extension and still can't draw into one.
      }
    }
    t ??= add({});
    firsts.set(scale, t);
    return t;
  }

  function programsFor(name: FilterName): GLProgram[] {
    const known = programs.get(name);
    if (known) return known;
    const list: GLProgram[] = [];
    // Both passes compile at once: a filter is picked mid-show.
    deferProgramChecks(() => {
      for (const source of filterShaders(FILTER_SHADERS[name])) list.push(createProgram(gl, source));
    });
    for (const p of list) {
      p.use();
      p.setI("uPic", 0);
      p.setI("uSmall", 1);
      p.setI("uFirst", 2);
    }
    programs.set(name, list);
    return list;
  }

  function bind(unit: number, tex: WebGLTexture | null): void {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
  }

  return {
    draw(look, frame, from, w, h, into) {
      const step = Math.min(MAX_STEP_MS, Math.max(0, frame.nowMs - lastMs)) / 1000;
      lastMs = frame.nowMs;
      clock = (clock + step * filterPace(frame.playing)) % FILTER_CLOCK_SEC;
      const hit = stepFilterHit(hits.get(frame.sceneId) ?? NO_HIT, look.reading, frame.nowMs / 1000);
      hits.set(frame.sceneId, hit);

      vao ??= createFullscreenQuad(gl);
      if (!shrink) {
        shrink = createProgram(gl, SMALL_FRAG);
        shrink.use();
        shrink.setI("uPic", 0);
      }
      const copy = smallFor(w, h);
      const passes = programsFor(look.name);
      const first = passes.length > 1 ? firstFor(copy, FILTER_SHADERS[look.name].firstScale ?? 1) : null;
      for (const unit of [2, 1]) bind(unit, null);
      bind(0, from);
      gl.bindFramebuffer(gl.FRAMEBUFFER, copy.fbo);
      gl.viewport(0, 0, copy.w, copy.h);
      shrink.use();
      shrink.setV2("uStep", 1 / copy.w, 1 / copy.h);
      drawFullscreenQuad(gl, vao);
      bind(1, copy.tex);
      gl.generateMipmap(gl.TEXTURE_2D);

      const [x, y] = strikePoint(hit.count);
      for (const p of passes) {
        const isFirst = first !== null && p === passes[0];
        if (first) bind(2, isFirst ? null : first.tex);
        gl.bindFramebuffer(gl.FRAMEBUFFER, isFirst ? first.fbo : into);
        gl.viewport(0, 0, isFirst ? first.w : w, isFirst ? first.h : h);
        p.use();
        p.setV2("uRes", w, h);
        if (first) p.setV2("uFirstSize", first.w, first.h);
        p.setF("uTime", clock);
        p.setF("uSize", filterSize(look.size, w / h));
        p.setF("uAmount", look.amount);
        p.setF("uHit", hit.left);
        p.setF("uPunch", hit.left * hit.force * look.punch);
        p.setF("uCount", hit.count % 256);
        p.setV2("uStruck", (x * w) / h, y);
        drawFullscreenQuad(gl, vao);
      }
      for (const unit of [2, 1, 0]) bind(unit, null);
    },
    dispose() {
      targets.freeAll(gl);
      firsts.clear();
      small = null;
      for (const list of programs.values()) for (const p of list) p.dispose();
      programs.clear();
      shrink?.dispose();
      shrink = null;
      if (vao) gl.deleteVertexArray(vao);
      vao = null;
    },
  };
}
