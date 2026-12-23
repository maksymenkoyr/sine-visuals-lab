#!/usr/bin/env node
// Finds the buttons, cards and labels that lie on one another over a scene, at window sizes from a
// small phone to a laptop, with the panel closed and open. Run it for a change to where something
// stands on the screen, and before a release: it lists each pair it finds and exits non-zero.
//
//   npm run overlaps -- [--only 390x664,1024x768] [--shots <folder>]
//
// It looks as several visitors, because each has something of its own to fit: one who hasn't picked a
// sound source (the card that asks for it), one who plays song files (their bar), a phone's first
// minute (src/ui/firstMinute.ts), a phone paired as a remote (PLAY and the room badge), the room's
// owner, the owner with a pop-out (CUE beside PLAY) and songs, and a screen that only shows the room.
// The names, the badge and the phone's messages are at their longest, and the panel is looked at with
// its Power card folded and unfolded where that stands in a column of its own.
//
// It starts the app and, unless one runs already, the pairing Worker, on this machine only, and stops
// both. The Worker gets an empty site and forgets its rooms.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, devices } from "playwright";
import { createServer } from "vite";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const WORKER = "https://localhost:8787"; // where vite.config.ts sends /api
const PAGES_AT_ONCE = 4;
const SETTLE_MS = 800;
const SCENE = "swarm"; // one of the longest names, so the top row is at its widest

// The last three sizes of a phone on its side are where the panel leaves the least room.
const SIZES =
  "360x640,390x664,390x844,430x932,520x900,600x900,610x900,768x1024,820x1180,1024x768,1180x820,1280x800,640x360,667x375,844x390";

const args = process.argv.slice(2);
const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const sizes = (opt("--only") ?? SIZES).split(",").map((s) => s.split("x").map(Number));
const shots = opt("--shots");
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** Runs in the page: what lies on what, and what sticks out of the window. */
function findOverlaps() {
  // One column scrolls inside the panel's own box; two stand apart in a box as wide as both, so there
  // each column counts, not the box.
  const root = document.querySelector(".vc-root.vc-open");
  const oneColumn = root && getComputedStyle(root).flexDirection === "column";
  const PANEL = oneColumn
    ? ".vc-root.vc-open"
    : ".vc-root.vc-open .vc-power-col, .vc-root.vc-open .vc-spectrum-col, .vc-root.vc-open .vc-controls-col";
  const CHROME =
    "#sceneNav > *, #sceneTag, #roomCode, .outKey, #outState, #takeBtn, #deskBtn, .fxKey, #songBar, #recRow > *, #fsBtn, #menuBtn, #audioPrompt, #hearBar, #startScreen button, #startScreen h2, #startScreen p, .vc-power-square";
  const seen = (selector, panel) =>
    [...document.querySelectorAll(selector)]
      .filter((el) => el.checkVisibility({ checkVisibilityCSS: true }))
      .map((el) => ({ el, panel, box: el.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 3 && box.height > 3);
  const nameOf = ({ el, panel }) =>
    panel ? "the panel" : (el.innerText || el.getAttribute("aria-label") || `#${el.id}`).trim().split("\n")[0].slice(0, 24);
  const items = [...seen(CHROME, false), ...seen(PANEL, true)];
  const found = new Set();
  items.forEach((a, i) => {
    for (const b of items.slice(i + 1)) {
      if ((a.panel && b.panel) || a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const wide = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
      const high = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
      if (wide > 1 && high > 1) found.add(`${nameOf(a)} on ${nameOf(b)}, ${Math.round(wide)} by ${Math.round(high)} px`);
    }
    if (!a.panel && (a.box.left < -1 || a.box.top < -1 || a.box.right > innerWidth + 1 || a.box.bottom > innerHeight + 1))
      found.add(`${nameOf(a)} sticks out of the window`);
  });
  return [...found];
}

let faults = 0;

async function measure(page, where) {
  await sleep(150);
  // A card that is still unfolding covers less than it will.
  await page.evaluate(() =>
    Promise.allSettled(document.getAnimations().filter((a) => a.effect.getComputedTiming().endTime < 5000).map((a) => a.finished)),
  );
  const found = await page.evaluate(findOverlaps);
  faults += found.length;
  for (const line of found) console.log(`${where}: ${line}`);
  if (shots) await page.screenshot({ path: join(shots, `${where.replaceAll(/[ ,]+/g, "-")}.png`) });
}

/** Turns the Power card over, where it stands in a column of its own. False where it doesn't. A pop-out
 *  has a second one; both unfolded fill the column, and nothing makes room for that. */
const turnPower = (page) =>
  page.evaluate(() => {
    if (getComputedStyle(document.querySelector(".vc-root")).flexDirection === "column") return false;
    const card = document.querySelector(".vc-power-card");
    card.querySelector(card.classList.contains("vc-folded") ? ".vc-power-square" : ".vc-card-head").click();
    return true;
  });

async function look(page, who, [width, height]) {
  const where = `${width}x${height}, ${who}, panel`;
  const setPanel = (open) =>
    page.evaluate((want) => {
      if (!!document.querySelector(".vc-root.vc-open") !== want) document.getElementById("menuBtn")?.click();
    }, open);
  await setPanel(false);
  await measure(page, `${where} closed`);
  await setPanel(true);
  await measure(page, `${where} open`);
  if (!(await turnPower(page))) return;
  await measure(page, `${where} and Power open`);
  await turnPower(page);
}

async function everySize(page, who) {
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await look(page, who, [width, height]);
  }
}

const isSmall = ([width, height]) => Math.min(width, height) < 800;

/** Ten silent minutes, longer than any look here takes: two of them keep the "next" button in the bar. */
function silentSong() {
  const rate = 8000;
  const samples = Buffer.alloc(rate * 600, 128);
  const head = Buffer.alloc(44);
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + samples.length, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); // PCM
  head.writeUInt16LE(1, 22); // one channel
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate, 28);
  head.writeUInt16LE(1, 32);
  head.writeUInt16LE(8, 34); // bits
  head.write("data", 36);
  head.writeUInt32LE(samples.length, 40);
  return Buffer.concat([head, samples]);
}
const song = { name: "Somebody and Somebody Else - The Longest Song of the Night (Extended Mix).wav", mimeType: "audio/wav", buffer: silentSong() };

