import { describe, expect, it } from "vitest";
import { homeScreenWay, isNextVisit } from "../src/ui/homeScreen.ts";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const at = (userAgent: string, maxTouchPoints = 5) => ({ userAgent, maxTouchPoints });
const SAFARI = at(`${IPHONE} Version/26.2 Mobile/15E148 Safari/604.1`);
const IPAD = at("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Safari/605.1.15");
const CHROME_IOS = at(`${IPHONE} CriOS/143.0.0.0 Mobile/15E148 Safari/604.1`);
const FIREFOX_IOS = at(`${IPHONE} FxiOS/146.0 Mobile/15E148 Safari/605.1.15`);
const EDGE_IOS = at(`${IPHONE} Version/26.0 EdgiOS/143.0.0.0 Mobile/15E148 Safari/605.1.15`);
const INSTAGRAM = at(`${IPHONE} Mobile/15E148 Instagram 412.0.0.25.80 (iPhone17,1; iOS 26_2)`);
const ANDROID = at("Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36");

describe("the way onto the home screen", () => {
  it("is the browser's own question wherever it hands one over", () => {
    expect(homeScreenWay(ANDROID, false, true)).toBe("button");
    expect(homeScreenWay(ANDROID, false, false)).toBeNull();
  });

  it("is the share menu in Safari, and in Chrome on an iPhone", () => {
    for (const who of [SAFARI, IPAD, CHROME_IOS]) expect(homeScreenWay(who, false, false)).toBe("share");
  });

  it("isn't named where nobody looked it up, or where there is none", () => {
    for (const who of [FIREFOX_IOS, EDGE_IOS, INSTAGRAM]) expect(homeScreenWay(who, false, false)).toBeNull();
  });

  it("isn't offered inside the installed app", () => {
    expect(homeScreenWay(SAFARI, true, false)).toBeNull();
    expect(homeScreenWay(ANDROID, true, true)).toBeNull();
  });
});

describe("another visit", () => {
  const now = 1_800_000_000_000;
  it("finds a room that was saved more than an hour ago", () => {
    expect(isNextVisit(now - 5 * 60_000, now)).toBe(false);
    expect(isNextVisit(now - 26 * 3_600_000, now)).toBe(true);
  });
});
