/**
 * Soap Film's picture, in three draws.
 *
 * 1. `lightFrag` turns the simulated film (sim.ts) into light, into a texture
 *    of its own: thickness (film.ts) to colour, times what the film mirrors. A film
 *    is a mirror, so its colours show only as brightly as what it reflects: a
 *    dim room everywhere, and one large soft lamp. The slope of the film's
 *    thickness tilts the mirror, so the lamp's edge bends with every fold,
 *    and that is what makes the sheet read as wet. A narrow window beside the
 *    lamp is bent far more, into the glassy streaks.
 * 2. `focusFrag` puts it on the screen through a lens: a band across the frame
 *    is sharp and the film leans out of focus towards two corners. The blur
 *    reads the texture's smaller copies (mipmaps) through a smooth 16-tap
 *    filter, since read plainly they show as squares.
 * 3. `BEAD_*` draws beads of water on the film and out-of-focus ones in front:
 *    each shows the film behind it upside down, as a drop does, with a dark
 *    rim and the lamp's glint.
 *
 * Without render targets that hold fractions (old TVs) nothing can be simulated: the film
 * is then a slowly folding pattern made in the first draw (`FLOW` 0).
 */

import { NOISE_MASK } from "../../noiseHash.ts";
import { COMMON_UNIFORMS_GLSL, ROOM_UV_GLSL } from "../../sceneCommon.ts";
import { MAX_NM, RAMP_SIZE, THICKNESS_GLSL } from "./film.ts";
import { PUNCHES } from "./motion.ts";
import { NOISE_GLSL } from "./sim.ts";

/** Seconds after which `uSparkClock` starts again. */
export const SPARK_WRAP = 64;

/** Lamp and lens, shared by the film and the beads. */
const LAMP_GLSL = `
uniform vec4 uLampAt; // x, y in screen heights from the middle, half width, turn
uniform float uLampLight;
// The lamp's reflection at a point: a rounded square with a wide soft edge.
float lampAt(vec2 p, float soft) {
  vec2 q = p - uLampAt.xy;
  float c = cos(uLampAt.w), s = sin(uLampAt.w);
  q = mat2(c, s, -s, c) * q;
  vec2 d = abs(q) - uLampAt.z * vec2(1.0, 0.62) + 0.12;
  float far = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - 0.12;
  return smoothstep(soft, -soft, far);
}
`;

const SMOOTH_READ_GLSL = `
vec4 smoothRead(sampler2D tex, vec2 uv, vec2 size, float lod) {
  vec2 x = uv * size - 0.5;
  vec2 i = floor(x), f = x - i;
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
  vec2 w1 = 2.0 / 3.0 - f * f * (1.0 - 0.5 * f);
  vec2 w3 = f * f * f / 6.0;
  vec2 w2 = 1.0 - w0 - w1 - w3;
  vec2 g0 = w0 + w1, g1 = w2 + w3;
  vec2 a = (i - 0.5 + w1 / g0) / size, b = (i + 1.5 + w3 / g1) / size;
  return g0.y * (g0.x * textureLod(tex, a, lod) + g1.x * textureLod(tex, vec2(b.x, a.y), lod))
    + g1.y * (g0.x * textureLod(tex, vec2(a.x, b.y), lod) + g1.x * textureLod(tex, b, lod));
}
`;

