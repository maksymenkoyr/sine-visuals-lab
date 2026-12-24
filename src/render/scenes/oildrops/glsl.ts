// Oil Drops' shaders: the paint underneath (PAINT_FRAG, one fullscreen pass)
// and the drops on top (DROP_VERT + DROP_FRAG, one instanced quad per drop,
// blended over the paint in drawing order). Both read the common uniforms,
// the scene's settings and its drives through sceneCommon.ts, so index.ts
// uploads them with uploadCommonUniforms like any fullscreen scene.
//
// The paint is a few octaves of value noise, each octave turned by OCTAVE_TURN
// against the last so the square lattice doesn't show, and read at its own
// wrapped slide (uPaintDrift, the sheet's translation from drops.ts, turned
// and wrapped per octave in index.ts as noiseHash.ts's header requires) and
// its own depth along a time axis, so the paint slowly boils under drops that
// ride it. Two warps (WARP_FREQ) fold it, and its veins are level lines of the
// folded field, so they follow the folds the way poured paint marbles. They
// brighten with uLive, the smoothed loudness. A ring from a kick (uRing) bends
// the paint outward and draws a pale crest on it. Glitter is a lattice of
// flakes that flash when their random facet comes round, the treble bringing
// more of them round at once.
//
// A drop is drawn in unit-disc coordinates (vQ, 1 at the rim) on a quad
// QUAD_PAD radii wide, so the lens ring and the shadow outside the rim fit
// on it. The shading follows what was measured per colour family
// (docs/scenes/oildrops.md): one light for the whole frame from the upper
// left (LIGHT_DIR), a body tilted toward it, a fall-off toward the rim, a
// soft highlight, glitter inside the pink ones, a soft edge EDGE_WIDTH wide in
// width units (not radii, so a bead's edge is as soft as a pool's), a shadow
// on the paint to the lower right, and a clear lens ring around a share of the
// big drops. On top of what was measured, so the drops read as wet and heavy:
// a dark side, a crescent of light coming out through the oil on that side, a
// bright line along the lit rim, and a near-white glint. All of it scales with
// Gloss, and the fine parts fade out on beads. A ring passing under a drop
// lights its rim. Colour is premultiplied and blended ONE, ONE_MINUS_SRC_ALPHA,
// so the shadow and the lens ring's dark edge are plain alpha over the paint.
import { NOISE_HASH_GLSL, NOISE_MASK } from "../../noiseHash.ts";
import { PALETTE_INK_COUNT } from "../../palette.ts";
import { RING_COUNT, FAMILY_COUNT, FAMILY_MAGENTA, FAMILY_ORANGE, FAMILY_PINK, FAMILY_PURPLE, FAMILY_RED, FAMILY_YELLOW } from "./drops.ts";

/** Octaves of the paint's noise, its base frequency in cells per width unit
 *  and how much each finer octave slides faster (the paint shader's per-
 *  octave drift is wrapped by index.ts with these). */
export const PAINT_OCTAVES = 5;
export const PAINT_FREQ = 2.2;
export const PAINT_LACUNARITY = 2.05;
/** How fast the paint's base octave boils along the time axis, in cells
 *  per second, and how much faster each finer octave; the measured paint
 *  between the drops barely changes shape, so this is slow. */
export const BOIL_RATE = 0.012;
export const BOIL_OCTAVE_GROWTH = 1.7;
/** Golden-ratio stagger between octaves' depths: value noise loses contrast
 *  halfway between two lattice slices, and octaves passing that point
 *  together would make the whole paint breathe. */
export const BOIL_STAGGER = 0.618;
/** How far each octave is turned against the last, in radians. */
export const OCTAVE_TURN = 0.65;
/** The lattices the folds and the threads' mask are read on, in cells per width
 *  unit; like the octaves, each has its own wrapped slide. */
export const WARP_FREQ: readonly number[] = [1.3, 2.6, 3.4];

/** How many radii the drop's quad spans from its centre: the shadow and
 *  the lens ring reach to about 1.45. */
