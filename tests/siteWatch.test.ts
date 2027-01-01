import { describe, expect, it } from "vitest";
import {
  AGE,
  ageStep,
  askTwice,
  BLIND_HUSH_DAYS,
  BLIND_MIN_DAYS,
  blindStep,
  COMMENT_EVERY_H,
  HUSH_DAYS,
  judge,
  mark,
  newest,
  OLD_DAYS,
  outageStep,
  span,
  VERSION_PATH,
  type Address,
  type Answer,
  type Issue,
} from "../tools/siteWatchLib.mjs";

const HOST = "www.example.com";
const NOW = Date.parse("2026-12-22T12:00:00Z");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const HOME: Address = { host: HOST, path: "/" };
const VERSION: Address = { host: HOST, path: VERSION_PATH };
const versionFile = (builtAt: string): Answer => ({ status: 200, body: JSON.stringify({ version: "0.2.0", builtAt }) });
const issue = (created: number, updated = created): Issue => ({
  number: 7,
  state: "open",
  created_at: new Date(created).toISOString(),
  updated_at: new Date(updated).toISOString(),
});
const closed = (by: "User" | "Bot", at: number): Issue => ({ ...issue(at - HOUR), state: "closed", closed_at: new Date(at).toISOString(), closed_by: { type: by } });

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
    expect(step.title).toContain(HOST);
    expect(step.body).toContain(`\`https://${HOST}/\` answered 429`);
    expect(step.body).not.toContain(VERSION_PATH);
  });

  it("its issue never holds back the release that may end it", () => {
    const step = outageStep(HOST, down, undefined, NOW);
    if (step.do !== "open") throw new Error(step.do);
    expect(step.labels).toContain("high priority");
    expect(step.labels).not.toContain("bug");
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
    expect(outageStep(HOST, up, closed("Bot", NOW - HOUR), NOW).do).toBe("nothing");
  });

  it("closed by a person, it stays quiet for a while; closed by a recovery, the next one opens at once", () => {
    expect(outageStep(HOST, down, closed("User", NOW - HOUR), NOW).do).toBe("nothing");
    expect(outageStep(HOST, down, closed("User", NOW - HUSH_DAYS * DAY), NOW).do).toBe("open");
    expect(outageStep(HOST, down, closed("Bot", NOW - HOUR), NOW).do).toBe("open");
  });
});

describe("a bot check that stops the watcher", () => {
  const refused = [HOME, VERSION].map((address) => judge(address, { status: 403, refused: true }, NOW));
  const seen = [judge(HOME, { status: 200 }, NOW), judge(VERSION, versionFile("2026-12-20T00:00:00Z"), NOW)];

  it("says nothing about the site: no outage opens, and an open one stays open", () => {
    expect(outageStep(HOST, refused, undefined, NOW).do).toBe("nothing");
    expect(outageStep(HOST, refused, issue(NOW - HOUR), NOW).do).toBe("nothing");
    expect(outageStep(HOST, [refused[0]!, judge(VERSION, { status: 503 }, NOW)], undefined, NOW).do).toBe("open");
  });

  it("opens one issue of its own", () => {
    const step = blindStep(refused, undefined, NOW);
    if (step.do !== "open") throw new Error(step.do);
    expect(step.body).toContain(`https://${HOST}/`);
    expect(blindStep(refused, issue(NOW - HOUR), NOW).do).toBe("nothing");
    expect(blindStep(seen, undefined, NOW).do).toBe("nothing");
  });

  it("closes it only when every address answered, and not after a single lucky run", () => {
    const old = issue(NOW - BLIND_MIN_DAYS * DAY);
    expect(blindStep(seen, old, NOW)).toMatchObject({ do: "close", number: 7 });
    expect(blindStep(seen, issue(NOW - HOUR), NOW).do).toBe("nothing");
    expect(blindStep([judge(HOME, { error: "didn't connect" }, NOW), seen[1]!], old, NOW).do).toBe("nothing");
  });

  it("says so again as soon as it is locked out again, unless a person closed the last one", () => {
    expect(blindStep(refused, closed("Bot", NOW - HOUR), NOW).do).toBe("open");
    expect(blindStep(refused, closed("User", NOW - HOUR), NOW).do).toBe("nothing");
    expect(blindStep(refused, closed("User", NOW - BLIND_HUSH_DAYS * DAY), NOW).do).toBe("open");
  });
});

describe("an old public build", () => {
  const old = { version: "0.2.0", ageDays: OLD_DAYS + 1 };

  it("opens one issue past the limit, and not a bug", () => {
    expect(ageStep({ version: "0.2.0", ageDays: OLD_DAYS }, undefined, NOW).do).toBe("nothing");
    const step = ageStep(old, undefined, NOW);
    if (step.do !== "open") throw new Error(step.do);
    expect(step.labels).not.toContain("bug");
    expect(ageStep(old, issue(NOW), NOW).do).toBe("nothing");
  });

  it("closed by a person, it stays quiet until the build could have aged as much again", () => {
    expect(ageStep(old, closed("User", NOW - 2 * DAY), NOW).do).toBe("nothing");
    expect(ageStep(old, closed("User", NOW - OLD_DAYS * DAY), NOW).do).toBe("open");
    expect(ageStep(old, closed("Bot", NOW - 2 * DAY), NOW).do).toBe("open");
  });

  it("a release closes it; a version file that didn't answer changes nothing", () => {
    expect(ageStep({ version: "0.3.0", ageDays: 0 }, issue(NOW), NOW)).toMatchObject({ do: "close", number: 7, body: expect.stringContaining("0.3.0") });
    expect(ageStep({ version: null, ageDays: null }, issue(NOW), NOW).do).toBe("nothing");
  });
});

describe("finding its own issue", () => {
  it("goes by the hidden mark, whatever the title and labels say now, and takes the newest", () => {
    const opened = [outageStep(HOST, [judge(HOME, { status: 429 }, NOW)], undefined, NOW), ageStep({ version: "0.2.0", ageDays: 80 }, undefined, NOW)];
    const [outage, age] = opened.map((step, i) => {
      if (step.do !== "open") throw new Error(step.do);
      return { ...issue(NOW - i * HOUR), number: 20 - i, body: step.body };
    });
    const stranger = { ...issue(NOW), number: 30, body: "Site down?" };
    const earlier = { ...closed("Bot", NOW - 9 * DAY), number: 3, body: mark(HOST) };
    const issues = [stranger, outage!, age!, earlier];
    expect(newest(issues, HOST)?.number).toBe(20);
    expect(newest(issues, AGE)?.number).toBe(19);
    expect(newest(issues, "other.example.com")).toBeUndefined();
  });
});

describe("span", () => {
  it("reads as a person would say it", () => {
    expect([0, 35 * 60_000, 3 * HOUR, 30 * HOUR, 80 * HOUR].map(span)).toEqual(["1 min", "35 min", "3 hours", "30 hours", "3 days"]);
  });
});
