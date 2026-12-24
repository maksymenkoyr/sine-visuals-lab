// Opens every free, non-draft scene in headless Chromium against the built
// dist/ and fails on a console error, a page error, a "Shader compile error"
// or a blank frame, so a GLSL typo or a scene that throws on its first frame
// stops a deploy. .github/workflows/deploy.yml runs it after the build and
// before every deploy.
//
//   node tools/scene-smoke.mjs [--dist dist] [--only id,id] [--drafts] [--list]
//                              [--software] [--port N] [--ms N]
//
// Then it opens FILTER_SCENE once more and picks every picture filter from the
// panel, one after the other, and holds each to the same (`--only filters` for
// this alone). A filter that isn't drawn leaves the plain scene, which looks
// fine, so every pick also has to draw with a shader the page hasn't used yet.
//
// It drives dist/, not the dev server: only the production build runs the GLSL
// strip plugin and the es2017 target, and that is what ships. The cost is that
// `window.__viz` (dev only, src/tuning/debug.ts) and `preserveDrawingBuffer`
// are both absent there, so a scene is "running" when the hash still names it
// and #sceneTag shows its name (a failed start navigates back to #/), and
// "not blank" is read from a screenshot of the canvas, since an in-page
// canvas read returns black in this build. The screenshot hides every other
// element first: UI text over a black canvas would otherwise pass.
//
// The scene list comes from the registry through Vite's SSR loader, so paid
// scenes (PAID_SCENE_IDS, from a private/ checkout) are never listed, even
// if that checkout makes them part of a local dist/. --software forces
// SwiftShader so a Mac behaves like a GitHub runner, which has no GPU.
//
// Console allowlist (ALLOWED_CONSOLE): the browser's own lines about the pairing
// Worker, which is not running here and which the app tolerates: a request and a
// socket it refused. Nothing else is allowed.
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer, preview } from "vite";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** One of the cheapest scenes to draw without a GPU, and never dark. */
const FILTER_SCENE = "sweep";

// Measured on a GitHub runner (2026-10-24): Tangle, Sky and Physarum 2 took
// 29–33 s each on software WebGL. The cap is only spent on a failing scene,
// so it is set well clear of them to keep a slow runner from failing a deploy.
const DEFAULT_CAP_MS = 90_000;
const POLL_MS = 250;
const BLANK_CHECK_MS = 750;
const SETTLE_MS = 2_000;
const SETTLE_FRAMES = 10;
const MAX_BLANK_SPREAD = 2;
const MAX_TEXT = 600;
// Small on purpose: a runner draws without a GPU, so each pixel costs time, and a scene that doesn't
// compile, throws or stays blank does so at any size.
const VIEWPORT = { width: 320, height: 180 };

