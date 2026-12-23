// What may be merged with nobody looking (tools/runnerGateLib.mjs): one pull
// request that passes every rule, then one change at a time that breaks each.

import { describe, expect, it } from "vitest";
import {
  judge,
  newestRecord,
  parseReview,
  parseScene,
  type PullRequest,
  renderRecord,
  sceneIds,
  scenesTouched,
  startProblem,
  weekStart,
  weekSummary,
} from "../tools/runnerGateLib.mjs";

const HEAD = "a".repeat(40);
const LATER = "b".repeat(40);
const RECORD = { head: HEAD, review: { found: 3, fixed: 2, rejected: 1, deferred: 0 }, scenes: { caustics: { check: "pass", look: "better" } }, tempo: "pass" };
const GOOD: PullRequest = {
  state: "OPEN",
  draft: false,
  base: "main",
  fork: false,
  behind: 0,
  mergeState: "CLEAN",
  files: ["src/render/scenes/caustics.ts", "src/audio/tempoComb.ts", "docs/scenes/caustics.md"],
  sceneIds: ["alien", "caustics", "physarum", "physarum2"],
  commits: [{ sha: HEAD, fromMain: false }],
  checks: [
    { name: "ship", result: "success" },
    { name: "tag-insider", result: "skipped" },
    { name: "license/cla", result: "success" },
  ],
  required: ["ship", "license/cla"],
  issues: [{ number: 12, labels: ["mid dif", "<10M tok"] }],
  record: RECORD,
};
const no = (change: Partial<PullRequest>) => judge({ ...GOOD, ...change }).flatMap((r) => (r.ok ? [] : [r.rule]));

describe("judge", () => {
  it("lets a checked change through", () => {
    expect(no({})).toEqual([]);
  });

  it.each<[string, string, Partial<PullRequest>]>([
    ["open", "a closed one", { state: "CLOSED" }],
    ["open", "a draft", { draft: true }],
    ["to main", "a release", { base: "production", required: [] }],
    ["ours", "a stranger's", { fork: true }],
    ["the owner's call", "one that closes a part that needs a person", { issues: [{ number: 12, labels: ["human"] }] }],
    ["the owner's call", "a change to the privacy text", { files: ["PRIVACY.md"] }],
    ["the owner's call", "a change to a workflow", { files: [".github/workflows/deploy.yml"] }],
    ["the owner's call", "a paid scene's file", { files: ["src/render/scenes/private/x.ts"], record: { ...RECORD } }],
    ["checks", "a failed check", { checks: [...GOOD.checks, { name: "secrets", result: "failure" }] }],
    ["checks", "a check still running", { checks: [...GOOD.checks, { name: "secrets", result: "in_progress" }] }],
    ["checks", "a required check that was only skipped", { checks: [{ name: "ship", result: "success" }, { name: "license/cla", result: "skipped" }] }],
    ["up to date", "a branch main has moved past", { behind: 2 }],
    ["GitHub", "a conflict", { mergeState: "DIRTY" }],
    ["GitHub", "a rule only GitHub knows", { mergeState: "BLOCKED" }],
    ["review", "a finding nobody settled", { record: { ...RECORD, review: { found: 3, fixed: 2, rejected: 0, deferred: 0 } } }],
    ["review", "a skipped review on a part that isn't easy", { record: { ...RECORD, review: "skipped" } }],
    ["scenes", "a scene that failed its check", { record: { ...RECORD, scenes: { caustics: { check: "fail", look: "better" } } } }],
    ["scenes", "a changed scene nobody checked", { files: ["src/render/scenes/alien/scene.ts"] }],
    ["scenes", "shared drawing code tried on no scene", { files: ["src/render/noiseHash.ts"], record: { ...RECORD, scenes: {} } }],
    ["looks", "a look the judges didn't prefer", { record: { ...RECORD, scenes: { caustics: { check: "pass", look: "not-better" } } } }],
    ["hearing", "a change to the hearing without the tempo run", { record: { ...RECORD, tempo: null } }],
  ])("%s: holds back %s", (rule, _what, change) => {
    expect(no(change)).toEqual([rule]);
  });

  it("lets an easy part, or one without code, go without a review", () => {
    const record = { ...RECORD, review: "skipped" as const };
    expect(no({ record, issues: [{ number: 12, labels: ["low dif"] }] })).toEqual([]);
    expect(no({ record, files: ["docs/index.md"] })).toEqual([]);
  });

  it("takes a record only for the commit it is about, or for main merged in after it", () => {
    expect(no({ commits: [...GOOD.commits, { sha: LATER, fromMain: false }] })).toEqual(["review", "scenes", "hearing"]);
    expect(no({ commits: [...GOOD.commits, { sha: LATER, fromMain: true }] })).toEqual([]);
    expect(no({ record: null })).toEqual(["review", "scenes", "hearing"]);
  });

  it("takes the last merge back without a record, once GitHub's checks pass", () => {
    expect(no({ record: null, restores: true })).toEqual([]);
    expect(no({ record: null, restores: true, checks: [] })).toEqual(["checks"]);
  });
});

