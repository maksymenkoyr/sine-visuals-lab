import type { MatchAhead, MatchReason } from "../render/matchAutopilot.ts";

/**
 * Autopilot's words when it plays scenes with the song (render/matchAutopilot.ts):
 * what comes next, for the Set card and the desk, and why a scene just came,
 * for the message over the picture. The words for what a song does are in
 * docs/vocabulary.md.
 */

const inBarsText = (bars: number): string => (bars < 1 ? "now" : `in ${bars} ${bars === 1 ? "bar" : "bars"}`);

/** "Next: Chladni on a drop, Sky on a breakdown, or Caustics in 9 bars". A moment that would change nothing is left out. */
export function songAheadText(ahead: MatchAhead, sceneName: (id: string) => string): string {
  const moments = [
    ahead.drop && `${sceneName(ahead.drop)} on a drop`,
    ahead.breakdown && `${sceneName(ahead.breakdown)} on a breakdown`,
  ].filter(Boolean);
  const byItself = `${sceneName(ahead.now)} ${inBarsText(ahead.inBars)}`;
  return `Next: ${moments.length > 0 ? `${moments.join(", ")}, or ${byItself}` : byItself}`;
}

const WHY: Record<MatchReason, string> = {
  drop: "on the drop",
  breakdown: "for the breakdown",
  part: "for the new part",
  time: "for a change",
};

/** "Autopilot: Chladni on the drop". */
export function songChangeText(sceneName: string, why: MatchReason): string {
  return `Autopilot: ${sceneName} ${WHY[why]}`;
}