const QUAD_PAD = 1.5;
/** The pixel widths of the veins, the lines on a drop and the flakes are tuned
 *  on a frame this wide; elsewhere they keep the same share of the frame. Where
 *  that is too thin to draw they are drawn wider and lose light by as much, or
 *  they would cover the paint in a small view. */
const LINE_FRAME_W = 1920;
/** The soft edge's 10–90% width in width units. The clips have 7–9 px at 1920
 *  wide; a little less here, since that much blurs the lit rim away. */
const EDGE_WIDTH = 0.003;
/** Where the light comes from, in the frame's plane (x right, y up):
 *  about 25° left of straight up, as every family's lit side agreed. */
const LIGHT_DIR: readonly [number, number] = [-0.42, 0.91];
/** The lens ring's inner and outer radii, in radii. */
const LENS_IN = 1.17;
const LENS_OUT = 1.28;
/** The dark line at the rim, as a share of the body's brightness, and the
 *  shadow's darkest alpha just outside the rim on the far side. */
const RIM_DARK = 0.18;
const SHADOW_ALPHA = 0.34;
/** The drop's surface: its slope at the rim, and how high the light stands over
 *  the paint. Together they put the glint at about 0.7 of the radius. */
const DOME_SLOPE = 1.4;
const LIGHT_HEIGHT = 1.0;
/** The Gloss setting times this is how strong the light is, 1 being the
 *  strength measured on the clips. */
const GLOSS_GAIN = 2.2;

/** Per family (drops.ts's FAMILY_* order): the body's tilt toward the light,
 *  the brightness at 0.85–0.92 r relative to the body, the highlight's peak
 *  over the body and how much glitter the drop carries. Measured per
 *  colour family on the clips, except that red and orange have more highlight
 *  than theirs: without it most of the frame is flat discs. */
export const FAMILY_SHADING: ReadonlyArray<readonly [tilt: number, fall: number, highlight: number, glitter: number]> = (() => {
  const t: Array<readonly [number, number, number, number]> = new Array(FAMILY_COUNT);
  t[FAMILY_RED] = [0.15, 0.95, 1.18, 0];
  t[FAMILY_MAGENTA] = [0.2, 0.93, 1.1, 0.4];
  t[FAMILY_ORANGE] = [0.27, 0.84, 1.25, 0];
  t[FAMILY_PINK] = [0.35, 0.86, 1.34, 1];
  t[FAMILY_YELLOW] = [0.1, 0.85, 1.06, 0];
  t[FAMILY_PURPLE] = [0.3, 0.86, 1.25, 0.8];
  return t;
})();

/** Per family, the drop's own colour (the Own colour mode). */
export const FAMILY_RGB: ReadonlyArray<readonly [number, number, number]> = (() => {
  const t: Array<readonly [number, number, number]> = new Array(FAMILY_COUNT);
  t[FAMILY_RED] = [0.78, 0.07, 0.1];
  t[FAMILY_MAGENTA] = [0.72, 0.14, 0.42];
  t[FAMILY_ORANGE] = [0.95, 0.44, 0.09];
  t[FAMILY_PINK] = [0.94, 0.42, 0.62];
  t[FAMILY_YELLOW] = [0.93, 0.78, 0.22];
  t[FAMILY_PURPLE] = [0.42, 0.22, 0.62];
  return t;
})();

/** Per Paint option (card.ts's PAINTS): the paint's deep colour, its mid
 *  colour and the pale vein colour. */
export const PAINT_RGB: ReadonlyArray<readonly [deep: readonly [number, number, number], mid: readonly [number, number, number], pale: readonly [number, number, number]]> = [
  [
    [0.03, 0.06, 0.2],
    [0.14, 0.28, 0.6],
    [0.5, 0.64, 0.84],
  ],
  [
    [0.02, 0.03, 0.1],
    [0.08, 0.12, 0.3],
    [0.22, 0.3, 0.5],
  ],
  // Room: the shader takes the palette's colours instead.
  [
    [0.03, 0.06, 0.2],
    [0.14, 0.28, 0.6],
    [0.5, 0.64, 0.84],
  ],
];

const f = (x: number) => x.toFixed(4);

