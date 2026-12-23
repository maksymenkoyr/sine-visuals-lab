// Ember's sparks (src/render/scenes/ember/sparks.ts): how many are born, that
// they climb and die, and that what is packed for the GPU stays in range.

import { describe, it, expect } from "vitest";
import { MAX_SPARKS, SPARK_FLOATS, createSparkPool, packSparks, stepSparks, type SparkStep } from "../src/render/scenes/ember/sparks.ts";

const DT = 1 / 60;
const base: SparkStep = { dt: DT, amount: 1, drive: 0, kick: 0, rise: 1, aspect: 16 / 9, burnClock: 0 };
const seeded = (): (() => number) => {
  let a = 1;
  return () => {
    a = (a * 48271) % 2147483647;
    return a / 2147483647;
  };
};
const out = new Float32Array(MAX_SPARKS * SPARK_FLOATS);

function run(sec: number, step: Partial<SparkStep>, pool = createSparkPool(), random = seeded()) {
  for (let i = 0; i < sec / DT; i++) stepSparks(pool, { ...base, ...step }, random);
  return pool;
}
const alive = (pool: ReturnType<typeof createSparkPool>) => packSparks(pool, 1, 0, out);

describe("Ember sparks", () => {
  it("keeps a few in the air at rest, more with its wire and with the slider", () => {
    const rest = alive(run(10, {}));
    expect(rest).toBeGreaterThan(5);
    expect(alive(run(10, { drive: 1 }))).toBeGreaterThan(2 * rest);
    expect(alive(run(10, { amount: 2 }))).toBeGreaterThan(1.4 * rest);
    expect(alive(run(10, { amount: 0, kick: 1 }))).toBe(0);
  });

  it("throws a handful on a kick", () => {
    const pool = createSparkPool();
    stepSparks(pool, { ...base, kick: 1 }, seeded());
    expect(alive(pool)).toBeGreaterThan(10);
  });

  it("only climbs, and dies once the slider is at 0", () => {
    const pool = run(3, { drive: 1 });
    const before = pool.sparks.filter((s) => s.age < s.life).map((s) => ({ s, y: s.y }));
    stepSparks(pool, { ...base, amount: 0 });
    for (const { s, y } of before) expect(s.y).toBeGreaterThan(y);
    run(5, { amount: 0 }, pool);
    expect(alive(pool)).toBe(0);
  });

  it("packs finite values and survives more births than the pool holds", () => {
    const pool = run(10, { amount: 2, drive: 1, kick: 1 });
    const n = packSparks(pool, 1.3, 1, out);
    expect(n).toBeLessThanOrEqual(MAX_SPARKS);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < SPARK_FLOATS; k++) expect(Number.isFinite(out[i * SPARK_FLOATS + k])).toBe(true);
      expect(out[i * SPARK_FLOATS + 3]).toBeGreaterThanOrEqual(0);
      expect(out[i * SPARK_FLOATS + 6]).toBeLessThanOrEqual(1);
    }
  });
});
