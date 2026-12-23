// Physarum 2's strain math: the strains, the slider-to-motion maps, the stain's
// hue rotation and the one mapping from a strain's settings and drives to its
// effective motion and colour. No GLSL and no GL, so the body (physarum2.ts),
// the card (physarum2.card.ts) and the panel's widgets (src/ui/widgets/previews.ts)
// share it and none of them pulls in the body.

import type { Palette } from "../palette.ts";

export const DEG = Math.PI / 180;

/** A strain's fixed identity — code, base render colour, and the sensor
 *  *layout* angle (how far apart its left/right sensors sit) and step length it
 *  was hand-picked with. The rest of a strain's *motion* (sensor range, turn
 *  angle) and *reactivity* (excitability, stain) is a
 *  generated per-strain setting instead — see physarum2.ts's header. */
interface StrainConfig {
  readonly code: string;
  readonly color: readonly [number, number, number];
  readonly sensorAngleRad: number;
  /** Step length in reference texels, before Excitability's surge. */
  readonly stepDist: number;
}

/** Codes are lab-isolate style, not nicknames — every strain is labelled
 *  this way everywhere (boxes, Affinity rows, the web, resets). Colours are
 *  additive-on-black and spread across hue so overlapping strains stay
 *  visually distinct rather than averaging toward white — our own choice,
 *  not Fogleman's palette. */
export const STRAINS: readonly StrainConfig[] = [
  { code: "PP-A1", color: [1.0, 0.3, 0.28], sensorAngleRad: 22 * DEG, stepDist: 1.4 }, // long flowing highways
  { code: "PP-B2", color: [1.0, 0.72, 0.1], sensorAngleRad: 60 * DEG, stepDist: 0.9 }, // reticulated mesh
  { code: "PP-C3", color: [0.05, 0.78, 0.7], sensorAngleRad: 95 * DEG, stepDist: 1.8 }, // coarse cells / spots
  { code: "PP-D4", color: [0.5, 0.36, 1.0], sensorAngleRad: 35 * DEG, stepDist: 0.45 }, // fine fuzz / labyrinth
];

// --- Sensor range/Turn angle sliders' linear maps, in the same
// reference-texel/degree units SIM_FRAG already worked in — see physarum2.ts's
// header's "Uniform budget" note. ---
export const SENSOR_DIST_MIN = 2;
export const SENSOR_DIST_MAX = 64;
export const TURN_DEG_MAX = 120; // min is 0

// Sensor angle is a plain slider in degrees (right = a wider fan of sensors);
// its default per strain is that strain's own STRAINS.sensorAngleRad, so the
// shipped look is unchanged.
export const ANGLE_MIN_DEG = 5;
export const ANGLE_MAX_DEG = 120;
// Trail life: slider 0..1, right = the trail lasts longer. It scales the
// global Fade speed for this strain's channel by 2^(±LIFE_OCTAVES) across the
// slider, exactly 1 at the middle (LIFE_DEFAULT) so the default reproduces the
// shared decay.
const LIFE_OCTAVES = 1.5;
export const LIFE_DEFAULT = 0.5;
/** The multiplier on a strain's evaporation rate for a Trail life slider
 *  value — 1 at LIFE_DEFAULT, below 1 (slower evaporation) to the right. */
export function lifeToDecayMul(life: number): number {
  return Math.pow(2, (LIFE_DEFAULT - clamp01(life)) * 2 * LIFE_OCTAVES);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function sensorSliderToDist(v: number): number {
  return lerp(SENSOR_DIST_MIN, SENSOR_DIST_MAX, v);
}

export function turnSliderToDeg(v: number): number {
  return v * TURN_DEG_MAX;
}

// --- How much harder a beat lengthens each strain's step — Excitability's
// own gain, same magnitude the old shared "Surge" setting used (the scene
// record has that history). ---
const SURGE_GAIN = 6.0;

// --- The Sensor range/Turn angle/Stain drive formula (see physarum2.ts's
// header): each strain's own band (STRAIN_BAND_SIGNALS in
// physarum2.card.ts) nudges it toward 1 — caustics.ts's own `breathe`
// pattern, read in JS instead of GLSL. Identity at drive 0 either way (eff === v), so an
// unplugged jack (or a muted source) still leaves a strain's own look
// exactly where its slider puts it. ---
const PUSH_GAIN = 0.7;

/** Stain's own drive gain — a patched source shifts hue by up to this many
 *  turns on top of the stored shift. */
const STAIN_DRIVE_GAIN = 0.18;

function pushToward1(v: number, drive: number): number {
  return v + (1 - v) * PUSH_GAIN * drive;
}

// --- Deposit, per step (not per second — see physarum2.ts's header): a fixed
// amount every agent lays down, times FEED_REST and what its strain's
// Excitability adds on a hit. Sized so a texel a trail keeps reinforcing
// settles well below saturation before the exposure curve below, the same budget
// reasoning as physarum.ts's DEPOSIT_FLOOR_RATE/DEPOSIT_GAIN_RATE. ---
/** Exported for physarum2Preview.ts's callers: a preview computes its own
 *  absolute per-step deposit as `DEPOSIT * StrainEffective.feed`, the same
 *  product DEPOSIT_FRAG bakes in as a GLSL constant times `strainFeedFor(k)`. */
export const DEPOSIT = 0.03;
/** Deposit multiplier between hits. Low on purpose: at 1.2 the roads were
 *  already full at rest, and a hit had no width left to add. */
const FEED_REST = 0.9;
/** How much more ink a full hit adds at Excitability 1. A longer step alone
 *  moves agents without changing the line they draw; the ink swells it. */
const EXCITE_FEED_GAIN = 4;
/** Excitability counts for more past this value: the net only changes its kind
 *  well above the largest default, and the slider's end has to get there. */
const EXCITE_KNEE = 0.55;
const EXCITE_TOP = 1.1;

// ---------------------------------------------------------------------
// Colour: an HSL hue rotation over a strain's fixed base colour, for the
// Stain setting. See hueRotateRGB's own doc comment for why shift===0 is a
// hard identity rather than a round trip through HSL.
// ---------------------------------------------------------------------

export function rgbToHsl([r, g, b]: readonly [number, number, number]): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;
  return [h, s, l];
}