async function playSongs(page) {
  await page.locator("input[type=file][accept^='audio']").setInputFiles([song, song]);
  await page.locator("#songBar").waitFor();
  await page.locator("#audioPrompt").waitFor({ state: "hidden" });
}

async function alone(browser, origin, size) {
  const [width, height] = size;
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width, height },
    hasTouch: isSmall(size),
    isMobile: isSmall(size),
  });
  const page = await context.newPage();
  await page.goto(`${origin}/#/v/${SCENE}`);
  await page.locator("#audioPrompt").waitFor();
  await sleep(SETTLE_MS);
  await look(page, "no source yet", size);
  await playSongs(page);
  await look(page, "songs playing", size);
  await context.close();
}

const pressPalette = (page, nth) =>
  page.evaluate((n) => {
    const swatches = [...document.querySelectorAll(".vc-root button")].filter((b) => b.querySelector("span[style*='linear-gradient']"));
    swatches[n].click();
  }, nth);

/** Names a device in the owner's Room view, at the longest a name can be. */
async function rename(laptop, device, name) {
  await laptop.getByRole("button", { name: device }).first().click();
  await laptop.getByLabel("Device name").fill(name);
  await laptop.getByLabel("Device name").press("Enter");
}

const { defaultBrowserType: _, ...iPhone13 } = devices["iPhone 13"];
const PHONE = { ...iPhone13, deviceScaleFactor: 1 };

async function open(browser, options) {
  const page = await (await browser.newContext({ ignoreHTTPSErrors: true, reducedMotion: "reduce", ...options })).newPage();
  // A phone goes full screen on its first tap, and a full-screen window can't be resized.
  await page.addInitScript(() => {
    Element.prototype.requestFullscreen = () => Promise.reject(new Error("not while it is measured"));
  });
  return page;
}

/** The microphone is refused, then allowed. */
async function aPhoneAlone(browser, origin) {
  const page = await open(browser, PHONE);
  await page.addInitScript(() => {
    const allow = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = () => {
      navigator.mediaDevices.getUserMedia = allow;
      return Promise.reject(new DOMException("Permission denied", "NotAllowedError"));
    };
  });
  const small = sizes.filter(isSmall);
  await page.goto(`${origin}/#/v/${SCENE}`);
  await page.locator("#startScreen.up").waitFor();
  await page.locator(".smGo.main").click();
  await page.locator(".smProblem").waitFor();
  for (const [width, height] of small) {
    await page.setViewportSize({ width, height });
    await measure(page, `${width}x${height}, a phone that may not listen`);
  }
  await page.locator(".smGo.main").click();
  await page.locator("#hearBar.up").waitFor();
  // Written in by hand, as nothing here brings it about, on a copy that the page doesn't write to.
  await page.evaluate(() => {
    const bar = document.getElementById("hearBar");
    const copy = bar.cloneNode(true);
    copy.classList.add("trouble");
    copy.querySelector("[role=status]").textContent = "The microphone gives no sound at all. Another app or a call may have it.";
    bar.replaceWith(copy);
  });
  for (const [width, height] of small) {
    await page.setViewportSize({ width, height });
    await measure(page, `${width}x${height}, a phone that hears nothing`);
  }
}

