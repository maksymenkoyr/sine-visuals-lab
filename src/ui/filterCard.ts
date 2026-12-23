import { FILTER_NAMES, filterFile, type FilterName } from "../render/sharedSettings.ts";
import { createPickerRow, type PickerRowSpec } from "./controlsKit.ts";
import { FONT_MONO, SCENE_VIOLET } from "./controlsTheme.ts";

/**
 * The Filter card's tiles: the plain scene and the picture filters
 * (render/filterStage.ts) as small stills, one of them picked. The picked
 * filter's sliders are ordinary setting rows, which deviceMenu.ts puts under
 * the tiles.
 *
 * A press shows a filter at once. Let go on the tile within HOLD_MS and it is
 * picked. Held longer it is like a held effect (render/heldEffects.ts): letting
 * go brings back what was there before. Both go through the setting, so a held
 * filter too reaches the pop-out and a TV, and waits for Play in Cue.
 *
 * A finger has to rest on a tile for REST_MS first, or scrolling the panel
 * would flash the filters it passes over. From then on it doesn't scroll. A
 * finger that has moved gets no click from the browser, so a press is settled
 * where it is let go, and a click only counts without one (a screen reader's).
 *
 * The stills (tools/gallery-stills.mjs --filters) aren't pinned
 * (src/pinnedAssets.ts): a tile whose still is gone keeps its name.
 */

const STILLS = import.meta.glob<string>("./filterStills/*.webp", { eager: true, query: "?url&no-inline", import: "default" });

/** As long as a phone's own long press, so a slow tap still picks. */
const HOLD_MS = 500;
const REST_MS = 120;

const SAYS: Record<"None" | FilterName, string> = {
  None: "The scene as it is",
  Blocks: "A floor of columns, tall where the scene is bright. A hit runs through them as a wave",
  Ridges: "Mountains drawn in lines, high where the scene is bright. A hit lifts them",
  Shatter: "Cracked glass. A hit throws the pieces apart",
  "Paper cut": "Sheets of coloured paper, the bright ones on top. A hit lifts the stack",
  "Print dots": "Dots of ink, as on a cheap poster. A hit swells them",
  "Neon edges": "The outlines as glowing glass tubes. A hit widens their glow",
  "LED wall": "Round lamps, seen from close up. A hit swells them",
  "Old TV": "A tube television. A hit knocks the reception",
};
const NAMES = ["None", ...FILTER_NAMES] as const;

export interface FilterTilesDeps {
  currentSceneId(): string;
  /** The scene's filter as its setting stores it: 0 is none, 1 the first of FILTER_NAMES. */
  get(sceneId: string): number;
  set(sceneId: string, index: number): void;
  /** The filter is settled again, picked or let go: the card's sliders may have to change. */
  onSettled(): void;
  /** The host's keyboard and hover wiring for the strip: R resets, T switches the filter off and on. */
  wire(row: HTMLElement, strip: HTMLElement, actions: { reset(): void; toggleOff(): void }): void;
}

export interface FilterTiles {
  el: HTMLElement;
  /** Shows the scene's filter after a change from outside. */
  sync(): void;
}

