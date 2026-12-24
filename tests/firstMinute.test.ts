import { describe, expect, it } from "vitest";
import { createHearing, GOODBYE_SEC, VERDICT_SEC, type Heard, type Hearing } from "../src/ui/firstMinute.ts";

const TICK = 1 / 60;
const NOTHING: Heard = { health: "ok", gate: 0, onBeat: false };
const MUSIC: Heard = { health: "ok", gate: 1, onBeat: false };
const ON_BEAT: Heard = { health: "ok", gate: 1, onBeat: true };

/** Plays `parts` (seconds, what is heard) one after another and lists what the bar said, each once. */
function walk(...parts: [number, Heard][]): (Hearing | null)[] {
  const hearing = createHearing();
  const said: (Hearing | null)[] = [];
  for (const [sec, heard] of parts) {
    for (let t = 0; t < sec; t += TICK) {
      const says = hearing.advance(TICK, heard);
      if (says !== said.at(-1)) said.push(says);
    }
  }
  return said;
}

describe("the hearing bar", () => {
  it("goes from listening to the beat, and leaves", () => {
    expect(walk([1, NOTHING], [5, MUSIC], [GOODBYE_SEC + 1, ON_BEAT])).toEqual(["listening", "finding", "beat", null]);
  });

  it("stays gone, whatever is heard later", () => {
    expect(walk([3, ON_BEAT], [60, NOTHING]).at(-1)).toBeNull();
  });

  it("leaves without a beat too, when it hears the sound well", () => {
    expect(walk([VERDICT_SEC + GOODBYE_SEC + 1, MUSIC])).toEqual(["listening", "finding", "sound", null]);
  });

  it("doesn't take a click for music", () => {
    expect(walk([0.2, MUSIC], [5, NOTHING])).toEqual(["listening"]);
  });

  it("names nothing before the verdict is due", () => {
    expect(walk([VERDICT_SEC - 0.5, { ...NOTHING, health: "silent" }])).toEqual(["listening"]);
  });

  it("says too quiet when nothing comes through the gate, and that beats are only hiss then", () => {
    expect(walk([VERDICT_SEC + 30, { ...NOTHING, onBeat: true }])).toEqual(["listening", "quiet"]);
  });

  it.each(["silent", "clipping", "skipping", "hum"] as const)("names %s and stays until it is over", (health) => {
    const said = walk([VERDICT_SEC + 30, { ...MUSIC, health }], [GOODBYE_SEC + 1, MUSIC]);
    expect(said.slice(-3)).toEqual([health, "sound", null]);
  });

  it("clears too quiet once the music is turned up", () => {
    expect(walk([VERDICT_SEC + 5, NOTHING], [10, MUSIC]).slice(-3)).toEqual(["quiet", "sound", null]);
  });

  it("clears too loud with the beat, even while the microphone still clips now and then", () => {
    const loud: Heard = { ...MUSIC, health: "clipping" };
    expect(walk([VERDICT_SEC + 5, loud], [1, ON_BEAT], [GOODBYE_SEC, { ...ON_BEAT, health: "clipping" }]).slice(-3)).toEqual([
      "clipping",
      "beat",
      null,
    ]);
  });
});