async function inARoom(browser, origin) {
  const [laptop, phone, screen] = [
    await open(browser, { permissions: ["microphone"] }),
    await open(browser, PHONE),
    await open(browser, PHONE),
  ];
  await laptop.goto(`${origin}/#/v/${SCENE}`);
  const stored = await laptop.waitForFunction(() => JSON.parse(localStorage.getItem("svl.hostRoom") ?? "null"));
  const { room, roomKey } = await stored.jsonValue();
  await phone.goto(`${origin}/?room=${room}&role=controller&k=${roomKey}#/v/${SCENE}`);
  await phone.locator("#menuBtn").waitFor();
  await screen.goto(`${origin}/?room=${room}&k=${roomKey}`);
  await screen.locator("#menuBtn").waitFor();
  await sleep(SETTLE_MS);
  // The longest the badge can be, written in by hand: a laptop that goes quiet takes a while to show.
  await phone.evaluate((code) => {
    const badge = document.getElementById("roomCode");
    badge.textContent = `remote · ${code} · waiting for laptop`;
    Object.defineProperty(badge, "textContent", { set() {} });
  }, room);
  await Promise.all([everySize(phone, "a remote that may not play"), everySize(screen, "a screen of the room")]);

  await laptop.locator("#roomCode").click();
  await rename(laptop, /^Mac/, "The living room's old projector!");
  await rename(laptop, /^iPhone/, "A guest's phone by the dance bar");
  await laptop.getByRole("button", { name: "Can play" }).click();
  await laptop.keyboard.press("Escape");
  await laptop.locator("#menuBtn").click();
  await pressPalette(laptop, 2);
  await phone.locator("#goBtn").waitFor();
  await pressPalette(phone, 4);
  await phone.locator("#goBtn").click();
  await laptop.locator("#takeBtn").waitFor();
  await pressPalette(phone, 6);
  await Promise.all([everySize(phone, "a remote with a look to play"), everySize(laptop, "the owner of a room")]);

  await laptop.setViewportSize({ width: 1280, height: 800 });
  await laptop.locator("#goBtn").click();
  await phone.locator("#takeBtn").waitFor();
  const popOut = laptop.waitForEvent("popup");
  await laptop.locator("#outBtn").click();
  await popOut;
  await laptop.getByRole("button", { name: "CLASSIC" }).click();
  await playSongs(laptop);
  await pressPalette(laptop, 5);
  await Promise.all([everySize(phone, "a remote after someone else played"), everySize(laptop, "the owner with a pop-out")]);
}

/** The pairing Worker, for as long as this runs. Returns what stops it. */
async function startWorker() {
  const answers = () => fetch(`${WORKER}/api/none`).then(() => true, () => false);
  if (await answers()) return () => {};
  const scratch = mkdtempSync(join(tmpdir(), "overlaps-"));
  mkdirSync(join(scratch, "site"));
  writeFileSync(join(scratch, "site", "index.html"), "");
  const worker = spawn(
    join(ROOT, "node_modules/.bin/wrangler"),
    ["dev", "--local", "--port", "8787", "--local-protocol", "https", "--local-upstream", "localhost:8787", "--assets", join(scratch, "site"), "--persist-to", join(scratch, "state")],
    { cwd: ROOT, env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" }, stdio: "ignore" },
  );
  const stop = () => {
    worker.kill();
    rmSync(scratch, { recursive: true, force: true });
  };
  for (let tries = 0; tries < 60; tries++) {
    if (await answers()) return stop;
    await sleep(500);
  }
  stop();
  throw new Error("the pairing Worker did not start");
}

process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // the Worker's own certificate
// The build's label at its longest: a dev server's own is shorter than what visitors get.
process.env.SVL_CHANNEL = "insider";
process.env.SVL_VERSION = "0.12.345";
if (shots && !existsSync(shots)) mkdirSync(shots, { recursive: true });
const stopWorker = await startWorker();
const server = await createServer({ root: ROOT, logLevel: "silent", server: { port: 5291 } });
await server.listen();
const origin = server.resolvedUrls.local[0].replace(/\/$/, "");
const browser = await chromium.launch({
  args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--enable-gpu", "--ignore-gpu-blocklist"],
});
try {
  const waiting = [...sizes];
  const worker = async () => {
    for (let size = waiting.shift(); size; size = waiting.shift()) await alone(browser, origin, size);
  };
  await Promise.all([inARoom(browser, origin), aPhoneAlone(browser, origin), ...Array.from({ length: PAGES_AT_ONCE }, worker)]);
} finally {
  await browser.close();
  await server.close();
  stopWorker();
}
console.log(faults === 0 ? `Nothing lies on anything else at ${sizes.length} window sizes.` : `${faults} overlaps.`);
process.exit(faults === 0 ? 0 : 1);
