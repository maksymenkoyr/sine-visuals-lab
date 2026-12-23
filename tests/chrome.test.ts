import { describe, expect, it } from "vitest";
import {
  advanceChromePhase,
  advanceLamps,
  advanceRings,
  advanceSplit,
  advanceSwell,
  chromeDomes,
  chromeFlows,
  chromeLampTurns,
  chromeSwells,
  chromeTwist,
  createRings,
  DOME_APART,
  DOME_RADIUS,
  FBM_OCTAVES,
  FLOW_LEN,
  FLOW_LOUD,
  FLOW_OCTAVE_SPEEDUP,
  FLOW_OCTAVE_TURN,
  FLOW_REST,
  FLOW_ROOM,
  FLOW_SITE_RATES,
  LAMP_REST,
  LAMP_SWINGS,
  RING_COUNT,
  RING_FADE_SEC,
  RING_REACH,
  RING_START,
  SPLIT_SEC,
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
    expect(after(LAMP_REST, 1.5, 1)).toBeGreaterThan(0.95);
    expect(after(1, 0.3, 0)).toBeGreaterThan(0.7);
    expect(after(1, 10, 0)).toBeLessThan(LAMP_REST + 0.02);
    expect(after(LAMP_REST, 10, 5)).toBeLessThanOrEqual(1);
  });

  it("keep a verse well below a chorus and above silence", () => {
    const verse = after(LAMP_REST, 10, 0.6);
    expect(verse).toBeGreaterThan(LAMP_REST + 0.05);
    expect(verse).toBeLessThan(0.7);
  });

  it("swing within their reach, each at its own pace", () => {
    const angle = (ph: number, i: number) => {
      const out = chromeLampTurns(ph);
      return Math.atan2(out[i * 2 + 1], out[i * 2]);
    };
    for (let ph = 0; ph < 50; ph += 0.7) LAMP_SWINGS.forEach(([reach], i) => expect(Math.abs(angle(ph, i))).toBeLessThanOrEqual(reach + 1e-6));
    expect(LAMP_SWINGS[0][1]).not.toBe(LAMP_SWINGS[1][1]);
  });
});

describe("chrome domes", () => {
  it("are one at split 0 and two apart at split 1", () => {
    for (const orbit of [0, 1, 4]) {
      const one = chromeDomes(orbit, 0);
      expect(one[0]).toBeCloseTo(one[4], 6);
      expect(one[1]).toBeCloseTo(one[5], 6);
      expect(one[2]).toBeCloseTo(DOME_RADIUS[0], 6);
      const two = chromeDomes(orbit, 1);
      expect(Math.hypot(two[4] - two[0], two[5] - two[1])).toBeCloseTo(DOME_APART, 5);
      expect(DOME_APART).toBeGreaterThan(2 * DOME_RADIUS[1]);
    }
  });

  it("part slowly, so a hit wired to Split only leans on them", () => {
    let split = 0;
    for (let i = 0; i < 6; i++) split = advanceSplit(split, 1 / 60, 1); // a tenth of a second at full
    expect(split).toBeLessThan(0.05);
    expect(advanceSplit(0, SPLIT_SEC, 1)).toBeCloseTo(1 - 1 / Math.E);
    expect(advanceSplit(0.5, 100, 4)).toBeLessThanOrEqual(1);
    expect(advanceSplit(0.5, 100, -1)).toBeGreaterThanOrEqual(0);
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
  const domes = chromeDomes(1, 1);
  it("stay flat until a kick, then one spreads and fades", () => {
    const state = createRings();
    expect([...advanceRings(state, 0.1, 0, domes)].filter((_, i) => i % 4 === 3)).toEqual(new Array(RING_COUNT).fill(0));
    const hit = advanceRings(state, 0.016, 0.7, domes);
    expect(hit[2]).toBeCloseTo(RING_START);
    expect(hit[3]).toBeCloseTo(0.7);
    const later = advanceRings(state, RING_FADE_SEC, 0, domes);
    expect(later[2]).toBeGreaterThan(RING_START);
    expect(later[2]).toBeLessThan(RING_START + RING_REACH);
    expect(later[3]).toBeLessThanOrEqual(0.7 / Math.E);
    expect(later[3]).toBeGreaterThan(0);
  });

  it("start on the two domes in turn, on the oldest ring, and stay where they started", () => {
    const state = createRings();
    for (let n = 0; n < RING_COUNT * 3; n++) {
      const out = advanceRings(state, 0.4, 1, domes);
      const i = (n % RING_COUNT) * 4;
      expect(out[i + 3]).toBe(1);
      expect(out[i]).toBe(domes[(n % 2) * 4]);
      expect(out[i + 1]).toBe(domes[(n % 2) * 4 + 1]);
    }
    const before = advanceRings(state, 0.1, 0, domes).slice();
    const moved = advanceRings(state, 0.1, 0, chromeDomes(4, 0.3));
    for (let k = 0; k < RING_COUNT; k++) expect([moved[k * 4], moved[k * 4 + 1]]).toEqual([before[k * 4], before[k * 4 + 1]]);
  });
});
