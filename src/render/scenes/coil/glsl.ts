import { NOISE_HASH_GLSL, NOISE_MASK } from "../../noiseHash.ts";
import { PALETTE_GLSL } from "../../palette.ts";
import { COIL_RAMP, coilPaletteRGB } from "./coilMotion.ts";
import { DRIVE_GLSL, ROOM_UV_GLSL, settingUniformName } from "../../sceneCommon.ts";
import type { SceneSetting } from "../../sceneSettings.ts";

type RGB = readonly [number, number, number];

/** Stripe period at Stripes = 1 (log-scale). Set from a side-by-side with the
 *  ref's frames/look_4.jpg bow-tie (~7 red lines per lobe): the first
 *  estimate from counting lines over r 0.3→0.02 (≈0.4) drew about half as
 *  many bands as the ref at the same size. The Stripes setting is
 *  `period = BASE_PERIOD / stripes`, so right = more stripes. */
export const BASE_PERIOD = 0.22;

/** The log-size one stripe period covers. Stripes has a floor because a typed
 *  custom value can be 0. */
export function stripePeriod(stripes: number): number {
  return BASE_PERIOD / Math.max(0.05, stripes);
}

/** Fixed loop bound the JS-uniform march count (uMaxSteps, quality's own
 *  raymarchSteps — reused rather than inventing a parallel N, same idea as
 *  every raymarched scene in this repo) can't exceed; quality.raymarchSteps
 *  tops out at 96 (quality.ts), so this only ever clips a future preset. */
const MAX_MARCH_STEPS = 128;
/** Halvings of the last step: with 5 the edge of a band was found a pixel off,
 *  each pixel its own way, and came out as teeth. */
const BISECT_STEPS = 9;
/** Log-size one march covers at its first step's length (it covers more, as
 *  steps grow). */
const MARCH_SPAN = 2.5;

/** The empty frame: the reference's lilac hue (#aa85bb), deep, falling off
 *  from the middle to the corners. */
const GROUND_CENTRE: RGB = [0.2, 0.102, 0.267]; // #331a44
const GROUND_EDGE: RGB = [0.047, 0.024, 0.075]; // #0c0613

/** What a tiled copy keeps of the last frame, per feedback generation: the
 *  copies stand behind the figure and die out within three generations. The
 *  reference measures about 0.7 on its own pale ground. */
const FEEDBACK_FADE = 0.45;
/** Where a copy fades out inside its unit tile, as a distance from the tile's
 *  middle. Round, and nothing left at 0.5: a figure larger than the frame is
 *  cut there, which shows as a straight seam. */
const TILE_FADE = [0.3, 0.5] as const;
/** How far the figure's shadow falls on the copies behind it, in half-heights. */
const SHADOW_REACH = 0.22;

/** Band widths in half-heights. Below CRISP_BAND a band loses its ridge and
 *  starts to blend into the bands' average colour, all of it by FLAT_BAND, and
 *  the coil opens into light. Drawn in full, the centre is grey static. */
const CRISP_BAND = 0.00494;
const FLAT_BAND = 0.00148;
/** The same widths in target pixels, where a small target can't draw a band that
 *  fine. Bands lost only to this take the average colour, not the light: the
 *  light would cover most of the figure at floor quality. */
const CRISP_PX = 2;
const FLAT_PX = 0.6;
/** The same for bands pinched along a flank, which are only narrow one way. */
const PINCH_CRISP_PX = 2;
const PINCH_FLAT_PX = 0.5;
/** Figure radii per second the kick's ring of light travels at. */
const KICK_RING_SPEED = 3.6;

function rampAverage(): RGB {
  const sum = [0, 0, 0];
  const n = 200;
  for (let i = 0; i < n; i++) {
    const c = coilPaletteRGB((i + 0.5) / n);
    for (let k = 0; k < 3; k++) sum[k] += c[k] / n;
  }
  return [sum[0], sum[1], sum[2]];
}

