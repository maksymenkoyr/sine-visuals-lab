// Echoes' two shader passes — index.ts's header has the picture model this
// implements and why it is a feedback loop rather than a drawn stack.
//
// Pass 1 (STEP_FRAG) is one generation of the loop: per pixel, the previous
// frame sampled one step *back* along the flow field (so whatever was drawn
// travels one step forward along it), faded, with this frame's crisp outline
// screened on top. It writes two channels into an RGBA8 target: R is the
// line's brightness, G its freshness — 1 where the outline is drawn this
// frame, falling by the same fade every generation, so the display pass can
// tell a new line from an old echo without counting anything.
//
// The fade is linear — the same amount, uFadeStep, off every generation —
// so echo k is drawn at 1 − k·uFadeStep and the Echoes setting is exactly
// how many lines trail before they're gone. A proportional fade left a long
// tail of faint lines; the reference shows a handful of even ones that stop.
// It also keeps an RGBA8 target honest: a proportional fade rounds its last
// few levels back up and never reaches black.
//
// A 3D or 4D figure skips pass 1: its echoes are built in its own space by
// solids.ts's buildTrail and drawn by SEGMENT_VERT/SEGMENT_FRAG instead, one
// instanced quad per segment, into the same two channels (a MAX blend, so
// crossing lines merge like pass 1's screen instead of adding up). Each
// segment carries its two ends' magnification: the line is drawn wider where
// it's nearer and dimmed by distance (SEGMENT_FOG_*), the two depth cues a
// wireframe has besides perspective itself.
//
// Pass 2 (DISPLAY_FRAG) turns those two channels into colour: the measured
// warm white on black, or, with Colours raised, one colour of the room palette
// over its ground. Because the fade is linear, 1 − G is also where a pixel sits
// in the fan (0 at the outline, 1 at the last echo): Age tint moves the line
// along the palette by that place, and a Shockwave ring is a bump moving down it.
// For a flat shape Mirror lives in pass 1: the flow it samples is folded into
// mirrored wedges (MIRROR_GLSL), so the fan comes out symmetric. For a figure
// one wedge of the finished trail is drawn again for every arm (SEGMENT_VERT).
import { DRIVE_GLSL, ROOM_UV_GLSL, settingUniformName } from "../../sceneCommon.ts";
import type { SceneSetting } from "../../sceneSettings.ts";
import { NOISE_HASH_GLSL, NOISE_MASK } from "../../noiseHash.ts";

/** The line colour measured on the reference's wall projection (bright
 *  pixels minus the local wall, normalised — docs/scenes/echoes.md's
 *  Measurements), used at Colours = 0. */
const LINE_RGB: readonly [number, number, number] = [1.0, 0.94, 0.84];

/** How many shockwave rings can be out at once (index.ts keeps the list). */
export const MAX_RINGS = 4;

function settingUniformsGlsl(settings: readonly SceneSetting[]): string {
  return settings.map((s) => `uniform float ${settingUniformName(s.key)};`).join("\n");
}

/** A smooth 2D vector field: two independent channels of a 3D value noise
 *  (x, y on the screen in half-heights, z the drift phase), plus a second,
 *  finer octave. Hashed with noiseHash.ts's integer cell hash because the
 *  drift phase grows for as long as the scene runs — index.ts wraps it with
 *  wrapFlow before upload, and z's lattice index is masked to the same
 *  period, so the wrap is invisible. */
const FIELD_GLSL = `
${NOISE_HASH_GLSL}

float vnoise3(vec3 q, uint channel) {
  vec3 i = floor(q);
  vec3 f = q - i;
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  uint z0 = uint(int(i.z) & ${NOISE_MASK}) * 8u + channel;
  uint z1 = uint(int(i.z + 1.0) & ${NOISE_MASK}) * 8u + channel;
  float a0 = hashCell(i.xy, ${NOISE_MASK}, z0);
  float b0 = hashCell(i.xy + vec2(1.0, 0.0), ${NOISE_MASK}, z0);
  float c0 = hashCell(i.xy + vec2(0.0, 1.0), ${NOISE_MASK}, z0);
  float d0 = hashCell(i.xy + vec2(1.0, 1.0), ${NOISE_MASK}, z0);
  float a1 = hashCell(i.xy, ${NOISE_MASK}, z1);
  float b1 = hashCell(i.xy + vec2(1.0, 0.0), ${NOISE_MASK}, z1);
  float c1 = hashCell(i.xy + vec2(0.0, 1.0), ${NOISE_MASK}, z1);
  float d1 = hashCell(i.xy + vec2(1.0, 1.0), ${NOISE_MASK}, z1);
  float n0 = mix(mix(a0, b0, u.x), mix(c0, d0, u.x), u.y);
  float n1 = mix(mix(a1, b1, u.x), mix(c1, d1, u.x), u.y);
  return mix(n0, n1, u.z);
}

// Each component roughly in [-1, 1]; the finer octave bends the bundles
// without breaking them up. Kept faint: every echo is warped again by it,
// so it compounds down the fan, and at twice this the echoes crinkled where
// the reference's sweep in smooth arcs.
vec2 flowField(vec2 p) {
  vec3 q = vec3(p * uFieldFreq + uFieldOffset, uFieldZ);
  vec2 v = vec2(vnoise3(q, 0u), vnoise3(q, 1u)) * 2.0 - 1.0;
  vec3 q2 = vec3(mat2(0.8, -0.6, 0.6, 0.8) * q.xy * 2.1 + 17.0, q.z * 1.7);
  v += 0.2 * (vec2(vnoise3(q2, 2u), vnoise3(q2, 3u)) * 2.0 - 1.0);
  return v;
}
`;

