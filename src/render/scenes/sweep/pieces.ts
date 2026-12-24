// The pieces of the Colorem reel as Sweep knob values: the Presets row at the
// top of Sweep's Scene card (src/ui/widgets/presetPills.ts), and the values
// docs/scenes/sweep/scripts/ shoots and pairs against the reel (lookcodes.ts
// prints them as Look links, or as JSON for shoot_pieces.mjs and
// pair_pieces.py).
//
// A piece lists only the knobs it moves off REEL_BASE, the picture every
// piece starts from. `presetValues` fills in the rest from there, so a press
// brings back the whole picture rather than nudging a few knobs on top of
// whatever was set, and the scene's own defaults can change without moving a
// piece.
// It leaves the settings in KEPT_BY_PIECES alone, and never touches a wire.
// Each piece carries the path seed it was tuned on, so a press shows the
// stack where it was judged against the reel; New path rolls on from there.
//
// The values are by eye against the reel (the record's Tuning notes), not
// measured: starting points.
import type { SceneSetting } from "../../sceneSettings.ts";
import { GROUNDS, OUTLINE_STYLES, PALETTES, SHAPES } from "./stack.ts";

export interface Piece {
  name: string;
  /** Seconds into the reel where this piece is: the frame pair_pieces.py
   *  sets ours beside. */
  ref: number;
  /** One line under the Presets row while this piece is pressed. */
  hint: string;
  /** The path seed the piece was tuned on. */
  path: number;
  /** The knobs this piece moves off REEL_BASE. */
  values: Readonly<Record<string, number>>;
}

const shape = (name: (typeof SHAPES)[number]): number => SHAPES.indexOf(name);
const outlineStyle = (name: (typeof OUTLINE_STYLES)[number]): number => OUTLINE_STYLES.indexOf(name);
function palette(name: string): number {
  const i = PALETTES.findIndex((p) => p.name === name);
  if (i < 0) throw new Error(`sweep: unknown palette ${name}`);
  return i;
}

/** What a piece's unlisted knobs stand at: the look the pieces were tuned on. */
export const REEL_BASE: Readonly<Record<string, number>> = {
  shape: shape("Drop"),
  shapeDrift: 0,
  stretch: 1,
  copies: 40,
  size: 0.17,
  taper: -0.9,
  sweeps: 1,
  travel: 0.85,
  bend: 0.3,
  speed: 1,
  colourFlow: 0.2,
  morph: 0,
  palette: palette("Lilac"),
  ground: GROUNDS.indexOf("Paper"),
  bandCount: 1.5,
  outline: 0.008,
  outlineStyle: outlineStyle("Bevel"),
  softTail: 0,
};