function glslVec3(c: readonly [number, number, number]): string {
  return `vec3(${c.map((x) => x.toFixed(3)).join(", ")})`;
}
const RAMP_STOPS = COIL_RAMP.stops.map((s) => s.toFixed(2));
function rampSpan(a: number, b: number): string {
  return (COIL_RAMP.stops[b] - COIL_RAMP.stops[a]).toFixed(4);
}

function buildSettingUniformsGlsl(settings: readonly SceneSetting[]): string {
  return settings.map((s) => `uniform float ${settingUniformName(s.key)};`).join("\n");
}

function buildDriveUniformsGlsl(settings: readonly SceneSetting[]): string {
  return DRIVE_GLSL(settings);
}

/** G's SDF, the flow-phase-driven stack search that picks the visible
 *  nested copy, and the two-stop-per-half palette ramp — shared by every
 *  pass that needs to know "what colour is this pixel" (today, just the
 *  scene pass; a future style pass could reuse it). See coilMotion.ts's
 *  header for the model this mirrors in JS (rollShape/stepCoil) and
 *  index.ts's header for the shape-parameter uniform names below
 *  (uShape*, uStreamed, uWound, uL, uSpinAngle — all JS-computed per frame state, never a
 *  SceneSetting, so they're declared here rather than via
 *  buildSettingUniformsGlsl). */
