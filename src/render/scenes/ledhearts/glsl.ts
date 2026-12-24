/**
 * LED Hearts' picture, as one fragment body (createFullscreenScene's
 * `fragBody`).
 *
 * The hearts are drawn first as a field of light, then seen through a grid
 * of round LEDs fixed to the screen: each LED shows the field at its own
 * centre, so a heart is made of whole dots and its outline steps from dot to
 * dot as it moves. A softer copy of the same field, sampled at the pixel,
 * is the haze that fills the gaps between lit LEDs and glows past a heart's
 * edge. Blur, slider plus wires, sets how soft those edges are and how far
 * the haze reaches.
 *
 * The field is LAYERS hashed lattices of hearts (motion.ts says how they
 * zoom and wrap). A lattice cell holds at most one heart, jittered and sized
 * so it stays inside the 2×2 cells nearest any point, which is all a lookup
 * reads (Layout Rings reads two rings and the two hearts nearest in angle on
 * each instead); its edge and haze fade out before `LOOKUP_REACH`, past which that
 * lookup would cut them off. Each heart turns about its vertical axis and
 * leans violet as it narrows, but never to a line (`MIN_WIDTH`); near
 * hearts soften and redden as their layer fades out. Depth is told by light:
 * far hearts are dim and cool, near ones hot, and the layers come in far to
 * near so that a near heart covers what is behind it.
 *
 * Every TS number reaching the shader goes through `.toFixed()`, so GLSL
 * never sees an int where it wants a float.
 */

import { NOISE_HASH_GLSL, NOISE_MASK } from "../../noiseHash.ts";
import { BLUR_MAX } from "./card.ts";
import { LAYER_STEP, LAYERS, MIN_SCALE, RINGS, SPIN_RATE_UNIT } from "./motion.ts";

/** The LED's diameter as a share of the grid pitch: the reference's lit dots
 *  fill 31% of a heart's area, which is a round dot of 0.63 pitch. */
const DOT_DIAMETER = 0.63;
/** The white bulb in the middle of the brightest LEDs, in LED pitches: its
 *  radius and the half-width of its soft edge. The edge is never narrower than
 *  `aa`, or on a small tile only some LEDs have a pixel inside the bulb and
 *  the hearts fill with specks. */
const BULB_RADIUS = 0.14;
const BULB_EDGE = 0.06;
/** The least of its own light an LED keeps at any LED glow: below 0 the dots
 *  would be holes in the haze. Only a value past the slider gets this low. */
const DOT_SHARE_MIN = 0.3;
/** Haze inside a heart, relative to a lit dot: the reference's gaps read
 *  0.25 against 0.76 at the dot centres. */
const HAZE_SHARE = 0.5;
/** Blur's two ends. How far the haze reaches past a heart's edge, in
 *  half-heights per e-fold; the reference measures 12–14 px at 720 px tall,
 *  about a third of the way up, and the owner wants it sharper than that. */
const HAZE_EFOLD_SHARP = 0.012;
const HAZE_EFOLD_SOFT = 0.1;
/** Edge softness either side of the outline: in LEDs at no blur, since any
 *  less and a dot pops on and off as an edge passes it instead of fading;
 *  in half-heights at full blur. */
const EDGE_SHARP_LEDS = 0.45;
const EDGE_SOFT = 0.07;
/** How much softer, in cells, a near heart gets at full blur, and how much
 *  further its haze reaches. Far ones stay sharp, or they turn into blobs. */
const NEAR_BLUR = 0.3;
const NEAR_HAZE = 1.5;
/** How much further, in half-heights, a full kick throws a near heart's haze: the
 *  outline stays sharp and only the light around it swells. */
const KICK_HAZE = 0.02;
/** The heart's outline, in any unit: a lobe disc on each side and a small
 *  disc at the bottom tip, joined along their outer tangents. Only the tip is
 *  rounded: a rounded cleft fills in, and a heart a few LEDs tall then reads
 *  as a blob. Tuned by eye against the reference's hearts at 3–10 LEDs per
 *  half-height. */
const LOBE_X = 0.44;
const LOBE_Y = 0.2;
const LOBE_R = 0.52;
const TIP_Y = -0.78;
const TIP_R = 0.07;