export const lightFrag = (flow: boolean, settingsGlsl: string, driveGlsl: string): string => `#version 300 es
precision highp float;
#define FLOW ${flow ? 1 : 0}
in vec2 vUv;
out vec4 outColor;
${COMMON_UNIFORMS_GLSL}
${settingsGlsl}
${driveGlsl}
${ROOM_UV_GLSL}
${NOISE_GLSL}
${THICKNESS_GLSL}
${LAMP_GLSL}
${SMOOTH_READ_GLSL}
uniform sampler2D uFilm;
uniform sampler2D uRamp;
uniform vec2 uFilmSize;
uniform vec3 uView;     // middle of the picture on the film, and the share of its height it shows
uniform float uAspect;
uniform float uDrained;
uniform float uSlideBy; // what Lead scales the thickness by
uniform vec2 uShift;    // Rise and fall: how far down the black's edge is carried, and how much more from left to right
uniform float uRipple;
uniform vec3 uGust;     // Shimmer: how far its patches (x, y) and its sparks (z) have moved
uniform float uRipplePhase;
uniform float uSparkClock; // wraps at SPARK_WRAP
uniform float uSway;    // how far the window has swung to the side
uniform vec3 uFold;     // how far the noises of the still-standing film have moved (FLOW 0)
uniform vec4 uJolt[${PUNCHES}]; // a kick's shove: x, y in film heights, how far it pushes
uniform vec4 uRim;      // the tear: x, y in film heights, radius, strength

const float MARBLE = 0.42;

float nmOf(vec3 film, float x) {
  return thicknessOf(film.r, (film.b - 0.5) * MARBLE, uDrained * (1.0 - film.g), uBandCount, uSlideBy, uShift.x + uShift.y * (x - 0.5));
}
vec3 filmAt(vec2 uv) {
#if FLOW
  return smoothRead(uFilm, uv, uFilmSize, 0.0).rgb + vec3(1.0 - uv.y, 0.0, 0.0);
#else
  vec2 p = uv * vec2(uAspect, 1.0);
  vec2 w = 0.5 * vec2(vnoise(p * 1.6 + uFold.x), vnoise(p * 1.6 + 20.0 + uFold.y)) - 0.25;
  vec2 q = p + w + 0.14 * vec2(vnoise((p + w) * 4.2 + uFold.z), vnoise((p + w) * 4.2 + 60.0)) - 0.07;
  return vec3(clamp(1.0 - q.y, 0.0, 1.0), 0.0, 0.5 + 0.6 * (vnoise(q * vec2(5.0, 24.0)) - 0.5));
#endif
}
float nmNear(vec2 uv) {
#if FLOW
  return nmOf(texture(uFilm, uv).rgb + vec3(1.0 - uv.y, 0.0, 0.0), uv.x);
#else
  return nmOf(filmAt(uv), uv.x);
#endif
}
void main() {
  vec2 screen = roomUv(vUv);
  vec2 p = (screen - 0.5) * vec2(uAspect, 1.0);
  vec2 uv = uView.xy + (screen - 0.5) * uView.z;
  vec2 at = uv * vec2(uAspect, 1.0);
  for (int i = 0; i < ${PUNCHES}; i++) {
    vec2 d = at - uJolt[i].xy;
    float r = length(d);
    uv -= d / max(r, 1e-3) / vec2(uAspect, 1.0) * uJolt[i].z * smoothstep(0.0, 0.16, r) * exp(-1.7 * r);
  }
  at = uv * vec2(uAspect, 1.0);
  vec3 parcel = filmAt(uv);
  float nm = nmOf(parcel, uv.x);

  // Slope of the film, in nanometres a film height, squeezed so a fold's edge tilts the mirror but never throws the lamp away.
  // The black mirrors nothing, so it is spared the lookups.
  vec2 slope = vec2(0.0), broad = vec2(0.0);
  if (nm > 0.0) {
    vec2 e = vec2(0.0045 / uAspect, 0.0045);
    slope = vec2(nmNear(uv + vec2(e.x, 0)) - nmNear(uv - vec2(e.x, 0)), nmNear(uv + vec2(0, e.y)) - nmNear(uv - vec2(0, e.y))) / 0.009;
    slope /= 2200.0 + length(slope);
    // The same over a wider span, for the window: it is bent so far that the simulation's grid would show in it as dots.
    vec2 e2 = e * 2.6;
    broad = vec2(nmNear(uv + vec2(e2.x, 0)) - nmNear(uv - vec2(e2.x, 0)), nmNear(uv + vec2(0, e2.y)) - nmNear(uv - vec2(0, e2.y))) / 0.0234;
    broad /= 2200.0 + length(broad);
  }

  // Hats: ripples in patches that travel, with sparks on them further down.
  float where = 0.0, ripple = 0.0;
  if (uRipple > 0.001) {
    where = smoothstep(0.35, 0.6, vnoise(p * 2.6 + uGust.xy));
    // Along the film's own levels, so they bend with every fold, and gone well before they are as fine as the screen:
    // near that they draw moire.
    float phase = parcel.r * 260.0 + 7.0 * vnoise(p * 5.0) + uRipplePhase;
    ripple = sin(phase) * smoothstep(1.1, 0.45, fwidth(phase));
    // Past 1 only the light grows: deeper ripples turn into zebra stripes where two colours meet.
    nm *= 1.0 + 0.025 * min(uRipple, 1.0) * where * ripple;
    slope += vec2(0.3, 0.8) * 0.2 * min(uRipple, 1.0) * where * ripple * smoothstep(20.0, 90.0, nm);
  }

  vec3 film = texture(uRamp, vec2((clamp(nm / ${MAX_NM.toFixed(1)}, 0.0, 1.0) * ${(RAMP_SIZE - 1).toFixed(1)} + 0.5) / ${RAMP_SIZE.toFixed(1)}, 0.5)).rgb;
  float lamp = lampAt(p + slope * 0.42, 0.2);
  // Folds that face the lamp are lit, those that turn away are shaded.
  float facing = 1.0 + 0.55 * dot(slope, normalize(uLampAt.xy - p + 1e-3));
  // The room's own light is rose: under a white one the gold turns to mud where the lamp doesn't reach.
  // The lamp is warm for the same reason: thin gold under pure white is olive.
  vec3 light = film * (vec3(1.25, 0.55, 1.2) * 0.28 * facing * (0.35 + uLampLight) + vec3(2.4, 1.95, 2.2) * lamp * uLampLight);
  // The lamp's own white, faint, wherever there is film to reflect it.
  light += vec3(1.0, 0.94, 0.86) * 0.07 * lamp * uLampLight * smoothstep(8.0, 70.0, nm);

  // A window beside the lamp, mirrored in the film: a narrow bar in the lamp's own frame, bent far more by the folds
  // than the lamp is, so it curls and breaks up and is never a straight strip.
  float lc = cos(uLampAt.w), ls = sin(uLampAt.w);
  vec2 pane = mat2(lc, ls, -ls, lc) * (p + (broad + 0.15 * slope) * 0.85 - uLampAt.xy) - vec2(uSway, 0.1);
  vec2 past = abs(pane) - vec2(0.3, 0.035) + 0.03;
  float bar = smoothstep(0.04, -0.03, length(max(past, 0.0)) + min(max(past.x, past.y), 0.0) - 0.03);
  bar *= bar;
  light += vec3(1.0, 0.95, 0.88) * 0.6 * bar * min(uLampLight, 1.2) * smoothstep(20.0, 90.0, nm);

  if (uRipple > 0.001) {
    // The folds flare, and on them one spark in every second cell, in its own place and time. Sparks cut out of the ripples themselves
    // stood in ranks and read as dashed lines.
    vec2 g = at * 34.0 + vec2(0.0, uGust.z);
    vec2 cell = floor(g);
    vec2 dice = hash2Cell(cell, ${NOISE_MASK}, 1u);
    float a = dice.x, b = dice.y;
    // Whole turns in SPARK_WRAP seconds, or every spark would jump when the clock wraps.
    float rate = floor((0.8 + b) * ${SPARK_WRAP.toFixed(1)}) / ${SPARK_WRAP.toFixed(1)};
    vec2 off = fract(g) - 0.5 - 0.7 * (vec2(a, b) - 0.5);
    vec2 across = normalize(slope + vec2(1e-4, 2e-4));
    float longWay = dot(off, vec2(-across.y, across.x)), thin = dot(off, across);
    float size = 0.35 + 1.3 * fract(a * 7.3 + b * 3.1);
    float fold = smoothstep(0.12, 0.5, length(slope));
    float spark = step(0.5, fract(a * 13.7 + b)) * (0.15 + fold) * exp(-(longWay * longWay * 70.0 + thin * thin * 520.0) / (size * size)) * pow(abs(sin(3.14159 * (a * 5.0 + uSparkClock * rate))), 6.0);
    // Steeper than the slider: brightness rolls off, and even steps of it would all look alike past the middle.
    float glow = uRipple * (0.4 + 0.6 * uRipple);
    light = light * (1.0 + glow * (0.35 * where + 0.8 * fold * (0.35 + where))) + vec3(1.0, 0.95, 0.88) * 4.5 * glow * where * spark * (0.35 + lamp) * min(uLampLight, 1.2) * smoothstep(20.0, 90.0, nm);
  }

  if (uRim.w > 0.0) {
    vec2 d = at - uRim.xy;
    float r = length(d);
    vec2 out2 = d / max(r, 1e-3);
    float edge = uRim.z * (0.94 + 0.12 * vnoise(out2 * 2.5 + 11.0));
    float width = 0.011 + 0.012 * vnoise(out2 * 7.0 + 3.0);
    float x = (r - edge) / width - 0.8;
    float body = smoothstep(1.0, 0.82, abs(x));
    // A round roll of water, lit like one: the lamp stands above it, to the left.
    vec3 n = vec3(out2 * x, sqrt(max(0.0, 1.0 - x * x)));
    float toLamp = clamp(dot(n, normalize(vec3(-0.45, 0.7, 0.55))), 0.0, 1.0);
    float under = clamp(dot(n, normalize(vec3(0.5, -0.8, 0.25))), 0.0, 1.0);
    // Clear water: it bends the film's colours round itself, from gold on the lit side to blue on the other.
    vec3 bent = texture(uRamp, vec2(mix(265.0, 125.0, clamp(toLamp * 1.25, 0.0, 1.0)) / ${MAX_NM.toFixed(1)}, 0.5)).rgb;
    vec3 roll = bent * (0.3 + 1.7 * toLamp * toLamp) + vec3(0.2, 0.4, 0.9) * 0.5 * pow(under, 6.0) + vec3(1.0, 0.93, 0.8) * 2.4 * pow(toLamp, 30.0);
    light = mix(light, roll, body * uRim.w);
  }
  outColor = vec4(light, 1.0);
}
`;

