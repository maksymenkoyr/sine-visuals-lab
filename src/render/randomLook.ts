import { setAutoEnabled } from "./autoTune.ts";
import { resetCustomValue } from "./customValues.ts";
import { isProLocked, setSceneSetting, type SceneSetting } from "./sceneSettings.ts";
import { isWholeSetting } from "./sharedSettings.ts";

/**
 * The Random button: new values for what a person would otherwise turn by hand,
 * the scene's own settings, the palette and the Whole picture sliders. It
 * leaves alone what someone chose on purpose (wires, settings on Auto, the
 * Style, the filter, the finish, Scale and Expansion) and what only works in
 * step with other values: rows folded away as advanced and per-item tables.
 *
 * Most rolls should be worth looking at, so:
 *
 * - A number stays off the outer tenths of its slider, and is drawn part of the
 *   way back to its default. Where even that gives an empty, white or strobing
 *   picture, its setting declares a smaller `random` range, or none at all;
 *   tools/random-rolls.mjs finds those.
 * - About a third of the settings go to their default, which keeps the scene
 *   recognisable.
 * - A switch that is on by default stays on: off, it would take something away
 *   that the scene does.
 * - A scene that can take the room's palette does, or the new one wouldn't show.
 * - At most two of the Whole picture sliders leave their rest. All seven at once
 *   turn every scene into the same kaleidoscope.
 *
 * A roll depends on its seed alone, so a test and the tool can repeat one. The
 * app fetches this file after its first paint.
 */

/** How much of each end of a slider a roll stays off. */
const EDGE = 0.1;
/** How often a setting goes to its default instead. */
const DEFAULT_SHARE = 0.35;
/** The least of the way from its default that a number is moved towards the value drawn for it. */
const REACH = 0.3;
/** How often no Whole picture slider leaves its rest, and how often one does. Two is the remainder. */
const WHOLE_NONE = 0.3;
const WHOLE_ONE = 0.45;

export interface RollFrom {
  specs: readonly SceneSetting[];
  seed: number;
  /** Whether the music sets it: left alone. */
  isAuto(spec: SceneSetting): boolean;
  /** Its default in the scene's present Style. */
  defaultOf(spec: SceneSetting): number;
  /** The palettes to pick from, the one on screen left out. */
  paletteIds: readonly string[];
}

export interface Roll {
  /** Every setting the roll touches, by key. */
  values: Record<string, number>;
  /** Null when there was none to pick from. */
  paletteId: string | null;
}

/** mulberry32. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rolled(spec: SceneSetting, home: number, rnd: () => number): number {
  // "Room" is every scene's word for the palette picked in the Palette card.
  if (spec.type === "boolean") return home || spec.label.startsWith("Room ") || rnd() < 0.5 ? 1 : 0;
  if (spec.type === "enum") {
    const options = spec.options ?? [];
    const free = options.map((_, i) => i).filter((i) => !isProLocked(spec, i));
    const room = options.indexOf("Room");
    return free.includes(room) ? room : (free[Math.floor(rnd() * free.length)] ?? home);
  }
  let to: number;
  if (spec.random) {
    const [lo, hi] = spec.random;
    to = lo + rnd() * (hi - lo);
  } else {
    const off = EDGE * (spec.max - spec.min);
    const drawn = spec.min + off + rnd() * (spec.max - spec.min - 2 * off);
    to = home + (drawn - home) * (REACH + (1 - REACH) * rnd());
  }
  const steps = Math.round((to - spec.min) / spec.step);
  // Off the float noise a step like 0.05 leaves behind, and on the slider: a
  // default may lie beyond its end.
  return Math.max(spec.min, Math.min(spec.max, Number((spec.min + steps * spec.step).toFixed(6))));
}

export function rollLook({ specs, seed, isAuto, defaultOf, paletteIds }: RollFrom): Roll {
  const rnd = rng(seed);
  const values: Record<string, number> = {};
  const mine = specs.filter((s) => s.random !== false && !s.variant && !s.advanced && !s.dev && !s.item && !isAuto(s));
  for (const spec of mine) {
    const home = defaultOf(spec);
    values[spec.key] = isWholeSetting(spec) || rnd() < DEFAULT_SHARE ? home : rolled(spec, home, rnd);
  }
  const whole = mine.filter(isWholeSetting);
  const pick = rnd();
  for (let n = pick < WHOLE_NONE ? 0 : pick < WHOLE_NONE + WHOLE_ONE ? 1 : 2; n > 0 && whole.length > 0; n--) {
    const [spec] = whole.splice(Math.floor(rnd() * whole.length), 1);
    values[spec.key] = rolled(spec, spec.default, rnd);
  }
  return { values, paletteId: paletteIds[Math.floor(rnd() * paletteIds.length)] ?? null };
}

/** Puts a roll's values on `sceneId`. The palette is the caller's. */
export function applyRoll(sceneId: string, specs: readonly SceneSetting[], roll: Roll): void {
  for (const spec of specs) {
    const value = roll.values[spec.key];
    if (value === undefined) continue;
    setAutoEnabled(sceneId, spec.key, false);
    resetCustomValue(sceneId, spec.key);
    setSceneSetting(sceneId, spec, value);
  }
}
