#!/usr/bin/env node
// Finds settings the Random button makes unusable: it rolls a scene many times
// (src/render/randomLook.ts), plays each roll for a moment and counts the ones
// that come out black, white or strobing.
//
//   node tools/random-rolls.mjs caustics sky    # these scenes
//   node tools/random-rolls.mjs --all           # every scene outside the drafts
//   node tools/random-rolls.mjs sky --rolls 200 --pages 3
//   node tools/random-rolls.mjs sky --sheet     # pictures of the first rolls
//
// The scene plays as in tools/scene-check.mjs, on the same virtual clock and the
// same recorded songs, so the same roll gives the same numbers twice. All rolls
// hear one loud stretch of one song, after the scene has drawn for a while.
//
// The scene as it comes is played on that stretch first. What it does there is
// the scene's own: a roll is blamed only for being worse, and on a dark scene
// only for being much darker.
//
// The page does the rolling: the app's modules read Vite's build flags, so Node
// can't import them. The page is tools/scene-check's with a little on top
// (ENTRY), added here rather than in its app.ts, which has to build against
// older checkouts too.
//
// Under a scene with many unusable rolls is what cures them: a few of those are
// played again and again, each time with one of their settings back at its
// default. The settings that cure most are where to look first for a `random`
// range (SceneSetting) to narrow. Nothing is Auto in this page, so every setting
// a roll may touch is rolled.
//
// Output, in the main checkout's tools/.cache/random-rolls/<scene>/ (never in
// the repo): rolls.json and, with --sheet, sheet.jpg.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { cacheRoot, loadFeeds, openPage, serve, startBrowser } from "./scene-check/driver.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const SIZE = [480, 270];
const SETTLE_SEC = 2;
const SEC = 2;
/** Picture samples a second; has to divide the feed's rate. */
const HZ = 20;
/** Earliest start of the stretch, so the music has played long enough before it. */
const FROM_SEC = 16;
const MAX_PAGES = 3;
/** A page is replaced after this many runs, as in tools/scene-check.mjs. */
const RUNS_PER_PAGE = 90;

const BLACK_LIGHT = 0.03;
const BLACK_SEC = 1;
/** A roll of a dark scene is black below this share of the light the scene has as it comes. */
const BLACK_SHARE = 0.4;
const WHITE_SEC = 1;
const FLASHES_PER_SEC = 3;
const FAULTS = ["black", "white", "strobing"];
/** Past this share of unusable rolls, the table says what cures them. */
const TOLERATED = 0.02;
/** How many unusable rolls are tried for a cure, and how many cures are named. */
const TRIED = 5;
const NAMED = 4;

const SHEET_ROLLS = 24;
const SHEET_COLUMNS = 4;
const SHOT_WIDTH = 320;

const ENTRY = "random-rolls-entry";
const src = (path) => JSON.stringify(join(ROOT, path));
const ENTRY_CODE = `
import ${src("tools/scene-check/app.ts")};
import { PALETTES } from ${src("src/render/palette.ts")};
import { rollLook } from ${src("src/render/randomLook.ts")};
import { listScenes } from ${src("src/render/scene.ts")};
import { settingDefault } from ${src("src/render/sceneSettings.ts")};
import { loadWholePicture } from ${src("src/render/wholePicture.ts")};

const app = globalThis.__sceneCheckApp;
const open = app.open;
// What draws the Whole picture sliders comes late (src/lateModule.ts),
// and a run never waits for it: without this a roll's sliders would be missing
// from its first frames, or from all of them.
app.open = async (gl, options) => {
  await loadWholePicture();
  return open(gl, options);
};
app.rolls = (id, seeds) => {
  const scene = listScenes().find((s) => s.id === id);
  // "neon" is what a run shows when it names no palette, so it is the one on screen.
  const paletteIds = PALETTES.map((p) => p.id).filter((p) => p !== "neon");
  return seeds.map((seed) => {
    const { manual, paletteId } = rollLook({ sceneId: id, specs: scene.settings, seed, onAuto: () => false, defaultOf: (s) => settingDefault(id, s), paletteIds });
    return { values: manual, paletteId };
  });
};
`;

/** A message for whoever typed the command, not a crash. */
class Refusal extends Error {}
function fail(text) {
  throw new Refusal(text);
}

