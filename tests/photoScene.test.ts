import { describe, expect, it } from "vitest";
import { photoRelief } from "../src/render/photoRelief.ts";
import { FIT_FILL, FIT_WHOLE } from "../src/render/scenes/photo/card.ts";
import { createSwing, sheetSize, spareFor } from "../src/render/scenes/photo/index.ts";

const [W, H] = [96, 64];

/** A picture painted by a rule per pixel. */
function paint(colour: (x: number, y: number) => [number, number, number]): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) rgba.set([...colour(x, y), 255], (y * W + x) * 4);
  return rgba;
}

describe("what is near in a photo", () => {
  const at = (near: Uint8Array, x: number, y: number): number => near[y * W + x]!;

  it("brings a subject forward from the background it stands before", () => {
    const near = photoRelief(paint((x, y) => (Math.hypot(x - 48, y - 40) < 16 ? [200, 90, 40] : [60, 90, 160])), W, H);
    expect(at(near, 48, 36)).toBeGreaterThan(200);
    expect(at(near, 6, 6)).toBeLessThan(40);
    expect(at(near, 90, 20)).toBeLessThan(60);
  });

  it("sees through a gradient: a sky that slowly brightens stays far", () => {
    const near = photoRelief(paint((_, y) => (y > 50 ? [30, 40, 20] : [80 + 2 * y, 100 + 2 * y, 200])), W, H);
    expect(at(near, 48, 4)).toBeLessThan(at(near, 48, 60) - 80);
  });

  it("lets the ground come forward in a picture without a subject", () => {
    const near = photoRelief(paint((_, y) => (y < 32 ? [150, 190, 240] : [90, 120, 60])), W, H);
    expect(at(near, 48, 62)).toBeGreaterThan(at(near, 48, 34));
  });
});

describe("a photo on the screen", () => {
  const WIDE = 16 / 9;
  const PHONE = 9 / 19.5;

  it("fills the screen where that cuts little, and else shows all of it", () => {
    expect(sheetSize(3 / 2, WIDE, 0, 1).whole).toBe(false);
    expect(sheetSize(4 / 3, WIDE, 0, 1).whole).toBe(false);
    expect(sheetSize(1, WIDE, 0, 1).whole).toBe(true);
    expect(sheetSize(1, 16 / 10, 0, 1).whole).toBe(true);
    expect(sheetSize(9 / 16, PHONE, 0, 1).whole).toBe(false);
    expect(sheetSize(3 / 2, PHONE, 0, 1).whole).toBe(true);
    expect(sheetSize(1, WIDE, FIT_FILL, 1).whole).toBe(false);
    expect(sheetSize(WIDE, WIDE, FIT_WHOLE, 1).whole).toBe(true);
  });

  it("leaves no edge of the screen empty, and none of a whole photo outside it", () => {
    for (const photo of [0.4, 0.75, 1, 1.5, 2.4]) {
      for (const screen of [PHONE, 1, WIDE, 2.4]) {
        const fill = sheetSize(photo, screen, FIT_FILL, 1);
        expect(fill.w).toBeGreaterThanOrEqual(screen - 1e-9);
        expect(fill.h).toBeGreaterThanOrEqual(1 - 1e-9);
        const whole = sheetSize(photo, screen, FIT_WHOLE, 1);
        expect(whole.w).toBeLessThan(screen);
        expect(whole.h).toBeLessThan(1);
        for (const { w, h } of [fill, whole]) expect(w / h).toBeCloseTo(photo);
      }
    }
  });

  it("is larger the further it may turn, and not at all when it stands still and flat", () => {
    expect(spareFor(0, 0, WIDE)).toBe(1);
    expect(spareFor(0.1, 0.2, WIDE)).toBeGreaterThan(1.05);
    expect(spareFor(0.27, 0.4, WIDE)).toBeGreaterThan(spareFor(0.1, 0.4, WIDE));
    expect(spareFor(0.27, 0.72, 2.4)).toBeLessThan(1.5);
  });
});

describe("the swing", () => {
  const DT = 1 / 60;
  /** Where it swings between, over the last `sec` of `forSec` seconds of a reading. */
  function between(swing: ReturnType<typeof createSwing>, reading: (t: number) => number, forSec: number, sec: number): [number, number] {
    const seen: number[] = [];
    for (let t = 0; t < forSec; t += DT) {
      const at = swing(reading(t), DT);
      if (t >= forSec - sec) seen.push(at);
    }
    return [Math.min(...seen), Math.max(...seen)];
  }

  it("goes as far to one side as to the other with a wave over a bar", () => {
    const [left, right] = between(createSwing(), (t) => 0.5 + 0.5 * Math.cos(Math.PI * t), 20, 4);
    expect(left).toBeCloseTo(-right, 1);
    expect(right).toBeGreaterThan(0.9);
  });

  it("comes to rest in the middle once the wave stops, wherever that was", () => {
    const swing = createSwing();
    between(swing, (t) => 0.5 + 0.5 * Math.cos(Math.PI * t), 10, 1);
    for (const at of between(swing, () => 0, 12, 1)) expect(at).toBeCloseTo(0, 2);
    for (const at of between(createSwing(), () => 0.5, 1, 1)) expect(at).toBe(0);
  });
});