// Each names the address the page couldn't reach, so nothing else gets past: for
// a request it is the message's own source URL, for a socket it is in the text.
const ALLOWED_CONSOLE = [
  { urlPrefix: "https://localhost:8787/api/room", text: /Failed to load resource/ },
  { urlPrefix: "", text: /^WebSocket connection to 'wss:\/\/localhost:8787\/api\/room\// },
];

const argv = process.argv.slice(2);
const has = (name) => argv.includes(name);
const val = (name, dflt) => {
  const i = argv.indexOf(name);
  return i === -1 ? dflt : argv[i + 1];
};
const distDir = resolve(ROOT, val("--dist", "dist"));
const only = val("--only", "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const capMs = Number(val("--ms", DEFAULT_CAP_MS));
const port = Number(val("--port", 0)) || undefined;

const clip = (s) => (s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT)}...` : s);

async function freeScenes({ drafts }) {
  const server = await createServer({
    configFile: false,
    root: ROOT,
    logLevel: "error",
    appType: "custom",
    server: { middlewareMode: true, watch: null, hmr: false },
    resolve: { preserveSymlinks: true },
  });
  try {
    const { PAID_SCENE_IDS, sceneStage } = await server.ssrLoadModule("/src/render/scenes/index.ts");
    const { listScenes } = await server.ssrLoadModule("/src/render/scene.ts");
    return listScenes()
      .filter((s) => !PAID_SCENE_IDS.has(s.id))
      .filter((s) => drafts || sceneStage(s.id) !== "draft")
      .map((s) => ({ id: s.id, name: s.name }));
  } finally {
    await server.close();
  }
}

async function startPreview() {
  if (!existsSync(resolve(distDir, "index.html"))) {
    throw new Error(`${distDir}/index.html is missing: build first (node node_modules/vite/bin/vite.js build)`);
  }
  // 127.0.0.1 counts as local, so the page does not report usage.
  const server = await preview({
    configFile: false,
    root: ROOT,
    logLevel: "error",
    build: { outDir: distDir },
    preview: { host: "127.0.0.1", port, strictPort: false },
  });
  const url = server.resolvedUrls?.local?.[0];
  if (!url) throw new Error("preview server reported no local URL");
  return { server, origin: url.replace(/\/$/, "") };
}

function isAllowed(msg) {
  const url = msg.location().url ?? "";
  return ALLOWED_CONSOLE.some((a) => url.startsWith(a.urlPrefix) && a.text.test(msg.text()));
}

/** Runs in the page: clicks tile `n` of the panel's filters, and says whether there is one. */
function pickFilter(n) {
  if (!document.querySelector(".vc-tiles")?.checkVisibility()) document.getElementById("menuBtn").click();
  const tile = document.querySelectorAll(".vc-tiles > button")[n];
  window.__smokeNewShader = false;
  tile?.click();
  return tile !== undefined;
}

async function smokeScene(browser, helper, origin, scene, { filters = false } = {}) {
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
  try {
    await context.addInitScript(() => {
      window.__smokeFrames = 0;
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (cb) =>
        raf((t) => {
          window.__smokeFrames++;
          cb(t);
        });
      const used = new WeakSet();
      const useProgram = WebGL2RenderingContext.prototype.useProgram;
      WebGL2RenderingContext.prototype.useProgram = function (program) {
        if (program && !used.has(program)) window.__smokeNewShader = true;
        if (program) used.add(program);
        return useProgram.call(this, program);
      };
    });
    const page = await context.newPage();
    const problems = [];
    page.on("console", (msg) => {
      if ((msg.type() === "error" || /Shader compile error|^Compositor: |^Filters could not be loaded/.test(msg.text())) && !isAllowed(msg)) {
        problems.push(`console ${msg.type()}: ${clip(msg.text())}`);
      }
    });
    page.on("pageerror", (err) => problems.push(`page error: ${clip(err.message)}`));
    page.on("crash", () => problems.push("page crashed"));

    const frameIsBlank = async () => {
      const png = await page.screenshot({ animations: "disabled", timeout: capMs });
      return helper.evaluate(async (b64) => {
        const blob = await (await fetch(`data:image/png;base64,${b64}`)).blob();
        const bmp = await createImageBitmap(blob);
        const c = new OffscreenCanvas(bmp.width, bmp.height);
        const ctx = c.getContext("2d");
        ctx.drawImage(bmp, 0, 0);
        const d = ctx.getImageData(0, 0, bmp.width, bmp.height).data;
        const min = [255, 255, 255];
        const max = [0, 0, 0];
        for (let i = 0; i < d.length; i += 4) {
          for (let k = 0; k < 3; k++) {
            if (d[i + k] < min[k]) min[k] = d[i + k];
            if (d[i + k] > max[k]) max[k] = d[i + k];
          }
        }
        return [0, 1, 2].map((k) => max[k] - min[k]);
      }, png.toString("base64")).then((spread) => spread.every((s) => s <= MAX_BLANK_SPREAD));
    };

    const opened = Date.now();
    let since = opened;
    await page.goto(`${origin}/?audio=synthetic&bpm=120#/v/${scene.id}`, { waitUntil: "load" });
    await page.addStyleTag({
      content:
        "html,body{background:#000!important} body *{visibility:hidden!important} #gl{visibility:visible!important}",
    });

    let seenAt = 0;
    let seenFrames = 0;
    let lastBlankCheck = 0;
    let state = { hash: "", tag: "", frames: 0, newShader: false };
    let blankChecks = 0;
    // The tile picked last. The first, 0, is the plain scene: with it the panel
    // opens, and what that draws with must not pass for a filter.
    let picked = -1;
    while (Date.now() - since < capMs) {
      state = await page.evaluate(() => ({
        hash: location.hash,
        tag: document.getElementById("sceneTag")?.textContent ?? "",
        frames: window.__smokeFrames,
        newShader: window.__smokeNewShader,
      }));
      if (problems.length) return { ok: false, reason: problems[0], retry: false };
      if (state.hash !== `#/v/${scene.id}`) {
        return { ok: false, reason: `left the scene (hash is ${state.hash || "empty"})`, retry: false };
      }
      const now = Date.now();
      if (!seenAt && picked > 0) {
        if (state.newShader) {
          seenAt = now;
          seenFrames = state.frames;
        }
      } else if (!seenAt && state.tag === scene.name && now - lastBlankCheck >= BLANK_CHECK_MS) {
        lastBlankCheck = now;
        blankChecks++;
        if (!(await frameIsBlank())) {
          seenAt = Date.now();
          seenFrames = state.frames;
        }
      }
      if (seenAt && Date.now() - seenAt >= SETTLE_MS && state.frames - seenFrames >= SETTLE_FRAMES) {
        if (problems.length) return { ok: false, reason: problems[0], retry: false };
        // Only now: right after the pick a screenshot can still show the picture before it.
        if (picked > 0 && (await frameIsBlank())) return { ok: false, reason: `filter ${picked}: blank frame`, retry: true };
        if (filters && (await page.evaluate(pickFilter, picked + 1))) {
          picked++;
          since = Date.now();
          seenAt = 0;
          continue;
        }
        if (filters && picked < 1) return { ok: false, reason: "the panel has no filter tiles", retry: false };
        return { ok: true, seconds: (Date.now() - opened) / 1000, frames: state.frames };
      }
      await page.waitForTimeout(POLL_MS);
    }
    if (problems.length) return { ok: false, reason: problems[0], retry: false };
    const cause = seenAt
      ? `timed out after ${capMs} ms waiting for ${SETTLE_FRAMES} frames (frames=${state.frames - seenFrames})`
      : picked > 0
        ? `not drawn within ${capMs} ms of its click`
        : state.tag === scene.name
          ? `blank frame (uniform, ${blankChecks} checks), frames=${state.frames}`
          : `timed out after ${capMs} ms before the scene started (tag "${state.tag}", frames=${state.frames})`;
    return { ok: false, reason: picked > 0 ? `filter ${picked}: ${cause}` : cause, retry: true };
  } catch (err) {
    const text = clip(String(err?.message ?? err));
    // A frame so slow that Playwright's screenshot times out.
    return { ok: false, reason: `harness error: ${text}`, retry: /Timeout/.test(text) };
  } finally {
    await context.close();
  }
}

