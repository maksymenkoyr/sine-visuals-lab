import { describe, expect, it } from "vitest";
import { micProblem } from "../src/audio/micHelp.ts";
import type { BrowserEnv } from "../src/net/deviceKind.ts";

const refused = new DOMException("Permission denied", "NotAllowedError");
const at = (userAgent: string, maxTouchPoints = 5): BrowserEnv => ({ userAgent, maxTouchPoints });

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const ANDROID = "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 (KHTML, like Gecko)";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/";
const VISITORS = {
  iPhone: at(`${IPHONE} Version/26.2 Mobile/15E148 Safari/604.1`),
  "Chrome on an iPhone": at(`${IPHONE} CriOS/143.0.0.0 Mobile/15E148 Safari/604.1`),
  "Firefox on an iPhone": at(`${IPHONE} FxiOS/146.0 Mobile/15E148 Safari/605.1.15`),
  "Edge on an iPhone": at(`${IPHONE} Version/26.0 EdgiOS/143.0.0.0 Mobile/15E148 Safari/605.1.15`),
  iPad: at(`${MAC}605.1.15 (KHTML, like Gecko) Version/26.2 Safari/605.1.15`),
  "Android phone": at(`${ANDROID} Chrome/143.0.0.0 Mobile Safari/537.36`),
  "Safari on a Mac": at(`${MAC}605.1.15 (KHTML, like Gecko) Version/26.2 Safari/605.1.15`, 0),
  "Chrome on a Mac": at(`${MAC}537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36`, 0),
  Firefox: at("Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0", 0),
};

describe("a refused microphone", () => {
  it.each([
    ["iPhone", "Website Settings"],
    ["Chrome on an iPhone", "address bar"],
    ["Firefox on an iPhone", "Settings app"],
    ["Edge on an iPhone", "Settings app"],
    ["iPad", "Website Settings"],
    ["Android phone", "Permissions"],
    ["Safari on a Mac", "Settings for This Website"],
    ["Chrome on a Mac", "left of the address"],
    ["Firefox", "crossed-out microphone"],
  ] as const)("names the way back for %s", (who, words) => {
    expect(micProblem(refused, "denied", VISITORS[who])).toContain(words);
  });

  it("offers a second tap first where the browser asks again", () => {
    for (const permission of ["denied", "prompt", "unknown"] as const) {
      expect(micProblem(refused, permission, VISITORS.iPhone)).toMatch(/^The browser needs your yes/);
      expect(micProblem(refused, permission, VISITORS["Safari on a Mac"])).toMatch(/^The browser needs your yes/);
    }
    expect(micProblem(refused, "prompt", VISITORS["Android phone"])).toMatch(/^The browser needs your yes/);
    expect(micProblem(refused, "denied", VISITORS["Android phone"])).toMatch(/^The microphone is blocked/);
  });

  it("sends an app's own browser to the real one", () => {
    const instagram = at(`${IPHONE} Mobile/15E148 Instagram 412.0.0.25.80 (iPhone17,1; iOS 26_2)`);
    expect(micProblem(refused, "unknown", instagram)).toContain("Instagram doesn't ask");
    expect(micProblem(refused, "unknown", instagram)).toContain("in Safari");
    const facebook = at(`${ANDROID} Version/4.0 Chrome/143.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/540.0.0]`);
    expect(micProblem(refused, "denied", facebook)).toContain("in Chrome");
    expect(micProblem(new TypeError("undefined is not an object"), "unknown", instagram)).toContain("in Safari");
  });

  it("tells the device's own settings from the page's", () => {
    const system = new DOMException("Permission denied by system", "NotAllowedError");
    expect(micProblem(system, "granted", VISITORS["Chrome on a Mac"])).toContain("the device's settings");
  });

  it("says when there is no microphone, or another app has it", () => {
    expect(micProblem(new DOMException("", "NotFoundError"), "granted", VISITORS.Firefox)).toContain("No microphone");
    expect(micProblem(new DOMException("", "NotReadableError"), "granted", VISITORS.iPhone)).toContain("Another app");
  });
});