function hue2rgb(p: number, q: number, t: number): number {
  let tt = t;
  if (tt < 0) tt += 1;
  if (tt > 1) tt -= 1;
  if (tt < 1 / 6) return p + (q - p) * 6 * tt;
  if (tt < 1 / 2) return q;
  if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
  return p;
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [hue2rgb(p, q, h + 1 / 3), hue2rgb(p, q, h), hue2rgb(p, q, h - 1 / 3)];
}

/** Rotates `rgb`'s hue by `shift` (turns, wrapping) — the Stain setting's
 *  live colour shift over a strain's base colour. `shift === 0` returns
 *  `rgb` completely unchanged, without any HSL round trip — the identity an
 *  unplugged or silent Stain (raw 0, drive 0) still needs to hold exactly,
 *  rather than whatever precision an RGB->HSL->RGB conversion happens to
 *  leave (tests/physarum2.test.ts checks this identity). */
export function hueRotateRGB(rgb: readonly [number, number, number], shift: number): [number, number, number] {
  if (shift === 0) return [rgb[0], rgb[1], rgb[2]];
  const [h, s, l] = rgbToHsl(rgb);
  const hh = (((h + shift) % 1) + 1) % 1;
  return hslToRgb(hh, s, l);
}

function toHsv(r: number, g: number, b: number): [number, number, number] {
  const v = Math.max(r, g, b);
  const d = v - Math.min(r, g, b);
  return [rgbToHsl([r, g, b])[0], v > 0 ? d / v : 0, v];
}

/** Where each strain reads the palette's curve for Palette tint. */
const TINT_AT = [0.1, 0.35, 0.6, 0.85];

/** Strain `k`'s colour (`rgb`, with Stain in it) taken `amount`, 0..1, of the way to
 *  the palette's: round the colour wheel, because a plain mix of two opposite hues is
 *  beige. `driven` is what Stain's wire added to the hue. The way round is chosen
 *  without it, or the colour would jump across the wheel each time a band pushes the
 *  hue past the opposite of the palette's. */
export function tintStrain(rgb: ArrayLike<number>, driven: number, k: number, pal: Pick<Palette, "a" | "b" | "c" | "d">, amount: number): [number, number, number] {
  if (amount <= 0) return [rgb[0]!, rgb[1]!, rgb[2]!];
  const to = [0, 1, 2].map((i) => Math.min(1, Math.max(0, pal.a[i]! + pal.b[i]! * Math.cos(2 * Math.PI * (pal.c[i]! * TINT_AT[k]! + pal.d[i]!)))));
  const a = toHsv(rgb[0]!, rgb[1]!, rgb[2]!);
  const b = toHsv(to[0]!, to[1]!, to[2]!);
  const from = a[0] - driven;
  const way = b[0] - from - Math.round(b[0] - from);
  // A grey has no hue to go to: the strain keeps its own and only pales.
  const coloured = Math.min(1, b[1] / 0.15);
  const h = a[0] + (way - driven) * amount * (coloured + (1 - coloured) * amount ** 4);
  const s = a[1] + (b[1] - a[1]) * amount;
  const v = a[2] + (b[2] - a[2]) * amount;
  return [0, 2 / 3, 1 / 3].map((o) => {
    const x = h + o;
    const wave = Math.min(1, Math.max(0, Math.abs((x - Math.floor(x)) * 6 - 3) - 1));
    return v * (1 - s + s * wave);
  }) as [number, number, number];
}