const HEART_TOP = LOBE_Y + LOBE_R;
const HEART_BOTTOM = TIP_Y - TIP_R;
const HEART_HALF = (HEART_TOP - HEART_BOTTOM) / 2;
const HEART_MID = (HEART_TOP + HEART_BOTTOM) / 2;
/** The same outline in half-heights from the heart's centre. */
const LOBE = [LOBE_X / HEART_HALF, (LOBE_Y - HEART_MID) / HEART_HALF] as const;
const LOBE_RADIUS = LOBE_R / HEART_HALF;
const TIP = (TIP_Y - HEART_MID) / HEART_HALF;
const TIP_RADIUS = TIP_R / HEART_HALF;
const AXIS_LEN = Math.hypot(LOBE[0], LOBE[1] - TIP);
const SIN_A = (LOBE_RADIUS - TIP_RADIUS) / AXIS_LEN;
const COS_A = Math.sqrt(1 - SIN_A * SIN_A);
/** How far the heart reaches from its centre, in half-heights: the far side
 *  of a lobe. */
export const HEART_REACH = Math.hypot(LOBE[0], LOBE[1]) + LOBE_RADIUS;

/** A heart's size range: its half-height, in lattice cells. */
const A_MIN = 0.22;
export const A_MAX = 0.4;
/** How far a heart sits off its cell centre, in cells. */
const JITTER = 0.24;
/** The 2×2 lookup sees every heart whose centre is nearer than this, in
 *  cells; a heart's light must be gone by then, or the lookup's cell edges
 *  show as straight seams through the haze. tests/ledheartsMotion.test.ts
 *  checks A_MAX's heart fits inside it. */
export const LOOKUP_REACH = 1 - JITTER;
/** Share of hearts in the rose accent colour instead of magenta. */
const ROSE_SHARE = 0.1;
/** At Spin 1: the share of hearts that turn all the way round, and how far
 *  either way the rest rock, in radians. The reference's hearts read 0.82–0.97
 *  wide for tall, so most face the viewer and only a few show edge-on. Both
 *  follow Spin, up to their MAX. */
const SPIN_SHARE = 0.15;
const SPIN_SHARE_MAX = 0.75;
const WOBBLE = 0.6;
const WOBBLE_MAX = 1;
/** How much further a hit swings the rocking hearts. WOBBLE and this are the most
 *  they ever turn, whatever Spin says: about where MIN_WIDTH stops a heart, before
 *  the violet of a turning one. */
const SWING = 0.5;
/** How narrow a turning heart gets, as a share of its width: any narrower
 *  and the LED grid draws it as a single violet line. */
const MIN_WIDTH = 0.45;
/** How far past its outline a near heart darkens the hearts behind it, as a
 *  share of its half-height, so two overlapping pinks stay two hearts. */
const SHADE = 0.16;
/** The drop wave's front speed and width, in half-heights. */
const WAVE_SPEED = 1.8;
const WAVE_WIDTH = 0.35;
/** The kick ring's start, speed, and width ahead of and behind its front, in
 *  half-heights, and what it adds
 *  to the light of a dot it passes. It also wakes the unlit LEDs it crosses:
 *  there are too few hearts on the wall for them alone to draw a circle. Only
 *  the dots, never the gaps, or the ring reads as fog. */
const RING_START = 0.2;
const RING_SPEED = 4;
const RING_AHEAD = 0.12;
const RING_BEHIND = 0.2;
const RING_LIGHT = 3;
/** How much a kick swells a near heart. A_MAX's heart, swollen, has to stay
 *  inside LOOKUP_REACH, and there is almost no room left. */
export const BEAT_SWELL = 0.13;

/** Layout Rings: a layer is two rings of hearts, the outer of this radius in cells
 *  and the inner half a layer smaller, so all rings are evenly nested. */
const RING_R = 1.6;
/** Hearts in a ring at Hearts' low end and what the high end adds. */
export const RING_LEAST = 8;
export const RING_MORE = 12;
/** A ring heart's half-height as a share of its ring's radius, and the most of the
 *  way to its neighbour it may take. */
export const RING_HEART = 0.16;
export const RING_FILL = 0.32;
/** Share of the hearts that are on their way in or out as the field fills or thins. */
const COMES_IN = 0.15;

const SPAN = LAYERS * LAYER_STEP;

/** The light, over pi, of a disc whose edge falls by smoothstep from radius
 *  `a` to `b`. A wider bulb divides by it, so an LED stays as bright. */
const bulbArea = (a: number, b: number): number => (a + b) ** 2 / 4 + (b - a) ** 2 / 20;

