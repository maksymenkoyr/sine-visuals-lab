// The rules behind tools/runner-gate.mjs: whether a finished pull request may
// be merged with nobody looking at it, whether the next part still fits the
// week's limit, and what the week's page says. Nothing here touches the network
// or a file, so tests/runnerGate.test.ts can make up a pull request that breaks
// each rule.
//
// GitHub knows some of it: the checks, the files, the branch. What was checked
// on the machine that built the change (the review, the scene check, the tempo
// run) it can't know, so /finish-changes writes that down in a comment on the
// pull request, the record. A record names the commit it is about, so one more
// push makes it void, and it counts only when the repo owner's account left it:
// the repo is public, and anyone may comment.
//
// Which scenes a change reaches, and whether it reaches the hearing, comes from
// the imports in the code (importGraph), never from what a file is called.

import { posix } from "node:path";
import { formatTokens, readLabels } from "./difficultyLib.mjs";

/** Every token the runner may use in a week, its agents and cache reads included: about half of
 *  what a week's work on this repo's issues took in October 2026. */
const WEEK_TOKENS = 150e6;
/** What three of four parts filed under each token label took, by the records up to 23 December 2026
 *  (`npm run difficulty -- export`): the labels guess low. `<100K tok` has no record yet. */
const LIKELY_TOKENS = { "100K": 1e6, "1M": 14e6, "10M": 50e6, "10M+": 65e6 };

const RECORD_MARK = "runner-record";
const RECORD_VERSION = 1;

