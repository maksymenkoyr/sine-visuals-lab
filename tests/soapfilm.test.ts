// Soap Film's physics and clocks (src/render/scenes/soapfilm/film.ts, motion.ts).

import { describe, expect, it } from "vitest";
import { buildRamp, edgeOf, filmColor, MAX_NM, RAMP_SIZE, SLIDE_MAX, SLIDE_TOP, thicknessOf } from "../src/render/scenes/soapfilm/film.ts";
import { SETTINGS } from "../src/render/scenes/soapfilm/card.ts";
import { advanceFilm, createFilmClock, curtainEdge, drainShown, punchShare, readingOf, startTear, tearRadius } from "../src/render/scenes/soapfilm/motion.ts";

const spec = (key: string) => SETTINGS.find((s) => s.key === key)!;
const SLIDES = [1, 1 + (SLIDE_MAX * spec("slide").max) / 2, 1 + SLIDE_MAX * spec("slide").max];
const DRAINS = [0, 0.5, 1];
const SHIFTS = [-0.4, -0.13, 0, 0.13, 0.4];
const BANDS = [spec("bandCount").min, spec("bandCount").default, spec("bandCount").max];

describe("the film's colour", () => {
  it("is black with no thickness", () => {
    expect(filmColor(0)).toEqual([0, 0, 0]);
    expect([...buildRamp().slice(0, 3)]).toEqual([0, 0, 0]);
  });

  it("goes silver, gold, magenta, blue as it thickens", () => {
    const [sr, sg, sb] = filmColor(75);
    expect(Math.max(sr, sg, sb) - Math.min(sr, sg, sb)).toBeLessThan(0.35);
    const [gr, , gb] = filmColor(135);
    expect(gr).toBeGreaterThan(gb * 2);
    const [mr, mg] = filmColor(190);
    expect(mr).toBeGreaterThan(mg * 2);
    const [br, , bb] = filmColor(235);
    expect(bb).toBeGreaterThan(br * 2);
  });

  it("stays between black and white all the way", () => {
    for (const v of buildRamp()) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    expect(buildRamp().length).toBe(RAMP_SIZE * 4);
  });
});

describe("the film's thickness", () => {
  it("is nothing in a hole and in the black film, whatever Lead, Colour bands, the draining and Rise and fall do", () => {
    for (const slide of SLIDES)
      for (const drain of DRAINS)
        for (const bands of BANDS)
          for (const shift of SHIFTS)
            for (const marble of [-0.2, 0, 0.2]) {
              const edge = edgeOf(drain, shift);
              expect(edge).toBeGreaterThan(0.1);
              for (const place of [0, edge / 2, edge]) expect(thicknessOf(place, marble, { drain, bands, slide, shift })).toBe(0);
            }
  });

  it("keeps the whole reach of Colour slide below the limit", () => {
    expect(SLIDES[2]).toBeLessThanOrEqual(SLIDE_TOP);
  });

  it("never leaves the vivid orders", () => {
    for (const slide of SLIDES)
      for (const drain of DRAINS)
        for (const bands of BANDS)
          for (let place = 0; place <= 1; place += 0.01) expect(thicknessOf(place, 0.21, { drain, bands, slide })).toBeLessThanOrEqual(MAX_NM);
    // At rest it keeps to about one and a half orders of green light.
    for (const drain of DRAINS) expect(thicknessOf(1, 0, { drain, bands: 1, slide: 1 })).toBeLessThan((1.6 * 540) / (2 * 1.33));
  });

  it("only gets thicker towards the bottom", () => {
    for (const shift of SHIFTS) {
      let last = 0;
      for (let place = 0; place <= 1; place += 0.005) {
        const nm = thicknessOf(place, 0, { drain: 0.4, bands: 1, slide: 1, shift });
        expect(nm).toBeGreaterThanOrEqual(last);
        last = nm;
      }
    }
  });
});

describe("the film's life", () => {
  const run = (c: ReturnType<typeof createFilmClock>, sec: number, speed = 1) => {
    let wipes = 0;
    for (let t = 0; t < sec; t += 1 / 60) {
      advanceFilm(c, 1 / 60, speed, 1);
      if (c.wipe) wipes++;
    }
    return wipes;
  };

  it("drains, then fresh film flows in and it starts again", () => {
    const c = createFilmClock();
    expect(run(c, 20)).toBe(0);
    expect(c.drain).toBeGreaterThan(0.7);
    expect(run(c, 25)).toBe(1);
    expect(c.drain).toBeLessThan(0.5);
  });

  it("tears, is covered by a fresh film and starts from the beginning", () => {
    const c = createFilmClock();
    run(c, 10);
    startTear(c, 1, () => 0.5);
    run(c, 0.5);
    expect(tearRadius(c)).toBeGreaterThan(0.3);
    expect(curtainEdge(c)).toBeGreaterThan(1);
    expect(run(c, 2)).toBe(1);
    expect(tearRadius(c)).toBe(0);
    expect(c.drain).toBeLessThan(0.05);
  });

  it("shows the drain without a jump, whichever way fresh film comes", () => {
    for (const torn of [false, true]) {
      const c = createFilmClock();
      c.drain = 0.98;
      if (torn) startTear(c, 1, () => 0.5);
      let last = drainShown(c);
      let least = last;
      for (let t = 0; t < 9; t += 1 / 60) {
        advanceFilm(c, 1 / 60, 1, 1);
        const shown = drainShown(c);
        expect(Math.abs(shown - last)).toBeLessThan(0.04);
        last = shown;
        least = Math.min(least, shown);
      }
      expect(least).toBeLessThan(0.05);
    }
  });

  it("lets the curtain land although hits keep asking for a new tear", () => {
    const c = createFilmClock();
    let wipes = 0;
    for (let i = 0; i < 60 * 8; i++) {
      if (i % 30 === 0) startTear(c, 1, () => 0.5);
      advanceFilm(c, 1 / 60, 1, 1);
      if (c.wipe) wipes++;
    }
    expect(wipes).toBeGreaterThanOrEqual(3);
  });
});

describe("what the music sends", () => {
  it("delivers a kick's whole push at every frame rate", () => {
    for (const dt of [1 / 144, 1 / 60, 1 / 40, 1 / 30, 0.1]) {
      let sum = 0;
      for (let age = 0; age < 0.3; age += dt) sum += punchShare(age, dt);
      expect(sum).toBeCloseTo(1, 6);
    }
  });

  it("takes a reading as it is up to 1 and holds a stronger wire back", () => {
    for (const x of [0, 0.4, 1]) expect(readingOf(x)).toBe(x);
    expect(readingOf(2)).toBeGreaterThan(readingOf(1.2));
    expect(readingOf(4)).toBeLessThanOrEqual(1.5);
  });
});
