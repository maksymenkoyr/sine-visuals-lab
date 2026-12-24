#!/usr/bin/env node
// Checks that both live sites answer, and keeps one GitHub issue per problem
// up to date: a site that is down, or a public build that has grown old.
//
//   node tools/site-watch.mjs                       # prints one JSON line per address
//   node tools/site-watch.mjs --issues              # also opens, comments on and closes the issues
//   node tools/site-watch.mjs --home /no-such-page  # a made-up failure, to test the alarm
//
// .github/workflows/uptime.yml runs it every half hour. siteWatchLib.mjs
// decides what counts as down or old, and what the issues say.
//
// Both the home page and version.json are asked for because they can fail
// apart: on 22 December 2026 the page answered 429 all day, its server
// requests used up, while the file, served without the server, answered 200.
//
// `--issues` needs `gh` signed in as the workflow's own bot. It only looks at
// issues that bot opened: the repo is public, and anyone may open one that
// carries the same mark (siteWatchLib.mjs's `mark`).

import { execFile, execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs, promisify } from "node:util";
import { AGE, ageStep, askTwice, BLIND, blindStep, judge, newest, outageStep, VERSION_PATH } from "./siteWatchLib.mjs";

const PUBLIC = "www.sinevisualslab.com";
const INSIDERS = "insiders.sinevisualslab.com";
const BOT = "github-actions[bot]";
const NAME = "sine-visuals-lab-uptime (+https://github.com/maksymenkoyr/sine-visuals-lab)";
const LIMIT_S = 10;
const CURL_TIMED_OUT = 28;
const RETRY_MS = 60_000;

const { values: opts } = parseArgs({ options: { issues: { type: "boolean" }, home: { type: "string", default: "/" } } });

// With curl, because Cloudflare's bot check answers Node's own fetch from GitHub's machines with a
// 403 on every address, whatever name it gives.
async function ask(address) {
  const url = new URL(address.path, `https://${address.host}`).href;
  let answer;
  try {
    const { stdout } = await promisify(execFile)("curl", [
      ...["--silent", "--show-error", "--location", "--user-agent", NAME, "--max-time", String(LIMIT_S)],
      ...["--write-out", "\n%{http_code} %header{cf-mitigated}", url],
    ]);
    const end = stdout.lastIndexOf("\n");
    const [status, mitigated] = stdout.slice(end + 1).split(" ");
    answer = { status: Number(status), body: stdout.slice(0, end), refused: mitigated === "challenge" };
  } catch (err) {
    answer = { error: err.code === CURL_TIMED_OUT ? `gave no answer in ${LIMIT_S} seconds` : `didn't connect (${(err.stderr || err.message).trim()})` };
  }
  return judge(address, answer, Date.now());
}

const gh = (...args) => execFileSync("gh", args, { encoding: "utf8" });

const COMMANDS = {
  open: (s) => [["issue", "create", "--title", s.title, "--body", s.body, ...s.labels.flatMap((l) => ["--label", l])]],
  comment: (s) => [["issue", "comment", String(s.number), "--body", s.body]],
  // Not `close --comment`: a close that fails must not leave a comment that says it is over.
  close: (s) => [["issue", "close", String(s.number)], ["issue", "comment", String(s.number), "--body", s.body]],
};

/** Carries a step out. One that fails turns the run red and never holds up the steps after it. */
function act(step) {
  if (step.do === "nothing") return;
  const name = `${step.do} ${step.title ?? `#${step.number}`}`;
  try {
    for (const command of COMMANDS[step.do](step)) gh(...command);
    console.log(name);
  } catch (err) {
    process.exitCode = 1;
    console.error(`failed: ${name}`);
    // A label someone renamed must not keep an alarm from going off.
    if (step.do === "open" && step.labels.length) act({ ...step, labels: [] });
  }
}

const addresses = [PUBLIC, INSIDERS].flatMap((host) => [opts.home, VERSION_PATH].map((path) => ({ host, path })));
const lines = await askTwice(addresses, ask, () => sleep(RETRY_MS));
for (const line of lines) console.log(JSON.stringify(line));

if (opts.issues) {
  const issues = JSON.parse(gh("api", `repos/{owner}/{repo}/issues?state=all&creator=${encodeURIComponent(BOT)}&per_page=100`));
  const now = Date.now();
  for (const host of [PUBLIC, INSIDERS]) act(outageStep(host, lines.filter((l) => l.site === host), newest(issues, host), now));
  act(blindStep(lines, newest(issues, BLIND), now));
  act(ageStep(lines.find((l) => l.site === PUBLIC && l.path === VERSION_PATH), newest(issues, AGE), now));
}