/** The flow folded into mirrored wedges (uMirror arms = 2·uMirror wedges of
 *  π/uMirror each, an even count so the fold closes round the circle): the
 *  field is read inside the first wedge and its vector turned or reflected
 *  back, so the whole fan of echoes is symmetric. Reflected vectors don't
 *  match across a wedge border, which is what makes the echoes meet in
 *  V-shapes there. */
const MIRROR_GLSL = `
vec2 mirroredFlow(vec2 p) {
  if (uMirror < 0.5) return flowField(p);
  float sector = 3.1415927 / floor(uMirror + 0.5);
  float a = atan(p.y, p.x);
  float k = floor(a / sector);
  float local = a - k * sector;
  bool odd = mod(k, 2.0) > 0.5;
  if (odd) local = sector - local;
  vec2 v = flowField(length(p) * vec2(cos(local), sin(local)));
  float c = (odd ? k + 1.0 : k) * sector;
  float cc = cos(c), sc = sin(c);
  return odd ? vec2(cc * v.x + sc * v.y, sc * v.x - cc * v.y) : vec2(cc * v.x - sc * v.y, sc * v.x + cc * v.y);
}
`;

/** The flow turned with the outline (Spin): read in the outline's own frame, so
 *  the fan and Mirror's arms swing round even where the outline is a circle. */
const TURNED_FLOW_GLSL = `
vec2 turnedFlow(vec2 p) {
  float c = cos(uAngle), s = sin(uAngle);
  vec2 v = mirroredFlow(vec2(c * p.x + s * p.y, -s * p.x + c * p.y));
  return vec2(c * v.x - s * v.y, s * v.x + c * v.y);
}
`;

/** Shockwave rings (index.ts keeps the list), by place in the fan. */
const RING_GLSL = `
uniform float uRingPos[${MAX_RINGS}];
uniform float uRingAmp[${MAX_RINGS}];
uniform float uRingWidth;

/** How much of a shockwave ring passes a place in the fan, 0 to 1. */
float ringAt(float age) {
  float ring = 0.0;
  for (int i = 0; i < ${MAX_RINGS}; i++) {
    float d = (age - uRingPos[i]) / uRingWidth;
    ring = max(ring, uRingAmp[i] * exp(-d * d));
  }
  return min(ring, 1.0);
}
`;

/** Distance from p to the outline of a regular polygon with uCorners
 *  corners (a circle below 3), circumradius uRadius, turned by uAngle.
 *  Edge normals sit at k·(2π/n) − π/2, so every polygon rests on a flat
 *  bottom edge. Within one edge's angular sector the nearest point of the
 *  outline is on that edge (the sector borders run through the corners,
 *  where the two edge lines are equidistant), so the distance is just to
 *  that one segment. */
const OUTLINE_GLSL = `
float outlineDist(vec2 p) {
  float c = cos(uAngle), s = sin(uAngle);
  vec2 q = vec2(c * p.x + s * p.y, -s * p.x + c * p.y);
  if (uCorners < 2.5) return abs(length(q) - uRadius);
  float n = uCorners;
  float sector = 6.2831853 / n;
  float k = floor((atan(q.y, q.x) + 1.5707963) / sector + 0.5);
  float na = k * sector - 1.5707963;
  vec2 nrm = vec2(cos(na), sin(na));
  float apothem = uRadius * cos(3.1415927 / n);
  float halfSide = uRadius * sin(3.1415927 / n);
  float x = dot(q, nrm) - apothem;
  float y = abs(dot(q, vec2(-nrm.y, nrm.x)));
  return length(vec2(x, max(y - halfSide, 0.0)));
}
`;

