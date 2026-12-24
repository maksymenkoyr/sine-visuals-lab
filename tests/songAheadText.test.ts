import { describe, expect, it } from "vitest";
import { songAheadText, songChangeText } from "../src/ui/songAheadText.ts";

const name = (id: string) => id[0]!.toUpperCase() + id.slice(1);

describe("what Autopilot says while it plays scenes", () => {
  it("names each moment's scene and the one that comes by itself", () => {
    expect(songAheadText({ drop: "chladni", breakdown: "sky", now: "caustics", inBars: 9 }, name)).toBe(
      "Next: Chladni on a drop, Sky on a breakdown, or Caustics in 9 bars",
    );
  });

  it("leaves out a moment that would change nothing", () => {
    expect(songAheadText({ drop: "chladni", breakdown: null, now: "caustics", inBars: 1 }, name)).toBe(
      "Next: Chladni on a drop, or Caustics in 1 bar",
    );
    expect(songAheadText({ drop: null, breakdown: null, now: "caustics", inBars: 0 }, name)).toBe("Next: Caustics now");
  });

  it("says why a scene came", () => {
    expect(songChangeText("Chladni", "drop")).toBe("Autopilot: Chladni on the drop");
  });
});