/** The rule that no check can settle: the week's page puts what it held back in front of the owner. */
export const OWNERS_CALL = "the owner's call";
/** Files whose change is the owner's call, however good its checks are. */
const OWNERS_FILES = [
  [/^(LICENSE|CLA\.md|PRIVACY\.md)$/, "what people agree to"],
  [/^\.github\//, "a workflow, which runs with the repository's keys"],
  [/^src\/render\/scenes\/private\//, "a paid scene"],
  [/^wrangler\.toml$/, "how the live sites are set up"],
  [/^package-lock\.json$/, "what gets installed"],
  // Not knip.jsonc: every new tool needs a line there, and all it can hide is an export nobody uses.
  [/^(tools\/(check|checkLib|dupes|dupesLib|difficultyLib|runner-gate|runnerGateLib|scene-smoke)\.|\.githooks\/|rules\/|sgconfig\.yml$|biome\.json$|(server\/)?tsconfig\.json$|vitest\.config\.ts$)/, "what a change has to pass"],
  [/^(CLAUDE\.md|AGENTS\.md|\.claude\/)/, "what the agents are told"],
];
/** Scripts npm starts by itself, on an install or around another script. */
const STARTED_BY_NPM = /^(pre|post)|^(install|dependencies)$/;

/** Required checks that skip the owner's own pull requests, and count as passed then. */
const MAY_SKIP = ["license/cla"];

/** Where scenes and the code they share live. */
export const SCENES_DIR = "src/render/scenes/";
const DRAWING = /^src\/render\//;
const HEARING = /^src\/audio\//;
const NO_CODE = /\.(md|txt|png|jpe?g|webp)$/;

const IMPORT = /\b(?:from|import)\b\s*\(?\s*"(\.{1,2}\/[^"?]+)/g;

/** Which files a file imports, from every line of code that has an import. Importing a type can't change what runs. */
export function importGraph(found) {
  const graph = new Map();
  for (const { file, code } of found) {
    if (/^\s*import type\b/.test(code)) continue;
    for (const [, path] of code.matchAll(IMPORT)) graph.set(file, [...(graph.get(file) ?? []), posix.join(posix.dirname(file), path)]);
  }
  return graph;
}

/** A file and everything it imports, directly or through another file, inside `dir`. */
export function reached(graph, start, dir = "") {
  const files = new Set([start]);
  for (const f of files) for (const to of graph.get(f) ?? []) if (to.startsWith(dir)) files.add(to);
  return files;
}

/**
 * For every file in the scenes' folder, the scenes that use it, and for a scene's own folder that scene:
 * what lies there and nothing imports (data it loads, the page that makes it) is still its own. `cards`
 * holds each scene's id and its card, which imports the rest.
 */
export function sceneUsers(graph, cards) {
  const users = new Map();
  for (const { file, id } of cards) {
    for (const f of reached(graph, file, SCENES_DIR)) users.set(f, [...(users.get(f) ?? []), id]);
    if (`${posix.dirname(file)}/` !== SCENES_DIR) users.set(posix.dirname(file), [id]);
  }
  return users;
}

const OWN_FOLDER = new RegExp(`^${SCENES_DIR}[^/]+(?=/)`);

/** The scenes that use a changed file, and whether drawing code changed that belongs to no scene in particular. */
export function scenesTouched(files, users) {
  const scenes = new Set();
  let shared = false;
  for (const f of files) {
    const ids = users.get(f) ?? (NO_CODE.test(f) ? [] : users.get(OWN_FOLDER.exec(f)?.[0]));
    for (const id of ids ?? []) scenes.add(id);
    shared ||= !ids && DRAWING.test(f);
  }
  return { scenes: [...scenes].sort(), shared };
}

/** Whether package.json changed in more than new scripts that only run when called. */
export function changesInstall(before, after) {
  const { scripts: old = {}, ...rest } = before;
  const { scripts = {}, ...now } = after;
  const added = Object.keys(scripts).filter((name) => !(name in old));
  return JSON.stringify(rest) !== JSON.stringify(now) || Object.keys(old).some((name) => old[name] !== scripts[name]) || added.some((name) => STARTED_BY_NPM.test(name));
}

/** Whether check-baseline.json, the findings the checks let through, lists one it didn't, or one of them once more. */
export function excusesMore(before, after) {
  const times = (list, f) => list.filter((x) => x === f).length;
  return after.findings.some((f) => times(after.findings, f) > times(before.findings, f));
}

/** Whether size-budget.json lets a page weigh more than it did, or no longer weighs it. */
export const raisesBudget = (before, after) => after.pinned > before.pinned || Object.entries(before.pages).some(([page, bytes]) => !(after.pages[page] <= bytes));

/**
 * Whether nothing but main came after `from`: every commit since merges one of main's, and holds
 * exactly what git makes of the two by itself, so nothing was slipped in with the merge. `git` answers
 * `parents(commit)`, `tree(commit)`, `onMain(commit)` and `merged(a, b)`, the tree or null on a conflict.
 */
export function onlyMainSince(from, head, git) {
  for (let at = head; at !== from; ) {
    const [before, other, ...more] = git.parents(at);
    if (!other || more.length || !git.onMain(other) || git.merged(before, other) !== git.tree(at)) return false;
    at = before;
  }
  return true;
}

/**
 * Whether a branch leaves main exactly as it was before the last merge. Not when that merge was
 * itself such a step back: undoing it would bring back, unchecked, what had to go.
 */
export function restoresMain({ head, main, before, beforeThat }) {
  return head === before && main !== beforeThat;
}

/** `3/2/1/0`: findings found, fixed, rejected, deferred, as `finish.sh done` takes them. Or `skipped`. */
export function parseReview(text) {
  if (text === "skipped") return "skipped";
  const m = /^(\d+)\/(\d+)\/(\d+)\/(\d+)$/.exec(text ?? "");
  if (!m) throw new Error(`--review takes found/fixed/rejected/deferred, such as 3/2/1/0, or skipped; got "${text}"`);
  const [found, fixed, rejected, deferred] = m.slice(1).map(Number);
  return { found, fixed, rejected, deferred };
}

const CHECKS = ["pass", "fail"];
const LOOKS = ["same", "better", "not-better"];

/** `caustics=pass/same`: the scene check against main, then the look: the same picture, or what both judges said. */
export function parseScene(text) {
  const [, id, check, look] = /^([\w-]+)=([\w-]+)\/([\w-]+)$/.exec(text ?? "") ?? [];
  if (!id || !CHECKS.includes(check) || !LOOKS.includes(look))
    throw new Error(`--scene takes <id>=${CHECKS.join("|")}/${LOOKS.join("|")}; got "${text}"`);
  return [id, { check, look }];
}

const count = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** The comment that carries a record: a line a person can read, then the record itself, hidden. */
export function renderRecord({ head, review, scenes = {}, tempo = null }) {
  const said = [
    review === "skipped" ? "no review" : `review: ${count(review.found, "finding")}, ${review.fixed} fixed, ${review.rejected} rejected, ${review.deferred} put in an issue`,
    ...Object.entries(scenes).map(([id, s]) => `${id}: scene check ${s.check}, look ${s.look.replace("-", " ")}`),
    ...(tempo ? [`tempo run: ${tempo}`] : []),
  ];
  const json = JSON.stringify({ v: RECORD_VERSION, head, review, scenes, tempo }).replace(/--/g, "-\\u002d");
  return `Checked at ${head.slice(0, 8)} — ${said.join(" · ")}\n\n<!-- ${RECORD_MARK} ${json} -->`;
}

/** The newest record the owner's account left, or null. Comments are GitHub's, oldest first. */
export function newestRecord(comments) {
  for (const c of [...comments].reverse()) {
    if (c.authorAssociation !== "OWNER") continue;
    const json = new RegExp(`<!-- ${RECORD_MARK} (\\{.*\\}) -->`).exec(c.body)?.[1];
    if (!json) continue;
    try {
      const record = JSON.parse(json);
      if (record.v === RECORD_VERSION) return record;
    } catch {
      // edited by hand past reading: the one before it doesn't speak for this commit either
      return null;
    }
  }
  return null;
}

/** What is wrong with GitHub's checks: a required one that never passed, any other that failed or still runs. */
function checksProblem(checks, required) {
  const bad = checks.filter((c) => !["success", "skipped", "neutral"].includes(c.result));
  const passed = (c) => c.result === "success" || (c.result === "skipped" && MAY_SKIP.includes(c.name));
  const missing = required.filter((name) => !checks.some((c) => c.name === name && (passed(c) || bad.includes(c))));
  return [...bad.map((c) => `${c.name}: ${c.result}`), ...missing.map((name) => `${name} never passed`)].join(", ");
}

/** An easy part, or one without code, may go without a review. */
function reviewProblem(record, pr) {
  if (record.review === "skipped") {
    const easy = pr.issues.length > 0 && pr.issues.every((i) => readLabels(i.labels).dif === "low");
    return easy || pr.files.every((f) => NO_CODE.test(f)) ? "" : "nobody reviewed it, and it isn't an easy part";
  }
  const { found, fixed, rejected, deferred } = record.review;
  const open = found - fixed - rejected - deferred;
  return open ? `${count(open, "finding")} of the review still open` : "";
}

/** Every scene it changes has to pass, and so has every other one that was tried. */
function scenesProblem(record, { scenes, shared }) {
  const tried = Object.keys(record.scenes);
  const bad = [...new Set([...scenes, ...tried])].filter((id) => record.scenes[id]?.check !== "pass");
  if (bad.length) return `no pass from the scene check: ${bad.join(", ")}`;
  return shared && !tried.length ? "it changes drawing code that scenes share, and none of them was checked" : "";
}

/**
 * Every rule's answer about a pull request, in the order they are printed: `{ rule, ok, say }`. It
 * may be merged when all are ok. `pr` is what tools/runner-gate.mjs gathers:
 *   state, draft, base, fork, behind, mergeState (GitHub's mergeStateStatus), files,
 *   users (sceneUsers), heard (the files the tempo run reads), record,
 *   recordHolds: only main came after the record's commit (onlyMainSince),
 *   checks [{ name, result }], required [name], issues [{ number, labels }],
 *   installs (changesInstall), excuses (excusesMore), raises (raisesBudget),
 *   restores (restoresMain)
 */
export function judge(pr) {
  const touched = scenesTouched(pr.files, pr.users);
  const record = pr.recordHolds ? pr.record : null;
  // A merge that broke main is taken back at once: what comes back was on main already, so nothing in it is new to check.
  const recorded = (problem) => (pr.restores ? "" : record ? problem(record) : pr.record ? "its record is about an earlier commit" : "no record of it from /finish-changes");
  const owners = [
    ...pr.issues.filter((i) => readLabels(i.labels).human).map((i) => `#${i.number} needs a person`),
    ...pr.files.flatMap((f) => OWNERS_FILES.filter(([path]) => path.test(f)).map(([, what]) => `${f} (${what})`)),
    ...(pr.installs ? ["package.json (what gets installed, or a script that was there)"] : []),
    ...(pr.excuses ? ["check-baseline.json (a finding the checks would let through)"] : []),
    ...(pr.raises ? ["size-budget.json (a page may weigh more)"] : []),
  ];
  const blocked = { DIRTY: "it conflicts with main", BLOCKED: "GitHub's own rules hold it back", UNKNOWN: "GitHub hasn't worked out yet whether it merges: ask again" };
  const heard = pr.files.some((f) => (HEARING.test(f) && !NO_CODE.test(f)) || pr.heard.has(f));
  const disliked = Object.entries(record?.scenes ?? {}).filter(([, s]) => s.look === "not-better").map(([id]) => id);
  const rules = [
    ["open", pr.state !== "OPEN" ? `it is ${pr.state.toLowerCase()}` : pr.draft ? "it is still a draft" : ""],
    ["to main", pr.base === "main" ? "" : `it goes to ${pr.base}: a release is the owner's to merge`],
    ["ours", pr.fork ? "it comes from someone else's copy of the repo" : ""],
    [OWNERS_CALL, owners.join(", ")],
    ["checks", checksProblem(pr.checks, pr.required)],
    ["up to date", pr.behind ? `main has ${count(pr.behind, "commit")} it was not checked with` : ""],
    ["GitHub", blocked[pr.mergeState] ?? ""],
    ["review", recorded((r) => reviewProblem(r, pr))],
    ["scenes", touched.scenes.length || touched.shared || Object.keys(record?.scenes ?? {}).length ? recorded((r) => scenesProblem(r, touched)) : ""],
    ["looks", disliked.length ? `both judges didn't prefer the new ${disliked.join(", ")}` : ""],
    ["hearing", heard ? recorded((r) => (r.tempo === "pass" ? "" : "no passing npm run eval:tempo")) : ""],
  ];
  return rules.map(([rule, problem]) => ({ rule, ok: !problem, say: problem }));
}

/** The week's Monday, 00:00 where the machine is. */
export function weekStart(now) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

const thisWeek = (log, now) => log.filter((e) => Date.parse(e.at) >= weekStart(now));
const tokensOf = (log) => log.reduce((sum, e) => sum + (e.tokens ?? 0), 0);

/** The log's line about what a part took. A session that built several counts each once: `total` is all it has used so far. */
export function spentEntry(log, issue, total, session) {
  const before = session ? (log.findLast((e) => e.session === session)?.total ?? 0) : 0;
  return { issue, tokens: Math.max(0, total - before), ...(session ? { session, total } : {}) };
}

/** Why a part may not be started, or "". */
export function startProblem(labels, log, now, limit = WEEK_TOKENS) {
  const { tok, human } = readLabels(labels);
  if (human) return "it needs a person";
  if (!tok) return "it has no token label, so nothing says whether it fits";
  const spent = tokensOf(thisWeek(log, now));
  const likely = LIKELY_TOKENS[tok];
  return spent + likely > limit ? `${formatTokens(spent)} of the week's ${formatTokens(limit)} tokens are used, and it may take ${formatTokens(likely)}` : "";
}

/**
 * What the week's page needs from the log: the tokens of the week, and the last answer to every pull
 * request, however old: one held back stays held back over a Monday.
 */
export function weekSummary(log, now, limit = WEEK_TOKENS) {
  const answers = new Map(log.filter((e) => e.pr).map((e) => [e.pr, e]));
  return { since: new Date(weekStart(now)).toISOString(), tokens: tokensOf(thisWeek(log, now)), limit, answers };
}
