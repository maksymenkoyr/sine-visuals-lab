import type { FilterName } from "../sharedSettings.ts";
import { blocks } from "./blocks.ts";
import { led } from "./led.ts";
import { neon } from "./neon.ts";
import { paper } from "./paper.ts";
import { print } from "./print.ts";
import { ridges } from "./ridges.ts";
import { shatter } from "./shatter.ts";
import { tv } from "./tv.ts";

/**
 * The picture filters' shaders, one per name in FILTER_NAMES. Each file has
 * one GLSL function, `vec3 filtered(vec2 uv)`: the filtered picture's colour
 * at `uv`. filterStage.ts puts its shared head in front (the picture, its
 * small copy, and the helpers `pic`, `area`, `ring`, `noise`) and mixes the
 * answer with the plain picture. Loaded on demand, as one file.
 */
export const FILTER_SHADERS: Record<FilterName, string> = {
  Blocks: blocks,
  Ridges: ridges,
  Shatter: shatter,
  "Paper cut": paper,
  "Print dots": print,
  "Neon edges": neon,
  "LED wall": led,
  "Old TV": tv,
};