const COIL_MODEL_GLSL = `
// How far the bands have streamed, in stripe periods, and how far that wound the
// stack, in radians (coilMotion.ts's bands and wound).
uniform float uStreamed;
uniform float uWound;
uniform float uL;
uniform float uSpinAngle;
uniform float uShapeBaseAngle;
uniform float uShapeVerm;
uniform float uShapeLobeA;
uniform float uShapeLobeB;
uniform float uShapeWobble;
uniform float uShapeTwist;
uniform float uShapeArmsBlend;
uniform float uShapeReach;

// One lobe: an ellipse (radial semi-axis a, tangential semi-axis b) centred
// uShapeVerm out along ang. The (length(n)-1)*min(a,b) form keeps the
// zero level-set exact (an ellipse boundary) while giving a reasonably
// metric-scaled SDF off it, which is what the bisection refine and the
// outer-copy edge shade both want.
float lobeSdf(vec2 q, float ca, float sa, float a, float b) {
  vec2 c = uShapeVerm * vec2(ca, sa);
  vec2 u = q - c;
  vec2 local = vec2(u.x * ca + u.y * sa, -u.x * sa + u.y * ca);
  vec2 n = local / vec2(max(a, 0.001), max(b, 0.001));
  return (length(n) - 1.0) * min(a, b);
}

// G itself: union of 4 lobes at baseAngle + j*90deg, in units of its own reach
// (uShapeReach, coilMotion.ts's shapeReach), so the drawn radius is e^l for
// every roll. Lobes j=1,3 (the pair that turns a 2-arm shape into a 4-arm one)
// scale toward zero as uShapeArmsBlend -> 0, so a lobe count never pops.
// wobble bends the radius by a cos(2*arms*phi) harmonic before the lobe test,
// for the pinched/bow-tie
// variety the ref's silhouettes show.
float coilSdf(vec2 q) {
  vec2 p = q * uShapeReach;

  float phi = atan(p.y, p.x);
  float armsEff = mix(2.0, 4.0, uShapeArmsBlend);
  float wob = 1.0 + uShapeWobble * cos(2.0 * armsEff * phi);
  p /= max(wob, 0.2);

  // The four lobe directions are the base direction turned by 0/90/180/270
  // degrees, so one cos/sin of the base angle gives all of them.
  float c0 = cos(uShapeBaseAngle), s0 = sin(uShapeBaseAngle);
  float lobeScale13 = max(uShapeArmsBlend, 0.001);
  float d = lobeSdf(p, c0, s0, uShapeLobeA, uShapeLobeB);
  d = min(d, lobeSdf(p, -s0, c0, uShapeLobeA * lobeScale13, uShapeLobeB * lobeScale13));
  d = min(d, lobeSdf(p, -c0, -s0, uShapeLobeA, uShapeLobeB));
  d = min(d, lobeSdf(p, s0, -c0, uShapeLobeA * lobeScale13, uShapeLobeB * lobeScale13));
  return d;
}

// Copy l's own SDF at screen point p (Model section): rotate by
// R(wound - twist*l) then shrink by e^-l into G's unit space. Twist here is
// already the *effective* twist (rolled amount x the Twist setting) — see
// index.ts.
float copySdf(vec2 p, float l) {
  float ang = uWound - uShapeTwist * l;
  float ca = cos(ang), sa = sin(ang);
  vec2 rp = vec2(p.x * ca - p.y * sa, p.x * sa + p.y * ca) * exp(-l);
  return coilSdf(rp);
}

// Smallest l in [lMin, lMax] whose copy contains p: smaller copies paint on top
// of larger ones, so the first crossing found going up is the visible one. The
// caller starts it at the smallest copy that can reach p at all. Steps are
// finest there and grow, since nearly every pixel hits early and a petal
// thinner than a step comes out with a scalloped edge.
struct StackHit { bool found; float l; };

StackHit findVisibleCopy(vec2 p, float lMin, float lMax, int steps) {
  StackHit hit;
  hit.found = false;
  hit.l = lMin;
  if (lMax <= lMin) return hit;

  float sPrev = copySdf(p, lMin);
  if (sPrev <= 0.0) {
    hit.found = true;
    hit.l = lMin;
    return hit;
  }

  float dl = ${MARCH_SPAN.toFixed(1)} / float(steps);
  float prevL = lMin;
  float prevPrevL = lMin;
  float sPrevPrev = sPrev;
  float lo = lMin;
  float hi = lMin;
  bool found = false;
  for (int i = 1; i <= ${MAX_MARCH_STEPS}; i++) {
    if (i > steps || prevL >= lMax) break;
    float n = float(i);
    float li = min(lMin + dl * n * (1.0 + 0.01 * n), lMax);
    float s = copySdf(p, li);
    if (s <= 0.0) {
      lo = prevL;
      hi = li;
      found = true;
      break;
    }
    // A petal's edge can dip inside and out again between two samples. Try the
    // bottom of the dip, or the edge comes out as a row of dots.
    if (sPrev < s && sPrev < sPrevPrev && sPrev < 0.1) {
      float a = sPrevPrev - sPrev, b = s - sPrev;
      float dip = prevL + 0.5 * (li - prevL) * (a - b) / (a + b);
      if (copySdf(p, dip) <= 0.0) {
        lo = prevPrevL;
        hi = dip;
        found = true;
        break;
      }
    }
    prevPrevL = prevL;
    sPrevPrev = sPrev;
    prevL = li;
    sPrev = s;
  }
  if (!found) return hit;

  for (int b = 0; b < ${BISECT_STEPS}; b++) {
    float mid = 0.5 * (lo + hi);
    if (copySdf(p, mid) <= 0.0) hi = mid; else lo = mid;
  }
  hit.found = true;
  hit.l = hi;
  return hit;
}

// One stripe period: a SHARP red edge at t=0, a solid red run, then a fade
// through pink to white by t=0.5; the same in blue through pale lilac from
// t=0.5. The run lengths give the red/blue share the ref's frames measure
// (docs/scenes/coil/scripts/palette_share.py) — the "sharp edge on one side,
// soft gradient on the other" band look.
// Measured k-means colours (index.ts's header). Generated from
// coilMotion.ts's COIL_RAMP, the table coilPaletteRGB evaluates in
// tests/coil.test.ts, so the two cannot drift apart.
vec3 paletteRamp(float t) {
  float u = fract(t);
  vec3 red = ${glslVec3(COIL_RAMP.red)};
  vec3 pink = ${glslVec3(COIL_RAMP.pink)};
  vec3 blue = ${glslVec3(COIL_RAMP.blue)};
  vec3 lilac = ${glslVec3(COIL_RAMP.lilac)};
  vec3 white = ${glslVec3(COIL_RAMP.white)};
  if (u < ${RAMP_STOPS[0]}) return red;
  if (u < ${RAMP_STOPS[1]}) return mix(red, pink, (u - ${RAMP_STOPS[0]}) / ${rampSpan(0, 1)});
  if (u < ${RAMP_STOPS[2]}) return mix(pink, white, (u - ${RAMP_STOPS[1]}) / ${rampSpan(1, 2)});
  if (u < ${RAMP_STOPS[3]}) return blue;
  if (u < ${RAMP_STOPS[4]}) return mix(blue, lilac, (u - ${RAMP_STOPS[3]}) / ${rampSpan(3, 4)});
  return mix(lilac, white, (u - ${RAMP_STOPS[4]}) / ${(1 - COIL_RAMP.stops[4]).toFixed(4)});
}
`;