/** Uniforms both passes declare on top of the common set. */
const SHARED_DECLS = `
const float LINE_PX = 1.0 / ${f(LINE_FRAME_W)}; // one pixel of that frame, in width units
uniform float uRoomAspect; // room height over width
uniform float uPxW;        // one screen pixel, in width units
uniform vec3 uPaintDeep;
uniform vec3 uPaintMid;
uniform vec3 uPaintPale;
uniform float uRoomColors; // 1 when Colour is Room
uniform float uLive;       // the loudness, smoothed
uniform float uGlitterAmt; // the Glitter setting with its treble lift applied
`;

/** The glitter lattice: a flake in some cells, flashing as its facet comes
 *  round. `p` is in width units; `amt` scales how many are lit at once. Only a
 *  point's own cell is searched, so a flake sits far enough in to be whole. */
const GLITTER_GLSL = `
float glitter(vec2 p, float cell, float amt, uint seed) {
  vec2 g = p / cell;
  vec2 i = floor(g);
  float has = hashCell(i, 0xffff, seed);
  if (has > 0.08) return 0.0;
  float own = mix(0.6, 2.2, pow(hashCell(i, 0xffff, seed + 29u), 2.0)) * LINE_PX / uPxW;
  float size = max(0.6, own);
  float inset = min(0.5, (size + 0.4) * uPxW / cell);
  vec2 off = clamp(hash2Cell(i, 0xffff, seed + 7u) * 0.6 + 0.2, inset, 1.0 - inset);
  float d = length(g - i - off) * cell / uPxW;
  float dot_ = (1.0 - smoothstep(size - 0.4, size + 0.4, d)) * (own / size) * (own / size);
  float ph = hashCell(i, 0xffff, seed + 13u);
  float rate = 0.6 + 1.8 * hashCell(i, 0xffff, seed + 19u);
  float facet = sin(uTime * rate + ph * 6.2831853);
  float flash = smoothstep(1.0 - 0.22 * max(amt, 0.01), 1.0, facet);
  return dot_ * flash;
}`;

