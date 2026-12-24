import { FONT_LABEL } from "./controlsTheme.ts";

/**
 * One row of the home screen (ui/gallery.ts): a heading over a strip of tiles
 * that scrolls sideways, by swipe, trackpad or the arrow keys. A plain mouse
 * has none of these, so with one the heading also carries two arrows that turn
 * the strip by a page. They are out of the tab order, because every tile is in
 * it, and they are not there while the whole row fits.
 */

const GAP_PX = 12;
/** How many tiles fill the row of a wide window exactly. */
const TILES_WIDE = 6;
/** Below this a scene's name and version no longer fit under its picture. Six
 *  still fill the row of the narrowest laptop, 1280 px. */
const TILE_MIN_PX = 180;

export const rowStyles = `
.gal-strip {
  display: grid; grid-auto-flow: column; gap: ${GAP_PX}px;
  grid-auto-columns: max(${TILE_MIN_PX}px, calc((100% - ${(TILES_WIDE - 1) * GAP_PX}px) / ${TILES_WIDE}));
  overflow-x: auto; overscroll-behavior-x: contain; scrollbar-width: none;
  scroll-snap-type: x proximity;
  /* To the window's edge where the gutter is narrow, so a tile cut off by it says there are more. */
  margin-inline: calc(-1 * var(--gal-bleed, 0px)); padding-inline: var(--gal-bleed, 0px); scroll-padding-inline: var(--gal-bleed, 0px);
}
.gal-strip::-webkit-scrollbar { display: none; }
/* A share of the width, so that on every phone the second tile is cut off. */
@media (max-width: 480px) { .gal-strip { grid-auto-columns: 58%; } }
.gal-strip > * { scroll-snap-align: start; }
.gal-turn { display: none; gap: 4px; }
@media (hover: hover) and (pointer: fine) { .gal-turn[data-more] { display: flex; } }
.gal-turn button {
  width: 34px; height: 26px; padding: 0 0 2px; font: 400 18px/1 ${FONT_LABEL}; color: rgba(255,255,255,.75); cursor: pointer;
  background: none; border: 1px solid rgba(255,255,255,.16); border-radius: 3px;
}
.gal-turn button:hover:not(:disabled) { color: #fff; border-color: rgba(255,255,255,.4); }
.gal-turn button:disabled { opacity: .3; cursor: default; }
`;

export interface GalleryRow {
  readonly el: HTMLElement;
  /** Where the tiles go. */
  readonly strip: HTMLElement;
  destroy(): void;
}

/** `count` stands at the right end of the heading; "" leaves it out. */
export function createGalleryRow(title: string, colour: string, count: string): GalleryRow {
  const el = document.createElement("section");
  el.className = "gal-section";
  el.setAttribute("aria-label", title);
  const head = document.createElement("div");
  head.className = "gal-section-head";
  const name = document.createElement("h2");
  name.className = "gal-mono gal-section-name";
  name.style.color = colour;
  name.textContent = title;
  const rule = document.createElement("div");
  rule.className = "gal-rule";
  head.append(name, rule);
  if (count) {
    const note = document.createElement("div");
    note.className = "gal-mono gal-count";
    note.textContent = count;
    head.append(note);
  }

  const strip = document.createElement("div");
  strip.className = "gal-strip";

  const turn = document.createElement("div");
  turn.className = "gal-turn";
  turn.setAttribute("aria-hidden", "true");
  const arrow = (text: string, dir: 1 | -1): HTMLButtonElement => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.tabIndex = -1;
    btn.textContent = text;
    btn.addEventListener("click", () => {
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
      strip.scrollBy({ left: dir * (strip.clientWidth + GAP_PX), behavior: still ? "auto" : "smooth" });
    });
    turn.append(btn);
    return btn;
  };
  const back = arrow("‹", -1);
  const on = arrow("›", 1);
  head.append(turn);
  el.append(head, strip);

  const refresh = (): void => {
    const room = strip.scrollWidth - strip.clientWidth;
    turn.toggleAttribute("data-more", room > 1);
    back.disabled = strip.scrollLeft <= 1;
    on.disabled = strip.scrollLeft >= room - 1;
  };
  strip.addEventListener("scroll", refresh, { passive: true });
  const resized = new ResizeObserver(refresh);
  resized.observe(strip);

  return { el, strip, destroy: () => resized.disconnect() };
}
