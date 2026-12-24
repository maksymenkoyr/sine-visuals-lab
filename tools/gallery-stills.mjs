#!/usr/bin/env node
// Writes src/ui/stills/<sceneId>.webp: the still picture a gallery tile shows
// at rest, read by src/ui/galleryStills.ts (the tile only plays its live
// preview while the pointer is on it; src/ui/gallery.ts).
//
// Run it from /release, before the release PR (.claude/commands/release.md),
// and on request for a scene whose look changed. The output is committed; no
// build runs it, and CI can't (no GPU there, and software WebGL draws some
// scenes differently or black).
//
//   npm run gallery-stills [-- id,id] [--at S] [--port P] [--base URL]
//   npm run gallery-stills -- --filters
//
// --filters shoots the panel's filter tiles instead (src/ui/filterCard.ts):
// FILTER_SCENE plain and through each picture filter, into
// src/ui/filterStills/. Run it when a filter is added or changes its look.
//
// Starts its own dev server on --port (default 5299), or uses the one at
// --base. Each scene gets a fresh browser context on synthetic audio at
// STILL_W x STILL_H with the app's chrome hidden, waits --at seconds (a
// growing scene needs a few beats to fill the screen; AT_BY_SCENE overrides
// that per scene), and keeps the strongest of the MOMENTS that follow. With no
// id list it shoots every free scene and deletes the stills of scenes that no
// longer exist.
//
// Paid scenes are never shot, and naming one is an error: its picture would
// land in this public repo (CLAUDE.md).
//
// Chromium runs on the real GPU (as tools/master-sweep.mjs does), not
// SwiftShader, so the picture is the one a visitor sees.
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { mkdirSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { request } from "node:https";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { FILTER_KEY, FILTER_NAMES, FILTER_PUNCH_KEY, FILTER_SIZE_KEY, filterFile } from "../src/render/sharedSettings.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = join(ROOT, "src/ui/stills");
const FILTER_DIR = join(ROOT, "src/ui/filterStills");

// Must equal PREVIEW_W / PREVIEW_H in src/ui/gallery.ts: the tile draws its
// live canvas at that size, so a still of another size would jump on swap.
const STILL_W = 480;
const STILL_H = 270;
const STILL_QUALITY = 0.8;
const DEFAULT_AT_S = 10;
const BPM = 120;
/** Scenes that need longer to fill the picture, or whose default moment is dark or mid-transition. */
const AT_BY_SCENE = { ambience: 21, caustics: 21, ember: 21, sky: 21 };
/** A scene answers the music, so a single instant often falls between two beats:
 *  of this many shots over two beats, the one with the most contrast is kept. */
const MOMENTS = 8;
const MOMENT_MS = 130;

/** Bright shapes on black in the panel's own violet: every filter reads on it. */
const FILTER_SCENE = "nebula";
/** Twice a tile's width in the panel, for a dense screen. */
const TILE_W = 192;
const TILE_H = 120;
/** Shot this much bigger and scaled down, so the thin lines stay smooth. */
const TILE_SHOT_SCALE = 4;
/** Cells twice their usual size, or a tile this small shows a grey haze. */
const TILE_FILTER_SIZE = 2;

const args = process.argv.slice(2);
const opt = (k, d) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : d;
};
const port = opt("--port", "5299");
const baseArg = opt("--base", null);
const atArg = opt("--at", null);
const idsArg = args.find((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1].startsWith("--") && args[i - 1] !== "--filters"));
const base = (baseArg ?? `https://localhost:${port}`).replace(/\/$/, "");

if (atArg !== null && !(Number(atArg) >= 0)) {
  console.error(`gallery-stills: --at must be seconds, got "${atArg}"`);
  process.exit(2);
}

function answers(url) {
  return new Promise((res) => {
    const req = request(url, { rejectUnauthorized: false, timeout: 2000 }, (r) => {
      r.resume();
      res(true);
    });
    req.on("error", () => res(false));
    req.on("timeout", () => {
      req.destroy();
      res(false);
    });
    req.end();
  });
}