export const focusFrag = (): string => `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uLight;
uniform vec2 uLightSize;
uniform vec4 uViewport;
uniform float uAspect;
uniform vec4 uFocus;  // direction the film leans in, where the sharp band lies along it, blur at the corners in mip levels
uniform float uDim;   // the whole picture's light
${SMOOTH_READ_GLSL}
vec3 blurred(vec2 uv, float lod) {
  float lo = floor(lod);
  vec3 a = smoothRead(uLight, uv, max(vec2(1.0), floor(uLightSize / exp2(lo))), lo).rgb;
  vec3 b = smoothRead(uLight, uv, max(vec2(1.0), floor(uLightSize / exp2(lo + 1.0))), lo + 1.0).rgb;
  return mix(a, b, lod - lo);
}
void main() {
  vec2 p = (uViewport.xy + vUv * uViewport.zw - 0.5) * vec2(uAspect, 1.0);
  float off = abs(dot(p, uFocus.xy) - uFocus.z);
  float lod = uFocus.w * smoothstep(0.2, 0.8, off);
  vec3 c = textureLod(uLight, vUv, 0.0).rgb;
  if (lod > 0.01) c = mix(c, blurred(vUv, max(0.0, lod)), smoothstep(0.0, 0.7, lod));
  c *= uDim;
  // Whites roll off instead of clipping, on the brightest channel so the colour keeps its hue.
  float top = max(c.r, max(c.g, c.b));
  c *= (1.0 - exp(-1.5 * top)) / max(top, 1e-4) / 1.02;
  c = pow(max(c, 0.0), vec3(1.0 / 2.2));
  c += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
  outColor = vec4(c, 1.0);
}
`;