/** Pass 1 — the "scene" pass (index.ts's header): per pixel, the coil
 *  colour if some nested copy contains it, else the tiled ½-scale
 *  90°-rotated previous frame (the recursive background). Renders into an
 *  offscreen target sized to the canvas (capped by quality) rather than the
 *  default framebuffer, because this frame's own output has to be sampled
 *  back as next frame's "previous frame" — see index.ts's render(). */
export function buildSceneFrag(settings: readonly SceneSetting[], commonUniformsGlsl: string): string {
  return `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
${commonUniformsGlsl}
${buildSettingUniformsGlsl(settings)}
${buildDriveUniformsGlsl(settings)}
${ROOM_UV_GLSL}
${PALETTE_GLSL}
${NOISE_HASH_GLSL}
${COIL_MODEL_GLSL}
uniform sampler2D uPrevB;
uniform float uPeriod;
uniform float uSwell;
uniform float uKick;
uniform float uKickAge;

void main() {
  vec2 uv = roomUv(vUv);
  vec2 p0 = (uv - 0.5) * 2.0;
  p0.x *= uResolution.x / max(uResolution.y, 1.0);
  float ca = cos(uSpinAngle), sa = sin(uSpinAngle);
  vec2 p = vec2(p0.x * ca - p0.y * sa, p0.x * sa + p0.y * ca) * exp(-uSwell);

  // A copy reaches e^l and no further (coilSdf divides its reach out), plus a
  // margin for the angles shapeReach() doesn't sample. So nothing is there past
  // rMax, and no copy smaller than lMin can hold p. Below a pixel, copies can't
  // be told apart.
  float rMax = exp(uL) * 1.03;
  float lMin = log(max(length(p) / 1.03, 1.2 / max(uResolution.y, 1.0)));
  StackHit hit;
  hit.found = false;
  hit.l = lMin;
  if (length(p) <= rMax) hit = findVisibleCopy(p, lMin, uL, int(uMaxSteps));

  if (hit.found) {
    float period = uPeriod;
    float m = hit.l / period - uStreamed;
    float blend = clamp(uColours, 0.0, 1.0);
    // Which way the bands run here, from the visible copy's own field: a
    // screen derivative of hit.l breaks where one petal covers another.
    float scale = exp(hit.l);
    float e = 0.004 * scale;
    float s0 = copySdf(p, hit.l);
    vec2 g = vec2(copySdf(p + vec2(e, 0.0), hit.l) - s0, copySdf(p + vec2(0.0, e), hit.l) - s0) / e;
    float gLen = length(g);
    vec2 across = gLen > 1e-5 ? g / gLen : vec2(0.0);
    float dSdl = abs(copySdf(p, hit.l + 0.01) - s0) / 0.01;
    // Width of a band on screen: overall at this distance from the centre, in
    // half-heights, and exactly here, in pixels, which is far less where the
    // bands pinch along a flank.
    float bandAround = 0.5 * period * length(p) / sqrt(1.0 + uShapeTwist * uShapeTwist);
    float pixel = 2.0 / max(uResolution.y, 1.0);
    float bandPx = 0.25 * period * uResolution.y * dSdl / max(gLen, 1e-5);
    float crisp = smoothstep(max(${FLAT_BAND.toFixed(5)}, ${FLAT_PX.toFixed(1)} * pixel), max(${CRISP_BAND.toFixed(5)}, ${CRISP_PX.toFixed(1)} * pixel), bandAround);
    // Turned back by the spin, so the light stays at the upper left while the
    // coil turns.
    vec2 acrossScreen = vec2(across.x * ca + across.y * sa, -across.x * sa + across.y * ca);
    vec3 L = normalize(vec3(-0.5, 0.6, 0.65));
    vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
    float ring = (length(p) / exp(uL) - uKickAge * ${KICK_RING_SPEED.toFixed(2)}) / 0.14;
    float shine = uKick * exp(-ring * ring);

    // Four samples across the pixel, colour and light together: a band starts
    // on a hard edge in both, and either one alone leaves a row of dots there.
    vec3 col = vec3(0.0);
    for (int k = 0; k < 4; k++) {
      float mk = m + (float(k) - 1.5) * 0.125 / max(bandPx, 0.5);
      vec3 paint = mix(paletteRamp(mk), palette(fract(mk), uPalA, uPalB, uPalC, uPalD), blend);
      // Each red or blue run is a rounded ridge.
      vec3 N = normalize(vec3(acrossScreen * -cos(3.14159265 * fract(2.0 * mk)) * 0.8, 1.0));
      // The side away from the light goes violet, not grey: a grey shade
      // dirties the whites.
      vec3 lit = mix(vec3(0.6, 0.45, 0.74), vec3(1.06), smoothstep(-0.05, 0.75, dot(N, L)));
      col += 0.25 * (paint * lit + 0.35 * pow(max(dot(N, H), 0.0), 40.0) * (1.0 + 3.0 * shine));
    }

    vec3 average = mix(${glslVec3(rampAverage())}, uPalA, blend);
    col = mix(average * 0.8, col, smoothstep(${PINCH_FLAT_PX.toFixed(1)}, ${PINCH_CRISP_PX.toFixed(1)}, bandPx));
    // Where the bands end, the coil opens into light.
    vec3 core = mix(average * 1.1, vec3(1.0, 0.95, 1.0), 1.0 - smoothstep(0.0, ${CRISP_BAND.toFixed(5)}, bandAround));
    col = mix(core, col, crisp);
    col += 0.18 * shine;

    // The outermost band turns away at the silhouette, so the figure has a
    // thickness. By log-size, not by distance to the outer copy: that one's
    // outline runs across the petals lying on top of it.
    col *= mix(vec3(0.55, 0.42, 0.7), vec3(1.0), smoothstep(0.0, 0.035, uL - hit.l));

    outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  } else {
    // The tiling lives in screen space (p0), not the spun coil space: the
    // ref's tiles stay on a fixed grid while the coil turns.
    // Every other row is shifted by half a tile, and each copy has a size, a
    // turn and a light of its own: far ones small, dim and out of focus.
    vec2 q0 = p0 + vec2(0.5 * mod(floor(p0.y), 2.0) + 0.25, 0.0);
    vec2 C = floor(q0) + 0.5;
    vec2 h = hash2Cell(C, ${NOISE_MASK}, 3u);
    float near = h.x;
    float size = mix(0.75, 1.25, near);
    vec2 off = (vec2(h.y, fract(h.y * 7.31)) - 0.5) * 0.5 * max(1.0 - size, 0.0);
    vec2 d = clamp(q0 - C, -0.5, 0.5) - off;
    float turn = 6.2831853 * h.y + (near - 0.5) * 0.2 * uTime;
    // R90 (screen CCW, matching the reference's measured +rotation sign)
    // applied to the doubled tile-local offset -- see index.ts's header for
    // why this is always inside [-1,1]^2 (a 2x minification, hence the
    // explicit textureLod bias below).
    vec2 s = vec2(d.x * cos(turn) - d.y * sin(turn), d.x * sin(turn) + d.y * cos(turn)) * 2.0 / size;
    // s is in half-heights; only the previous frame's central square is
    // sampled, so x is divided by the aspect (a landscape frame's sides
    // never recurse).
    float aspect = uResolution.x / max(uResolution.y, 1.0);
    vec2 uvSample = clamp(vec2(0.5 + 0.5 * s.x / aspect, 0.5 + 0.5 * s.y), 0.0, 1.0);
    float w = 1.0 - smoothstep(${TILE_FADE[0].toFixed(2)}, ${TILE_FADE[1].toFixed(2)}, length(d) / min(size, 1.0));
    w *= mix(0.75, 1.5, near) * mix(0.7, 1.0, 0.5 + 0.5 * sin(6.2831853 * h.x * 5.0 + 0.35 * uTime));
    // Out of focus: a few taps on a coarse mip, wide enough to hide its texels.
    float blur = mix(0.03, 0.008, near) * uResolution.y;
    float lod = max(1.0, log2(blur));
    vec2 tapStep = 0.75 * blur / uResolution;
    vec4 echo = vec4(0.0);
    for (int k = 0; k < 5; k++) {
      float a = 6.2831853 * float(k) / 5.0;
      echo += 0.2 * textureLod(uPrevB, clamp(uvSample + tapStep * vec2(cos(a), sin(a)), 0.0, 1.0), lod);
    }
    float shadow = smoothstep(0.0, ${SHADOW_REACH.toFixed(2)}, max(copySdf(p, uL), 0.0) * exp(uL));
    outColor = echo * ${FEEDBACK_FADE.toFixed(2)} * w * mix(0.25, 1.0, shadow);
  }
}
`;
}

