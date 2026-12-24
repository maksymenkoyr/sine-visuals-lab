// What may be merged with nobody looking (tools/runnerGateLib.mjs): one pull
// request that passes every rule, then one change at a time that breaks each.

import { describe, expect, it } from "vitest";
import {
  changesInstall,
  excusesMore,
  type History,
  importGraph,
  judge,
  newestRecord,
  onlyMainSince,
  parseReview,
  parseScene,
  type PullRequest,
  raisesBudget,
  reached,
  renderRecord,
  restoresMain,
  sceneUsers,
  scenesTouched,
  spentEntry,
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
  users: new Map([
    ["src/render/scenes/caustics.ts", ["caustics"]],
    ["src/render/scenes/dancers/rig.ts", ["alien", "dancers"]],
  ]),
  heard: new Set(["src/render/animClock.ts"]),
  checks: [
    { name: "ship", result: "success" },
    { name: "tag-insider", result: "skipped" },
    { name: "license/cla", result: "skipped" },
  ],
  required: ["ship", "license/cla"],
  issues: [{ number: 12, labels: ["mid dif", "<10M tok"] }],
  record: RECORD,
  recordHolds: true,
  installs: false,
  excuses: false,
  raises: false,
  restores: false,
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
    ["the owner's call", "a paid scene's file", { files: ["src/render/scenes/private/x.ts"] }],
    ["the owner's call", "a change to this gate", { files: ["tools/runnerGateLib.mjs"] }],
    ["the owner's call", "a change to the other checks", { files: ["tools/check.mjs"] }],
    ["the owner's call", "a change to the test GitHub runs on every scene", { files: ["tools/scene-smoke.mjs"] }],
    ["the owner's call", "a change to what the agents are told", { files: [".claude/settings.json"] }],
    ["the owner's call", "a change to what gets installed", { files: ["package.json"], installs: true }],
    ["the owner's call", "a finding added to the ones let through", { files: ["check-baseline.json"], excuses: true }],
    ["the owner's call", "a page that may weigh more", { files: ["size-budget.json"], raises: true }],
    ["checks", "a failed check", { checks: [...GOOD.checks, { name: "secrets", result: "failure" }] }],
    ["checks", "a check still running", { checks: [...GOOD.checks, { name: "secrets", result: "in_progress" }] }],
    ["checks", "a required check that was only skipped", { checks: [{ name: "ship", result: "skipped" }, { name: "license/cla", result: "skipped" }] }],
    ["checks", "a required check that said neither yes nor no", { checks: [{ name: "ship", result: "neutral" }, { name: "license/cla", result: "skipped" }] }],
    ["checks", "a required check that isn't there", { checks: [{ name: "ship", result: "success" }] }],
    ["up to date", "a branch main has moved past", { behind: 2 }],
    ["GitHub", "a conflict", { mergeState: "DIRTY" }],
    ["GitHub", "a rule only GitHub knows", { mergeState: "BLOCKED" }],
    ["review", "a finding nobody settled", { record: { ...RECORD, review: { found: 3, fixed: 2, rejected: 0, deferred: 0 } } }],
    ["review", "a skipped review on a part that isn't easy", { record: { ...RECORD, review: "skipped" } }],
    ["scenes", "a scene that failed its check", { record: { ...RECORD, scenes: { caustics: { check: "fail", look: "better" } } } }],
    ["scenes", "a scene that failed, though another passed", { files: ["src/render/noiseHash.ts"], record: { ...RECORD, scenes: { ...RECORD.scenes, alien: { check: "fail", look: "same" } } } }],
    ["scenes", "code two other scenes use", { files: ["src/render/scenes/dancers/rig.ts"] }],
    ["scenes", "shared drawing code tried on no scene", { files: ["src/render/noiseHash.ts"], record: { ...RECORD, scenes: {} } }],
    ["looks", "a look the judges didn't prefer", { record: { ...RECORD, scenes: { caustics: { check: "pass", look: "not-better" } } } }],
    ["hearing", "a change to the hearing without the tempo run", { record: { ...RECORD, tempo: null } }],
    ["hearing", "a change outside the hearing that the tempo run reads", { files: ["src/render/animClock.ts"], record: { ...RECORD, tempo: null } }],
  ])("%s: holds back %s", (rule, _what, change) => {
    expect(no(change)).toEqual([rule]);
  });

  it("lets an easy part, or one without code, go without a review", () => {
    const record = { ...RECORD, review: "skipped" as const };
    expect(no({ record, issues: [{ number: 12, labels: ["low dif"] }] })).toEqual([]);
    expect(no({ record, files: ["docs/index.md"] })).toEqual([]);
  });

  it("takes a record only while it speaks for the branch", () => {
    expect(no({ recordHolds: false })).toEqual(["review", "scenes", "hearing"]);
    expect(no({ record: null, recordHolds: false })).toEqual(["review", "scenes", "hearing"]);
  });

  it("takes the last merge back without a record, once GitHub's checks pass", () => {
    expect(no({ record: null, recordHolds: false, restores: true })).toEqual([]);
    expect(no({ record: null, recordHolds: false, restores: true, checks: [] })).toEqual(["checks"]);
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

describe("what a change reaches", () => {
  const S = "src/render/scenes/";
  const graph = importGraph([
    { file: `${S}alien/card.ts`, code: 'import { VIEWS } from "./reel.ts";' },
    { file: `${S}alien/card.ts`, code: '  load: () => import("./index.ts"),' },
    { file: `${S}alien/index.ts`, code: '} from "../dancers/rig.ts";' },
    { file: `${S}alien/index.ts`, code: 'import type { Shape } from "../swarm.ts";' },
    { file: `${S}alien/index.ts`, code: 'import { mix } from "../../mix.ts";' },
    { file: `${S}dancers.card.ts`, code: '  load: () => import("./dancers/index.ts"),' },
    { file: `${S}dancers/index.ts`, code: 'import { rig } from "./rig.ts";' },
    { file: `${S}dancers/index.ts`, code: 'import clips from "./clips.bin?url";' },
    { file: `src/render/mix.ts`, code: 'import { all } from "./scenes/index.ts";' },
  ]);
  const users = sceneUsers(graph, [
    { file: `${S}alien/card.ts`, id: "alien" },
    { file: `${S}dancers.card.ts`, id: "dancers" },
  ]);

  it("gives a file to every scene that imports it, whatever it is called", () => {
    expect(scenesTouched([`${S}dancers/rig.ts`], users)).toEqual({ scenes: ["alien", "dancers"], shared: false });
    expect(scenesTouched([`${S}dancers/clips.bin`, `${S}alien/reel.ts`], users)).toEqual({ scenes: ["alien", "dancers"], shared: false });
  });

  it("gives what nothing imports to the scene whose folder it is in", () => {
    expect(scenesTouched([`${S}alien/loops/manifest.ts`], users)).toEqual({ scenes: ["alien"], shared: false });
    expect(scenesTouched([`${S}alien/README.md`], users)).toEqual({ scenes: [], shared: false });
  });

  it("calls drawing code shared when it is no scene's own, and leaves out text and code that doesn't draw", () => {
    expect(scenesTouched([`${S}swarm.ts`], users)).toEqual({ scenes: [], shared: true });
    expect(scenesTouched(["src/render/mix.ts"], users)).toEqual({ scenes: [], shared: true });
    expect(scenesTouched([`${S}README.md`, "docs/scenes/alien.md", "src/ui/deviceMenu.ts"], users)).toEqual({ scenes: [], shared: false });
  });

  it("follows imports as far as they go", () => {
    expect([...reached(graph, "src/render/mix.ts")]).toEqual(["src/render/mix.ts", `${S}index.ts`]);
    expect(reached(graph, `${S}alien/card.ts`).has("src/render/mix.ts")).toBe(true);
  });
});

describe("what a change installs or lets through", () => {
  const before = { name: "app", scripts: { test: "vitest run" }, dependencies: { fflate: "0.8.3" } };

  it("lets a new script through, and nothing that runs or arrives by itself", () => {
    expect(changesInstall(before, { ...before, scripts: { ...before.scripts, week: "node week.mjs" } })).toBe(false);
    expect(changesInstall(before, { ...before, scripts: { ...before.scripts, postinstall: "node x.mjs" } })).toBe(true);
    expect(changesInstall(before, { ...before, scripts: { test: "true" } })).toBe(true);
    expect(changesInstall(before, { ...before, dependencies: { fflate: "0.8.4" } })).toBe(true);
  });

  it("lets the list of excused findings only shrink", () => {
    expect(excusesMore({ findings: ["a", "b"] }, { findings: ["b"] })).toBe(false);
    expect(excusesMore({ findings: ["a", "b"] }, { findings: ["b", "c"] })).toBe(true);
    expect(excusesMore({ findings: ["a", "b"] }, { findings: ["a", "a"] })).toBe(true);
  });

  it("lets a page's budget only shrink", () => {
    const now = { pages: { "index.html": 400, "tv.html": 100 }, pinned: 50 };
    expect(raisesBudget(now, { pages: { "index.html": 390, "tv.html": 100, "new.html": 10 }, pinned: 50 })).toBe(false);
    expect(raisesBudget(now, { ...now, pages: { ...now.pages, "tv.html": 101 } })).toBe(true);
    expect(raisesBudget(now, { ...now, pages: { "index.html": 400 } })).toBe(true);
    expect(raisesBudget(now, { ...now, pinned: 51 })).toBe(true);
  });
});

describe("what came after a record", () => {
  // main: m1. The branch: work, then main merged in, then what each case adds.
  const parents: Record<string, string[]> = { merge: ["work", "m1"], edited: ["work", "m1"], stranger: ["work", "x1"], work: ["m0"], fix: ["merge"] };
  const git: History = {
    parents: (c) => parents[c] ?? [],
    tree: (c) => (c === "merge" ? "work+m1" : `tree of ${c}`),
    onMain: (c) => c.startsWith("m"),
    merged: (a, b) => (a === "work" ? `${a}+${b}` : null),
  };

  it("still speaks for the branch when only main was merged in", () => {
    expect(onlyMainSince("work", "work", git)).toBe(true);
    expect(onlyMainSince("work", "merge", git)).toBe(true);
  });

  it("doesn't after a commit, a merge that adds something, or one of another branch", () => {
    for (const head of ["fix", "edited", "stranger"]) expect(onlyMainSince("work", head, git)).toBe(false);
  });
});

describe("restoresMain", () => {
  it("knows the step back to before the last merge, and that undoing one isn't another", () => {
    expect(restoresMain({ head: "A", main: "B", before: "A", beforeThat: "0" })).toBe(true);
    expect(restoresMain({ head: "C", main: "B", before: "A", beforeThat: "0" })).toBe(false);
    // main went A, B, back to A: this branch would bring B again.
    expect(restoresMain({ head: "B", main: "A", before: "B", beforeThat: "A" })).toBe(false);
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

  it("counts a session that built several parts only once", () => {
    const first = { at: at(21), ...spentEntry([], 1, 30e6, "s1") };
    const second = { at: at(22), ...spentEntry([first], 2, 50e6, "s1") };
    expect([first.tokens, second.tokens]).toEqual([30e6, 20e6]);
    expect(spentEntry([first, second], 3, 5e6, "s2").tokens).toBe(5e6);
    expect(spentEntry([first, second], 4, 3e6)).toEqual({ issue: 4, tokens: 3e6 });
  });

  it("sums up the week's tokens, and the last answer to each pull request from any week", () => {
    const log = [
      { at: at(20), pr: 7, merge: false, no: [] },
      { at: at(21), pr: 8, merge: false, no: [{ rule: "review", say: "open" }] },
      { at: at(22), pr: 8, merge: true, no: [] },
      { at: at(22), pr: 9, merge: false, no: [{ rule: "checks", say: "ship: failure" }] },
      { at: at(22), issue: 5, tokens: 2e6 },
    ];
    const { tokens, answers } = weekSummary(log, now);
    expect([tokens, ...[7, 8, 9].map((pr) => answers.get(pr)?.merge)]).toEqual([2e6, false, true, false]);
  });
});