describe("the record", () => {
  const comment = (body: string, authorAssociation = "OWNER") => ({ body, authorAssociation });

  it("comes back as it was written, and the newest wins", () => {
    const newer = { ...RECORD, head: LATER };
    expect(newestRecord([comment(renderRecord(RECORD)), comment(renderRecord(newer)), comment("thanks")])).toEqual({ v: 1, ...newer });
    expect(newestRecord([comment("thanks")])).toBeNull();
  });

  it("counts only from the owner's account", () => {
    expect(newestRecord([comment(renderRecord(RECORD), "NONE"), comment(renderRecord(RECORD), "CONTRIBUTOR")])).toBeNull();
  });

  it("reads what the command line says, and refuses the rest", () => {
    expect(parseReview("3/2/1/0")).toEqual({ found: 3, fixed: 2, rejected: 1, deferred: 0 });
    expect(parseReview("skipped")).toBe("skipped");
    expect(parseScene("crystal-wall=pass/same")).toEqual(["crystal-wall", { check: "pass", look: "same" }]);
    for (const bad of ["3/2/1", "ok", undefined]) expect(() => parseReview(bad)).toThrow();
    for (const bad of ["caustics", "caustics=pass", "caustics=pass/nice"]) expect(() => parseScene(bad)).toThrow();
  });
});

describe("scenesTouched", () => {
  const ids = sceneIds(["alien/", "caustics.card.ts", "caustics.ts", "index.ts", "physarum.card.ts", "physarum2.card.ts"]);

  it("gives a helper to the scene it is named after, the longest name first", () => {
    const files = ["src/render/scenes/physarum2Sort.ts", "src/render/scenes/alien/scene.ts", "src/render/scenes/caustics.card.ts"];
    expect(scenesTouched(files, ids)).toEqual({ scenes: ["alien", "caustics", "physarum2"], shared: false });
  });

  it("calls what no scene owns shared, and leaves out text and code that doesn't draw", () => {
    expect(scenesTouched(["src/render/scenes/grainTexture.ts"], ids)).toEqual({ scenes: [], shared: true });
    expect(scenesTouched(["docs/scenes/alien.md", "src/ui/deviceMenu.ts"], ids)).toEqual({ scenes: [], shared: false });
  });
});

describe("the week", () => {
  const now = new Date(2026, 11, 23, 12).getTime();
  const at = (day: number) => new Date(2026, 11, day, 9).toISOString();

  it("starts on Monday, on a Sunday too", () => {
    expect(weekStart(now)).toBe(new Date(2026, 11, 21).getTime());
    expect(weekStart(new Date(2026, 11, 27, 23).getTime())).toBe(new Date(2026, 11, 21).getTime());
  });

  it("stops before a part that would pass the limit, counting this week only", () => {
    const labels = ["low dif", "<10M tok"];
    const log = [
      { at: at(20), issue: 1, tokens: 90e6 },
      { at: at(21), issue: 2, tokens: 40e6 },
    ];
    expect(startProblem(labels, log, now, 100e6)).toBe("");
    expect(startProblem(labels, [...log, { at: at(22), issue: 3, tokens: 30e6 }], now, 100e6)).toContain("70M of the week's 100M");
  });

  it("never starts what needs a person, or what nobody sized", () => {
    expect(startProblem(["low dif", "<100K tok", "human"], [], now)).toContain("person");
    expect(startProblem(["low dif"], [], now)).toContain("token label");
  });

  it("sums the week up with each pull request's last answer", () => {
    const log = [
      { at: at(20), pr: 7, merge: false, no: [] },
      { at: at(21), pr: 8, merge: false, no: [{ rule: "review", say: "open" }] },
      { at: at(22), pr: 8, merge: true, no: [] },
      { at: at(22), pr: 9, merge: false, no: [{ rule: "checks", say: "ship: failure" }] },
      { at: at(22), issue: 5, tokens: 2e6 },
    ];
    const week = weekSummary(log, now);
    expect([week.tokens, week.yes.map((e) => e.pr), week.no.map((e) => e.pr)]).toEqual([2e6, [8], [9]]);
  });
});
