import { describe, expect, it } from "vitest";
import {
  advanceBeat,
  advanceChromePhase,
  advanceJourney,
  advanceLamps,
  advanceRings,
  advanceSplit,
  advanceSwell,
  ARRANGEMENT_BEATS,
  ARRANGEMENT_SEC,
  ARRANGEMENTS,
  BEAT_FALL_SEC,
  chromeArrangement,
  chromeDomes,
  chromeFlows,
  chromeLampTurns,
  chromeReach,
  chromeSwells,
  chromeTwist,
  createBeatLight,
  createJourney,
  createRings,
  FBM_OCTAVES,
  FLOW_LEN,
  FLOW_LOUD,
  FLOW_OCTAVE_SPEEDUP,
  FLOW_OCTAVE_TURN,
  FLOW_REST,
  FLOW_ROOM,
  FLOW_SITE_RATES,
  HOME,
  KICKS_GONE_SEC,
  LAMP_LOUD,
  LAMP_REST,
  LAMP_SWINGS,
  PASSAGE_SEC,
  REST_SEC,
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
  const after = (from: number, sec: number, reading: number, kicks = 1) => {
    let l = from;
    for (let t = 0; t < sec; t += 1 / 60) l = advanceLamps(l, 1 / 60, reading, kicks);
    return l;
  };
  /** A kick every `gap` seconds; the light's rises are the flares. */
  const kicks = (gap: number, sec: number, ripple = 1, b = createBeatLight()) => {
    let [flares, landed] = [0, 0];
    for (let i = 1, next = 0; i <= sec * 60; i++) {
      const lands = i / 60 >= next;
      if (lands) {
        next += gap;
        landed++;
      }
      const was = b.light;
      advanceBeat(b, 1 / 60, lands ? ripple : 0, ripple);
      if (b.light > was + 0.3) flares++;
    }
    return { b, flares, landed };
  };

  it("rest dim in silence, rise with a song and leave most of the light to the kicks", () => {
    expect(after(LAMP_REST, 10, 0)).toBeCloseTo(LAMP_REST, 6);
    expect(after(LAMP_REST, 10, 5)).toBeCloseTo(LAMP_LOUD, 6);
    expect(after(LAMP_REST, 10, 0.6)).toBeGreaterThan(LAMP_REST + 0.03);
    expect(after(LAMP_LOUD, 10, 0)).toBeCloseTo(LAMP_REST, 6);
    expect(LAMP_LOUD).toBeLessThan(0.5);
  });

  it("follow loudness all the way when no kick carries the light", () => {
    expect(after(LAMP_REST, 10, 1, createBeatLight().share)).toBeCloseTo(1, 6);
    expect(kicks(0.5, 8).b.share).toBeGreaterThan(0.99);
    expect(kicks(KICKS_GONE_SEC - 0.4, 12).b.share).toBeGreaterThan(0.95); // a slow song
    expect(kicks(0.5, 8, 0).b.share).toBe(0); // Hit ripple at 0
    const { b } = kicks(0.5, 8);
    for (let t = 0; t < 10; t += 1 / 60) advanceBeat(b, 1 / 60, 0, 1);
    expect(b.share).toBeLessThan(0.02); // a break
  });

  it("flare within the kick's own frame, by its size, and fall back fast", () => {
    const flare = (kick: number) => advanceBeat(createBeatLight(), 1 / 60, kick, 1);
    expect(flare(0.8).light).toBeCloseTo(0.8);
    expect(flare(0.4).light).toBeCloseTo(0.4);
    expect(advanceBeat(flare(0.8), BEAT_FALL_SEC, 0, 1).light).toBeCloseTo(0.8 / Math.E);
    expect(flare(9).light).toBeLessThan(1.5);
    expect(flare(0).light).toBe(0);
  });

  it("flare on every kick up to dance tempos, and never more than three times a second", () => {
    for (const bpm of [96, 128, 150, 172, 175, 178]) {
      const { flares, landed } = kicks(60 / bpm, 10);
      expect(flares, `${bpm} BPM`).toBe(landed);
    }
    for (const gap of [0.05, 0.15, 60 / 215, 60 / 190]) expect(kicks(gap, 10).flares).toBeLessThanOrEqual(30);
  });

  it("take a weak kick by its size, and never hold a strong one back for it", () => {
    const b = createBeatLight();
    expect(advanceBeat(b, 1 / 60, 0.2, 1).light).toBeCloseTo(0.2);
    expect(advanceBeat(b, 0.15, 1, 1).light).toBeCloseTo(1);
    expect(advanceBeat(b, 0.15, 1, 1).light).toBeLessThan(0.7); // too soon after a strong one
    expect(kicks(0.5, 8, 0.25).b.share).toBeCloseTo(0.25, 2); // Hit ripple set low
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
  it("are one at home and stay one while they wander", () => {
    for (const orbit of [0, 1, 4]) {
      const one = chromeDomes(orbit, HOME);
      expect(one[0]).toBeCloseTo(one[4], 6);
      expect(one[1]).toBeCloseTo(one[5], 6);
    }
  });

  it("keep a gap between them where there are two, and are gone among the broad ribbons", () => {
    for (const a of ARRANGEMENTS) {
      const d = chromeDomes(2, a);
      if (a.broad > 0) expect([d[3], d[7]]).toEqual([0, 0]);
      else if (a.ax !== a.bx) expect(Math.hypot(d[4] - d[0], d[5] - d[1])).toBeGreaterThan(d[2] + d[6]);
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

describe("chrome journey", () => {
  const travel = (sec: number, bpm: number, lock: number, loud: number, j = createJourney()) => {
    for (let t = 0; t < sec; t += 1 / 60) advanceJourney(j, 1 / 60, bpm, lock, loud);
    return j;
  };
  it("counts beats while a tempo is held and seconds while none is", () => {
    const from = createJourney().at;
    const sec = 4;
    expect(travel(sec, 120, 1, 1).at - from).toBeCloseTo((sec * 2) / ARRANGEMENT_BEATS, 1);
    expect(travel(sec, 120, 0, 1).at - from).toBeCloseTo(sec / ARRANGEMENT_SEC, 1);
  });

  it("stands in silence, but ends a passage it has begun", () => {
    const j = travel(30, 120, 1, 0);
    expect(j).toEqual(createJourney());
    while (j.passage >= 1) advanceJourney(j, 1 / 60, 120, 1, 1);
    const { at, index } = j;
    travel(PASSAGE_SEC + 0.1, 0, 0, 0, j);
    expect(j).toEqual({ at, index, passage: 1 });
  });

  it("reaches every arrangement in turn and comes round without a jump", () => {
    const j = createJourney();
    const seen: number[] = [];
    const was = chromeArrangement(j, 1);
    for (let t = 0; t < 120; t += 1 / 60) {
      advanceJourney(j, 1 / 60, 128, 1, 1);
      const now = chromeArrangement(j, 1);
      expect(Math.abs(now.ax - was.ax) + Math.abs(now.pull - was.pull)).toBeLessThan(0.03);
      Object.assign(was, now);
      if (seen.at(-1) !== j.index) seen.push(j.index);
    }
    expect(seen.slice(0, 8)).toEqual([0, 1, 2, 3, 4, 5, 0, 1]);
  });

  it("rests in every arrangement even at double the fastest tempo", () => {
    const j = createJourney();
    let rested = 0;
    for (let t = 0, was = 0; t < 120; t += 1 / 60) {
      advanceJourney(j, 1 / 60, 430, 1, 1);
      if (j.index !== was) {
        expect(j.index).toBe((was + 1) % ARRANGEMENTS.length);
        expect(rested).toBeGreaterThan(REST_SEC * 0.9);
        rested = 0;
        was = j.index;
      } else if (j.passage >= 1) rested += 1 / 60;
    }
  });

  it("draws a layout's own ribbons whole however little Split asks for", () => {
    const broad = { at: 2.9, index: 2, passage: 1 };
    for (const reach of [0.2, 0.36, 1]) {
      expect(chromeArrangement(broad, reach).broad).toBe(1);
      expect(chromeDomes(0, chromeArrangement(broad, reach))[3]).toBe(0);
    }
    expect(chromeArrangement(broad, 0)).toEqual(HOME);
  });

  it("stays home with Split at 0, and the section only leans on it", () => {
    const j = { at: 1.9, index: 1, passage: 1 };
    expect(chromeArrangement(j, chromeReach(0, 1))).toEqual(HOME);
    expect(chromeReach(0.8, 1)).toBeCloseTo(0.8); // what an unplugged wire reads
    expect(chromeReach(0.8, 0)).toBeGreaterThan(0.3);
    expect(chromeReach(2, 4)).toBe(1);
    expect(chromeReach(-1, 1)).toBe(0);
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
  const domes = chromeDomes(1, ARRANGEMENTS[1]);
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
    const moved = advanceRings(state, 0.1, 0, chromeDomes(4, ARRANGEMENTS[4]));
    for (let k = 0; k < RING_COUNT; k++) expect([moved[k * 4], moved[k * 4 + 1]]).toEqual([before[k * 4], before[k * 4 + 1]]);
  });
});
