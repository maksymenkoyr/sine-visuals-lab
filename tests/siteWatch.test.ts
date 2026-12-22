import { describe, expect, it } from "vitest";
import {
  ageStep,
  askTwice,
  COMMENT_EVERY_H,
  isAgeTitle,
  judge,
  OLD_DAYS,
  outageStep,
  outageTitle,
  span,
  VERSION_PATH,
  type Address,
  type Answer,
  type OpenIssue,
} from "../tools/siteWatchLib.mjs";

const HOST = "www.example.com";
const NOW = Date.parse("2026-12-22T12:00:00Z");
const HOUR = 3_600_000;
const HOME: Address = { host: HOST, path: "/" };
const VERSION: Address = { host: HOST, path: VERSION_PATH };
const versionFile = (builtAt: string): Answer => ({ status: 200, body: JSON.stringify({ version: "0.2.0", builtAt }) });
const issue = (created: number, updated = created): OpenIssue => ({
  number: 7,
  created_at: new Date(created).toISOString(),
  updated_at: new Date(updated).toISOString(),
});

/** Asks through a list of answers per path, the last one repeating. */
function site(answers: Record<string, Answer[]>) {
  const asked: string[] = [];
  let waits = 0;
  const ask = async (address: Address) => {
    asked.push(address.path);
    const left = answers[address.path]!;
    return judge(address, left.length > 1 ? left.shift()! : left[0]!, NOW);
  };
  const wait = async () => void waits++;
  return { ask, wait, asked, waits: () => waits };
}

describe("judge", () => {
  it("a page is fine on 200 and a problem on anything else", () => {
    expect(judge(HOME, { status: 200, body: "<html>" }, NOW).problem).toBeNull();
    expect(judge(HOME, { status: 429 }, NOW).problem).toBe("answered 429");
    expect(judge(HOME, { error: "gave no answer in 10 seconds" }, NOW)).toMatchObject({ status: null, problem: "gave no answer in 10 seconds" });
  });

  it("the version file gives the build's version and age", () => {
    expect(judge(VERSION, versionFile("2026-12-02T13:00:00Z"), NOW)).toMatchObject({ version: "0.2.0", ageDays: 19, problem: null });
  });

  it("a page served in the version file's place is a problem", () => {
    for (const body of ["<!doctype html>", "{}", '{"version":"1.0.0","builtAt":"soon"}']) {
      expect(judge(VERSION, { status: 200, body }, NOW).problem, body).toMatch(/other than the version file/);
    }
  });
});

describe("askTwice", () => {
  it("asks once and doesn't wait when everything answers", async () => {
    const s = site({ "/": [{ status: 200 }], [VERSION_PATH]: [versionFile("2026-12-20T00:00:00Z")] });
    await askTwice([HOME, VERSION], s.ask, s.wait);
    expect(s.asked).toEqual(["/", VERSION_PATH]);
    expect(s.waits()).toBe(0);
  });

  it("one failure is forgotten when the second try answers, and only the failing address is asked again", async () => {
    const s = site({ "/": [{ status: 503 }, { status: 200 }], [VERSION_PATH]: [versionFile("2026-12-20T00:00:00Z")] });
    const lines = await askTwice([HOME, VERSION], s.ask, s.wait);
    expect(s.asked).toEqual(["/", VERSION_PATH, "/"]);
    expect(s.waits()).toBe(1);
    expect(outageStep(HOST, lines, undefined, NOW).do).toBe("nothing");
  });
});

describe("an outage", () => {
  const down = [judge(HOME, { status: 429 }, NOW), judge(VERSION, versionFile("2026-12-20T00:00:00Z"), NOW)];
  const up = [judge(HOME, { status: 200 }, NOW), down[1]!];

  it("two failures open one issue that names the address and the answer", async () => {
    const s = site({ "/": [{ status: 429 }], [VERSION_PATH]: [versionFile("2026-12-20T00:00:00Z")] });
    const step = outageStep(HOST, await askTwice([HOME, VERSION], s.ask, s.wait), undefined, NOW);
    if (step.do !== "open") throw new Error(step.do);
    expect(step.title).toBe(outageTitle(HOST));
    expect(step.labels).toEqual(expect.arrayContaining(["bug", "high priority"]));
    expect(step.body).toContain(`\`https://${HOST}/\` answered 429`);
    expect(step.body).not.toContain(VERSION_PATH);
  });

  it("the next bad run opens no second issue and stays quiet", () => {
    expect(outageStep(HOST, down, issue(NOW - HOUR / 2), NOW).do).toBe("nothing");
  });

  it("a long outage gets a comment once the issue has been quiet long enough", () => {
    const opened = NOW - 13 * HOUR;
    expect(outageStep(HOST, down, issue(opened, NOW - (COMMENT_EVERY_H - 1) * HOUR), NOW).do).toBe("nothing");
    expect(outageStep(HOST, down, issue(opened, NOW - COMMENT_EVERY_H * HOUR), NOW)).toMatchObject({
      do: "comment",
      number: 7,
      body: expect.stringContaining("after 13 hours"),
    });
  });

  it("recovery closes it and says how long it lasted", () => {
    expect(outageStep(HOST, up, issue(NOW - 40 * 60_000), NOW)).toEqual({ do: "close", number: 7, body: "It answers again, after about 40 min." });
    expect(outageStep(HOST, up, undefined, NOW).do).toBe("nothing");
  });
});

describe("an old public build", () => {
  it("opens one issue past the limit, and not a bug", () => {
    expect(ageStep({ version: "0.2.0", ageDays: OLD_DAYS }, undefined).do).toBe("nothing");
    const step = ageStep({ version: "0.2.0", ageDays: OLD_DAYS + 1 }, undefined);
    if (step.do !== "open") throw new Error(step.do);
    expect(isAgeTitle(step.title)).toBe(true);
    expect(step.labels).not.toContain("bug");
    expect(ageStep({ version: "0.2.0", ageDays: OLD_DAYS + 9 }, issue(NOW)).do).toBe("nothing");
  });

  it("a release closes it; a version file that didn't answer changes nothing", () => {
    expect(ageStep({ version: "0.3.0", ageDays: 0 }, issue(NOW))).toMatchObject({ do: "close", number: 7, body: expect.stringContaining("0.3.0") });
    expect(ageStep({ version: null, ageDays: null }, issue(NOW)).do).toBe("nothing");
  });
});

describe("span", () => {
  it("reads as a person would say it", () => {
    expect([0, 35 * 60_000, 3 * HOUR, 30 * HOUR, 80 * HOUR].map(span)).toEqual(["1 min", "35 min", "3 hours", "30 hours", "3 days"]);
  });
});
