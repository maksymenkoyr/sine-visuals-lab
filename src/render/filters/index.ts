import type { FilterShader } from "../filterStage.ts";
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
 * The picture filters' shaders, one per name in FILTER_NAMES, each in a file
 * of its own. FilterShader (filterStage.ts) says what a file has to give, and
 * the stage puts its shared head in front: the picture, its small copy, and
 * helpers such as `pic`, `area`, `ring` and `noise`. Loaded on demand, as one
 * file.
 */
export const FILTER_SHADERS: Record<FilterName, FilterShader> = {
  Blocks: blocks,
  Ridges: ridges,
  Shatter: shatter,
  "Paper cut": paper,
  "Print dots": print,
  "Neon edges": neon,
  "LED wall": led,
  "Old TV": tv,
};