/** In the reel's order. */
export const PIECES: readonly Piece[] = [
  {
    name: "Smear",
    ref: 1.0,
    hint: "Discs smeared along a curve, the tail soft and fading out",
    path: 9871,
    values: {
      shape: shape("Disc"),
      copies: 40,
      size: 0.28,
      taper: 0.1,
      travel: 0.6,
      bend: 0.5,
      palette: palette("Mint"),
      bandCount: 0.6,
      outline: 0.006,
      outlineStyle: outlineStyle("Ink"),
      softTail: 0.6,
    },
  },
  {
    name: "Contours",
    ref: 3.5,
    hint: "Drops in bevelled bands, the colours holding still",
    path: 5773,
    values: { colourFlow: 0 },
  },
  {
    name: "Halo",
    ref: 5.0,
    hint: "A few blobs on a short path, outlined in the palette's colours",
    path: 6059,
    values: {
      shape: shape("Blob"),
      copies: 14,
      size: 0.2,
      taper: -0.6,
      travel: 0.3,
      bend: 0,
      palette: palette("Opal"),
      bandCount: 1,
      outline: 0.011,
      outlineStyle: outlineStyle("Palette"),
      softTail: 0.2,
    },
  },
  {
    name: "Drip",
    ref: 7.5,
    hint: "Small drops shrinking along a long curve, the tail soft and faded",
    path: 379,
    values: {
      shape: shape("Drop"),
      copies: 48,
      size: 0.12,
      taper: -1,
      travel: 1.1,
      bend: 0.6,
      palette: palette("Honey"),
      bandCount: 0.55,
      outline: 0.005,
      outlineStyle: outlineStyle("Ink"),
      colourFlow: 0,
      softTail: 0.55,
    },
  },
  {
    name: "Rings",
    ref: 9.5,
    hint: "Big discs one inside the other, in many colour bands",
    path: 4586,
    values: {
      shape: shape("Disc"),
      copies: 22,
      size: 0.5,
      taper: -0.6,
      travel: 0.3,
      bend: 0,
      palette: palette("Prism"),
      bandCount: 2.5,
      outline: 0.011,
      outlineStyle: outlineStyle("Palette"),
      softTail: 0.2,
    },
  },
  {
    name: "Candy",
    ref: 11.0,
    hint: "Striped blobs trailing a caramel head",
    path: 8932,
    values: {
      shape: shape("Blob"),
      copies: 30,
      size: 0.4,
      taper: -0.5,
      travel: 0.6,
      bend: 0.4,
      palette: palette("Candy"),
      bandCount: 2,
      outline: 0.006,
      outlineStyle: outlineStyle("Palette"),
    },
  },
  {
    name: "Panels",
    ref: 13.8,
    hint: "Two stacks of boxes leaving the middle, darker where they overlap",
    path: 933,
    values: {
      shape: shape("Box"),
      copies: 28,
      size: 0.26,
      taper: 0.8,
      travel: 0.3,
      bend: 0,
      palette: palette("Pool"),
      bandCount: 0.15,
      outline: 0.005,
      outlineStyle: outlineStyle("Ink"),
      colourFlow: 0,
      softTail: 0.45,
      sweeps: 2,
    },
  },
  {
    name: "Cubes",
    ref: 15.3,
    hint: "Two long stacks of cubes coming in to the middle, darker where they overlap",
    path: 9106,
    values: {
      shape: shape("Cube"),
      copies: 64,
      size: 0.2,
      taper: 0,
      travel: 1.3,
      bend: 0.5,
      palette: palette("Ember"),
      bandCount: 1,
      outline: 0.004,
      outlineStyle: outlineStyle("Ink"),
      colourFlow: 0,
      softTail: 0.4,
      sweeps: 2,
    },
  },
  {
    name: "Haze",
    ref: 16.8,
    hint: "A few big cubes, blurred from the tail right up to the head",
    path: 1999,
    values: {
      shape: shape("Cube"),
      copies: 10,
      size: 0.7,
      taper: 0.05,
      travel: 1.0,
      bend: 0.4,
      palette: palette("Peach"),
      bandCount: 0.9,
      outline: 0,
      softTail: 1,
      sweeps: 2,
    },
  },
  {
    name: "Flame",
    ref: 19.0,
    hint: "Dense drops packed into stripes, the colours flowing",
    path: 2602,
    values: {
      shape: shape("Drop"),
      copies: 80,
      size: 0.8,
      taper: -2,
      travel: 0.5,
      bend: 0.2,
      palette: palette("Flame"),
      bandCount: 4,
      outline: 0,
      colourFlow: 0.4,
    },
  },
];

/** Settings a piece leaves as they are: how often the path re-rolls is the
 *  performer's call, not part of the picture. */
export const KEPT_BY_PIECES: readonly string[] = ["newPath"];

/** Everything a press of `piece` writes: every setting but KEPT_BY_PIECES, from
 *  REEL_BASE, then the piece's own knobs and its path seed. */
export function presetValues(piece: Piece, settings: readonly SceneSetting[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of settings) if (!KEPT_BY_PIECES.includes(s.key)) out[s.key] = s.default;
  return Object.assign(out, REEL_BASE, piece.values, { path: piece.path });
}