export const PAINT_FRAG = `
${NOISE_HASH_GLSL}
${SHARED_DECLS}
uniform float uPaintDrift[${PAINT_OCTAVES * 2}];
uniform float uBoilDepth[${PAINT_OCTAVES}];
uniform float uWarpDrift[${WARP_FREQ.length * 2}];
uniform vec4 uRing[${RING_COUNT}]; // x, y, radius (width units), strength left

float hash3Cell(vec3 c, uint seed) {
  uint h = cellBits(c.xy, ${NOISE_MASK}, seed) ^ (uint(int(c.z) & ${NOISE_MASK}) * 0x85ebca6bu);
  return float(uhash(h) >> 8u) * (1.0 / 16777216.0);
}

float vnoise3(vec2 p, float t, uint seed) {
  vec3 i = floor(vec3(p, t));
  vec3 fr = vec3(p, t) - i;
  vec3 u = fr * fr * (3.0 - 2.0 * fr);
  float a0 = mix(mix(hash3Cell(i, seed), hash3Cell(i + vec3(1.0, 0.0, 0.0), seed), u.x),
                 mix(hash3Cell(i + vec3(0.0, 1.0, 0.0), seed), hash3Cell(i + vec3(1.0, 1.0, 0.0), seed), u.x), u.y);
  float a1 = mix(mix(hash3Cell(i + vec3(0.0, 0.0, 1.0), seed), hash3Cell(i + vec3(1.0, 0.0, 1.0), seed), u.x),
                 mix(hash3Cell(i + vec3(0.0, 1.0, 1.0), seed), hash3Cell(i + vec3(1.0, 1.0, 1.0), seed), u.x), u.y);
  return mix(a0, a1, u.z);
}

const mat2 TURN = mat2(${f(Math.cos(OCTAVE_TURN))}, ${f(Math.sin(OCTAVE_TURN))}, ${f(-Math.sin(OCTAVE_TURN))}, ${f(Math.cos(OCTAVE_TURN))});

// Each octave turned, at its own wrapped slide and depth; the paint rides the sheet.
float paintFbm(vec2 p) {
  float sum = 0.0;
  float amp = 1.0;
  float norm = 0.0;
  vec2 q = p * ${f(PAINT_FREQ)};
  for (int k = 0; k < ${PAINT_OCTAVES}; k++) {
    sum += amp * vnoise3(q + vec2(uPaintDrift[k * 2], uPaintDrift[k * 2 + 1]) + float(k) * vec2(3.1, 7.7), uBoilDepth[k], 101u + uint(k));
    norm += amp;
    amp *= 0.5;
    q = TURN * q * ${f(PAINT_LACUNARITY)};
  }
  return sum / norm;
}

vec2 warpAt(vec2 p, int k, float freq, uint seed) {
  vec2 q = p * freq + vec2(uWarpDrift[k * 2], uWarpDrift[k * 2 + 1]);
  return vec2(vnoise3(q + vec2(11.0, 5.0), uBoilDepth[k], seed), vnoise3(q + vec2(2.0, 19.0), uBoilDepth[k], seed + 1u)) - 0.5;
}

// A level line of the folded field, never thinner than 1.5 px; px is how much
// the field changes over one.
float vein(float n, float level, float halfWidth, float px) {
  float own = max(halfWidth, 1.5 * px * LINE_PX / uPxW);
  float w = max(own, 1.5 * px);
  return (1.0 - smoothstep(0.0, w, abs(n - level))) * own / w;
}

${GLITTER_GLSL}

void main() {
  vec2 uv = roomUv(vUv);
  vec2 p = vec2(uv.x, uv.y * uRoomAspect);
  // Rings from kicks: the paint is pushed outward in a band around the front.
  float swellLight = 0.0;
  vec2 L = vec2(${f(LIGHT_DIR[0])}, ${f(LIGHT_DIR[1])});
  for (int k = 0; k < ${RING_COUNT}; k++) {
    if (uRing[k].w <= 0.0) continue;
    vec2 away = p - uRing[k].xy;
    float d = length(away);
    float off = d - uRing[k].z;
    vec2 out_ = away / max(d, 1e-4);
    float bump = uRing[k].w * exp(-pow(off / 0.022, 2.0));
    p -= out_ * 0.02 * bump;
    // A swell in the paint: its outer slope is lit on the light's side and
    // shaded on the other, its inner slope the other way round.
    swellLight += bump * (off / 0.022) * dot(out_, L) * 1.6 + 0.35 * bump;
  }
  vec2 warp = 0.9 * warpAt(p, 0, ${f(WARP_FREQ[0])}, 77u) + 0.35 * warpAt(p, 1, ${f(WARP_FREQ[1])}, 79u);
  float n = paintFbm(p + warp);
  float px = fwidth(n);
  float v = clamp(0.5 + 2.44 * (n - 0.5), 0.0, 1.0);
  float wide = vein(n, 0.5, 0.035, px);
  float mask = vnoise3(p * ${f(WARP_FREQ[2])} + vec2(uWarpDrift[4], uWarpDrift[5]), uBoilDepth[2], 83u);
  float thin = max(vein(n, 0.42, 0.008, px), max(vein(n, 0.6, 0.008, px), vein(n, 0.68, 0.008, px))) * smoothstep(0.42, 0.68, mask);
  float live = smoothstep(0.0, 0.5, uLive);
  // Bands along the folds, the layers of a pour.
  v += 0.13 * sin(n * 60.0);
  vec3 col = mix(uPaintDeep, uPaintMid, smoothstep(0.35, 1.1, v));
  vec3 pale = uPaintPale;
  vec3 bright = uPaintPale;
  vec3 spark = vec3(0.85, 0.92, 1.0);
  if (uRoomColors > 0.5) {
    col = mix(uPalGround, palRamp(0.45 * v), smoothstep(0.25, 1.1, v));
    pale = palRamp(0.6);
    bright = palRamp(0.95);
    spark = bright;
  }
  col *= mix(0.55, 1.0, live);
  col = mix(col, pale, mix(0.1, 0.35, live) * wide);
  col = mix(col, bright, mix(0.3, 0.95, live) * thin);
  col = max(vec3(0.0), col * (1.0 + swellLight) + pale * 0.16 * swellLight);
  // Glitter rides the base octave's slide.
  vec2 gp = p + vec2(uPaintDrift[0], uPaintDrift[1]) / ${f(PAINT_FREQ)};
  float gl = glitter(gp, 0.0045, uGlitterAmt, 3u) + 0.6 * glitter(gp + vec2(0.37, 0.11), 0.0032, uGlitterAmt, 5u);
  col += uGlitterAmt * gl * spark;
  outColor = vec4(col, 1.0);
}
`;

