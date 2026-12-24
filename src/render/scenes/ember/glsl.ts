/**
 * Ember's display pass: turns the fluid sim's red dye (fluidSim.ts, run full
 * screen) into fire. The dye is read three ways, all from the one texture:
 * once sharp, once through a near ring of taps (the soft body and its
 * gradient, which lights the rims where a lobe meets the dark) and once
 * through a far ring (the slope of the thick folds, for the shading). The rings'
 * taps are what the reference's softness comes from. The wide warm air is
 * haze.ts's: a ring that far out shows as copies of the fire.
 *
 * Only the display is here; the sim's own passes, units and codecs are
 * fluidSim.ts's, read through its `simIoGlsl` decode functions.
 */

import { simIoGlsl, type SimFormat } from "../fluidSim.ts";
import { COMMON_UNIFORMS_GLSL, ROOM_UV_GLSL } from "../../sceneCommon.ts";

/** Taps of the near ring. The far ring takes every other direction: only its
 *  slope is used, and that is smooth on four. */
const RING_TAPS = 8;

export const HEAT_RAMP_GLSL = `
// Temperature 0..1 to colour: deep red holds most of the range, orange is a
// short bridge and pale yellow only the last twentieth.
vec3 heatRamp(float t) {
  vec3 c = mix(vec3(0.027, 0.0, 0.0), vec3(0.24, 0.0, 0.0), clamp(t / 0.25, 0.0, 1.0));
  c = mix(c, vec3(0.50, 0.012, 0.006), clamp((t - 0.25) / 0.25, 0.0, 1.0));
  c = mix(c, vec3(0.78, 0.07, 0.012), clamp((t - 0.5) / 0.2, 0.0, 1.0));
  c = mix(c, vec3(0.95, 0.28, 0.04), clamp((t - 0.7) / 0.15, 0.0, 1.0));
  c = mix(c, vec3(1.0, 0.60, 0.18), clamp((t - 0.85) / 0.1, 0.0, 1.0));
  return mix(c, vec3(1.0, 0.86, 0.55), clamp((t - 0.95) / 0.05, 0.0, 1.0));
}
`;

export function buildDisplayFrag(format: SimFormat, settingsGlsl: string, driveGlsl: string): string {
  return `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
${COMMON_UNIFORMS_GLSL}
${settingsGlsl}
${driveGlsl}
${ROOM_UV_GLSL}
${simIoGlsl(format)}
uniform sampler2D uDye;
uniform sampler2D uHazeNear; // haze.ts's two blurs
uniform sampler2D uHazeWide;
uniform float uHeatAmt; // Heat after its drive, from index.ts
uniform float uFlash;   // a kick's flash at the fuel, 0..Kick lift

const int RING_TAPS = ${RING_TAPS};
const float TAU = 6.2831853;
// Ring radii in screen heights: the near ring softens the body to the
// reference's blur, the far one finds the slope of a thick fold.
const float NEAR_R = 0.016;
const float FAR_R = 0.045;
// How hot the dye reads: BODY_GAIN on its density, which reaches the sim's
// DYE_MAX and so has to stay small to keep tones in a thick body, HOT_GAIN on
// the fuel channel, which fades several times faster (fluidSim.ts's
// TAG_FADE_MULT) and so marks what the burners laid in the last moments.
const float BODY_GAIN = 0.32;
const float HOT_GAIN = 0.16;
// The hottest a body gets before its lit folds and rims, so that pale yellow
// stays a glint on them and never fills an area.
const float BODY_TOP = 0.84;
const float FLASH_GAIN = 1.3;
// The lowest strip of the tank stays off screen: fuel lies along its floor as
// a flat bright line.
const float FLOOR = 0.03;
const float RIM_GAIN = 0.22;
const float HAZE_GAIN = 1.25;
// Any higher, warm air would outshine the dim edge of a lobe and draw a
// dark line around it.
const float HAZE_TOP = 0.36;
// The fire lights itself from its bed, low and a little to the left.
const vec3 KEY = vec3(-0.451, -0.551, 0.702);
const float FOLD_K = 1.5;

vec2 dens(vec2 uv) { return max(decodeDye(texture(uDye, uv)), 0.0); }

${HEAT_RAMP_GLSL}
void main() {
  vec2 uv = roomUv(vUv);
  uv.y = mix(FLOOR, 1.0, uv.y);
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 toUv = vec2(1.0 / aspect, 1.0);

  vec2 d0 = dens(uv);
  vec2 nearSum = vec2(0.0);
  float farSum = 0.0;
  vec2 grad = vec2(0.0);
  vec2 farGrad = vec2(0.0);
  for (int k = 0; k < RING_TAPS; k++) {
    float a = TAU * float(k) / float(RING_TAPS);
    vec2 dir = vec2(cos(a), sin(a));
    vec2 n = dens(uv + dir * NEAR_R * toUv);
    nearSum += n;
    grad += dir * n.x;
    if (k % 2 == 1) continue;
    // The far ring is turned half a tap so the two rings don't line up.
    float b = a + TAU * 0.5 / float(RING_TAPS);
    vec2 farDir = vec2(cos(b), sin(b));
    float f = dens(uv + farDir * FAR_R * toUv).x;
    farSum += f;
    farGrad += farDir * f;
  }
  vec2 blurred = mix(d0, nearSum / float(RING_TAPS), 0.55);
  float soft = blurred.x;
  float thick = farSum / float(RING_TAPS / 2);
  grad *= 2.0 / float(RING_TAPS);
  farGrad *= 4.0 / float(RING_TAPS);
  // Density change across the near ring: large where a lobe's edge meets the dark.
  float edge = length(grad);

  // Folds turn to the light: dividing by the density brings them out in a
  // thick body as clearly as at its edge.
  vec2 slope = grad / (soft + 0.15) + 0.6 * farGrad / (thick + 0.15);
  float lit = clamp(dot(normalize(vec3(-slope * FOLD_K, 1.0)), KEY), 0.0, 1.0);

  // Hotter low in the fire, as in the reference, whose brightest red sits
  // near the base.
  float heatUp = mix(1.3, 0.75, clamp(uv.y, 0.0, 1.0));
  float flash = uFlash * (1.0 - smoothstep(0.05, 0.6, uv.y));
  float fuel = (soft * BODY_GAIN + blurred.y * HOT_GAIN) * uHeatAmt * heatUp;
  float body = BODY_TOP * (1.0 - exp(-fuel * (1.0 + FLASH_GAIN * flash)));
  body *= mix(0.65, 1.15, lit);
  float rim = smoothstep(0.05, 0.6, edge) * smoothstep(0.02, 0.25, soft);
  float t = min(1.0, body + rim * RIM_GAIN * uRidge);
  // The air: further from the fire as Glow goes up, and only where the fire
  // itself is dim, so it never brightens it.
  float air = mix(texture(uHazeNear, uv).r, texture(uHazeWide, uv).r, clamp(0.35 + 0.3 * uGlow, 0.0, 1.0));
  float warm = HAZE_TOP * (1.0 - exp(-HAZE_GAIN * uGlow * sqrt(uGlow) * air * uHeatAmt * (1.0 + flash) / HAZE_TOP));
  t += warm * (1.0 - smoothstep(0.0, 0.6, t));
  // The air's gradients are slower than one 8-bit step a pixel.
  t += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 200.0;

  // The room ramp's top is near white, which the bodies would all wash out to.
  vec3 room = mix(uPalGround, palRamp(t * 0.8), clamp(t * 4.0, 0.0, 1.0));
  outColor = vec4(mix(heatRamp(t), room, uRoomColor), 1.0);
}
`;
}