// ---------------------------------------------------------------------
// The one strain-motion mapping — see physarum2.ts's header's "Uniform budget".
// Called by resolveStrains (physarum2.ts's GPU packing) and by the specimen
// boxes' live pure-culture previews (src/ui/widgets/previews.ts), so a box
// can never show a strain behaving differently than it does in the main
// dish. Every distance here is in reference-texel units — the same
// resolution-independent space SIM_FRAG's uSpecies/uStrainFeed already work
// in (a caller converts to its own field's cell size with one documented
// constant — physarum2Preview.ts's REF_TEXELS_PER_PREVIEW_CELL). Doesn't
// touch the Line scale setting (a global multiplier only the GPU shader
// applies) or the attraction table (a pure culture has no rival trail to
// sense).
// ---------------------------------------------------------------------

/** A strain's stored setting amounts for one frame — resolveSceneSetting's
 *  reading, before any drive is applied. */
export interface StrainRawValues {
  excite: number;
  sensor: number;
  turn: number;
  stain: number;
  /** Sensor angle in degrees. */
  angle: number;
  /** Trail life slider, 0..1. */
  life: number;
}

/** A strain's live drive reading for each of the same controls — the GPU
 *  path reads `drives.value(key, sceneDefault, rest?)` (a per-strain band
 *  for every control but Excitability — STRAIN_BAND_SIGNALS —
 *  `anim.beatPulse` for Excitability); the preview reads
 *  `WidgetCtx.driveValue(spec)` the same way — see
 *  src/ui/widgets/registry.ts's header. */
export interface StrainDriveValues {
  excite: number;
  sensor: number;
  turn: number;
  stain: number;
  angle: number;
  life: number;
}

export interface StrainEffective {
  /** Radians — SIM_FRAG's `cfg.x`. */
  sensorAngleRad: number;
  /** Multiplier on the global Fade speed for this strain's channel —
   *  DIFFUSE_FRAG's `uLifeMul`. */
  decayMul: number;
  /** The Stain shift in turns (stored value plus drive), before Synergy —
   *  `color` below is the base colour rotated by exactly this. */
  stainShift: number;
  /** Reference-texel units — SIM_FRAG's `cfg.y`. */
  sensorDist: number;
  rotationRad: number;
  /** Reference-texel units per step, Excitability's surge multiplier already
   *  applied — SIM_FRAG's `cfg.w`. */
  stepDist: number;
  /** Deposit multiplier — SIM_FRAG's `strainFeedFor(k)`; a caller multiplies
   *  by DEPOSIT itself for an absolute per-step amount (the preview does; the
   *  GPU deposit shader bakes DEPOSIT in as a GLSL constant instead). */
  feed: number;
  /** Stain-shifted colour over STRAINS[k]'s own base colour. */
  color: readonly [number, number, number];
}

export function resolveStrainEffective(k: number, raw: StrainRawValues, drive: StrainDriveValues): StrainEffective {
  const strain = STRAINS[k]!;
  const excite = raw.excite + Math.max(0, raw.excite - EXCITE_KNEE) * EXCITE_TOP;
  const feed = FEED_REST * (1 + excite * drive.excite * EXCITE_FEED_GAIN);
  const surge = 1 + excite * drive.excite * SURGE_GAIN;
  const sensorEff = clamp01(pushToward1(raw.sensor, drive.sensor));
  const sensorDist = sensorSliderToDist(sensorEff);
  const turnEff = clamp01(pushToward1(raw.turn, drive.turn));
  const rotationRad = turnSliderToDeg(turnEff) * DEG;
  const stepDist = strain.stepDist * surge;
  const stainShift = raw.stain + drive.stain * STAIN_DRIVE_GAIN;
  const color = hueRotateRGB(strain.color, stainShift);
  // Sensor angle is in degrees: pushed toward the widest angle the same way
  // the 0..1 controls are pushed toward 1, so drive 0 is the slider exactly.
  const angleSet = Math.max(ANGLE_MIN_DEG, Math.min(ANGLE_MAX_DEG, raw.angle));
  const angleUnit = pushToward1((angleSet - ANGLE_MIN_DEG) / (ANGLE_MAX_DEG - ANGLE_MIN_DEG), drive.angle);
  const sensorAngleRad = (ANGLE_MIN_DEG + clamp01(angleUnit) * (ANGLE_MAX_DEG - ANGLE_MIN_DEG)) * DEG;
  const decayMul = lifeToDecayMul(clamp01(pushToward1(clamp01(raw.life), drive.life)));
  return { sensorAngleRad, decayMul, stainShift, sensorDist, rotationRad, stepDist, feed, color };
}
