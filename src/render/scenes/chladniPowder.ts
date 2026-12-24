// The Chladni plate's second sand colour, for Powder colour. Pure, no GL.
//
// The plate sorts a mixed bed by weight: grit walks to the still lines while
// powder light enough for the air streaming heaps on the antinodes (see
// chladni.ts's header). Powder colour draws that powder in a second colour so
// the sorting shows. Grit keeps the colours it always had, the bright half of
// the room palette's ramp (gritColour, the curve POINT_VERT draws grains on),
// so the second colour has to be one that curve never passes near.
//
// Which colour. A palette has no "second sand" role, and no fixed role works
// for every palette: in some the accent or an ink sits on the ramp (Sunset's
// first ink is a ramp stop), and the single-hue ones (Fire, Amber, Phosphor)
// have no ink far from it at all. So powderInk looks at the palette's own
// distinct colours, its inks and accent, and takes the one farthest in OKLab
// from every colour on the grit curve, among those light enough to read as
// small dust on the dark plate (POWDER_L_MIN). If even that one is closer than
// POWDER_MIN_DISTANCE, it makes one instead: the grit's own hue turned by
// POWDER_HUE_TURN at POWDER_FALLBACK_L and up to POWDER_FALLBACK_C chroma,
// so a single-hue palette gets the colour opposite its hue.
//
// Far apart as they are, and far apart as they show. POINT_VERT multiplies a
// grain's colour by a brightness gain well above 1: grit past full scale is
// scaled back and lifted a little toward white (litGrit), while powder is
// scaled back by the bed's brightest shade. That can pull two colours
// together (a pale ink and pale grit both lit near white) or push them apart.
// So the distance is the smaller of the two: the colours as they are, as in a
// sprite's soft edge, and both lit at GRAIN_BRIGHT.
// tests/chladni.test.ts holds every library palette to both promises.

import { paletteVecs, PALETTE_RAMP_STOPS, type Palette } from "../palette.ts";
import { hexToRgb, oklabDistance, oklabToRgb, rgbToOklab, type Rgb } from "../oklab.ts";

/** Grit takes palRamp(GRIT_RAMP_LO + GRIT_RAMP_SPAN * motion): settled grains
 *  mid-ramp, thrown ones at its brightest end. Read by POINT_VERT. */
export const GRIT_RAMP_LO = 0.55;
export const GRIT_RAMP_SPAN = 0.45;
/** How far settled grit is greyed toward its own luma (none when thrown). */
export const GRIT_CHALK = 0.15;

/** A grain lit past full scale lifts toward white by this share of how far it
 *  overshot (1 - 1/overshoot), so a flash or a pile still reads hotter
 *  without the per-channel clip that turned Cobalt's orange sand cream and
 *  Neon's pink white. Read by POINT_VERT's keepHue. */
export const OVER_WHITE = 0.3;

/** The powder colour stays at least this far (OKLab) from every grit colour. */
export const POWDER_MIN_DISTANCE = 0.1;
/** ...and at least this light (OKLab L), since powder is drawn small. */
export const POWDER_L_MIN = 0.55;
/** The brightness gain POINT_VERT gives a settled grain, and the one the
 *  "lit" comparison in distanceFromGrit assumes. Higher lights the sand past
 *  full scale at rest, and keepHue then pales it toward white. */
export const GRAIN_BRIGHT = 1.4;
/** The made colour when no ink or accent qualifies: see the header. */
const POWDER_HUE_TURN = Math.PI;
const POWDER_FALLBACK_L = 0.62;
const POWDER_FALLBACK_C = 0.16;

/** palRamp(t) as the shader reads it: linear between the baked stops. */
function rampAt(ramp: Float32Array, t: number): Rgb {
  const x = Math.min(1, Math.max(0, t)) * (PALETTE_RAMP_STOPS - 1);
  const i = Math.min(Math.floor(x), PALETTE_RAMP_STOPS - 2);
  const f = x - i;
  const c = (k: number): number => ramp[i * 3 + k] + (ramp[(i + 1) * 3 + k] - ramp[i * 3 + k]) * f;
  return [c(0), c(1), c(2)];
}

/** A grit grain's colour under `p` at `motion` (0 settled .. 1 fully thrown),
 *  before brightness. Mirrors the grit colour in POINT_VERT. */
