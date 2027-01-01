// Keeps a light that hits drive from flashing more than three times in any second.
// Past that, a flash over a quarter of the screen can trigger seizures (WCAG 2.3.1
// draws the line there, and `npm run scene-check` counts it). A scene works out
// the light it wants and draws the one limitFlashes() gives back.
//
// It watches the light itself, so nothing depends on what is wired to a control:
// a climb may take one frame or ten, a fast swell counts like a hit, and three
// hits may stand close together. Only the fourth flash of a second stays down, and
// stays down until it is over: let up half way, it would flash off the beat. A
// level that would have been that flash comes up after a second.

/** How far a light, 0 to 1, rises and falls again to be a flash. */
const FLASH_STEP = 0.12;
const FLASHES_A_SECOND = 3;
/** From one flash to the third after it. A little under a second, or a steady three a
 *  second would lose some to the rounding of frames. */
const SPAN_SEC = 0.99;

export interface FlashLimit {
  /** The light rose for a flash and hasn't fallen again. */
  lit: boolean;
  /** Its highest in this flash, or its lowest since the last one. */
  turn: number;
  /** Seconds since the last flashes began, the newest first. */
  ago: number[];
  /** Seconds a flash has been held down, 0 when none is. */
  held: number;
}

export function createFlashLimit(): FlashLimit {
  return { lit: false, turn: 0, ago: Array.from({ length: FLASHES_A_SECOND }, () => Number.POSITIVE_INFINITY), held: 0 };
}

/** The light to draw for the `wanted` one, `dtSec` after the last. */
export function limitFlashes(st: FlashLimit, dtSec: number, wanted: number): number {
  for (let i = 0; i < st.ago.length; i++) st.ago[i] += dtSec;
  if (st.lit) {
    st.turn = Math.max(st.turn, wanted);
    if (st.turn - wanted < FLASH_STEP) return wanted;
    st.lit = false;
    st.turn = wanted;
    return wanted;
  }
  if (wanted - st.turn < FLASH_STEP) {
    st.turn = Math.min(st.turn, wanted);
    st.held = 0;
    return wanted;
  }
  if (st.held > 0 || st.ago[st.ago.length - 1] < SPAN_SEC) {
    st.held += dtSec;
    if (st.held < SPAN_SEC) return st.turn + FLASH_STEP * 0.99;
  }
  st.held = 0;
  st.ago.pop();
  st.ago.unshift(0);
  st.lit = true;
  st.turn = wanted;
  return wanted;
}