export function buildStepFrag(settings: readonly SceneSetting[], commonUniformsGlsl: string): string {
  return `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
${commonUniformsGlsl}
${settingUniformsGlsl(settings)}
${DRIVE_GLSL(settings)}
${ROOM_UV_GLSL}
uniform sampler2D uPrev;
uniform float uRadius;
uniform float uAngle;
uniform float uCorners;
uniform float uStroke;
uniform float uPx;
uniform float uStep;
uniform float uFadeStep;
uniform float uFieldFreq;
uniform float uFieldZ;
uniform vec2 uFieldOffset;
${FIELD_GLSL}
${MIRROR_GLSL}
${TURNED_FLOW_GLSL}
${OUTLINE_GLSL}

void main() {
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 roomP = roomUv(vUv);
  vec2 p = (roomP - 0.5) * 2.0;
  p.x *= aspect;

  // One step back along the flow: what sits there now moves here.
  vec2 src = p - uStep * turnedFlow(p);
  vec2 srcRoom = vec2(src.x / aspect, src.y) * 0.5 + 0.5;
  vec2 srcUv = (srcRoom - uViewport.xy) / uViewport.zw;
  vec2 prev = vec2(0.0);
  if (all(greaterThanEqual(srcUv, vec2(0.0))) && all(lessThanEqual(srcUv, vec2(1.0)))) {
    prev = texture(uPrev, srcUv).rg;
  }
  float oldR = max(prev.r - uFadeStep, 0.0);
  float oldG = max(prev.g - uFadeStep, 0.0);

  float d = outlineDist(p);
  float line = clamp(0.5 + (uStroke - d) / uPx, 0.0, 1.0);
  // A ridge, not a flat band: the loop takes the same amount off all of it each
  // generation, so an echo gets thinner as it dims and stays inside its life.
  float ridge = clamp(1.0 + (0.5 * uPx - d) / uStroke, 0.0, 1.0);

  // Not added: where the flow stalls and echoes bunch up, they'd fill a patch
  // with flat light instead of keeping their ridges.
  float r = max(ridge, oldR);
  float g = max(line, oldG);
  outColor = vec4(r, g, 0.0, 1.0);
}
`;
}

/** Magnification (solids.ts's per-vertex depth factor, 1 at the figure's
 *  centre depth) at and below which a line is dimmed to SEGMENT_FOG_FLOOR,
 *  rising linearly to full brightness at 1 and nearer. */
const SEGMENT_FOG_FAR = 0.35;
const SEGMENT_FOG_FLOOR = 0.15;

/** A figure's line width by age, as shares of uStroke: the oldest echo, the
 *  figure now, and what a passing shockwave adds. */
const AGED_WIDTH = 0.5;
const NEW_WIDTH = 2.2;
const RING_WIDTH = 1.2;
const SEGMENT_WIDTH_GLSL = `
${RING_GLSL}
float lineScale(float fade, float deepFade) {
  return mix(${AGED_WIDTH.toFixed(2)}, ${NEW_WIDTH.toFixed(2)}, fade) * (1.0 + ${RING_WIDTH.toFixed(2)} * deepFade * ringAt(1.0 - fade));
}
`;
/** The widest lineScale gets, for a caller that needs a line's reach. */
export const MAX_LINE_SCALE = NEW_WIDTH * (1 + RING_WIDTH);

/** One trail segment per instance (solids.ts's SEGMENT_FLOATS layout, split
 *  across two attributes), expanded to a quad around it in the same
 *  room-space half-heights pass 1 works in, then mapped to this device's
 *  slice of the room. Mirror draws one wedge of the trail (uWedge) again for
 *  each arm and side, uFold turning or reflecting it into place; vP stays where
 *  the wedge was cut, so the cut and the line's distance need no unfolding. */
