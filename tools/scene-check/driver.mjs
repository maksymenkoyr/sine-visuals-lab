// Starts what tools/scene-check.mjs needs and hands back pages to run scenes
// in: the feeds (feeds.ts, made once), a bundle of the app's half (app.ts), a
// small file server that also has the scenes' media, and Chromium on the real
// GPU.
//
// The bundle is one plain script, dynamic imports included, because shell.mjs
// evaluates it again for every run. It is built from any checkout's src/, so a
// change can be measured against main with this checkout's page and measures.
// NODE_ENV is "development" for that build: the check moves sliders through
// src/tuning/overrides.ts, which a production build leaves out.

import { spawnSync } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { basename, dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { build } from "vite";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../..");
const TYPES = { ".html": "text/html", ".mjs": "text/javascript", ".js": "text/javascript", ".f32": "application/octet-stream", ".json": "application/json", ".svg": "image/svg+xml" };

/** The main checkout's cache, which outlives worktrees. */
export function cacheRoot() {
  const git = spawnSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: ROOT, encoding: "utf8" });
  return join(git.stdout.trim(), "..", "tools", ".cache", "scene-check");
}

export function loadFeeds() {
  const made = spawnSync(process.execPath, [join(HERE, "feeds.ts")], { cwd: ROOT, encoding: "utf8" });
  if (made.status !== 0) throw new Error(`feeds.ts failed:\n${made.stderr}`);
  const dir = join(cacheRoot(), "feeds");
  return { dir, index: JSON.parse(readFileSync(join(dir, "index.json"), "utf8")) };
}

/** Bundles app.ts against `checkout`'s src/ into `outDir`/check.js. */
export async function bundleApp(outDir, checkout = ROOT) {
  mkdirSync(outDir, { recursive: true });
  const before = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  try {
    await build({
      root: checkout,
      configFile: false,
      mode: "development",
      logLevel: "error",
      publicDir: false,
      resolve: { preserveSymlinks: true },
      plugins: [
        {
          name: "scene-check-src",
          enforce: "pre",
          resolveId(source, importer) {
            if (importer?.startsWith(HERE) && source.startsWith("../../src/")) return join(checkout, source.slice("../../".length));
            return null;
          },
        },
      ],
      build: {
        outDir,
        emptyOutDir: true,
        target: "esnext",
        minify: false,
        modulePreload: false,
        reportCompressedSize: false,
        chunkSizeWarningLimit: 1e6,
        rollupOptions: { input: join(HERE, "app.ts"), output: { format: "iife", entryFileNames: "check.js", inlineDynamicImports: true } },
      },
    });
  } finally {
    if (before === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = before;
  }
}

/** Serves the page, a bundle's folder, the feeds and `checkout`'s scene media on a free port. */
export async function serve(bundleDir, feedDir, checkout = ROOT) {
  const find = (path) => {
    if (path === "/") return join(HERE, "index.html");
    if (path === "/favicon.ico") return join(ROOT, "public", "favicon.ico");
    if (path === "/shell.mjs" || path === "/feedFormat.mjs") return join(HERE, basename(path));
    if (path === "/sceneCheckLib.mjs") return join(HERE, "..", "sceneCheckLib.mjs");
    if (path.startsWith("/feeds/")) return join(feedDir, basename(path));
    const dir = path.startsWith("/media/") ? join(checkout, "public") : bundleDir;
    const file = resolve(dir, `.${path}`);
    return file.startsWith(dir + sep) ? file : null;
  };
  const server = createServer((req, res) => {
    const file = find(decodeURIComponent(new URL(req.url, "http://x").pathname));
    if (!file || !existsSync(file)) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
    createReadStream(file).pipe(res);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

export function startBrowser() {
  return chromium.launch({
    channel: "chromium",
    headless: true,
    args: ["--enable-gpu", "--use-angle=metal", "--enable-gpu-rasterization", "--ignore-gpu-blocklist"],
  });
}

/** A page with window.__check ready. */
export async function openPage(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e.message).slice(0, 400)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text().slice(0, 400));
  });
  await page.goto(url);
  await page.waitForFunction(() => window.__check, null, { timeout: 60_000 }).catch((e) => {
    throw new Error(`the scene-check page did not start: ${errors.join(" | ") || e.message}`);
  });
  const call = (name) => (...args) => page.evaluate(([n, a]) => window.__check[n](...a), [name, args]);
  return {
    errors,
    run: call("run"),
    listen: call("listen"),
    compare: call("compare"),
    strip: call("strip"),
    photo: call("photo"),
    drop: call("drop"),
    scenes: call("scenes"),
    gpu: call("gpu"),
    lost: call("lost"),
    close: () => context.close(),
  };
}