async function main() {
  const every = await freeScenes({ drafts: has("--drafts") });
  const wanted = (id) => only.length === 0 || only.includes(id);
  const scenes = every.filter((s) => wanted(s.id));
  if (has("--list")) {
    for (const s of scenes) console.log(s.id);
    return 0;
  }
  const runs = scenes.map((scene) => ({ name: scene.id, scene, filters: false }));
  if (wanted("filters")) runs.push({ name: "filters", scene: every.find((s) => s.id === FILTER_SCENE), filters: true });
  if (runs.length === 0) {
    console.error("no scenes to test");
    return 1;
  }

  const t0 = Date.now();
  const { server, origin } = await startPreview();
  let browser;
  try {
    console.log(`serving ${distDir} at ${origin}`);
    browser = await chromium.launch({
      args: [
        "--enable-unsafe-swiftshader",
        "--ignore-gpu-blocklist",
        "--autoplay-policy=no-user-gesture-required",
        ...(has("--software") ? ["--use-gl=angle", "--use-angle=swiftshader"] : []),
      ],
    });
    const helper = await browser.newPage();
    await helper.goto("about:blank");

    let failed = 0;
    for (const { name, scene, filters } of runs) {
      let r = await smokeScene(browser, helper, origin, scene, { filters });
      if (!r.ok && r.retry) r = await smokeScene(browser, helper, origin, scene, { filters });
      if (r.ok) console.log(`ok   ${name} ${r.seconds.toFixed(1)}s frames=${r.frames}`);
      else {
        failed++;
        console.log(`FAIL ${name}: ${r.reason}`);
      }
    }
    const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
    console.log(`${runs.length - failed}/${runs.length} passed in ${elapsed}s`);
    return failed ? 1 : 0;
  } finally {
    await browser?.close();
    await server.close();
  }
}

process.exit(await main().catch((err) => {
  console.error(err.message ?? err);
  return 1;
}));
