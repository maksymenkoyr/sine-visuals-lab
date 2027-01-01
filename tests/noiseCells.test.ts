import { describe, expect, it } from "vitest";
import { buildNoiseCells, hashCellAt, NOISE_CELLS_GLSL } from "../src/render/noiseCells.ts";
import { NOISE_HASH_GLSL, NOISE_MASK, NOISE_PERIOD } from "../src/render/noiseHash.ts";

describe("noiseCells", () => {
  const cells = buildNoiseCells();
  const texel = (x: number, y: number) => cells.slice((y * NOISE_PERIOD + x) * 4, (y * NOISE_PERIOD + x) * 4 + 4);

  it("mixes with the shader hash's own steps", () => {
    // The GLSL can't run here, so this pins the lines hashCellAt was written
    // from: a change to them has to be made on both sides.
    for (const line of [
      "x ^= x >> 16u;",
      "x *= 0x7feb352du;",
      "x ^= x >> 15u;",
      "x *= 0x846ca68bu;",
      "uhash(uint(c.x) ^ (uint(c.y) << 16u) ^ (seed * 0x9e3779b9u))",
      "float(cellBits(cell, mask, seed) >> 8u) * (1.0 / 16777216.0)",
    ])
      expect(NOISE_HASH_GLSL).toContain(line);
  });

  it("holds every value exactly in 32 bits, in [0, 1)", () => {
    for (let x = 0; x < NOISE_PERIOD; x += 7)
      for (let y = 0; y < NOISE_PERIOD; y += 5) {
        const v = hashCellAt(x, y);
        expect(Math.fround(v)).toBe(v);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThan(1);
      }
  });

  it("keeps a cell's corners in one texel, and wraps at the period's edge", () => {
    expect([...texel(3, 9)]).toEqual([hashCellAt(3, 9), hashCellAt(4, 9), hashCellAt(3, 10), hashCellAt(4, 10)]);
    const last = NOISE_MASK;
    expect([...texel(last, last)]).toEqual([hashCellAt(last, last), hashCellAt(0, last), hashCellAt(last, 0), hashCellAt(0, 0)]);
  });

  it("wraps a negative cell onto the same lattice, as the shader's mask does", () => {
    expect(hashCellAt(-1, -3)).toBe(hashCellAt(NOISE_MASK, NOISE_PERIOD - 3));
    expect(NOISE_CELLS_GLSL).toContain(`ivec2(cell) & ivec2(${NOISE_MASK})`);
  });
});
