import { expansionReach } from "../render/drives.ts";
import { createCanvasSizer } from "./canvasSizer.ts";
import { FONT_LABEL } from "./controlsTheme.ts";

/**
 * The Master card's leash gauge: how Scale and Expansion relate, live. A bar
 * from "less" to "more", as wide as the Scale slider above it, that names its
 * own parts, since a hint is read once and then missed:
 *
 *   - "Scale", a pointer from above: Scale's position along its own slider,
 *     so it stands right under that slider's thumb;
 *   - "Expansion", a band around it: how far Expansion typically lets the
 *     music pull the picture (expansionReach × GAUGE_TYPICAL_SWING). Arrows
 *     run from the word to the band's ends, or it reads as a button;
 *   - "picture now", a pointer from below: where the picture is right now,
 *     from the scene's SceneDrives.masterExcursion() (drives.ts).
 *
 * The pointers stop at the bar's edges, so neither crosses a word in it.
 *
 * One fixed scale, never auto-fit: a full swing of "now" from Scale to an end
 * is GAUGE_FULL_SWING reading units, whatever the scene does. The band ignores
 * the Shape chip on purpose: it shows the dial, "now" shows what the shape did
 * with it.
 *
 * It is drawn on every panel tick, so its width comes from canvasSizer.ts's
 * observed width, never a per-draw `clientWidth`: reading layout between the
 * panel's other DOM writes forced a full style and layout pass each tick.
 */

const GAUGE_FULL_SWING = 0.5;
const GAUGE_TYPICAL_SWING = 0.25;
const HEIGHT_PX = 62;
const BAR_TOP_PX = 24;
const BAR_HEIGHT_PX = 18;
const POINTER_HALF_PX = 4.5;
const POINTER_HEIGHT_PX = 6;
// The canvas reaches this far past the row on both sides, so a pointer at an end is drawn whole.
const OVERHANG_PX = 5;
// Half the slider's thumb (controlsTheme.ts, .vc-slider): how far from the track's end its centre stops.
const THUMB_HALF_PX = 1.5;
const FONT = `500 11px ${FONT_LABEL}`;
const WORD_INSET_PX = 6;
const ARROW_MIN_PX = 8;

export interface LeashGaugeState {
  /** Scale's position along its slider, 0..1. */
  normal: number;
  expansion: number;
  /** SceneDrives.masterExcursion(), or null with nothing to read. */
  excursion: number | null;
}

export function createLeashGauge(accent: string): { el: HTMLCanvasElement; draw: (state: LeashGaugeState) => void } {
  const el = document.createElement("canvas");
  el.style.cssText = `display: block; width: calc(100% + ${2 * OVERHANG_PX}px); height: ${HEIGHT_PX}px; margin: 0 -${OVERHANG_PX}px;`;
  el.setAttribute("role", "img");
  el.setAttribute("aria-label", "Where the picture is now, between less and more, around the spot Scale sets and within the reach Expansion allows");
  const g = el.getContext("2d");
  const sizer = g ? createCanvasSizer(el, g, { heightCssPx: HEIGHT_PX }) : null;

  function draw({ normal, expansion, excursion }: LeashGaugeState): void {
    if (!g || !sizer || !sizer.ensure()) return;
    const left = OVERHANG_PX;
    const right = sizer.width - OVERHANG_PX;
    const xOf = (v: number) => left + THUMB_HALF_PX + v * (right - left - 2 * THUMB_HALF_PX);
    const line = Math.min(1, Math.max(0, normal));
    const band = Math.min(1, (expansionReach(expansion) * GAUGE_TYPICAL_SWING) / GAUGE_FULL_SWING);
    const live = excursion !== null;
    const pull = live ? Math.max(-1, Math.min(1, excursion / GAUGE_FULL_SWING)) : 0;
    const now = line + (pull >= 0 ? 1 - line : line) * pull;

    g.clearRect(0, 0, sizer.width, HEIGHT_PX);
    g.font = FONT;
    g.textAlign = "center";
    /** `text` centred on `x`, or as near as it fits between `from` and `to`; returns where that is. */
    const word = (text: string, x: number, y: number, from = left, to = right): number => {
      const half = g.measureText(text).width / 2;
      const at = Math.min(to - half, Math.max(from + half, x));
      g.fillText(text, at, y);
      return at;
    };
    /** A triangle whose tip is on `y`; `dir` 1 comes from above. */
    const pointer = (x: number, y: number, dir: 1 | -1) => {
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x - POINTER_HALF_PX, y - POINTER_HEIGHT_PX * dir);
      g.lineTo(x + POINTER_HALF_PX, y - POINTER_HEIGHT_PX * dir);
      g.closePath();
      g.fill();
    };
    const middle = BAR_TOP_PX + BAR_HEIGHT_PX / 2;
    /** An arrow along the bar's middle, tip at `to`; `dir` 1 points to more. Nothing where there is no room for one. */
    const arrow = (from: number, to: number, dir: 1 | -1) => {
      if ((to - from) * dir < ARROW_MIN_PX) return;
      g.beginPath();
      g.moveTo(from, middle);
      g.lineTo(to, middle);
      g.moveTo(to - 3 * dir, middle - 3);
      g.lineTo(to, middle);
      g.lineTo(to - 3 * dir, middle + 3);
      g.stroke();
    };

    g.fillStyle = "rgba(255,255,255,0.10)";
    g.fillRect(left, BAR_TOP_PX, right - left, BAR_HEIGHT_PX);
    const bandFrom = xOf(line - line * band);
    const bandTo = xOf(line + (1 - line) * band);
    g.fillStyle = accent;
    g.globalAlpha = 0.3;
    g.fillRect(bandFrom, BAR_TOP_PX, bandTo - bandFrom, BAR_HEIGHT_PX);
    g.globalAlpha = 1;
    g.fillRect(bandFrom, BAR_TOP_PX, 1, BAR_HEIGHT_PX);
    g.fillRect(bandTo - 1, BAR_TOP_PX, 1, BAR_HEIGHT_PX);

    const lessEnd = left + WORD_INSET_PX + g.measureText("less").width + WORD_INSET_PX;
    const moreStart = right - WORD_INSET_PX - g.measureText("more").width - WORD_INSET_PX;
    g.fillStyle = "rgba(255,255,255,0.75)";
    word("less", left, middle + 4, left + WORD_INSET_PX);
    word("more", right, middle + 4, left, right - WORD_INSET_PX);
    g.fillStyle = "#fff";
    const nameAt = word("Expansion", (bandFrom + bandTo) / 2, middle + 4, lessEnd, moreStart);
    const nameHalf = g.measureText("Expansion").width / 2 + 5;
    g.strokeStyle = accent;
    g.lineWidth = 1;
    arrow(nameAt - nameHalf, bandFrom < lessEnd ? lessEnd : bandFrom + 3, -1);
    arrow(nameAt + nameHalf, bandTo > moreStart ? moreStart : bandTo - 3, 1);

    g.fillStyle = accent;
    pointer(xOf(line), BAR_TOP_PX + 1, 1);
    word("Scale", xOf(line), BAR_TOP_PX - 9);

    g.fillStyle = "#fff";
    g.globalAlpha = live ? 1 : 0.35;
    pointer(xOf(now), BAR_TOP_PX + BAR_HEIGHT_PX - 1, -1);
    word("picture now", xOf(now), BAR_TOP_PX + BAR_HEIGHT_PX + 16);
    g.globalAlpha = 1;
  }

  return { el, draw };
}
