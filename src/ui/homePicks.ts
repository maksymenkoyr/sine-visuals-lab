import { SOURCE_URL } from "../brand.ts";
import type { HomeNews } from "./homeRows.ts";

/**
 * The two things on the home screen that somebody picks by hand; the rest of it
 * follows from the scenes' own cards (ui/homeRows.ts).
 */

/** The Recommended row, left to right: finished-looking scenes only, a calm one
 *  beside a strong one, no two alike next to each other. Six fill the row on a
 *  laptop. Each needs a `line` on its card. */
export const RECOMMENDED: readonly string[] = ["caustics", "sky", "ledhearts", "physarum2", "mandelbox", "chladni"];

/** The last release, in the headline of its notes; its picture is
 *  `news/release.webp`, a screenshot from them. Both are replaced with every
 *  release, on main before it goes out: `npm run release` says so when they are
 *  still the last one's. */
export const RELEASE_NEWS: HomeNews = {
  added: "2026-12-23",
  label: "New in 0.3.0",
  title: "Run a whole set",
  line: "See the next look beside the live one, fire pads and effects, and post a clip.",
  href: `${SOURCE_URL}/releases/latest`,
};