function parse(args) {
  const o = { ids: [], all: false, sheet: false, rolls: 60, pages: 2 };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--all") o.all = true;
    else if (a === "--sheet") o.sheet = true;
    else if (a === "--rolls" || a === "--pages") {
      const n = Number(args[++i]);
      if (!Number.isInteger(n) || n < 1) fail(`${a} takes a whole number from 1`);
      o[a.slice(2)] = n;
    } else if (a.startsWith("--")) fail(`no option ${a}`);
    else o.ids.push(...a.split(","));
  }
  if (!o.ids.length && !o.all) fail("name scenes (caustics sky) or pass --all");
  if (o.pages > MAX_PAGES) fail(`--pages goes up to ${MAX_PAGES}`);
  return o;
}

async function bundle(outDir) {
  const before = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  try {
    await build({
      root: ROOT,
      configFile: false,
      mode: "development",
      logLevel: "error",
      publicDir: false,
      resolve: { preserveSymlinks: true },
      plugins: [
        {
          name: ENTRY,
          resolveId: (source) => (source === ENTRY ? `\0${ENTRY}` : null),
          load: (id) => (id === `\0${ENTRY}` ? ENTRY_CODE : null),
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
        rollupOptions: { input: ENTRY, output: { format: "iife", entryFileNames: "check.js", inlineDynamicImports: true } },
      },
    });
  } finally {
    if (before === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = before;
  }
}

/** Runs each job on one of `size` pages, a browser apiece. A job that breaks its
 *  page is tried once more on a new one. */
function pagePool(size, url) {
  const slots = Array.from({ length: size }, () => ({ browser: null, page: null, runs: 0, warmed: null }));
  const fresh = async (slot) => {
    if (slot.page && slot.runs < RUNS_PER_PAGE && !(await slot.page.lost().catch(() => true))) return slot.page;
    await slot.browser?.close().catch(() => {});
    slot.browser = await startBrowser();
    const page = await openPage(slot.browser, url);
    const [tab] = slot.browser.contexts()[0].pages();
    slot.page = { ...page, evaluate: (fn, arg) => tab.evaluate(fn, arg) };
    slot.runs = 0;
    slot.warmed = null;
    return slot.page;
  };
  return {
    async all(jobs, warm) {
      const results = new Array(jobs.length);
      let next = 0;
      await Promise.all(
        slots.map(async (slot) => {
          while (next < jobs.length) {
            const i = next++;
            for (let attempt = 0; ; attempt++) {
              try {
                const page = await fresh(slot);
                if (warm && slot.warmed !== warm) {
                  await warm(page);
                  slot.warmed = warm;
                }
                slot.runs++;
                results[i] = await jobs[i](page);
                break;
              } catch (e) {
                await slot.browser?.close().catch(() => {});
                slot.page = null;
                if (attempt) {
                  results[i] = { error: String(e.message ?? e).slice(0, 300) };
                  break;
                }
              }
            }
          }
        }),
      );
      return results;
    },
    close: () => Promise.all(slots.map((s) => s.browser?.close().catch(() => {}))),
  };
}

/** The loudest stretch of the song nearest the middle tempo. */
function loudStretch({ index }) {
  const songs = index.feeds.filter((f) => f.kind !== "quiet").sort((a, b) => a.bpm - b.bpm);
  const feed = songs[Math.floor(songs.length / 2)];
  // `loud` has two readings a second.
  const length = (SEC + SETTLE_SEC) * 2;
  let best = { from: FROM_SEC, loud: -1 };
  for (let at = (FROM_SEC - SETTLE_SEC) * 2; at + length <= feed.loud.length; at++) {
    const loud = feed.loud.slice(at + SETTLE_SEC * 2, at + length).reduce((a, b) => a + b, 0);
    if (loud > best.loud) best = { from: at / 2 + SETTLE_SEC, loud };
  }
  return { feed: feed.id, from: best.from, synthetic: feed.kind === "synthetic" };
}

/** `own`: the scene as it comes, which a roll is held against. */
const faultsOf = (m, own) => ({
  black: (m.light < BLACK_LIGHT || m.blackSec > BLACK_SEC) && (!own || m.light < own.light * BLACK_SHARE),
  white: m.whiteSec > WHITE_SEC && (!own || m.whiteSec > own.whiteSec),
  strobing: m.flashesPerSec > FLASHES_PER_SEC && (!own || m.flashesPerSec > own.flashesPerSec),
});

/** What cures the first few unusable rolls when it alone goes back to the
 *  scene's default, the best cure first. */
async function cures(pool, scene, base, own, rolls, warm) {
  const bad = rolls.filter((r) => r.blamed.length).slice(0, TRIED);
  const defaults = new Map(scene.settings.map((s) => [s.key, s.default]));
  const tries = bad.flatMap((r) => [
    ...Object.keys(r.values)
      .filter((key) => r.values[key] !== defaults.get(key))
      .map((key) => ({ name: key, was: r.values[key], run: { set: { ...r.values, [key]: defaults.get(key) }, palette: r.paletteId } })),
    { name: "the palette", was: r.paletteId, run: { set: r.values } },
  ]);
  const results = await pool.all(tries.map((t) => (p) => p.run({ ...base, ...t.run })), warm);
  const found = new Map();
  results.forEach((r, i) => {
    if (r.error || Object.values(faultsOf(r.metrics, own)).some(Boolean)) return;
    const { name, was } = tries[i];
    found.set(name, [...(found.get(name) ?? []), was]);
  });
  const lines = [...found].sort((a, b) => b[1].length - a[1].length).slice(0, NAMED);
  if (!lines.length) return [`nothing alone cures any of ${bad.length}`];
  return lines.map(([name, was]) => `${name} back at its default cures ${was.length} of ${bad.length} (it was ${was.sort().join(", ")})`);
}

const percent = (share) => `${Math.round(share * 100)}%`;

/** `tiles`: [{ picture, label }] laid out in rows, drawn by a page's canvas. */
function contactSheet(page, tiles) {
  return page.evaluate(
    async ([list, columns, width]) => {
      const pictures = await Promise.all(
        list.map(async (t) => {
          const image = new Image();
          image.src = t.picture;
          await image.decode();
          return image;
        }),
      );
      const height = Math.max(...pictures.map((p) => p.height));
      const gap = 6;
      const label = 20;
      const canvas = document.createElement("canvas");
      canvas.width = columns * (width + gap) + gap;
      canvas.height = Math.ceil(list.length / columns) * (height + label + gap) + gap;
      const g = canvas.getContext("2d");
      g.fillStyle = "#1b1b1f";
      g.fillRect(0, 0, canvas.width, canvas.height);
      g.font = "13px system-ui";
      g.textBaseline = "top";
      list.forEach((t, i) => {
        const x = gap + (i % columns) * (width + gap);
        const y = gap + Math.floor(i / columns) * (height + label + gap);
        g.fillStyle = "#e8e8ee";
        g.fillText(t.label, x, y + 2);
        g.drawImage(pictures[i], x, y + label);
      });
      return canvas.toDataURL("image/jpeg", 0.88);
    },
    [tiles, SHEET_COLUMNS, SHOT_WIDTH],
  );
}

async function checkScene(pool, scene, stretch, o, outRoot) {
  const base = { scene: scene.id, feed: stretch.feed, from: stretch.from, sec: SEC, settleSec: SETTLE_SEC, hz: HZ, size: SIZE };
  // Thrown away: a scene's first run in a page can hold a black frame while its shaders compile.
  const warm = (p) => p.run({ ...base, sec: 0.6, settleSec: 0.2 });
  const [asItComes] = await pool.all([(p) => p.run(base)], warm);
  if (asItComes.error) return { error: asItComes.error };
  const had = faultsOf(asItComes.metrics);
  const seeds = Array.from({ length: o.rolls }, (_, i) => i + 1);
  const [rolled] = await pool.all([(p) => p.evaluate(([id, list]) => globalThis.__sceneCheckApp.rolls(id, list), [scene.id, seeds])], warm);
  if (rolled.error) return { error: rolled.error };

  let done = 0;
  const rolls = await pool.all(
    seeds.map((seed, i) => async (p) => {
      const { values, paletteId } = rolled[i];
      const pictured = o.sheet && i < SHEET_ROLLS;
      const keep = pictured ? { keep: "roll", shots: [SEC / 2], shotWidth: SHOT_WIDTH } : {};
      const r = await p.run({ ...base, set: values, palette: paletteId, ...keep });
      const picture = pictured ? await p.photo("roll", 0) : null;
      if (pictured) await p.drop(["roll"]);
      process.stderr.write(`${scene.id} ${++done}/${seeds.length}\r`);
      if (r.error) return { seed, values, paletteId, picture, error: r.error };
      const faults = faultsOf(r.metrics, asItComes.metrics);
      const blamed = FAULTS.filter((f) => faults[f]);
      const { light, used, blackSec, whiteSec, flashesPerSec } = r.metrics;
      return { seed, values, paletteId, picture, metrics: { light, used, blackSec, whiteSec, flashesPerSec }, blamed, unusable: blamed.length > 0 };
    }),
    warm,
  );
  process.stderr.write("\n");
  // A roll that does not draw at all is as unusable as one can be.
  rolls.forEach((r, i) => {
    if (r.error) Object.assign(r, { seed: seeds[i], ...rolled[i], blamed: [], unusable: true });
  });

  const dir = join(outRoot, scene.id);
  mkdirSync(dir, { recursive: true });
  const tiles = rolls.filter((r) => r.picture).map((r) => ({ picture: r.picture, label: `roll ${r.seed} · ${r.paletteId}${r.blamed.length ? ` · ${r.blamed.join(", ")}` : ""}` }));
  if (tiles.length) {
    const [sheet] = await pool.all([(p) => contactSheet(p, tiles)]);
    if (typeof sheet === "string") writeFileSync(join(dir, "sheet.jpg"), Buffer.from(sheet.split(",")[1], "base64"));
    else console.error(`${scene.id}: no sheet: ${sheet.error}`);
  }
  for (const r of rolls) delete r.picture;

  const count = Object.fromEntries(FAULTS.map((f) => [f, rolls.filter((r) => r.blamed.includes(f)).length]));
  const failed = rolls.filter((r) => r.error).length;
  const unusable = rolls.filter((r) => r.unusable).length / rolls.length;
  const already = FAULTS.filter((f) => had[f]);
  const look = unusable > TOLERATED ? await cures(pool, scene, base, asItComes.metrics, rolls, warm) : [];
  writeFileSync(join(dir, "rolls.json"), JSON.stringify({ id: scene.id, synthetic: stretch.synthetic, asItComes: asItComes.metrics, count, failed, unusable, look, rolls }, null, 1));
  return { count, failed, unusable, already, look, dir };
}

async function main() {
  const o = parse(process.argv.slice(2));
  const feeds = loadFeeds();
  const stretch = loudStretch(feeds);
  const outRoot = join(cacheRoot(), "..", "random-rolls");
  const bundleDir = mkdtempSync(join(tmpdir(), "random-rolls-"));
  const clean = () => rmSync(bundleDir, { recursive: true, force: true });
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.on(signal, () => {
      clean();
      process.exit(130);
    });
  }
  let server = null;
  let pool = null;
  try {
    await bundle(bundleDir);
    server = await serve(bundleDir, feeds.dir);
    pool = pagePool(o.pages, server.url);
    const [all] = await pool.all([(p) => p.scenes()]);
    if (all.error) throw new Error(all.error);
    const missing = o.ids.find((id) => !all.some((s) => s.id === id));
    if (missing) fail(`no scene "${missing}"`);
    const wanted = all.filter((s) => (o.ids.length ? o.ids.includes(s.id) : s.stage !== "draft"));

    if (stretch.synthetic) console.log("Measured on a synthetic beat: this machine has none of the songs.");
    console.log("| Scene | Rolls | Black | White | Strobing | Unusable |\n|---|---|---|---|---|---|");
    for (const scene of wanted) {
      const r = await checkScene(pool, scene, stretch, o, outRoot);
      if (r.error) {
        console.log(`| ${scene.id} | does not draw: ${r.error} |`);
        process.exitCode = 1;
        continue;
      }
      const notes = [
        ...(r.already.length ? [`${r.already.join(" and ")} as it comes: only worse counts`] : []),
        ...(r.failed ? [`${r.failed} did not draw`] : []),
      ];
      console.log(`| ${scene.id} | ${o.rolls} | ${r.count.black} | ${r.count.white} | ${r.count.strobing} | ${percent(r.unusable)}${notes.length ? ` (${notes.join("; ")})` : ""} |`);
      for (const line of r.look) console.log(`    ${line}`);
    }
    console.log(`\nrolls${o.sheet ? " and sheets" : ""} in ${resolve(outRoot)}`);
  } finally {
    await pool?.close();
    server?.close();
    clean();
  }
}

main().catch((e) => {
  console.error(e instanceof Refusal ? `random-rolls: ${e.message}` : e);
  process.exit(2);
});