export function createFilterTiles(deps: FilterTilesDeps): FilterTiles {
  /** By scene, the filter it had before None: what T brings back. */
  const before = new Map<string, number>();
  const pick = (index: number, sceneId = deps.currentSceneId(), was = deps.get(sceneId)): void => {
    if (index === 0 && was > 0) before.set(sceneId, was);
    deps.set(sceneId, index);
    settle();
  };
  const spec: PickerRowSpec = {
    label: "Filter",
    accent: SCENE_VIOLET,
    options: NAMES.map((name) => `${name} — ${SAYS[name]}`),
    icons: NAMES.map((name) => {
      const url = STILLS[`./filterStills/${filterFile(name)}`];
      return `${url ? `<img src="${url}" alt="" loading="lazy" decoding="async" draggable="false">` : ""}<span>${name}</span>`;
    }),
    compact: true,
    tiles: true,
    defaultValue: 0,
    get: () => deps.get(deps.currentSceneId()),
    set: (index) => pick(index),
    wire: (row, strip, a) =>
      deps.wire(row, strip, {
        reset: a.reset,
        toggleOff: () => {
          pick(spec.get() > 0 ? 0 : (before.get(deps.currentSceneId()) ?? 1));
          picker.sync();
        },
      }),
  };
  const picker = createPickerRow(spec);
  const strip = picker.el.querySelector<HTMLElement>(".vc-tiles")!;
  const note = document.createElement("div");
  note.textContent = "Tap one to keep it. Hold it to see it only while you press.";
  note.style.cssText = `font: 400 11px/1.4 ${FONT_MONO}; color: rgba(255,255,255,0.45); padding: 6px 0 2px;`;
  const el = document.createElement("div");
  el.style.paddingBottom = "8px";
  el.append(picker.el, note);

  function settle(): void {
    note.style.display = spec.get() > 0 ? "none" : "";
    deps.onSettled();
  }

  let press: { pointer: number; tile: Element; index: number; sceneId: string; was: number; since: number; shown: boolean; rest?: ReturnType<typeof setTimeout> } | null = null;
  /** A click that comes before this moment belongs to the press just let go. */
  let settledUntil = 0;
  let byFinger = false;

  function show(): void {
    if (!press) return;
    press.shown = true;
    deps.set(press.sceneId, press.index);
    picker.sync();
  }

  function letGo(onTile: boolean): void {
    if (!press) return;
    const { sceneId, index, was, since, shown, rest } = press;
    press = null;
    clearTimeout(rest);
    const now = performance.now();
    settledUntil = now + HOLD_MS;
    if (onTile && now - since < HOLD_MS) {
      pick(index, sceneId, was);
      if (!byFinger) strip.focus();
    } else if (shown) {
      // A pad, Autopilot or the room may have changed the filter meanwhile, and that stays.
      if (deps.get(sceneId) === index) deps.set(sceneId, was);
      settle();
    }
    picker.sync();
  }

  strip.addEventListener("pointerdown", (e) => {
    const tile = (e.target as Element).closest("[role=radio]");
    if (!tile || e.button > 0 || press) return;
    settledUntil = 0;
    byFinger = e.pointerType === "touch";
    const sceneId = deps.currentSceneId();
    press = { pointer: e.pointerId, tile, index: [...strip.children].indexOf(tile), sceneId, was: deps.get(sceneId), since: performance.now(), shown: false };
    if (byFinger) press.rest = setTimeout(show, REST_MS);
    else show();
  });
  // A finger's events all go to the tile it came down on, wherever it is now.
  window.addEventListener("pointerup", (e) => {
    if (e.pointerId === press?.pointer) letGo(press.tile.contains(document.elementFromPoint(e.clientX, e.clientY)));
  });
  window.addEventListener("pointercancel", (e) => {
    if (e.pointerId === press?.pointer) letGo(false);
  });
  window.addEventListener("blur", () => letGo(false));
  strip.addEventListener(
    "touchmove",
    (e) => {
      if (press?.shown) e.preventDefault();
    },
    { passive: false },
  );
  // A long press on a touch screen must not open the picture's menu mid-hold.
  strip.addEventListener("contextmenu", (e) => e.preventDefault());
  strip.addEventListener(
    "click",
    (e) => {
      if (performance.now() >= settledUntil) return;
      e.stopPropagation();
      // Focus shows the strip's hint, on a phone over the slider a finger goes for next.
      if (byFinger) (document.activeElement as HTMLElement | null)?.blur();
    },
    true,
  );
  strip.addEventListener("error", (e) => (e.target as Element).remove(), true);

  return {
    el,
    sync: () => {
      picker.sync();
      settle();
    },
  };
}