async function startServer() {
  const child = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--port", port, "--strictPort"], {
    cwd: ROOT,
    stdio: "ignore",
  });
  child.on("error", (e) => console.error(`gallery-stills: dev server failed to start: ${e.message}`));
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) throw new Error(`dev server exited with code ${child.exitCode} (port ${port} busy?)`);
    if (await answers(`${base}/`)) return child;
    await new Promise((r) => setTimeout(r, 500));
  }
  child.kill();
  throw new Error("dev server did not answer within 60 s");
}

/** Opens `id` on synthetic audio with the app's chrome hidden and waits `atS` seconds. */
async function openScene(browser, id, width, height, atS) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width, height }, deviceScaleFactor: 1 });
  try {
    const page = await context.newPage();
    await page.goto(`${base}/?audio=synthetic&bpm=${BPM}&quality=high#/v/${id}`, { waitUntil: "load", timeout: 60000 });
    await page.waitForFunction(() => typeof window.__viz !== "undefined", null, { timeout: 20000 });
    // The cursor overlay hangs off <html>, outside body.
    await page.addStyleTag({ content: "body > :not(canvas), #__cur { visibility: hidden !important; }" });
    await page.waitForTimeout(atS * 1000);
    const probe = await page.evaluate(() => window.__viz.probe());
    if (probe?.scene && probe.scene !== id) {
      throw new Error(`rendered scene is "${probe.scene}", not "${id}": it likely failed to compile`);
    }
    return page;
  } catch (err) {
    await context.close(); // left open, it would go on drawing beside every scene after it
    throw err;
  }
}

/** The strongest of the next `moments` pictures of `page`, as a `width` x `height` WebP. */
async function shootWebp(page, width, height, moments = MOMENTS) {
  const shots = [];
  for (let i = 0; i < moments; i++) {
    if (i > 0) await page.waitForTimeout(MOMENT_MS);
    shots.push((await page.screenshot({ type: "png" })).toString("base64"));
  }
  const webpBase64 = await page.evaluate(
    async ({ shots, quality, width, height }) => {
      let best = null;
      let most = -1;
      for (const b64 of shots) {
        const png = await (await fetch(`data:image/png;base64,${b64}`)).blob();
        const bitmap = await createImageBitmap(png, { resizeWidth: width, resizeHeight: height, resizeQuality: "high" });
        const canvas = new OffscreenCanvas(width, height);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(bitmap, 0, 0);
        const { data } = ctx.getImageData(0, 0, width, height);
        const pixels = data.length / 4;
        let sum = 0;
        let squares = 0;
        for (let i = 0; i < data.length; i += 4) {
          const light = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
          sum += light;
          squares += light * light;
        }
        const contrast = squares / pixels - (sum / pixels) ** 2;
        if (contrast <= most) continue;
        most = contrast;
        best = canvas;
      }
      const blob = await best.convertToBlob({ type: "image/webp", quality });
      const out = new Uint8Array(await blob.arrayBuffer());
      let s = "";
      for (let i = 0; i < out.length; i += 0x8000) s += String.fromCharCode(...out.subarray(i, i + 0x8000));
      return btoa(s);
    },
    { shots, quality: STILL_QUALITY, width, height },
  );
  return Buffer.from(webpBase64, "base64");
}

/**
 * What was shot, by file. Written only once nothing is left to shoot: the app
 * imports these files, so writing one makes the dev server reload the page
 * being shot, which brings the app's chrome back.
 */
const shots = new Map();

