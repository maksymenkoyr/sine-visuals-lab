import { afterEach, describe, expect, it, vi } from "vitest";
import { beenHere, offerHomeScreen } from "../src/ui/homeScreen.ts";
import { homeScreenWay } from "../src/ui/homeScreenCard.ts";

// The card itself needs a page.
vi.mock("../src/ui/homeScreenCard.ts", async (original) => ({
  ...(await original<typeof import("../src/ui/homeScreenCard.ts")>()),
  homeScreenCard: () => null,
}));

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
    expect(homeScreenWay(ANDROID, true)).toBe("button");
    expect(homeScreenWay(ANDROID, false)).toBeNull();
  });

  it("is the share menu in Safari, and in Chrome on an iPhone", () => {
    for (const who of [SAFARI, IPAD, CHROME_IOS]) expect(homeScreenWay(who, false)).toBe("share");
  });

  it("isn't named where nobody looked it up, or where there is none", () => {
    for (const who of [FIREFOX_IOS, EDGE_IOS, INSTAGRAM]) expect(homeScreenWay(who, false)).toBeNull();
  });
});

describe("who is offered it", () => {
  afterEach(() => vi.unstubAllGlobals());

  /** Whether Chrome's own question, asked right after the page began, is kept for the card. */
  function keepsTheQuestion({ inApp = false, offered = false }): boolean {
    const win = new EventTarget();
    vi.stubGlobal("window", win);
    vi.stubGlobal("navigator", ANDROID);
    vi.stubGlobal("matchMedia", () => ({ matches: inApp }));
    vi.stubGlobal("localStorage", { getItem: () => (offered ? "1" : null) });
    offerHomeScreen(new Promise(() => {}));
    const question = new Event("beforeinstallprompt", { cancelable: true });
    win.dispatchEvent(question);
    return question.defaultPrevented;
  }

  it("is somebody in a browser, once", () => {
    expect(keepsTheQuestion({})).toBe(true);
    expect(keepsTheQuestion({ offered: true })).toBe(false);
    expect(keepsTheQuestion({ inApp: true })).toBe(false);
  });
});

describe("somebody who has been here before", () => {
  const now = 1_800_000_000_000;
  const room = (minutesAgo: number, again?: true) => ({ room: "ABCD", hostKey: "h", roomKey: "r", ts: now - minutesAgo * 60_000, ...(again && { again }) });

  it("left a room more than an hour ago", () => {
    expect(beenHere(null, now)).toBe(false);
    expect(beenHere(room(5), now)).toBe(false);
    expect(beenHere(room(26 * 60), now)).toBe(true);
  });

  it("still has been when the visit has put a new room over the old one", () => {
    expect(beenHere(room(5, true), now)).toBe(true);
  });
});
