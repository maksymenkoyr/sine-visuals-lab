// The decisions behind tools/site-watch.mjs: what counts as a site being down
// or old, and what its issue says. Nothing here touches the network or GitHub,
// so tests/siteWatch.test.ts can play a whole outage through.

export const VERSION_PATH = "/version.json";
/** Releases are planned every two weeks, so a build this old means one was missed. */
export const OLD_DAYS = 21;
/** How long an open issue stays quiet while its site is still down. */
export const COMMENT_EVERY_H = 6;
/** How long a person who closes an outage issue by hand hears no more about that site. */
export const HUSH_DAYS = 1;

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const NOTHING = { do: "nothing" };

/**
 * What one answer says about its address. `problem` is what is wrong, in words that follow the
 * path in a sentence, or null. Only the version file carries the build's version and age.
 */
export function judge({ host, path }, { status = null, body = "", error = null }, now) {
  const line = { site: host, path, status, version: null, ageDays: null, problem: null };
  if (error) return { ...line, problem: error };
  if (status !== 200) return { ...line, problem: `answered ${status}` };
  if (path !== VERSION_PATH) return line;
  try {
    const { version, builtAt } = JSON.parse(body);
    const ageDays = Math.floor((now - Date.parse(builtAt)) / DAY);
    if (!version || Number.isNaN(ageDays)) throw new Error("not the version file");
    return { ...line, version, ageDays };
  } catch {
    return { ...line, problem: "answered with something other than the version file" };
  }
}

/** Asks for every address, then once more, after `wait`, for those that failed. */
export async function askTwice(addresses, ask, wait) {
  const first = await Promise.all(addresses.map(async (address) => ({ address, line: await ask(address) })));
  if (first.some(({ line }) => line.problem)) await wait();
  return Promise.all(first.map(({ address, line }) => (line.problem ? ask(address) : line)));
}

export function span(ms) {
  if (ms < 90 * MIN) return `${Math.max(1, Math.round(ms / MIN))} min`;
  if (ms < 2 * DAY) return `${Math.round(ms / HOUR)} hours`;
  return `${Math.round(ms / DAY)} days`;
}

/** What the age issue is about, as an outage's is its host. */
export const AGE = "age";
/** Hidden in an issue's text, so it is still found once a person has renamed or relabelled it. */
export const mark = (about) => `<!-- site-watch: ${about} -->`;
/** The newest issue about it, open or closed, from GitHub's list (newest first). */
export const newest = (issues, about) => issues.find((i) => i.body?.includes(mark(about)));

const isOpen = (issue) => issue?.state === "open";
const hushed = (issue, days, now) => issue?.state === "closed" && issue.closed_by?.type === "User" && now - Date.parse(issue.closed_at) < days * DAY;

/**
 * What to do about a site's outage issue. `lines` are the site's answers after askTwice, `last` its
 * newest issue as GitHub's API gives it, or undefined when it never had one.
 */
export function outageStep(host, lines, last, now) {
  const failing = lines.filter((l) => l.problem);
  if (!failing.length) {
    if (!isOpen(last)) return NOTHING;
    return { do: "close", number: last.number, body: `It answers again, after about ${span(now - Date.parse(last.created_at))}.` };
  }
  if (hushed(last, HUSH_DAYS, now)) return NOTHING;
  const what = failing.map((l) => `- \`https://${host}${l.path}\` ${l.problem}`).join("\n");
  if (!isOpen(last)) {
    return {
      do: "open",
      title: `Site down: ${host}`,
      // Not `bug`: with `high priority` that holds a release back, and a release may be what ends the outage.
      labels: ["high priority", "low dif", "<100K tok", "area: online", "human"],
      body: `Two checks a minute apart failed:

${what}

Where to look first:

- **429**: the day's free server requests are used up. They come back at 00:00 UTC.
- **500 and up**: the last deploy, in this repo's Actions tab.
- **No answer at all**: the domain, its DNS or its certificate.

\`.github/workflows/uptime.yml\` opened this, and closes it when the site answers again. Closed by hand, it stays quiet for ${span(HUSH_DAYS * DAY)}.

${mark(host)}`,
    };
  }
  if (now - Date.parse(last.updated_at) < COMMENT_EVERY_H * HOUR) return NOTHING;
  return { do: "comment", number: last.number, body: `Still down after ${span(now - Date.parse(last.created_at))}:\n\n${what}` };
}

/**
 * What to do about the issue saying the public build is old. A version file that didn't answer
 * leaves it alone: the outage issue covers that.
 */
export function ageStep({ version, ageDays }, last, now) {
  if (ageDays === null) return NOTHING;
  if (ageDays <= OLD_DAYS) {
    return isOpen(last) ? { do: "close", number: last.number, body: `Released: the public site now runs ${version}.` } : NOTHING;
  }
  if (isOpen(last) || hushed(last, OLD_DAYS, now)) return NOTHING;
  return {
    do: "open",
    title: `The public site is ${ageDays} days old`,
    labels: ["area: online", "low dif", "<1M tok", "human"],
    body: `It still runs ${version}, while \`main\` has moved on. \`/release\` writes the notes and opens the pull request; the owner merges it.

\`.github/workflows/uptime.yml\` opens this when the build is more than ${OLD_DAYS} days old, and closes it after the next release. Closed by hand, it stays quiet for ${OLD_DAYS} more days.

${mark(AGE)}`,
  };
}
