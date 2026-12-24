/**
 * The settings' help texts leave the scene cards in a production build
 * (tools/helpTextsPlugin.mjs) and find their way back into the panel
 * (src/ui/helpTexts.ts).
 */
import { globSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { findHelpTexts, moveHelpTexts } from "../tools/helpTextsPlugin.mjs";

const root = new URL("..", import.meta.url).pathname;
const read = (file: string): string => readFileSync(root + file, "utf8");
const textsOf = (code: string): string[] => findHelpTexts(code, "card.ts").map(({ text }) => text);

describe("moveHelpTexts", () => {
  it("puts the same key wherever the same text was", () => {
    const table: string[] = [];
    const out = moveHelpTexts('const a = [{ description: "Bigger." }, { description: "Faster." }, { description: "Bigger." }];', "card.ts", table)!;
    const keys = textsOf(out);
    expect(keys.map((key) => table[Number(key.slice(1))])).toEqual(["Bigger.", "Faster.", "Bigger."]);
    expect(table).toHaveLength(2);
    expect(out).toBe(`const a = [{ description: "${keys[0]}" }, { description: "${keys[1]}" }, { description: "${keys[2]}" }];`);
  });

  it("joins a text written over several lines, quotes and all", () => {
    const table: string[] = [];
    moveHelpTexts("const a = { description:\n  \"How \\\"wet\\\" it is, \" +\n  'left to ' + `right.` };", "card.ts", table);
    expect(table).toEqual(['How "wet" it is, left to right.']);
  });

  it("leaves alone what it can't know without running the card", () => {
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the card's own template, as text
    const code = "const a = [{ description: `Up to ${MAX}.` }, { description: param.description }, { description: '' }]; interface B { description: string }";
    expect(moveHelpTexts(code, "card.ts", [])).toBeNull();
  });

  it("refuses a text that reads as a key", () => {
    expect(() => moveHelpTexts('const a = { description: "#12" };', "card.ts", [])).toThrow(/reads as a key/);
  });

  it("changes nothing in a scene card but its help texts", () => {
    const withoutTexts = (code: string): string =>
      findHelpTexts(code, "card.ts").reduceRight((rest, { start, end }) => rest.slice(0, start) + rest.slice(end), code);
    const table: string[] = [];
    let cards = 0;
    for (const file of globSync("src/render/scenes/**/*.ts", { cwd: root })) {
      const code = read(file);
      const out = moveHelpTexts(code, file, table);
      if (out === null) continue;
      cards++;
      expect(textsOf(out).map((key) => table[Number(key.slice(1))]), file).toEqual(textsOf(code));
      expect(withoutTexts(out), file).toBe(withoutTexts(code));
    }
    expect(cards).toBeGreaterThan(20);
  });
});

describe("withHelpText", () => {
  afterEach(() => vi.resetModules());

  /** A page of a build whose cards held these texts, with the key of each. */
  async function built(...texts: string[]) {
    const table: string[] = [];
    const out = moveHelpTexts(`const a = [${texts.map((text) => `{ description: ${JSON.stringify(text)} }`).join()}];`, "card.ts", table)!;
    vi.doMock("../src/ui/helpTextTable.ts", () => ({ HELP_TEXTS: table }));
    const { withHelpText, afterHelpTexts } = await import("../src/ui/helpTexts.ts");
    const { loadLateModules } = await import("../src/lateModule.ts");
    return { keys: textsOf(out), withHelpText, afterHelpTexts, loadLateModules };
  }

  it("passes on a text that is written out", async () => {
    const { withHelpText } = await built("Bigger.");
    const seen: string[] = [];
    withHelpText("Faster.", (text) => seen.push(text));
    expect(seen).toEqual(["Faster."]);
  });

  it("answers what was asked before the table came, and at once from then on", async () => {
    const { keys, withHelpText, afterHelpTexts, loadLateModules } = await built("Bigger.", "Faster.");
    const seen: string[] = [];
    afterHelpTexts(() => seen.push("all in place"));
    withHelpText(keys[1]!, (text) => seen.push(text));
    expect(seen).toEqual([]);
    await loadLateModules();
    expect(seen).toEqual(["Faster.", "all in place"]);
    withHelpText(keys[0]!, (text) => seen.push(text));
    expect(seen).toEqual(["Faster.", "all in place", "Bigger."]);
  });
});

it("a setting's `description` reaches a tooltip through helpTexts.ts only", () => {
  const straight = globSync("src/**/*.ts", { cwd: root }).filter((file) => /\b(?:title|textContent|innerHTML|ariaLabel)\s*=[^=;]*\.description\b/.test(read(file)));
  // A signal's description, which stays where it is (src/render/signals.ts).
  expect(straight).toEqual(["src/ui/controlsKit.ts"]);
});
