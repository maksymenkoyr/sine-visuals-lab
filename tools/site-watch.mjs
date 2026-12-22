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
// `--issues` needs `gh` signed in as the workflow's own bot. It only touches
// issues that bot opened: the repo is public, and anyone may open one with
// the same title.

import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { ageStep, askTwice, isAgeTitle, judge, outageStep, outageTitle, VERSION_PATH } from "./siteWatchLib.mjs";

const PUBLIC = "www.sinevisualslab.com";
const INSIDERS = "insiders.sinevisualslab.com";
const BOT = "github-actions[bot]";
const LIMIT_MS = 10_000;
const RETRY_MS = 60_000;

const { values: opts } = parseArgs({ options: { issues: { type: "boolean" }, home: { type: "string", default: "/" } } });

async function ask(address) {
  let answer;
  try {
    const res = await fetch(new URL(address.path, `https://${address.host}`), { signal: AbortSignal.timeout(LIMIT_MS) });
    answer = { status: res.status, body: await res.text() };
  } catch (err) {
    answer = { error: err.name === "TimeoutError" ? `gave no answer in ${LIMIT_MS / 1000} seconds` : `didn't connect (${err.cause?.code ?? err.message})` };
  }
  return judge(address, answer, Date.now());
}

const gh = (...args) => execFileSync("gh", args, { encoding: "utf8" });

function act(step) {
  if (step.do === "open") gh("issue", "create", "--title", step.title, "--body", step.body, ...step.labels.flatMap((l) => ["--label", l]));
  else if (step.do === "comment") gh("issue", "comment", String(step.number), "--body", step.body);
  else if (step.do === "close") gh("issue", "close", String(step.number), "--comment", step.body);
  if (step.do !== "nothing") console.log(`${step.do}: ${step.title ?? `#${step.number}`}`);
}

const addresses = [PUBLIC, INSIDERS].flatMap((host) => [opts.home, VERSION_PATH].map((path) => ({ host, path })));
const lines = await askTwice(addresses, ask, () => sleep(RETRY_MS));
for (const line of lines) console.log(JSON.stringify(line));

if (opts.issues) {
  const open = JSON.parse(gh("api", "repos/{owner}/{repo}/issues?state=open&labels=area%3A%20online&per_page=100")).filter((i) => i.user.login === BOT);
  const now = Date.now();
  for (const host of [PUBLIC, INSIDERS]) {
    act(outageStep(host, lines.filter((l) => l.site === host), open.find((i) => i.title === outageTitle(host)), now));
  }
  act(ageStep(lines.find((l) => l.site === PUBLIC && l.path === VERSION_PATH), open.find((i) => isAgeTitle(i.title))));
}
