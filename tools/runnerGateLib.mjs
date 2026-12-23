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

/** Files whose change is the owner's call, however good its checks are. */
const OWNERS_FILES = [
  [/^(LICENSE|CLA\.md|PRIVACY\.md)$/, "what people agree to"],
  [/^\.github\//, "a workflow, which runs with the repository's keys"],
  [/^src\/render\/scenes\/private\//, "a paid scene"],
];

/** Drawing code more than one scene uses: a record names the scenes it was tried on. */
const SHARED_DRAWING = /^src\/render\/(?!scenes\/)/;
const SCENE_FILE = /^src\/render\/scenes\/([^/]+)/;
const HEARING = /^src\/audio\//;
const NO_CODE = /\.(md|txt|png|jpe?g|webp|svg)$/;

/** The scene ids among a tree's files: every `<id>.card.ts` and `<id>/`. */
export function sceneIds(names) {
  return names.flatMap((n) => (n.endsWith(".card.ts") ? [n.slice(0, -".card.ts".length)] : n.endsWith("/") ? [n.slice(0, -1)] : []));
}

/**
 * The scenes whose own files are in `files`. A helper beside the scene files belongs to the longest
 * id it starts with (`physarum2Sort.ts` to `physarum2`); one that fits none is shared.
 */
export function scenesTouched(files, ids) {
  const scenes = new Set();
  let shared = false;
  for (const f of files) {
    if (NO_CODE.test(f)) continue;
    const name = SCENE_FILE.exec(f)?.[1];
    if (name) {
      const stem = posix.parse(name).name.replace(/\.card$/, "");
      const id = ids.filter((i) => stem === i || (stem.startsWith(i) && /[A-Z]/.test(stem[i.length]))).sort((a, b) => b.length - a.length)[0];
      if (id) scenes.add(id);
      else shared = true;
    } else if (SHARED_DRAWING.test(f)) shared = true;
  }
  return { scenes: [...scenes].sort(), shared };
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

const isBad = (result) => !["success", "skipped", "neutral"].includes(result);

/** Whether a record still speaks for the branch: nothing came after its commit but main, merged in by GitHub's own button. */
function holds(record, commits) {
  const at = commits.findIndex((c) => c.sha === record?.head);
  return at >= 0 && commits.slice(at + 1).every((c) => c.fromMain);
}

/** What is wrong with GitHub's checks: a required one that never passed, any other that failed or still runs. */
function checksProblem(checks, required) {
  const bad = checks.filter((c) => isBad(c.result)).map((c) => `${c.name}: ${c.result}`);
  const missing = required.filter((name) => !checks.some((c) => c.name === name && (c.result === "success" || isBad(c.result)))).map((name) => `${name} never ran`);
  return [...bad, ...missing].join(", ");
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

function scenesProblem(record, { scenes, shared }) {
  const unchecked = scenes.filter((id) => record.scenes[id]?.check !== "pass");
  if (unchecked.length) return `no pass from the scene check: ${unchecked.join(", ")}`;
  return shared && !Object.keys(record.scenes).length ? "it changes drawing code that scenes share, and none of them was checked" : "";
}

/**
 * Every rule's answer about a pull request, in the order they are printed: `{ rule, ok, say }`. It
 * may be merged when all are ok. `pr` is what tools/runner-gate.mjs gathers:
 *   state, draft, base, fork, behind, mergeState (GitHub's mergeStateStatus), files, sceneIds, record,
 *   commits [{ sha, fromMain }], checks [{ name, result }], required [name], issues [{ number, labels }],
 *   restores: it leaves main exactly as it was before the last merge
 */
export function judge(pr) {
  const touched = scenesTouched(pr.files, pr.sceneIds);
  const record = holds(pr.record, pr.commits) ? pr.record : null;
  // A merge that broke main is taken back at once: what comes back was on main already, so nothing in it is new to check.
  const recorded = (problem) => (pr.restores ? "" : record ? problem(record) : pr.record ? "its record is about an earlier commit" : "no record of it from /finish-changes");
  const person = pr.issues.filter((i) => readLabels(i.labels).human).map((i) => `#${i.number}`);
  const owners = pr.files.flatMap((f) => OWNERS_FILES.filter(([path]) => path.test(f)).map(([, what]) => `${f} (${what})`));
  const blocked = { DIRTY: "it conflicts with main", BLOCKED: "GitHub's own rules hold it back", UNKNOWN: "GitHub hasn't worked out yet whether it merges: ask again" };
  const rules = [
    ["open", pr.state !== "OPEN" ? `it is ${pr.state.toLowerCase()}` : pr.draft ? "it is still a draft" : ""],
    ["to main", pr.base === "main" ? "" : `it goes to ${pr.base}: a release is the owner's to merge`],
    ["ours", pr.fork ? "it comes from someone else's copy of the repo" : ""],
    ["the owner's call", [...(person.length ? [`${person.join(", ")} needs a person`] : []), ...owners].join(", ")],
    ["checks", checksProblem(pr.checks, pr.required)],
    ["up to date", pr.behind ? `main has ${count(pr.behind, "commit")} it was not checked with` : ""],
    ["GitHub", blocked[pr.mergeState] ?? ""],
    ["review", recorded((r) => reviewProblem(r, pr))],
    ["scenes", touched.scenes.length || touched.shared ? recorded((r) => scenesProblem(r, touched)) : ""],
    ["looks", record ? Object.entries(record.scenes).filter(([, s]) => s.look === "not-better").map(([id]) => `both judges didn't prefer the new ${id}`).join(", ") : ""],
    ["hearing", pr.files.some((f) => HEARING.test(f)) ? recorded((r) => (r.tempo === "pass" ? "" : "no passing npm run eval:tempo")) : ""],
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

/** Why a part may not be started, or "". */
export function startProblem(labels, log, now, limit = WEEK_TOKENS) {
  const { tok, human } = readLabels(labels);
  if (human) return "it needs a person";
  if (!tok) return "it has no token label, so nothing says whether it fits";
  const spent = tokensOf(thisWeek(log, now));
  const likely = LIKELY_TOKENS[tok];
  return spent + likely > limit ? `${formatTokens(spent)} of the week's ${formatTokens(limit)} tokens are used, and it may take ${formatTokens(likely)}` : "";
}

/** What the week's page needs, from the log: the parts merged, the ones refused and why, and the tokens. */
export function weekSummary(log, now, limit = WEEK_TOKENS) {
  const week = thisWeek(log, now);
  const last = new Map(week.filter((e) => e.pr).map((e) => [e.pr, e]));
  return {
    since: new Date(weekStart(now)).toISOString(),
    tokens: tokensOf(week),
    limit,
    yes: [...last.values()].filter((e) => e.merge),
    no: [...last.values()].filter((e) => !e.merge),
  };
}