export const FRAG = `
${NOISE_HASH_GLSL}

const float TAU = 6.2831853;
const vec3 HEART = vec3(1.0, 0.27, 0.88);
const vec3 ROSE = vec3(1.0, 0.2, 0.42);
const vec3 VIOLET = vec3(0.42, 0.22, 1.0);
const vec3 FAR = vec3(0.5, 0.17, 0.9);
const vec3 DEEP = vec3(0.72, 0.2, 1.0);
const vec3 NEAR = vec3(1.0, 0.13, 0.6);
const vec3 WAVE_DOT = vec3(0.5, 0.05, 0.25);
const vec3 RING_DOT = vec3(0.8, 0.08, 0.68);
const vec3 HOT = vec3(1.0, 0.85, 0.97);
const vec3 FADE_RED = vec3(1.0, 0.07, 0.3);
const vec3 GROUND = vec3(0.005, 0.001, 0.0055);

const vec2 LOBE = vec2(${LOBE[0].toFixed(5)}, ${LOBE[1].toFixed(5)});
const float LOBE_BLEND = 1.2;
const vec2 TIP = vec2(0.0, ${TIP.toFixed(5)});
const vec2 LOBE_AXIS = vec2(${(LOBE[0] / AXIS_LEN).toFixed(5)}, ${((LOBE[1] - TIP) / AXIS_LEN).toFixed(5)});

// One lobe disc and the tip disc, joined along their tangents (their convex
// hull). Exact signed distance, so the haze stays round past the tip
// instead of trailing a point below it.
float sdLobe(vec2 p) {
  vec2 d = p - TIP;
  float along = dot(d, LOBE_AXIS);
  float across = abs(LOBE_AXIS.x * d.y - LOBE_AXIS.y * d.x);
  float t = along * ${COS_A.toFixed(5)} + across * ${SIN_A.toFixed(5)};
  if (t < 0.0) return length(d) - ${TIP_RADIUS.toFixed(5)};
  if (t > ${(AXIS_LEN * COS_A).toFixed(5)}) return length(p - LOBE) - ${LOBE_RADIUS.toFixed(5)};
  return across * ${COS_A.toFixed(5)} - along * ${SIN_A.toFixed(5)} - ${TIP_RADIUS.toFixed(5)};
}

// A heart of half-height a, centred on p's origin: x the signed distance to
// its outline, y how deep p lies inside, in half-heights of it. The depth
// blends the two lobes, as the distance has a crease where they meet that
// shades as a dark line down the middle.
vec2 heart(vec2 p, float a) {
  p /= a;
  p.x = abs(p.x);
  float l = sdLobe(p);
  float r = sdLobe(vec2(-p.x, p.y));
  float sd = min(l, r);
  float h = max(LOBE_BLEND - abs(l - r), 0.0) / LOBE_BLEND;
  return vec2(sd * a, max(0.25 * LOBE_BLEND * h * h - sd, 0.0));
}

vec3 hueShift(vec3 c, float deg) {
  float r = radians(deg);
  vec3 k = vec3(0.57735);
  return c * cos(r) + cross(k, c) * sin(r) + k * dot(k, c) * (1.0 - cos(r));
}

// This frame's softness, read once in main from Blur and its wires.
float gEdge;
float gHazeEfold;
float gNearBlur;
float gBlur;
// The point the zoom comes out of, in half-heights from the wall's middle.
vec2 gPoint;

// How far out of the middle p lies on a ring of light: its level lines are hearts.
float heartR(vec2 p) {
  return length(vec2(p.x, p.y - 0.55 * abs(p.x)));
}

// The light of a drop's wave, at heartR r.
float dropWave(float r) {
  if (uWaveLvl <= 0.0) return 0.0;
  float x = (r - uWaveAge * ${WAVE_SPEED.toFixed(3)}) / ${WAVE_WIDTH.toFixed(3)};
  return uWaveLvl * uWave * exp(-x * x);
}

// One layer's light at p (half-heights from the centre). halo = false gives
// the field an LED samples; true gives the haze, which glows past the edge.
// Alpha is how much of the farther layers it covers.
// rings is a constant at both calls, so the scatter never pays for Rings.
vec4 layerLight(vec2 p, int k, bool halo, bool rings) {
  float fade = uLayerFade[k];
  if (fade <= 0.001) return vec4(0.0);
  float scale = uLayerScale[k];
  float near = uLayerNear[k];
  uint seed = uint(uLayerSeed[k] + 0.5) * 2u;
  float grow = clamp(log(scale / ${MIN_SCALE.toFixed(3)}) / ${SPAN.toFixed(3)}, 0.0, 1.0);
  float depth = smoothstep(0.1, 0.7, grow);
  vec2 mid = vec2(uLayerX[k] * uResolution.x / uResolution.y, uLayerY[k]);
  vec2 q = (p - mid) / scale;
  bool ringed = rings && uLayerForm[k] > 0.5;
  float dense = uLayerDense[k];
  float around = ${RING_LEAST.toFixed(1)} + floor(${RING_MORE.toFixed(1)} * clamp((uHearts - 0.05) / 0.5, 0.0, 1.0) + 0.5);
  float rolled = uRoll / TAU * around;
  float angle = ringed ? atan(q.y, q.x) / TAU * around : 0.0;
  vec2 base = floor(q - 0.5);
  float spinShare = min(${SPIN_SHARE.toFixed(3)} * uTurning * uTurning, ${SPIN_SHARE_MAX.toFixed(3)});
  float rock = min(min(${WOBBLE.toFixed(3)} * uTurning, ${WOBBLE_MAX.toFixed(3)}) + ${SWING.toFixed(3)} * uSwing, ${(WOBBLE + SWING).toFixed(3)});
  float soft = gEdge / scale + max(near, depth * depth) * gNearBlur;
  float hazeEfold = gHazeEfold * (1.0 + ${NEAR_HAZE.toFixed(2)} * depth * depth * gBlur) + ${KICK_HAZE.toFixed(3)} * uKickLight * depth;
  vec3 acc = vec3(0.0);
  float cover = 0.0;
  for (int j = 0; j < 4; j++) {
    float ringRow = float(j >> 1);
    vec2 cell;
    vec2 ctr;
    vec2 h;
    vec2 h2;
    float a;
    float limit;
    float tilt = 0.0;
    float here = 1.0;
    if (ringed) {
      float place = floor(angle - 0.5 * ringRow - (ringRow < 0.5 ? rolled : -rolled)) + float(j & 1);
      // The place, counted round once, or the circle's end shows as a seam.
      cell = vec2(mod(place, around), ringRow);
      float r = ${RING_R.toFixed(2)} * exp(-${(LAYER_STEP / 2).toFixed(2)} * ringRow);
      float at = (place + 0.5 * ringRow + (ringRow < 0.5 ? rolled : -rolled)) * TAU / around;
      ctr = r * vec2(cos(at), sin(at));
      a = r * min(${RING_HEART.toFixed(2)}, ${RING_FILL.toFixed(2)} * TAU / around);
      limit = r * sin(TAU / around);
    } else {
      cell = base + vec2(float(j & 1), ringRow);
      h = hash2Cell(cell, ${NOISE_MASK}, seed);
      if (h.x >= dense) continue;
      h2 = hash2Cell(cell, ${NOISE_MASK}, seed + 1u);
      ctr = cell + 0.5 + (h2 - 0.5) * ${(2 * JITTER).toFixed(3)};
      a = mix(${A_MIN.toFixed(3)}, ${A_MAX.toFixed(3)}, fract(h.y * 7.31));
      tilt = (fract(h2.x * 5.3) - 0.5) * 0.5;
      limit = ${LOOKUP_REACH.toFixed(4)};
      // A heart comes and goes by light while the field thins or fills, never at once.
      here = min(1.0, (dense - h.x) / (${COMES_IN.toFixed(3)} * dense));
    }
    vec2 d = q - ctr;
    a *= 1.0 + ${BEAT_SWELL.toFixed(3)} * uBeat * depth;
    // Past here nothing of this heart shows; most of the frame is.
    float edge = ${HEART_REACH.toFixed(4)} * a + 1.4 * max(${SHADE.toFixed(3)} * a + gEdge / scale, halo ? 5.0 * hazeEfold / scale : soft);
    float bound = min(edge, limit);
    if (dot(d, d) >= bound * bound) continue;
    // Only for a heart that shows: four hashes a layer would double the frame.
    if (ringed) h = hash2Cell(cell, ${NOISE_MASK}, seed);
    float rate = ${SPIN_RATE_UNIT.toFixed(3)} * (1.0 + floor(fract(h.y * 13.7) * 4.0))
      * (fract(h.y * 41.9) < 0.5 ? -1.0 : 1.0);
    float turn = uSpinPhase * rate + TAU * h.y;
    // Most hearts face the viewer and only rock; a few turn all the way.
    float facing = fract(h.y * 29.1) < spinShare ? turn : rock * sin(turn);
    float c = cos(facing);
    float squash = max(abs(c), ${MIN_WIDTH.toFixed(3)});
    float reach = 1.0 - smoothstep(${HEART_REACH.toFixed(4)} * a, limit, length(d));
    d = vec2(cos(tilt) * d.x - sin(tilt) * d.y, sin(tilt) * d.x + cos(tilt) * d.y);
    vec2 shape = heart(vec2(d.x / squash, d.y), a);
    float sd = shape.x * mix(squash, 1.0, 0.5);
    float cov = halo
      ? exp(-max(sd, 0.0) * scale / hazeEfold)
      : 1.0 - smoothstep(-1.0, 1.0, sd / soft);
    float inner = halo ? 0.0 : smoothstep(0.0, 0.85, shape.y);

    vec3 col = !ringed && fract(h2.y * 3.7) < ${ROSE_SHARE.toFixed(3)} ? ROSE : mix(HEART, NEAR, depth * (1.0 - 0.7 * inner));
    col = mix(col, FAR, (0.6 - 0.35 * uNear) * (1.0 - depth));
    col = mix(col, DEEP, max(-uNear, 0.0) * mix(0.8, 0.3, depth));
    if (ringed && ringRow > 0.5) col = mix(VIOLET, HEART, 0.35);
    col = mix(col, VIOLET, smoothstep(0.55, 0.95, 1.0 - abs(c)));
    col = mix(col, FADE_RED, near);
    float bright = mix(0.75, 1.1, fract(h.y * 3.3)) * mix(0.3, 1.45, depth) * (0.38 + 0.8 * inner) * uLayerLit[k];
    col = mix(col, vec3(1.0, 0.8, 0.97), (0.1 + 0.15 * depth) * inner * (1.0 - near));
    if (!halo) {
      // Lit from the upper left. Near hearts sit at the top of the tone curve, so
      // the glint needs the darker side: light alone only makes them pastel.
      vec2 e = vec2(d.x / squash, d.y) / a;
      vec2 off = e - vec2(-0.45 + 0.45 * sin(facing), 0.42);
      float lit = depth * (1.0 - near);
      float glint = exp(-dot(off, off) / 0.05) * lit;
      bright *= mix(1.0, clamp(0.85 + 0.45 * dot(e, vec2(-0.5, 0.75)), 0.5, 1.2), lit);
      bright += 0.9 * glint * uLayerLit[k];
      col = mix(col, HOT, 0.7 * glint);
    }
    float wave = dropWave(heartR(ctr * scale + mid - gPoint));
    col = mix(col, vec3(1.0, 0.75, 0.95), clamp(wave * 0.5, 0.0, 0.6) * (0.15 + 0.85 * inner));
    bright *= 1.0 + 1.5 * wave / (1.0 + 0.8 * depth * wave);
    // A fading heart empties from the middle; a rim any thinner reads as a line.
    float middle = smoothstep(0.0, 0.5, shape.y);
    bright *= mix(1.0, 1.0 - 0.7 * middle, near) * mix(2.0 - fade, 1.0, middle);
    acc = max(acc, col * bright * cov * reach * fade * here);
    cover = max(cover, (1.0 - smoothstep(0.0, ${SHADE.toFixed(3)} * a + gEdge / scale, sd)) * reach * fade * here);
  }
  return vec4(acc, cover);
}

// bulbArea in TS above, for this frame's edge.
float bulbArea(float a, float b) {
  return 0.25 * (a + b) * (a + b) + 0.05 * (b - a) * (b - a);
}

// The rings of light the last kicks sent out, at heartR r.
float kickRing(float r) {
  float sum = 0.0;
  for (int i = 0; i < ${RINGS}; i++) {
    if (uRingLight[i] < 0.004) continue;
    float x = r - ${RING_START.toFixed(2)} - ${RING_SPEED.toFixed(2)} * uRingAge[i];
    x /= x > 0.0 ? ${RING_AHEAD.toFixed(2)} : ${RING_BEHIND.toFixed(2)};
    sum += uRingLight[i] * exp(-x * x);
  }
  return sum;
}

// All layers at p and, on a dot, at the dot's centre. Near to far, so that
// nothing is worked out behind a heart that covers it.
void field(vec2 p, vec2 dotCentre, bool onDot, bool rings, inout vec4 dots, inout vec4 glow) {
  for (int k = ${LAYERS - 1}; k >= 0; k--) {
    if (onDot && dots.a < 0.995) dots += (1.0 - dots.a) * layerLight(dotCentre, k, false, rings);
    if (glow.a < 0.995) glow += (1.0 - glow.a) * layerLight(p, k, true, rings);
  }
}

void main() {
  vec2 p = (roomUv(vUv) - 0.5) * 2.0;
  p.x *= uResolution.x / uResolution.y;

  gPoint = vec2(uPointX * uResolution.x / uResolution.y, uPointY);

  float pitch = 2.0 / uLedRows;
  vec2 g = p / pitch;
  vec2 dotCentre = (floor(g) + 0.5) * pitch;
  float aa = 0.7 * uLedRows / uResolution.y;
  float dotMask = 1.0 - smoothstep(${(DOT_DIAMETER / 2).toFixed(3)} - aa, ${(DOT_DIAMETER / 2).toFixed(3)} + aa, length(fract(g) - 0.5));

  // A wire lifts the slider toward the softest blur, so an empty jack reads the
  // slider alone (drives.ts, "Nothing plugged in").
  float blurSet = min(uBlur, ${BLUR_MAX.toFixed(3)});
  float blur = clamp(blurSet + (${BLUR_MAX.toFixed(3)} - blurSet) * blurDrive(0.0), 0.0, ${BLUR_MAX.toFixed(3)});
  gEdge = mix(${EDGE_SHARP_LEDS.toFixed(3)} * pitch, ${EDGE_SOFT.toFixed(3)}, blur);
  gHazeEfold = mix(${HAZE_EFOLD_SHARP.toFixed(3)}, ${HAZE_EFOLD_SOFT.toFixed(3)}, blur);
  gBlur = blur / ${BLUR_MAX.toFixed(3)};
  gNearBlur = ${NEAR_BLUR.toFixed(3)} * blur;

  vec4 dots = vec4(0.0);
  vec4 glow = vec4(0.0);
  if (uRings > 0.5) field(p, dotCentre, dotMask > 0.0, true, dots, glow);
  else field(p, dotCentre, dotMask > 0.0, false, dots, glow);
  vec3 core = dots.rgb;
  vec3 haze = glow.rgb;
  // Divided by the light already there, so a far heart jumps and a near one
  // doesn't flatten to white.
  float ring = kickRing(heartR(dotCentre - gPoint));
  core += ring * (${RING_LIGHT.toFixed(2)} * core / (1.0 + 1.5 * max(core.r, max(core.g, core.b))) + RING_DOT * uLevel)
    + dropWave(heartR(dotCentre - gPoint)) * WAVE_DOT * uLevel;
  haze *= 1.0 + ${(0.3 * RING_LIGHT).toFixed(2)} * kickRing(heartR(p - gPoint));
  // The brightest LEDs burn white in the middle of the dot.
  float hot = smoothstep(0.9, 1.5, max(core.r, max(core.g, core.b)));
  float bulbEdge = max(aa, ${BULB_EDGE.toFixed(3)});
  float bulbIn = max(${BULB_RADIUS.toFixed(3)} - bulbEdge, 0.0);
  float bulbOut = min(${BULB_RADIUS.toFixed(3)} + bulbEdge, 0.5);
  float bulb = (1.0 - smoothstep(bulbIn, bulbOut, length(fract(g) - 0.5)))
    * ${bulbArea(BULB_RADIUS - BULB_EDGE, BULB_RADIUS + BULB_EDGE).toFixed(5)} / bulbArea(bulbIn, bulbOut);

  // The ground is lifted a little toward the centre, and unlit LEDs show
  // faintly against it, as on the reference's dark gaps.
  vec3 ground = GROUND * (1.0 + 1.2 * (1.0 - smoothstep(0.0, 1.6, length(p - gPoint))));
  // LED glow moves light from the dots to the gaps, or it would only be a
  // second brightness slider.
  float dotShare = max(1.7 - 0.55 * uHaze, ${DOT_SHARE_MIN.toFixed(2)});
  vec3 col = ground * (1.0 + 0.8 * dotMask)
    + dotShare * core * dotMask + HOT * 0.8 * hot * bulb + haze * uHaze * ${HAZE_SHARE.toFixed(3)};
  col = max(hueShift(col, uHue), 0.0);
  col = 1.0 - exp(-col * 1.8);
  outColor = vec4(col, 1.0);
}
`;