export const SEGMENT_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aSeg;
layout(location = 2) in vec4 aDepth;
uniform vec4 uViewport;
uniform float uAspect;
uniform float uStroke;
uniform float uPx;
uniform vec4 uFold;
out vec2 vP;
flat out vec4 vSeg;
flat out vec4 vDepth;
flat out float vWidth;
${SEGMENT_WIDTH_GLSL}
void main() {
  vec2 a = aSeg.xy;
  vec2 b = aSeg.zw;
  vec2 ab = b - a;
  float len = length(ab);
  vec2 dir = len > 1e-6 ? ab / len : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);
  vWidth = uStroke * lineScale(aDepth.z, aDepth.w);
  float hw = max(vWidth * max(aDepth.x, aDepth.y), uPx) + 2.0 * uPx;
  vec2 end = aCorner.x < 0.0 ? a - dir * hw : b + dir * hw;
  vec2 p = end + nrm * aCorner.y * hw;
  vP = p;
  vSeg = aSeg;
  vDepth = aDepth;
  p = vec2(dot(p, uFold.xy), dot(p, uFold.zw));
  vec2 roomUv = vec2(p.x / uAspect, p.y) * 0.5 + 0.5;
  vec2 uv = (roomUv - uViewport.xy) / uViewport.zw;
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}
`;

/** How much faster than its age a figure's echo dims: copies multiply, so at 1
 *  the many middle-aged ones outshine the figure. Copies off the row across the
 *  screen dim by DEEP_FADE_POWER more, so the row reads as one trail with the others
 *  nested behind it instead of a knot. */
const FADE_POWER = 1;
const DEEP_FADE_POWER = 1.6;

export const SEGMENT_FRAG = `#version 300 es
precision highp float;
in vec2 vP;
flat in vec4 vSeg;
flat in vec4 vDepth;
flat in float vWidth;
uniform float uPx;
uniform vec4 uWedge;
out vec4 outColor;

void main() {
  // uWedge: the unit vector down the wedge's middle, then the cosine and sine
  // of half its angle; both 0 when nothing is folded.
  vec2 q = vec2(dot(vP, uWedge.xy), abs(vP.x * uWedge.y - vP.y * uWedge.x));
  if (q.y * uWedge.z > q.x * uWedge.w) discard;
  vec2 pa = vP - vSeg.xy;
  vec2 ba = vSeg.zw - vSeg.xy;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-10), 0.0, 1.0);
  float d = length(pa - ba * h);
  float m = mix(vDepth.x, vDepth.y, h);
  float hw = max(vWidth * m, 0.6 * uPx);
  float cover = clamp(0.5 + (hw - d) / uPx, 0.0, 1.0);
  if (cover <= 0.0) discard;
  float fog = mix(${SEGMENT_FOG_FLOOR.toFixed(3)}, 1.0, clamp((m - ${SEGMENT_FOG_FAR.toFixed(3)}) / ${(1 - SEGMENT_FOG_FAR).toFixed(3)}, 0.0, 1.0));
  float fade = vDepth.z;
  outColor = vec4(cover * pow(fade, ${FADE_POWER.toFixed(2)}) * pow(vDepth.w, ${DEEP_FADE_POWER.toFixed(2)}) * fog, fade * min(1.0, cover * 4.0), 0.0, 1.0);
}
`;

/** Where on the palette's ramp the newest line and the oldest echo sit. Higher,
 *  most palettes are almost white, and Colours changed nothing past a third. */
const NEW_AT = 0.76;
const OLD_AT = 0.27;

export function buildDisplayFrag(settings: readonly SceneSetting[], commonUniformsGlsl: string): string {
  return `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
${commonUniformsGlsl}
${settingUniformsGlsl(settings)}
${DRIVE_GLSL(settings)}
uniform sampler2D uFrame;
uniform float uEase;
${RING_GLSL}
void main() {
  vec2 t = texture(uFrame, vUv).rg;
  // g falls by one generation's fade each step, so 1 − g is how far down the
  // fan a pixel sits: 0 at the outline, 1 at the last echo.
  float age = 1.0 - t.g;
  float colours = clamp(uColours, 0.0, 1.0);
  vec3 measured = vec3(${LINE_RGB.map((c) => c.toFixed(3)).join(", ")});
  vec3 newest = mix(measured, palRamp(${NEW_AT.toFixed(2)}), colours);
  // Eased, so the colour has turned while an echo is still bright enough to show it.
  vec3 ink = mix(newest, palRamp(mix(${NEW_AT.toFixed(2)}, ${OLD_AT.toFixed(2)}, 1.0 - pow(t.g, 1.6))), clamp(uAgeTint, 0.0, 1.0) * smoothstep(0.0, 0.15, age));
  vec3 ground = uPalGround * colours;
  // A flat shape's echoes are eased to stay bright for most of the fan and drop
  // off near its end, as the reference's do; a figure's dim by its own curve.
  float b = mix(t.r, t.r * (2.0 - t.r), uEase);

  float ring = ringAt(age);
  // From above the faintest lines, or a ring would light every copy nested behind
  // the row at once and fill the middle of a figure's trail.
  b = mix(b, max(b, smoothstep(0.05, 0.55, t.r)), ring);
  ink = mix(ink, vec3(1.0), 0.6 * ring);
  outColor = vec4(mix(ground, ink, b), 1.0);
}
`;
}
