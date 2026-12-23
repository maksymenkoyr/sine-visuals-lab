import { describe, expect, it } from "vitest";
import {
  advanceChromePhase,
  advanceLamps,
  advanceRings,
  advanceSwell,
  chromeFlows,
  chromeSwells,
  chromeTwist,
  createRings,
  FBM_OCTAVES,
  FLOW_LEN,
  FLOW_LOUD,
  FLOW_OCTAVE_SPEEDUP,
  FLOW_OCTAVE_TURN,
  FLOW_REST,
  FLOW_ROOM,
  FLOW_SITE_RATES,
  LAMP_REST,
  RING_COUNT,
  RING_FADE_SEC,
  RING_REACH,
  RING_SPAN,
  RING_START,
  SWELL_FALL_SEC,
  SWELL_RISE_SEC,
  SWELL_WAVES,
  TWIST_FULL,
  TWIST_ROOM,
} from "../src/render/scenes/chrome.ts";
import { card } from "../src/render/scenes/chrome.card.ts";
import { NOISE_PERIOD, wrapFlow } from "../src/render/noiseHash.ts";

describe("chrome lamps", () => {
  const after = (from: number, sec: number, reading: number) => {
    let l = from;
    for (let t = 0; t < sec; t += 1 / 60) l = advanceLamps(l, 1 / 60, reading);
    return l;
  };
  it("rest dim in silence, come up fast with a song and sink slowly after it", () => {
    expect(after(LAMP_REST, 10, 0)).toBeCloseTo(LAMP_REST, 6);
    expect(after(LAMP_REST, 1.5, 0.6)).toBeGreaterThan(0.95);
    expect(after(1, 1, 0)).toBeGreaterThan(0.7);
    expect(after(1, 10, 0)).toBeLessThan(LAMP_REST + 0.02);
    expect(after(LAMP_REST, 10, 5)).toBeLessThanOrEqual(1);
  });
});

describe("chrome drift offsets", () => {
  it("stays inside the lattice period however long the phase has grown", () => {
    for (const ph of [0, 1.7, 3600, 86_400 * 3]) {
      const out = chromeFlows(ph);
      expect(out.length).toBe(FLOW_LEN);
      for (const v of out) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThan(NOISE_PERIOD);
      }
    }
  });

  it("is each octave's own turned, sped-up drift, wrapped", () => {
    const ph = 12_345.678;
    const out = chromeFlows(ph);
    for (let site = 0; site < FLOW_SITE_RATES.length; site++) {
      const [rx, ry] = FLOW_SITE_RATES[site];
      for (let k = 0; k < FBM_OCTAVES; k++) {
        const a = k * FLOW_OCTAVE_TURN;
        const speed = FLOW_OCTAVE_SPEEDUP ** k;
        const o = (site * FBM_OCTAVES + k) * 2;
        expect(out[o]).toBeCloseTo(wrapFlow(ph * speed * (Math.cos(a) * rx - Math.sin(a) * ry)), 3);
        expect(out[o + 1]).toBeCloseTo(wrapFlow(ph * speed * (Math.sin(a) * rx + Math.cos(a) * ry)), 3);
      }
    }
  });
});

describe("chrome swells", () => {
  it("keeps every wave's phase within one turn", () => {
    for (const ph of [0, 3, 86_400]) {
      const out = chromeSwells(ph);
      expect(out.length).toBe(SWELL_WAVES.length);
      for (const v of out) expect(Math.abs(v)).toBeLessThanOrEqual(2 * Math.PI + 1e-6);
    }
  });
});

describe("chrome flow phase", () => {
  it("runs slowly in silence and faster with loudness", () => {
    expect(advanceChromePhase(5, 0.5, 2, 0)).toBeCloseTo(5 + FLOW_REST);
    expect(advanceChromePhase(0, 1, 1, 1)).toBeCloseTo(FLOW_REST + FLOW_LOUD);
  });

  it("holds still at Flow 0 and never runs backwards", () => {
    expect(advanceChromePhase(3, 1, 0, 1)).toBe(3);
    expect(advanceChromePhase(3, -0.2, 1, 1)).toBe(3);
    expect(advanceChromePhase(3, 0.1, 1, -5)).toBeCloseTo(3 + 0.1 * FLOW_REST);
  });

  it("gains only a little more from a wire stronger than full", () => {
    const rate = (reading: number) => advanceChromePhase(0, 1, 1, reading);
    expect(rate(2)).toBeGreaterThan(rate(1));
    expect(rate(4)).toBeLessThanOrEqual(FLOW_REST + FLOW_LOUD * (1 + FLOW_ROOM));
  });
});

describe("chrome bass swell", () => {
  it("rises fast and sinks slowly", () => {
    expect(advanceSwell(0, SWELL_RISE_SEC, 1)).toBeCloseTo(1 - 1 / Math.E);
    expect(advanceSwell(1, SWELL_FALL_SEC, 0)).toBeCloseTo(1 / Math.E);
  });

  it("twists by Swirl times the bass over the whole slider, and stops short of shreds on a strong wire", () => {
    const top = card.settings?.find((s) => s.key === "swirl")?.max ?? 0;
    for (const swirl of [0, 0.4, top]) for (const swell of [0, 0.5, 1]) expect(chromeTwist(swirl, swell)).toBeCloseTo(swirl * swell, 9);
    expect(chromeTwist(0.4, 4)).toBeGreaterThan(TWIST_FULL);
    expect(chromeTwist(top * 2, 4)).toBeLessThanOrEqual(TWIST_FULL + TWIST_ROOM);
  });
});

describe("chrome ripples", () => {
  it("stay flat until a kick, then one spreads and fades", () => {
    const state = createRings();
    expect([...advanceRings(state, 0.1, 0)].filter((_, i) => i % 4 === 3)).toEqual(new Array(RING_COUNT).fill(0));
    const hit = advanceRings(state, 0.016, 0.7);
    expect(hit[2]).toBeCloseTo(RING_START);
    expect(hit[3]).toBeCloseTo(0.7);
    const later = advanceRings(state, RING_FADE_SEC, 0);
    expect(later[2]).toBeGreaterThan(RING_START);
    expect(later[2]).toBeLessThan(RING_START + RING_REACH);
    expect(later[3]).toBeCloseTo(0.7 / Math.E);
  });

  it("start each kick somewhere else, within the middle, on the oldest ring", () => {
    const state = createRings();
    const seen: Array<[number, number]> = [];
    for (let n = 0; n < RING_COUNT * 3; n++) {
      const out = advanceRings(state, 0.4, 1);
      const i = (n % RING_COUNT) * 4;
      expect(out[i + 3]).toBe(1);
      expect(Math.max(Math.abs(out[i]), Math.abs(out[i + 1]))).toBeLessThanOrEqual(RING_SPAN / 2);
      seen.push([out[i], out[i + 1]]);
    }
    for (let n = 1; n < seen.length; n++) expect(Math.hypot(seen[n][0] - seen[n - 1][0], seen[n][1] - seen[n - 1][1])).toBeGreaterThan(0.2);
  });
});