/** Pass 2: the picture over its ground, onto the screen. The ground stays out
 *  of the feedback texture (premultiplied colour, coverage in alpha), or its
 *  falloff would be tiled too. The texture is read at plain vUv because pass 1
 *  already applied roomUv; the ground needs it, for one falloff across a room. */
export const BLIT_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform vec4 uViewport;
uniform float uAspect;
uniform sampler2D uFrame;
${ROOM_UV_GLSL}
float brightness(vec2 uv) { return dot(texture(uFrame, uv).rgb, vec3(0.3, 0.6, 0.1)); }
void main() {
  // The coil's petals are a hard inside test, so their edges are softened here:
  // where brightness jumps, average along the edge.
  vec2 px = 1.0 / vec2(textureSize(uFrame, 0));
  vec4 tex = texture(uFrame, vUv);
  float l = brightness(vUv - vec2(px.x, 0.0)), r = brightness(vUv + vec2(px.x, 0.0));
  float b = brightness(vUv - vec2(0.0, px.y)), t = brightness(vUv + vec2(0.0, px.y));
  vec2 slope = vec2(r - l, t - b);
  float jump = length(slope);
  // A plain texture() inside the branch has no defined mip level.
  vec2 dx = dFdx(vUv), dy = dFdy(vUv);
  if (jump > 0.08) {
    vec2 along = vec2(-slope.y, slope.x) / jump * px;
    vec4 soft = 0.25 * (textureGrad(uFrame, vUv + 0.7 * along, dx, dy) + textureGrad(uFrame, vUv - 0.7 * along, dx, dy)
      + textureGrad(uFrame, vUv + 1.8 * along, dx, dy) + textureGrad(uFrame, vUv - 1.8 * along, dx, dy));
    tex = mix(tex, soft, 0.8 * smoothstep(0.08, 0.25, jump));
  }
  vec2 q = (roomUv(vUv) - 0.5) * 2.0 * vec2(uAspect, 1.0);
  vec3 ground = mix(${glslVec3(GROUND_CENTRE)}, ${glslVec3(GROUND_EDGE)}, smoothstep(0.1, 1.3, length(q)));
  // Half an 8-bit step either way, or a gradient this dark bands.
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
  outColor = vec4(tex.rgb + (1.0 - tex.a) * (ground + grain / 255.0), 1.0);
}
`;
