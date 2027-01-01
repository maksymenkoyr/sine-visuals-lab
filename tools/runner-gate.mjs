#!/usr/bin/env node
// Says whether a finished pull request may be merged with nobody looking at
// it, and whether the next part still fits the week. It only answers: merging
// and starting are up to whoever asked.
//
//   node tools/runner-gate.mjs start 475        # may this part be started this week?
//   node tools/runner-gate.mjs record 900 --review 3/2/1/0 --scene caustics=pass/better --tempo pass
//   node tools/runner-gate.mjs ask 900          # no, with a line for every rule that says so, or yes and the merge
//   node tools/runner-gate.mjs spent 475        # what the part took: this session since its last part, or --tokens 3.2M
//   node tools/runner-gate.mjs week out/        # the week so far as a page with its pictures (runnerWeekLib.mjs)
//
// `start` and `ask` exit 1 on a no. The rules, the week's limit and what a
// record is are in runnerGateLib.mjs; /finish-changes runs `record` at its end
// (.claude/finish-changes-extras.md), on the commit it pushed.
//
// `ask` is about one commit, the one it names: merge with the command it prints,
// which GitHub refuses once anything newer was pushed. It fetches that commit
// and reads it with git, and never checks it out or runs anything from it.
//
// `ask` and `spent` add a line to tools/.cache/runner/log.jsonl in the main
// checkout, so every worktree counts towards the same week.

import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { formatTokens } from "./difficultyLib.mjs";
import {
  changesInstall,
  excusesMore,
  importGraph,
  judge,
  newestRecord,
  onlyMainSince,
  OWNERS_CALL,
  parseReview,
  parseScene,
  raisesBudget,
  reached,
  renderRecord,
  restoresMain,
  SCENES_DIR,
  sceneUsers,
  spentEntry,
  startProblem,
  weekSummary,
} from "./runnerGateLib.mjs";
import { gist, pictureOf, weekPage } from "./runnerWeekLib.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const run = (command, args, input) => execFileSync(command, args, { encoding: "utf8", input, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "inherit"], maxBuffer: 64 * 1024 * 1024 }).trim();
const gh = (...args) => run("gh", args);
const git = (...args) => run("git", args);
/** Whether git says yes, by its exit code. */
const gitSays = (...args) => spawnSync("git", args, { stdio: "ignore" }).status === 0;
const lines = (text) => text.split("\n").filter(Boolean);