function gritColour(p: Palette, motion: number): Rgb {
  const m = Math.min(1, Math.max(0, motion));
  const c = rampAt(paletteVecs(p).ramp, GRIT_RAMP_LO + GRIT_RAMP_SPAN * m);
  const grey = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
  const k = GRIT_CHALK * (1 - m);
  return [c[0] + (grey - c[0]) * k, c[1] + (grey - c[1]) * k, c[2] + (grey - c[2]) * k];
}

/** Grit lit by this gain as POINT_VERT's keepHue does: past full scale the
 *  colour is scaled back, not clipped per channel, and only OVER_WHITE of
 *  how far it overshot lifts it toward white. */
export function litGrit(c: Rgb, gain = GRAIN_BRIGHT): Rgb {
  const m = Math.max(c[0] * gain, c[1] * gain, c[2] * gain);
  if (m <= 1) return [c[0] * gain, c[1] * gain, c[2] * gain];
  const w = OVER_WHITE * (1 - 1 / m);
  return [c[0] * gain / m + (1 - c[0] * gain / m) * w, c[1] * gain / m + (1 - c[1] * gain / m) * w, c[2] * gain / m + (1 - c[2] * gain / m) * w];
}

/** Powder at the bed's brightest shade, lit by this gain and scaled back into
 *  range as POINT_VERT does, so it keeps its hue. */
export function litPowder(c: Rgb, gain = GRAIN_BRIGHT): Rgb {
  const s = Math.max(1, c[0] * gain, c[1] * gain, c[2] * gain);
  return [(c[0] * gain) / s, (c[1] * gain) / s, (c[2] * gain) / s];
}

const GRIT_SAMPLES = 17;

/** How close `c` comes (OKLab) to any colour grit takes under `p`, both as
 *  the colours are and as they show once lit (see the header). */
export function distanceFromGrit(p: Palette, c: Rgb): number {
  const lit = litPowder(c);
  let d = Infinity;
  for (let i = 0; i < GRIT_SAMPLES; i++) {
    const g = gritColour(p, i / (GRIT_SAMPLES - 1));
    d = Math.min(d, oklabDistance(c, g), oklabDistance(lit, litGrit(g)));
  }
  return d;
}

/** The grit's hue turned by POWDER_HUE_TURN, at the most chroma up to
 *  POWDER_FALLBACK_C that stays inside sRGB. */
function turnedFromGrit(p: Palette): Rgb {
  // The grit curve's hue, chroma-weighted so near-white thrown grains barely count.
  let a = 0;
  let b = 0;
  for (let i = 0; i < GRIT_SAMPLES; i++) {
    const lab = rgbToOklab(gritColour(p, i / (GRIT_SAMPLES - 1)));
    a += lab[1];
    b += lab[2];
  }
  const h = Math.atan2(b, a) + POWDER_HUE_TURN;
  for (let c = POWDER_FALLBACK_C; c > 0; c -= 0.005) {
    const lab = [POWDER_FALLBACK_L, c * Math.cos(h), c * Math.sin(h)] as const;
    const rgb = oklabToRgb(lab);
    // oklabToRgb clips per channel; in gamut means the clip changed nothing.
    const back = rgbToOklab(rgb);
    if (Math.hypot(back[0] - lab[0], back[1] - lab[1], back[2] - lab[2]) < 1e-3) return rgb;
  }
  return oklabToRgb([POWDER_FALLBACK_L, 0, 0]);
}

const cache = new WeakMap<Palette, Rgb>();

/** The powder colour for `p` (sRGB, 0..1) — see the header. Cached per
 *  palette, since palettes are static module data. */
export function powderInk(p: Palette): Rgb {
  let out = cache.get(p);
  if (!out) {
    let best: Rgb | null = null;
    let bestD = -1;
    for (const hex of [...p.roles.inks, p.roles.accent]) {
      const c = hexToRgb(hex);
      if (rgbToOklab(c)[0] < POWDER_L_MIN) continue;
      const d = distanceFromGrit(p, c);
      if (d > bestD) {
        best = c;
        bestD = d;
      }
    }
    out = best && bestD >= POWDER_MIN_DISTANCE ? best : turnedFromGrit(p);
    cache.set(p, out);
  }
  return out;
}