export const DROP_VERT = `#version 300 es
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aDrop;  // x, y (width units), radius, seed
layout(location = 2) in vec4 aStyle; // family, lens, hit, spare
uniform vec4 uViewport;
uniform float uRoomAspect;
out vec2 vQ;
flat out vec4 vDrop;
flat out vec4 vStyle;
void main() {
  vec2 pos = aDrop.xy + aCorner * aDrop.z * ${f(QUAD_PAD)};
  vec2 room = vec2(pos.x, pos.y / uRoomAspect);
  vec2 scr = (room - uViewport.xy) / uViewport.zw;
  gl_Position = vec4(scr * 2.0 - 1.0, 0.0, 1.0);
  vQ = aCorner * ${f(QUAD_PAD)};
  vDrop = aDrop;
  vStyle = aStyle;
}`;

export const DROP_FRAG = `
${NOISE_HASH_GLSL}
${SHARED_DECLS}
uniform vec4 uFamShade[${FAMILY_COUNT}]; // tilt, fall, highlight, glitter
uniform vec3 uFamRgb[${FAMILY_COUNT}];
in vec2 vQ;
flat in vec4 vDrop;
flat in vec4 vStyle;

${GLITTER_GLSL}

void main() {
  float rho = length(vQ);
  float r = vDrop.z;
  int fam = int(vStyle.x + 0.5);
  vec4 sh = uFamShade[fam];
  vec3 base = uRoomColors < 0.5 ? uFamRgb[fam] : uPalInk[fam - (fam / ${PALETTE_INK_COUNT}) * ${PALETTE_INK_COUNT}];
  vec2 L = vec2(${f(LIGHT_DIR[0])}, ${f(LIGHT_DIR[1])});
  // The soft edge in radii: a fixed width on screen, never under two pixels.
  float e = min(0.6, max(${f(EDGE_WIDTH)}, 2.0 * uPxW) / r);

  float gloss = uGloss * ${f(GLOSS_GAIN)};
  vec2 dir = vQ / max(rho, 1e-4);
  float side = dot(dir, L); // 1 toward the light, -1 away from it
  // A bead is too small for a rim and a glint: they would fill it.
  float fine = smoothstep(0.007, 0.016, r);
  float pxR = uPxW / r;
  float lineR = LINE_PX / r;

  // A flat pool with a round shoulder: the slope grows with the square of the
  // radius, so the light turns near the edge and the middle stays calm.
  vec3 N = normalize(vec3(vQ * rho * ${f(DOME_SLOPE)}, 1.0));
  vec3 L3 = normalize(vec3(L, ${f(LIGHT_HEIGHT)}));
  float level = L3.z;
  float shade = 1.0 + gloss * (0.32 + 0.5 * sh.x) * (dot(N, L3) - level);
  shade *= mix(1.0, sh.y, smoothstep(0.6, 0.92, rho));
  float rimC = 1.0 - 0.7 * e;
  float rimLine = exp(-pow((rho - rimC) / (0.35 * e + 0.004), 2.0));
  shade *= 1.0 - ${f(RIM_DARK)} * rimLine;
  vec2 hq = vQ - 0.42 * L;
  shade += (sh.z - 1.0) * 0.6 * gloss * exp(-dot(hq, hq) / (2.0 * 0.3 * 0.3));
  // Oil gets deeper in the shade, not greyer.
  vec3 pure = base / max(base.r, max(base.g, base.b));
  // In silence the light over the drops goes down with the ground's.
  float lamp = mix(0.68, 1.0, smoothstep(0.0, 0.5, uLive));
  vec3 col = lamp * base * max(0.12, shade) * mix(vec3(1.0), pure, clamp(1.4 * (1.0 - shade), 0.0, 1.0));
  // Light coming out through the oil on the far side.
  float crescent = exp(-pow((rho - 0.82) / 0.08, 2.0)) * pow(max(0.0, -side), 3.0);
  col += base * mix(pure, vec3(1.0), 0.3) * 0.26 * gloss * fine * crescent;
  // The shoulder mirrors the paint around it, and the light on the lit side.
  float edgeOn = pow(min(rho, 1.0), 7.0) * fine;
  vec3 mirror = uRoomColors < 0.5 ? uPaintPale : palRamp(0.6);
  col += mirror * 0.11 * gloss * edgeOn;
  float rimOwn = max(0.016, 0.75 * lineR);
  float rimW = max(rimOwn, 0.75 * pxR);
  float rim = exp(-pow((rho - 0.93) / rimW, 2.0)) * fine * rimOwn / rimW;
  col += mix(base, vec3(1.0), 0.55) * rim * (min(1.0, 0.45 * gloss) * 0.5 * smoothstep(0.1, 1.0, side) + 0.8 * vStyle.z);
  // The glint: the light itself in the shoulder, sharp, with a soft one around it.
  float facing = max(0.0, dot(N, normalize(L3 + vec3(0.0, 0.0, 1.0))));
  float glint = smoothstep(0.55, 0.8, pow(facing, 90.0)) + 0.12 * lamp * pow(facing, 18.0);
  col = mix(col, vec3(1.0, 0.97, 0.94), min(0.95, 0.42 * gloss) * fine * min(1.0, glint) * smoothstep(0.25, 0.45, rho));
  // Glitter inside the glossy drops, moving with the drop.
  if (sh.w > 0.0) {
    vec2 gp = vQ * r + vDrop.w * 13.7;
    col += sh.w * uGlitterAmt * glitter(gp, 0.0038, uGlitterAmt, 23u) * (1.0 - smoothstep(0.8, 0.95, rho)) * vec3(1.0, 0.95, 0.9);
  }
  float body = 1.0 - smoothstep(1.0 - e, 1.0 + 0.15 * e, rho);

  // Shadow on the paint, to the lower right, fading out by 1.45 r.
  float shadow = min(0.75, ${f(SHADOW_ALPHA)} * gloss) * pow(max(0.0, -side), 1.5) * smoothstep(0.98, 1.0 + 0.3 * e, rho) * (1.0 - smoothstep(1.05, 1.45, rho));

  // The oil tints the light that comes through it: its colour glows in the
  // near part of the shadow.
  vec3 tinted = base * 0.1 * gloss * fine * pow(max(0.0, -side), 3.0) * smoothstep(0.98, 1.0 + 0.3 * e, rho) * (1.0 - smoothstep(1.0, 1.22, rho));

  // The lens ring: a clear ring whose inner edge catches light and whose
  // outer edge is a thin dark line.
  float lensA = 0.0;
  vec3 lensCol = vec3(0.0);
  if (vStyle.y > 0.5) {
    float lit = 0.5 + 0.5 * side;
    float lineW = max(pxR, lineR);
    float inner = exp(-pow((rho - ${f(LENS_IN)}) / (1.2 * lineW + 0.008), 2.0)) * (1.2 * lineR + 0.008) / (1.2 * lineW + 0.008);
    float outer = exp(-pow((rho - ${f(LENS_OUT)}) / (lineW + 0.006), 2.0)) * (lineR + 0.006) / (lineW + 0.006);
    float between = smoothstep(${f(LENS_IN)}, ${f(LENS_IN)} + 0.02, rho) * (1.0 - smoothstep(${f(LENS_OUT)} - 0.02, ${f(LENS_OUT)}, rho));
    lensA = 0.22 * inner * lit + 0.24 * outer + 0.04 * between;
    lensCol = vec3(1.0) * 0.22 * inner * lit + base * 0.04 * between;
  }

  float alpha = clamp(body + (1.0 - body) * (shadow + lensA), 0.0, 1.0);
  outColor = vec4(col * body + (1.0 - body) * (lensCol + tinted), alpha);
}
`;