const LOG = join(run("git", ["-C", HERE, "rev-parse", "--path-format=absolute", "--git-common-dir"]), "..", "tools", ".cache", "runner", "log.jsonl");
const readLog = () => (existsSync(LOG) ? lines(readFileSync(LOG, "utf8")).map((l) => JSON.parse(l)) : []);
function addToLog(entry) {
  mkdirSync(dirname(LOG), { recursive: true });
  appendFileSync(LOG, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
}

const labelsOf = (issue) => lines(gh("issue", "view", String(issue), "--json", "labels", "--jq", ".labels[].name"));

// Without -z git puts a file name with an accent or a quote in it into quotes, and no rule would know it any more.
const NUL = "\0";

/** The lines that match in a commit, each with its file. */
const grepAt = (commit, pattern, ...paths) =>
  lines(git("grep", "-z", "-E", pattern, commit, "--", ...paths)).map((l) => {
    const [file, code] = l.slice(commit.length + 1).split(NUL);
    return { file, code };
  });

/** Each scene's id and its card, in a commit. */
const cardsAt = (commit) =>
  grepAt(commit, '^[[:space:]]*id: "', `${SCENES_DIR}*.card.ts`, `${SCENES_DIR}*/card.ts`).map(({ file, code }) => ({ file, id: /"([^"]+)"/.exec(code)[1] }));

/** Every import between the repo's own files, in a commit. */
const importsAt = (commit) => importGraph(grepAt(commit, '(from|import)[[:space:]]*\\(?[[:space:]]*"\\.{1,2}/', "*.ts", "*.mjs"));

/** What runnerGateLib.mjs's onlyMainSince asks about commits. */
const history = (main) => ({
  parents: (commit) => git("rev-list", "--parents", "-n", "1", commit).split(" ").slice(1),
  tree: (commit) => git("rev-parse", `${commit}^{tree}`),
  onMain: (commit) => gitSays("merge-base", "--is-ancestor", commit, main),
  merged(a, b) {
    const { status, stdout } = spawnSync("git", ["merge-tree", "--write-tree", a, b], { encoding: "utf8" });
    return status === 0 ? stdout.trim() : null;
  },
});

/** Everything runnerGateLib.mjs's `judge` wants to know about a pull request, and the commit it is about. */
function gather(number) {
  const pr = JSON.parse(
    gh("pr", "view", number, "--json", "title,state,isDraft,baseRefName,headRefOid,isCrossRepository,closingIssuesReferences,statusCheckRollup,mergeStateStatus,comments"),
  );
  const { baseRefName: base, headRefOid: head } = pr;
  git("fetch", "--quiet", "origin", "main", `pull/${number}/head`);
  // The first of the two just fetched. `origin/main` would do too, but only where a fetch is set up to update it.
  const main = git("rev-parse", "FETCH_HEAD");
  const { tree, ...rest } = history(main);
  const before = git("merge-base", main, head);
  const both = (path) => [before, head].map((commit) => JSON.parse(git("show", `${commit}:${path}`)));
  const imports = importsAt(head);
  const record = newestRecord(pr.comments);
  return {
    title: pr.title,
    head,
    state: pr.state,
    draft: pr.isDraft,
    base,
    fork: pr.isCrossRepository,
    behind: Number(git("rev-list", "--count", `${head}..${main}`)),
    mergeState: pr.mergeStateStatus,
    // Without renames, so a moved file counts at both its places.
    files: git("diff", "-z", "--name-only", "--no-renames", before, head).split(NUL).filter(Boolean),
    users: sceneUsers(imports, cardsAt(head)),
    heard: reached(imports, "tests/tempoEval.test.ts"),
    // A status (the licence check) has a context and a state where a check has a name and a conclusion.
    checks: pr.statusCheckRollup.map((c) => ({ name: c.name ?? c.context, result: (c.conclusion || c.state || c.status).toLowerCase() })),
    required: base === "main" ? lines(gh("api", "repos/{owner}/{repo}/branches/main/protection/required_status_checks", "--jq", ".contexts[]")) : [],
    issues: pr.closingIssuesReferences.map((i) => ({ number: i.number, labels: labelsOf(i.number) })),
    record,
    recordHolds: record !== null && gitSays("merge-base", "--is-ancestor", record.head, head) && onlyMainSince(record.head, head, { tree, ...rest }),
    installs: changesInstall(...both("package.json")),
    excuses: excusesMore(...both("check-baseline.json")),
    raises: raisesBudget(...both("size-budget.json")),
    restores: restoresMain({ head: tree(head), main: tree(main), before: tree(`${main}~1`), beforeThat: tree(`${main}~2`) }),
  };
}

function ask(number) {
  const pr = gather(number);
  const no = judge(pr).flatMap(({ rule, ok, say }) => (ok ? [] : [{ rule, say }]));
  addToLog({ pr: Number(number), title: pr.title, head: pr.head, merge: !no.length, no });
  console.log(no.length ? `no: #${number} stays open at ${pr.head.slice(0, 8)}` : `yes: gh pr merge ${number} --merge --match-head-commit ${pr.head}`);
  for (const { rule, say } of no) console.log(`  ${rule}: ${say}`);
  return !no.length;
}

function record(number, opts) {
  if (!opts.review) throw new Error("record needs --review found/fixed/rejected/deferred, or --review skipped");
  if (git("status", "--porcelain")) throw new Error("this checkout holds changes that aren't committed, so its checks were about something else");
  const head = git("rev-parse", "HEAD");
  const pushed = gh("pr", "view", number, "--json", "headRefOid", "--jq", ".headRefOid");
  if (head !== pushed) throw new Error(`#${number} is at ${pushed.slice(0, 8)} and this checkout at ${head.slice(0, 8)}: run it where the checks ran, once that commit is pushed`);
  const scenes = Object.fromEntries((opts.scene ?? []).map(parseScene));
  // The comment is public, so a paid scene's name must not reach it either.
  const ids = new Set(cardsAt(head).map((c) => c.id));
  if (!Object.keys(scenes).every((id) => ids.has(id))) throw new Error(`--scene takes one of: ${[...ids].sort().join(", ")}`);
  const body = renderRecord({ head, review: parseReview(opts.review), scenes, tempo: opts.tempo ?? null });
  run("gh", ["pr", "comment", number, "--body-file", "-"], body);
  console.log(body.split("\n")[0]);
}

function start(issue) {
  const problem = startProblem(labelsOf(issue), readLog(), Date.now());
  console.log(problem ? `no: #${issue} waits, ${problem}` : `yes: #${issue} may start`);
  return !problem;
}

function spent(issue, { tokens = "session" }) {
  const said = run(process.execPath, [join(HERE, "difficulty.mjs"), "tokens", tokens]);
  const entry = spentEntry(readLog(), Number(issue), Number.parseInt(said, 10), tokens === "session" ? process.env.CLAUDE_CODE_SESSION_ID : undefined);
  addToLog(entry);
  console.log(`#${issue}: ${formatTokens(entry.tokens)} tokens${entry.total > entry.tokens ? `, of the session's ${formatTokens(entry.total)}` : ""}`);
}

/** Writes the week's page and its pictures to a folder. */
async function week(folder) {
  const { since, tokens, limit, answers } = weekSummary(readLog(), Date.now());
  const repo = gh("repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner");
  const pulls = (...args) => JSON.parse(gh("pr", "list", "--limit", "200", "--json", "number,title,url,body,baseRefName,headRefOid", ...args));
  // Not the `human` label: that says a person is needed at some point. This one, which /handoff-auto
  // puts on, says that a question waits in the comments.
  const asked = JSON.parse(gh("issue", "list", "--limit", "200", "--label", "needs-user", "--json", "number,title,url,comments"));
  const open = pulls("--state", "open");
  const refused = open.flatMap((pr) => {
    const { merge = true, no } = answers.get(pr.number) ?? {};
    return merge ? [] : [{ ...pr, say: no.map((n) => n.say).join("; "), owner: no.some((n) => n.rule === OWNERS_CALL) }];
  });
  mkdirSync(join(folder, "img"), { recursive: true });
  const merged = await Promise.all(
    pulls("--state", "merged", "--base", "main", "--search", `merged:>=${since} sort:updated-desc`).map(async ({ body, ...pr }) => {
      const answer = answers.get(pr.number);
      const change = { ...pr, say: gist(body), passed: answer?.merge === true && answer.head === pr.headRefOid };
      const picture = pictureOf(body, repo);
      const file = picture && (await fetch(picture.url));
      if (!file?.ok) return change;
      const img = `img/${pr.number}${extname(new URL(picture.url).pathname)}`;
      writeFileSync(join(folder, img), Buffer.from(await file.arrayBuffer()));
      return { ...change, img, alt: picture.alt };
    }),
  );
  const waiting = [
    ...open.filter((pr) => pr.baseRefName === "production").map((pr) => ({ ...pr, say: "A release, yours to merge" })),
    ...refused.filter((pr) => pr.owner),
    ...asked.map((i) => ({ ...i, say: gist(i.comments.at(-1)?.body ?? "") })),
  ];
  const held = refused.filter((pr) => !pr.owner);
  writeFileSync(join(folder, "index.html"), weekPage({ since: new Date(since), merged, held, waiting, tokens, limit }));
  console.log(`${join(folder, "index.html")}: ${merged.length} merged, ${held.length} held back, ${waiting.length} waiting for the owner`);
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { review: { type: "string" }, scene: { type: "string", multiple: true }, tempo: { type: "string" }, tokens: { type: "string" } },
});
const [command, number] = positionals;
const commands = { start, record, ask, spent, week };
try {
  if (!commands[command] || !(command === "week" ? number : /^\d+$/.test(number ?? ""))) throw new Error("usage: node tools/runner-gate.mjs start|record|ask|spent <number>, or week <folder>");
  if ((await commands[command](number, values)) === false) process.exitCode = 1;
} catch (err) {
  console.error(`runner-gate: ${err.message}`);
  process.exitCode = 2;
}