/** The filter tiles' stills: a page each, all at once, so they show the same moment of FILTER_SCENE. */
async function shootFilters(browser) {
  mkdirSync(FILTER_DIR, { recursive: true });
  const shoot = async (name, index) => {
    const page = await openScene(browser, FILTER_SCENE, TILE_W * TILE_SHOT_SCALE, TILE_H * TILE_SHOT_SCALE, DEFAULT_AT_S);
    const settings = { [FILTER_KEY]: index, [FILTER_SIZE_KEY]: TILE_FILTER_SIZE, [FILTER_PUNCH_KEY]: 0 };
    await page.evaluate((params) => window.__viz.setParams(params), { scene: FILTER_SCENE, autoPin: true, settings });
    await page.waitForTimeout(500);
    const webp = await shootWebp(page, TILE_W, TILE_H, 1);
    shots.set(join(FILTER_DIR, filterFile(name)), webp);
    console.log(`${filterFile(name)}  ${(webp.length / 1024).toFixed(1)} kB`);
  };
  await Promise.all(["None", ...FILTER_NAMES].map(shoot));
}

/** The gallery's stills: every free scene, or those named. */
async function shootScenes(browser) {
  const bootCtx = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: STILL_W, height: STILL_H } });
  const bootPage = await bootCtx.newPage();
  await bootPage.goto(`${base}/?audio=synthetic&bpm=${BPM}`, { waitUntil: "load", timeout: 60000 });
  await bootPage.waitForFunction(() => typeof window.__viz !== "undefined", null, { timeout: 20000 });
  const allScenes = await bootPage.evaluate(() => window.__viz.scenes());
  await bootCtx.close();

  let ids;
  if (idsArg) {
    ids = idsArg.split(",").map((s) => s.trim()).filter(Boolean);
    for (const id of ids) {
      const meta = allScenes.find((s) => s.id === id);
      if (!meta) throw new Error(`unknown scene id "${id}"`);
      if (meta.paid) throw new Error(`"${id}" is a paid scene: its picture must never land in this public repo`);
    }
  } else {
    ids = allScenes.filter((s) => !s.paid).map((s) => s.id);
  }

  mkdirSync(OUT_DIR, { recursive: true });
  for (const id of ids) {
    let page = null;
    try {
      const atS = atArg !== null ? Number(atArg) : (AT_BY_SCENE[id] ?? DEFAULT_AT_S);
      page = await openScene(browser, id, STILL_W, STILL_H, atS);
      const webp = await shootWebp(page, STILL_W, STILL_H);
      shots.set(join(OUT_DIR, `${id}.webp`), webp);
      console.log(`${id}  ${(webp.length / 1024).toFixed(1)} kB`);
    } catch (err) {
      failed = true;
      console.error(`${id}  ERROR: ${err?.message ?? err}`);
    } finally {
      await page?.context().close();
    }
  }
  if (!idsArg) {
    const free = new Set(ids);
    for (const f of readdirSync(OUT_DIR)) {
      if (f.endsWith(".webp") && !free.has(f.slice(0, -".webp".length))) {
        unlinkSync(join(OUT_DIR, f));
        console.log(`removed ${f} (not a free scene any more)`);
      }
    }
  }
}

const server = baseArg ? null : await startServer();
let browser = null;
let failed = false;
try {
  browser = await chromium.launch({
    channel: "chromium",
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      "--autoplay-policy=no-user-gesture-required",
      "--enable-gpu",
      "--use-angle=metal",
      "--enable-gpu-rasterization",
      "--ignore-gpu-blocklist",
    ],
  });

  if (args.includes("--filters")) await shootFilters(browser);
  else await shootScenes(browser);
} catch (err) {
  failed = true;
  console.error(`gallery-stills: ${err?.message ?? err}`);
} finally {
  let totalKb = 0;
  for (const [file, webp] of shots) {
    writeFileSync(file, webp);
    totalKb += webp.length / 1024;
  }
  console.log(`gallery-stills: ${shots.size} picture(s), ${totalKb.toFixed(1)} kB`);
  await browser?.close();
  server?.kill();
}
process.exit(failed ? 1 : 0);
