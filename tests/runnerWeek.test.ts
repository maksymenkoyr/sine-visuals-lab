// The runner's weekly page (tools/runnerWeekLib.mjs): what it takes from a pull
// request's text, and what the page says.

import { describe, expect, it } from "vitest";
import { type Change, gist, pictureOf, weekPage } from "../tools/runnerWeekLib.mjs";

describe("gist", () => {
  it("takes the opening sentences that fit, as plain words", () => {
    const body = "## What\n\nThe **desk** lists what `Play` changes, see [the list](https://x.test). It was wrong before. A third sentence that doesn't fit any more.\n\nMore.";
    expect(gist(body, 90)).toBe("The desk lists what Play changes, see the list. It was wrong before.");
  });

  it("passes over where a change comes from, pictures and tables", () => {
    const body = 'Supersedes #1: the same change.\n\n![before](https://x.test/a.png)\n\n<img src="b.png">\n\n| a |\n|---|\n\nWhat it does.';
    expect(gist(body)).toBe("What it does.");
    expect(gist("Part of #1.")).toBe("");
  });

  it("cuts one long sentence between words", () => {
    expect(gist("One two three four five six seven.", 20)).toBe("One two three four…");
  });
});

describe("pictureOf", () => {
  const at = (name: string) => `https://raw.githubusercontent.com/me/app/abc/${name}.png`;

  it("takes one of this repo, whichever way it is written", () => {
    expect(pictureOf(`![other](https://x.test/a.png) ![mine](${at("x")})`, "me/app")).toEqual({ url: at("x"), alt: "mine" });
    expect(pictureOf(`<img width="300" src="${at("x")}">`, "me/app")).toEqual({ url: at("x"), alt: "" });
    expect(pictureOf("no picture", "me/app")).toBeNull();
  });

  it("shows the change, not what was there before it", () => {
    const pictures = (...names: string[]) => names.map((n) => `![${n}](${at(n)})`).join("\n");
    expect(pictureOf(pictures("before-0", "after-0"), "me/app")?.alt).toBe("after-0");
    expect(pictureOf(pictures("before", "panel"), "me/app")?.alt).toBe("panel");
    expect(pictureOf(pictures("before"), "me/app")?.alt).toBe("before");
  });
});

describe("weekPage", () => {
  const change = (number: number, more: Partial<Change> = {}): Change => ({ number, title: `Change ${number}`, url: `https://x.test/${number}`, say: `What ${number} does.`, ...more });
  const week = { since: new Date(2026, 11, 21), merged: [], held: [], waiting: [], tokens: 30e6, limit: 150e6 };

  it("says how much went in, how much of it on a yes, and what the week took", () => {
    const page = weekPage({ ...week, merged: [change(1, { passed: true }), change(2, { img: "img/2.png", alt: "two" }), change(3)] });
    for (const said of ["3 changes went to Insiders this week", "The week from 21 December. The runner said yes to 1 of them", "took 30M of its 150M tokens", "width:20%", 'src="img/2.png"', "Also in"]) expect(page).toContain(said);
    expect(weekPage(week)).toContain("Nothing went to Insiders this week");
    expect(weekPage({ ...week, tokens: 0 })).not.toContain("tokens for the week");
  });

  it("puts what waits for the owner first, then what was held back", () => {
    const page = weekPage({ ...week, held: [change(4)], waiting: [change(5)] });
    expect(page.indexOf("Waiting for you")).toBeLessThan(page.indexOf("Change 5"));
    expect(page.indexOf("Change 5")).toBeLessThan(page.indexOf("Held back"));
    expect(weekPage(week)).toContain("Nothing waits for you");
  });

  it("shows other people's words as text, never as markup", () => {
    const page = weekPage({ ...week, waiting: [change(6, { title: '<script>alert("x")</script>' })] });
    expect(page).not.toContain("<script>");
  });
});
