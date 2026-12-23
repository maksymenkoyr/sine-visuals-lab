#!/usr/bin/env node
// Says whether a finished pull request may be merged with nobody looking at
// it, and whether the next part still fits the week. It only answers: merging
// and starting are up to whoever asked.
//
//   node tools/runner-gate.mjs start 475        # may this part be started this week?
//   node tools/runner-gate.mjs record 900 --review 3/2/1/0 --scene caustics=pass/better --tempo pass
//   node tools/runner-gate.mjs ask 900          # yes or no, with a line for every rule that says no
//   node tools/runner-gate.mjs spent 475 --tokens session   # what the part took (difficulty.mjs's --tokens)
//   node tools/runner-gate.mjs week             # the week so far as JSON, for its page
//
// `start` and `ask` exit 1 on a no. The rules, the week's limit and what a
// record is are in runnerGateLib.mjs; /finish-changes runs `record` at its end
// (.claude/finish-changes-extras.md), on the commit it pushed.
//
// `ask` and `spent` add a line to tools/.cache/runner/log.jsonl in the main
// checkout, so every worktree counts towards the same week.

import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { judge, newestRecord, parseReview, parseScene, renderRecord, sceneIds, startProblem, weekSummary } from "./runnerGateLib.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const run = (command, args, input) => execFileSync(command, args, { encoding: "utf8", input, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "inherit"], maxBuffer: 64 * 1024 * 1024 }).trim();
const gh = (...args) => run("gh", args);
const lines = (text) => text.split("\n").filter(Boolean);

const LOG = join(run("git", ["-C", HERE, "rev-parse", "--path-format=absolute", "--git-common-dir"]), "..", "tools", ".cache", "runner", "log.jsonl");
const readLog = () => (existsSync(LOG) ? lines(readFileSync(LOG, "utf8")).map((l) => JSON.parse(l)) : []);
function addToLog(entry) {
  mkdirSync(dirname(LOG), { recursive: true });
  appendFileSync(LOG, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
}

const labelsOf = (issue) => lines(gh("issue", "view", String(issue), "--json", "labels", "--jq", ".labels[].name"));

/** Everything runnerGateLib.mjs's `judge` wants to know about a pull request. */
function gather(number) {
  const pr = JSON.parse(
    gh("pr", "view", number, "--json", "title,state,isDraft,baseRefName,headRefOid,isCrossRepository,closingIssuesReferences,statusCheckRollup,mergeStateStatus,comments"),
  );
  const api = (path, jq) => lines(gh("api", "--paginate", `repos/{owner}/{repo}/${path}`, "--jq", jq));
  const { baseRefName: base, headRefOid: head } = pr;
  const treeOf = (commit) => api(`commits/${commit}`, ".commit.tree.sha")[0];
  const [beforeLastMerge] = api(`commits/${base}`, ".parents[0].sha");
  return {
    title: pr.title,
    state: pr.state,
    draft: pr.isDraft,
    base,
    fork: pr.isCrossRepository,
    behind: Number(api(`compare/${base}...${head}`, ".behind_by")[0]),
    mergeState: pr.mergeStateStatus,
    files: api(`pulls/${number}/files`, ".[] | .filename, (.previous_filename // empty)"),
    sceneIds: sceneIds(api(`contents/src/render/scenes?ref=${head}`, '.[] | .name + (if .type == "dir" then "/" else "" end)')),
    // `gh pr update-branch` commits as web-flow and stops at a conflict, so such a merge adds nothing but main.
    commits: api(`pulls/${number}/commits`, '.[] | [.sha, .committer.login == "web-flow" and (.parents | length) > 1] | @tsv')
      .map((l) => l.split("\t"))
      .map(([sha, fromMain]) => ({ sha, fromMain: fromMain === "true" })),
    // A status (the licence check) has a context and a state where a check has a name and a conclusion.
    checks: pr.statusCheckRollup.map((c) => ({ name: c.name ?? c.context, result: (c.conclusion || c.state || c.status).toLowerCase() })),
    required: base === "main" ? api("branches/main/protection/required_status_checks", ".contexts[]") : [],
    issues: pr.closingIssuesReferences.map((i) => ({ number: i.number, labels: labelsOf(i.number) })),
    record: newestRecord(pr.comments),
    restores: treeOf(head) === treeOf(beforeLastMerge),
  };
}

function ask(number) {
  const pr = gather(number);
  const no = judge(pr).flatMap(({ rule, ok, say }) => (ok ? [] : [{ rule, say }]));
  addToLog({ pr: Number(number), title: pr.title, merge: !no.length, no });
  console.log(no.length ? `no: #${number} stays open` : `yes: #${number} may be merged`);
  for (const { rule, say } of no) console.log(`  ${rule}: ${say}`);
  return !no.length;
}

function record(number, opts) {
  if (!opts.review) throw new Error("record needs --review found/fixed/rejected/deferred, or --review skipped");
  const git = (...args) => run("git", args);
  if (git("status", "--porcelain")) throw new Error("this checkout holds changes that aren't committed, so its checks were about something else");
  const head = git("rev-parse", "HEAD");
  const pushed = gh("pr", "view", number, "--json", "headRefOid", "--jq", ".headRefOid");
  if (head !== pushed) throw new Error(`#${number} is at ${pushed.slice(0, 8)} and this checkout at ${head.slice(0, 8)}: run it where the checks ran, once that commit is pushed`);
  const body = renderRecord({ head, review: parseReview(opts.review), scenes: Object.fromEntries((opts.scene ?? []).map(parseScene)), tempo: opts.tempo ?? null });
  run("gh", ["pr", "comment", number, "--body-file", "-"], body);
  console.log(body.split("\n")[0]);
}

function start(issue) {
  const problem = startProblem(labelsOf(issue), readLog(), Date.now());
  console.log(problem ? `no: #${issue} waits, ${problem}` : `yes: #${issue} may start`);
  return !problem;
}

function spent(issue, opts) {
  const said = run(process.execPath, [join(HERE, "difficulty.mjs"), "tokens", opts.tokens ?? "session"]);
  addToLog({ issue: Number(issue), tokens: Number.parseInt(said, 10) });
  console.log(`#${issue}: ${said}`);
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { review: { type: "string" }, scene: { type: "string", multiple: true }, tempo: { type: "string" }, tokens: { type: "string" } },
});
const [command, number] = positionals;
const commands = { start, record, ask, spent, week: () => console.log(JSON.stringify(weekSummary(readLog(), Date.now()), null, 2)) };
try {
  if (!commands[command] || (command !== "week" && !/^\d+$/.test(number ?? ""))) throw new Error("usage: node tools/runner-gate.mjs start|record|ask|spent <number>, or week");
  if (commands[command](number, values) === false) process.exitCode = 1;
} catch (err) {
  console.error(`runner-gate: ${err.message}`);
  process.exitCode = 2;
}