export const BEAD_VERT = `#version 300 es
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aBead; // x, y in screen heights from the lower left, radius, softness
uniform float uAspect;
uniform vec4 uViewport;
out vec2 vAt;
out vec2 vMid;
out vec2 vBead;
void main() {
  float reach = aBead.z * (1.0 + 0.9 * aBead.w) * 1.15;
  vAt = aCorner * reach / aBead.z;
  vMid = aBead.xy / vec2(uAspect, 1.0);
  vBead = aBead.zw;
  vec2 room = (aBead.xy + aCorner * reach) / vec2(uAspect, 1.0);
  gl_Position = vec4((room - uViewport.xy) / uViewport.zw * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const beadFrag = (): string => `#version 300 es
precision highp float;
in vec2 vAt;
in vec2 vMid;
in vec2 vBead;
out vec4 outColor;
uniform sampler2D uLight;
uniform vec4 uViewport;
uniform float uAspect;
uniform float uDim;
uniform float uPixel; // one pixel, in screen heights
${LAMP_GLSL}
${SMOOTH_READ_GLSL}
void main() {
  float r = length(vAt);
  float soft = vBead.y;
  float feather = max(soft * 0.8, 1.6 * uPixel / vBead.x);
  float cover = smoothstep(1.0 + feather * 0.5, 1.0 - feather * 0.5, r);
  if (cover <= 0.0) discard;
  float z = sqrt(max(0.0, 1.0 - r * r));
  // A bead turns what is behind it upside down and gathers it from around.
  vec2 room = vMid - vAt * vec2(1.0 / uAspect, 1.0) * (0.05 + vBead.x * 2.2);
  float lod = floor(3.0 + 3.0 * soft);
  vec3 behind = smoothRead(uLight, (room - uViewport.xy) / uViewport.zw, max(vec2(1.0), floor(vec2(textureSize(uLight, 0)) / exp2(lod))), lod).rgb;
  vec2 toLamp = normalize(uLampAt.xy - (vMid - 0.5) * vec2(uAspect, 1.0) + 1e-3);
  float glint = exp(-dot(vAt - toLamp * 0.45, vAt - toLamp * 0.45) * mix(26.0, 5.0, soft));
  float under = pow(clamp(dot(vAt, -toLamp), 0.0, 1.0), 3.0) * smoothstep(1.0, 0.8, r);
  vec3 c = behind * (0.35 + 1.1 * z) * mix(1.0, 0.8, soft) + vec3(1.0, 0.95, 0.88) * (1.2 * glint * mix(1.0, 0.22, soft) + 0.16 * under) * (0.35 + 0.65 * uLampLight);
  c *= uDim;
  float top = max(c.r, max(c.g, c.b));
  c *= (1.0 - exp(-1.5 * top)) / max(top, 1e-4) / 1.02;
  float a = cover * mix(1.0, 0.4, soft);
  outColor = vec4(pow(max(c, 0.0), vec3(1.0 / 2.2)) * a, a);
}
`;
