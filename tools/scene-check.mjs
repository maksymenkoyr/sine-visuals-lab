#!/usr/bin/env node
// Finds what is plainly wrong with a scene, without anyone watching it: does
// it fill the frame, follow the music and rest in silence, and does every
// control change the picture over its whole range?
//
//   npm run scene-check -- caustics sky          # the scene and every control
//   npm run scene-check -- --all                 # every scene outside the drafts
//   npm run scene-check -- caustics --only scene # just the scene measures (seconds)
//   npm run scene-check -- caustics --controls grain,flare
//   npm run scene-check -- caustics --set grain=0.4,flare=1   # as it looks with other values, into tried/
//   npm run scene-check -- caustics --played 120    # as it looks two minutes into a song, into tried/
//   npm run scene-check -- caustics --stills 2,12   # full-size pictures instead of measures
//   npm run scene-check -- caustics --against origin/main   # this checkout beside another version
//   npm run scene-check -- caustics --at scene-caustics --against origin/main   # another branch instead of this checkout
//   npm run scene-check -- caustics --before     # what a plan is made from, into before/
//   npm run scene-check -- --plans <result file>   # keep what scene-deep-check returned
//
// The scene plays six real songs and silence on a virtual clock
// (tools/scene-check/shell.mjs), so a result does not depend on how busy the
// machine is, and the same code gives the same numbers twice. Then each
// control is moved through its range, and past its ends, over the same five
// seconds of music, and the pictures are compared.
//
// What the faults mean, and every threshold, is in sceneCheckLib.mjs. It can
// say that a control does nothing or that a scene is empty. It can't say that
// a scene is good: docs/scene-factory.md has the part with eyes.
//
// A scene too slow for its sweep is swept on a lower preset and at fewer values.
// That is decided once, by the clock, and kept in its report, or a busy machine
// would change the result; --before and --against sweep the same way.
// Delete its reports to have it decided again.
//
// Output, in the main checkout's tools/.cache/scene-check/now/<scene>/ (never
// in the repo): report.json, report.md, moments.jpg (the scene over a song, then
// in silence) and controls/<key>.jpg, one strip per control with a row per
// value. The table on stdout names songs by their tempo only, so it can go in
// a pull request. --against writes the other version beside it in against/, and
// pairs/ for .claude/workflows/scene-judge.js: both sheets under names that
// don't say which is new, and pairs.json, the workflow's `args`. --stills writes
// stills/: the scene a second after it is picked, at each second named (counted
// like the rows of moments.jpg) and in silence. Teeth on an edge, steps in a
// gradient and noise show only there. --before measures into before/, which a plan
// is made from and its builder compares with; no other run writes there, or a scene
// measured again meanwhile would pass for the one the plan is about. --plans takes
// the result file of a scene-deep-check run apart into plans/<scene>.json,
// which scene-build.js's builders read, so a plan can be edited in between.
//
// More pages at once (--pages, default 2) finish sooner; pictures don't change,
// but each holds a browser and a GPU context.

import { spawnSync } from "node:child_process";
import { randomInt } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { bundleApp, cacheRoot, loadFeeds, openPage, serve, startBrowser } from "./scene-check/driver.mjs";
import {
  CHAOS_SETTLE_SEC,
  CHAOS_SHARE,
  changeOver,
  controlsNow,
  controlVerdicts,
  doubles,
  effectOf,
  FAST_KICK_SEC,
  isPlugged,
  isUnseen,
  LATE_SEC,
  lookNoise,
  median,
  nudged,
  pickWindow,
  sceneVerdict,
  settleOf,
  strongWireFault,
  sweepValues,
  wireWindow,
} from "./sceneCheckLib.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SONG_SEC = 8;
const SWEEP_SEC = 5;
/** A sweep draws at the rate of the app's low preset: it only compares its runs
 *  with each other, and there are hundreds of them. */
const SWEEP_FPS = 30;
/** A scene whose sweep run takes longer than this is swept on the app's mid
 *  preset, and with fewer values per slider when that is still too slow. */
const HEAVY_MS = 2500;
/** Values a slider is drawn at. */
const VALUES = 7;
const FEWER_VALUES = 5;
/** The songs play at this size: the measuring grid is far coarser, and a full
 *  HD frame costs twice as much. SHAPES has that one, for errors. */
const SONG_SIZE = [1280, 720];
const SHAPES = [
  [1920, 1080],
  [1440, 900],
  [390, 844],
];
/** The first seconds after a scene starts, cut into stretches this long to see
 *  when it stops growing. */
const GROW_SEC = 12;
const GROW_STEP = 2;
/** Where in the sweep's song the moments sheet and the stills start. */
const SHEET_FROM = 14;
/** One look at the scene while the sheet's song plays, as long as a row of the
 *  sheet, and how far apart two of them are compared. */
const LOOK_SEC = 1.25;
const LATER_SEC = 10;
const STILL_SIZE = [1920, 1080];
const STILL_WIDTH = 1600;
/** How long a scene draws before its stills when no report says how long it needs. */
const STILL_SETTLE_SEC = 4;
/** On a machine without the local songs (scene-check/feeds.ts). */
const NO_SONGS = "**Measured on one synthetic beat, because this machine has none of the songs. It doesn't show how the scene follows real music.**";
/** A page is replaced after this many runs: each run evaluates the app again,
 *  and what a scene doesn't free adds up on the GPU. */
const RUNS_PER_PAGE = 90;

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n, d) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : d;
};
const SWITCHES = new Set(["--all", "--before"]);
const VALUED = new Set(["--only", "--controls", "--set", "--played", "--stills", "--at", "--against", "--pages", "--out", "--plans"]);
const ids = args.filter((a, i) => !a.startsWith("--") && !VALUED.has(args[i - 1])).flatMap((a) => a.split(","));
const onlyControls = opt("--controls", null)?.split(",") ?? null;
const pages = Number(opt("--pages", "2"));
const set = Object.fromEntries((opt("--set", "") || "").split(",").filter(Boolean).map((pair) => [pair.split("=")[0], Number(pair.split("=")[1])]));
/** Seconds the song has gone round before the scene draws. */
const playedSec = Number(opt("--played", "0"));
const trying = Object.keys(set).length > 0 || playedSec > 0;
/** Where this run's pictures go: a trial never replaces the scene's own report. */
const target = trying ? "tried" : flag("--before") ? "before" : "now";
const only = trying ? "scene" : opt("--only", null);
const at = opt("--at", null);
const against = opt("--against", null);
const stills = opt("--stills", null)?.split(",").map(Number) ?? null;
const outRoot = opt("--out", cacheRoot());

/** What this run has to clean up. A checkout stays registered with git and a
 *  bundle on disk when the process is stopped before its `finally`. */
const undo = new Set();
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => {
    for (const f of undo) f();
    process.exit(130);
  });
}
/** Runs `work`, then `clean`, whatever ends it. */
async function cleaning(clean, work) {
  undo.add(clean);
  try {
    return await work();
  } finally {
    undo.delete(clean);
    clean();
  }
}

/** A message for whoever typed the command, not a crash. */
class Refusal extends Error {}
function fail(text) {
  throw new Refusal(text);
}

const round = (v) => (typeof v === "number" ? Number(v.toPrecision(4)) : v);
const pct = (v) => `${Math.round(v * 100)}%`;

/** Pages that run jobs side by side, each replaced before it gets tired and
 *  after it breaks. `setup` runs on every new page. */
class Pool {
  constructor(size, url) {
    this.size = size;
    this.url = url;
    this.slots = Array.from({ length: size }, () => ({ browser: null, page: null, runs: 0, setupFor: null }));
  }

  async page(slot, setup) {
    if (slot.page && slot.runs < RUNS_PER_PAGE && !(await slot.page.lost().catch(() => true))) {
      if (slot.setupFor !== setup) {
        await slot.page.drop();
        await setup?.(slot.page);
        slot.setupFor = setup;
      }
      return slot.page;
    }
    await slot.browser?.close().catch(() => {});
    slot.browser = await startBrowser();
    slot.page = await openPage(slot.browser, this.url);
    slot.runs = 0;
    const run = slot.page.run;
    slot.page.run = (req) => {
      slot.runs++;
      return run(req);
    };
    await setup?.(slot.page);
    slot.setupFor = setup;
    return slot.page;
  }

  /** `jobs`: functions of a page. A job that breaks its page is tried once more on a new one. */
  async all(jobs, setup) {
    const results = new Array(jobs.length);
    let next = 0;
    await Promise.all(
      this.slots.map(async (slot) => {
        while (next < jobs.length) {
          const i = next++;
          for (let attempt = 0; ; attempt++) {
            try {
              results[i] = await jobs[i](await this.page(slot, setup));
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
  }

  async close() {
    await Promise.all(this.slots.map((s) => s.browser?.close().catch(() => {})));
  }
}

/** The folders whose moments.jpg this run wrote: any other is from an earlier one. */
const sheetsDrawn = new Set();
const save = (file, dataUrl) => writeFileSync(file, Buffer.from(dataUrl.split(",")[1], "base64"));

/** Whether the scene's record says it is calm on purpose. */
function calmOnPurpose(checkout, id) {
  try {
    return /^Calm on purpose\b/m.test(readFileSync(join(checkout, "docs/scenes", `${id}.md`), "utf8"));
  } catch {
    return false;
  }
}

/** How long this scene must draw before it is measured, and how far apart two
 *  seeds of the default settings are. `sweep` is how it was swept before. */
async function profileScene(pool, scene, feeds, warm, sweep) {
  const feed = feeds.sweep;
  const base = { scene: scene.id, feed: feed.id, fps: SWEEP_FPS };
  const [grown] = await pool.all([(p) => p.run({ ...base, from: feed.sweepFrom - 4, sec: GROW_SEC, settleSec: 0.1, lookEvery: GROW_STEP })], warm);
  if (grown.error) return { error: grown.error };
  const settleSec = settleOf(grown.looks, GROW_STEP);
  const sweepRun = { ...base, from: feed.sweepFrom, sec: SWEEP_SEC, settleSec, quality: sweep?.quality ?? "high" };
  const threeSeeds = () => pool.all([1, 2, 3].map((seed) => (p) => p.run({ ...sweepRun, seed })), warm);
  const isSlow = (runs) => Math.min(...runs.map((r) => r.ms)) > HEAVY_MS;
  let seeds = await threeSeeds();
  if (!sweep && isSlow(seeds)) {
    sweepRun.quality = "mid";
    seeds = await threeSeeds();
  }
  const broken = seeds.find((s) => s.error);
  if (broken) return { error: broken.error };
  const values = sweep?.values ?? (isSlow(seeds) ? FEWER_VALUES : VALUES);
  return { settleSec, sweepRun, sweep: { quality: sweepRun.quality, values }, songs: feeds.songs.map((f) => f.id), noise: lookNoise(seeds.map((s) => s.look)), base: seeds[0].metrics };
}

async function checkScene(pool, scene, feeds, profile, dir, warm, calm, trial) {
  const run = (o) => ({ scene: scene.id, settleSec: profile.settleSec, sec: SONG_SEC, hz: 20, size: SONG_SIZE, ...trial, ...o });
  const jobs = [
    ...feeds.songs.map((f) => (p) => p.run(run({ feed: f.id, from: f.from }))),
    (p) => p.run(run({ feed: "quiet", from: 12 })),
    ...SHAPES.map((size) => (p) => p.run(run({ feed: feeds.sweep.id, from: feeds.sweep.sweepFrom, sec: 2, size }))),
    (p) => p.run(run({ feed: feeds.loudest.id, from: feeds.loudest.from, sec: 6, kickEvery: FAST_KICK_SEC })),
    async (p) => {
      // One run on purpose: rows show whether the scene goes anywhere over a song.
      const long = { scene: scene.id, feed: feeds.sweep.id, settleSec: profile.settleSec, hz: 4, size: SONG_SIZE, shotWidth: 480, ...trial };
      const rows = [0, 10, 20, 30];
      const shots = rows.flatMap((s) => [0.1, 0.35, 0.7, 1.05].map((d) => s + d));
      const song = await p.run({ ...long, from: SHEET_FROM, sec: 31.25, shots, lookEvery: LOOK_SEC, keep: "song" });
      await p.run({ ...long, feed: "quiet", from: SHEET_FROM, sec: 8.2, shots: [0.1, 2.7, 5.4, 8.1], keep: "quiet" });
      return {
        error: song.error,
        later: song.looks && changeOver(song.looks, LATER_SEC / LOOK_SEC),
        moments: await p.strip([
          ...rows.map((s, i) => ({ run: "song", shots: [i * 4, i * 4 + 4], label: `${s} s later`, note: "four moments,\na third of a\nsecond apart" })),
          { run: "quiet", label: "silence", note: "2.7 s apart" },
        ]),
      };
    },
  ];
  const results = await pool.all(jobs, warm);
  const songs = results.slice(0, feeds.songs.length);
  const quiet = results[feeds.songs.length];
  const shapes = results.slice(feeds.songs.length + 1, feeds.songs.length + 1 + SHAPES.length);
  const [fast, sheets] = results.slice(-2);
  if (sheets.moments) {
    save(join(dir, "moments.jpg"), sheets.moments);
    sheetsDrawn.add(dir);
  }
  const errors = [...new Set(results.map((r) => r.error).filter(Boolean))];
  const verdict = sceneVerdict({
    songs: songs.map((r) => r.metrics).filter(Boolean),
    quiet: quiet.metrics,
    shapes: shapes.map((r, i) => ({ ...r.metrics, shape: SHAPES[i].join(" x ") })).filter((m) => m.light !== undefined),
    fast: fast.metrics,
    calm,
    errors,
    later: sheets.later ?? null,
  });
  return { ...verdict, perSong: Object.fromEntries(feeds.songs.map((f, i) => [f.id, songs[i].metrics])), quiet: quiet.metrics };
}

/** Pictures big enough to look at, one file each. */
async function takeStills(pool, scene, feeds, settleSec, dir, warm, trial) {
  const run = { scene: scene.id, feed: feeds.sweep.id, from: SHEET_FROM, settleSec, hz: 2, size: STILL_SIZE, shotWidth: STILL_WIDTH, ...trial };
  const at = [...stills].sort((a, b) => a - b);
  const jobs = [
    { names: ["open"], req: { settleSec: 0, sec: 1.2, shots: [1] } },
    { names: at.map((s) => `${s}s`), req: { sec: at[at.length - 1] + 0.2, shots: at } },
    { names: ["silence"], req: { feed: "quiet", sec: 4.2, shots: [4] } },
  ];
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const results = await pool.all(
    jobs.map(({ names, req }) => async (p) => {
      const r = await p.run({ ...run, ...req, keep: "stills" });
      const missing = [];
      for (let i = 0; i < names.length; i++) {
        const picture = await p.photo("stills", i);
        if (picture) save(join(dir, `${names[i]}.jpg`), picture);
        else missing.push(names[i]);
      }
      await p.drop(["stills"]);
      return { error: r.error ?? (missing.length ? `no picture at ${missing.join(", ")}: the song is over by then` : null) };
    }),
    warm,
  );
  return results.map((r) => r.error).filter(Boolean);
}

/** How far apart three seeds of the default settings are after `settleSec` of
 *  drawing. Measured once a scene for each length asked for. */
function noiseAfter(p, profile, settleSec) {
  if (settleSec === profile.settleSec) return profile.noise;
  const known = (profile.noises ??= new Map());
  if (!known.has(settleSec)) {
    const measure = async () => {
      const looks = [];
      for (const seed of [1, 2, 3]) looks.push((await p.run({ ...profile.sweepRun, settleSec, seed })).look);
      return lookNoise(looks);
    };
    known.set(
      settleSec,
      measure().catch((e) => {
        known.delete(settleSec);
        throw e;
      }),
    );
  }
  return known.get(settleSec);
}

/** One control over its range, on one page: the runs, the strip and the raw rows.
 *  `own` replaces parts of the shared run (another stretch of music, more
 *  drawing first) and then needs its own baseline. */
async function sweepControl(p, scene, spec, profile, own = null) {
  const run = { ...profile.sweepRun, mini: true, ...own };
  const base = own ? "own" : "base";
  if (own) await p.run({ ...run, keep: base });
  let chaos = 0;
  let nudge = null;
  if (!spec.type) {
    nudge = await p.run({ ...run, set: { [spec.key]: nudged(spec) }, keep: "nudge" });
    chaos = nudge.metrics ? (await p.compare(base, "nudge")).peak : 0;
    if (chaos > CHAOS_SHARE && run.settleSec < CHAOS_SETTLE_SEC) return sweepControl(p, scene, spec, profile, { ...own, settleSec: CHAOS_SETTLE_SEC });
  }
  const rows = sweepValues(spec, profile.sweep.values);
  const name = (r) => `${spec.key}:${r.v}`;
  const shots = [0.4, SWEEP_SEC / 2, SWEEP_SEC - 0.4];
  for (const r of rows) {
    const res = await p.run({ ...run, set: { [spec.key]: r.v }, shots, shotWidth: 288, keep: name(r) });
    Object.assign(r, { metrics: res.metrics, error: res.error, look: res.look, mini: res.mini });
  }
  // Another stretch of music is judged against the default's own picture there.
  const home = (own && rows.find((r) => r.kind === "default")?.metrics) || profile.base;
  let floor = null;
  if (chaos > CHAOS_SHARE) {
    const byNudge = lookNoise([nudge.look, rows.find((r) => r.kind === "default").look]);
    floor = (await noiseAfter(p, profile, run.settleSec)).map((v, i) => Math.max(v, byNudge[i]));
  }
  const drawn = rows.map((r, i) => ({ r, i })).filter(({ r }) => r.metrics);
  const pairs = {};
  for (const { r, i } of drawn) {
    r.fromDefault = await p.compare(base, name(r), floor ?? undefined);
    if (r.kind === "past") continue;
    for (const o of drawn) if (o.i > i && o.r.kind !== "past") pairs[`${i}-${o.i}`] = await p.compare(name(r), name(o.r), floor ?? undefined);
  }
  let wire = null;
  let strong = null;
  const top = drawn.filter(({ r }) => r.kind !== "past").at(-1)?.r;
  if (spec.drive && top) {
    const res = await p.run({ ...run, set: { [spec.key]: top.v }, strong: [spec.key], keep: "strong" });
    strong = res.error ? `fails: ${res.error}` : strongWireFault(res.metrics, top.metrics);
  }
  if (isPlugged(spec)) {
    const opts = { used: home.used, chaotic: floor !== null };
    await p.run({ ...run, mute: [spec.key], keep: "muted" });
    const atDefault = effectOf(await p.compare(base, "muted", floor ?? undefined), opts);
    await p.run({ ...run, set: { [spec.key]: top.v }, mute: [spec.key], keep: "muted" });
    wire = { atDefault, atMost: effectOf(await p.compare(name(top), "muted", floor ?? undefined), opts) };
  }
  const strip = await p.strip(
    rows
      .filter((r) => r.metrics)
      .map((r) => ({
        run: name(r),
        label: spec.options ? spec.options[r.v] : String(r.v),
        note: r.kind === "default" ? "default" : r.kind === "past" ? "past the end" : `changes ${pct(r.fromDefault.peak)}`,
        mark: r.kind === "default",
      })),
  );
  await p.drop([...rows.map(name), "nudge", "muted", "strong", "own"]);
  return { spec, rows, pairs, chaos, chaotic: floor !== null, wire, strong, strip, own, home };
}

/** The most a control's two ends do once the scene has drawn for LATE_SEC. */
async function effectLater(p, spec, profile, r) {
  const run = { ...profile.sweepRun, ...r.own, settleSec: LATE_SEC };
  const opts = { used: r.home.used, chaotic: r.chaotic };
  await p.run({ ...run, keep: "late" });
  let most = 0;
  for (const v of spec.options ? [0, spec.options.length - 1] : [spec.min, spec.max]) {
    if (v === spec.default) continue;
    await p.run({ ...run, set: { [spec.key]: v }, keep: "end" });
    most = Math.max(most, effectOf(await p.compare("late", "end", r.chaotic ? await noiseAfter(p, profile, LATE_SEC) : undefined), opts));
  }
  await p.drop(["late", "end"]);
  return most;
}

/** For a control that shows nothing: which other control has to be on first. */
async function findWaker(p, scene, spec, profile, chaotic) {
  const ends = spec.options ? [0, spec.options.length - 1] : [spec.min, spec.max];
  const run = { ...profile.sweepRun, ...(chaotic && { settleSec: Math.max(CHAOS_SETTLE_SEC, profile.settleSec) }) };
  const floor = chaotic ? await noiseAfter(p, profile, run.settleSec) : undefined;
  const effect = async (set) => {
    await p.run({ ...run, set: { ...set, [spec.key]: ends[0] }, keep: "lo" });
    await p.run({ ...run, set: { ...set, [spec.key]: ends[1] }, keep: "hi" });
    return effectOf(await p.compare("lo", "hi", floor), { used: profile.base.used, chaotic });
  };
  const others = scene.settings.filter((s) => s.key !== spec.key && !s.item && !s.dev && !s.shared);
  const picks = [];
  const asleep = [];
  for (const s of others) {
    if (s.type === "enum") s.options.forEach((o, v) => v !== s.default && picks.push({ set: { [s.key]: v }, text: `${s.label} is ${o}` }));
    else if (s.type === "boolean") picks.push({ set: { [s.key]: 1 - s.default }, text: `${s.label} is ${s.default ? "off" : "on"}` });
    else if (s.default === s.min && s.min >= 0) asleep.push({ set: { [s.key]: s.min + (s.max - s.min) * 0.6 }, text: `${s.label} is up` });
  }
  const found = [];
  const tryOut = async (contexts) => {
    for (const c of contexts) {
      const e = await effect(c.set);
      if (e > 0.12) found.push({ text: c.text, effect: e });
    }
  };
  // All sleeping sliders up at once first: one test instead of one each, when none of them matters.
  if (asleep.length > 2 && (await effect(Object.assign({}, ...asleep.map((c) => c.set)))) <= 0.05) asleep.length = 0;
  await tryOut([...asleep, ...picks]);
  await p.drop(["lo", "hi"]);
  return found.sort((a, b) => b.effect - a.effect).slice(0, 4);
}

/** Per-item settings (Physarum 2's strains) repeat for every item, so one item stands for all. */
const isStandIn = (s, all) => !s.item || s.item.index === Math.min(...all.filter((x) => x.item?.family === s.item.family).map((x) => x.item.index));

/** Shared settings belong to the app, not to the scene being judged. */
const sweptControls = (scene) => scene.settings.filter((s) => !s.dev && !s.shared && isStandIn(s, scene.settings));

async function checkControls(pool, scene, profile, dir, warm) {
  const specs = sweptControls(scene).filter((s) => !onlyControls || onlyControls.includes(s.key));
  const setup = async (p) => {
    await warm(p);
    await p.run({ ...profile.sweepRun, mini: true, keep: "base" });
  };
  const [heard] = await pool.all([(p) => p.listen({ scene: scene.id, feeds: profile.songs })]);
  if (typeof heard.error === "string") return { error: heard.error };
  const where = Object.fromEntries(Object.entries(heard).map(([key, bins]) => [key, wireWindow(bins, { feed: profile.sweepRun.feed, from: profile.sweepRun.from }, SWEEP_SEC)]));
  const judge = (spec, r) => controlVerdicts(spec, r.rows, (a, b) => r.pairs[`${a}-${b}`], { base: r.home, chaotic: r.chaotic });
  let done = 0;
  const swept = await pool.all(
    specs.map((spec) => async (p) => {
      const at = typeof where[spec.key] === "object" ? where[spec.key] : null;
      let r = await sweepControl(p, scene, spec, profile, at);
      const seen = judge(spec, r);
      if (isUnseen(seen.verdicts) && (await effectLater(p, spec, profile, r)) > Math.max(0.02, seen.strength * 1.5)) {
        r = await sweepControl(p, scene, spec, profile, { ...at, settleSec: LATE_SEC });
      }
      process.stderr.write(`${scene.id} ${++done}/${specs.length} ${spec.key}\n`);
      return r;
    }),
    setup,
  );
  const base = await pool.all([(p) => p.run({ ...profile.sweepRun, mini: true })], setup);
  const strips = join(dir, "controls");
  mkdirSync(strips, { recursive: true });
  // The deep check looks at every strip it finds here.
  const live = new Set(sweptControls(scene).map((s) => `${s.key}.jpg`));
  for (const file of readdirSync(strips)) if (!live.has(file)) rmSync(join(strips, file));
  const controls = swept.map((r, i) => {
    const spec = specs[i];
    const strip = join(strips, `${spec.key}.jpg`);
    if (!r.rows) {
      rmSync(strip, { force: true });
      return { key: spec.key, label: spec.label, group: spec.group, kind: spec.type ?? "slider", range: spec.options ?? [spec.min, spec.max], default: spec.default, verdicts: [{ fault: "breaks", text: `the sweep failed: ${r.error}` }], strength: 0 };
    }
    save(strip, r.strip);
    const judged = judge(spec, r);
    if (r.own?.settleSec === LATE_SEC) judged.verdicts.push({ fault: "slow", text: `takes some ${LATE_SEC} s to show` });
    if (where[spec.key] === "asleep") judged.verdicts.push({ fault: "asleep", text: "its signal hardly moves in any of the six songs" });
    const opts = { used: r.home.used, chaotic: r.chaotic };
    if (r.strong) judged.verdicts.push({ fault: "breaks", text: `with two strong wires, at its top, it ${r.strong}` });
    if (r.wire && Math.max(r.wire.atDefault, r.wire.atMost) < 0.006) judged.verdicts.push({ fault: "dead wire", text: "its wire moves nothing you can see, even with the slider all the way up" });
    return {
      key: spec.key,
      label: spec.label,
      group: spec.group,
      kind: spec.type ?? "slider",
      range: spec.options ?? [spec.min, spec.max],
      default: spec.default,
      chaotic: r.chaotic,
      wire: r.wire && { atDefault: round(r.wire.atDefault), atMost: round(r.wire.atMost) },
      ...judged,
      rows: r.rows.map((row) => ({
        v: row.v,
        kind: row.kind,
        error: row.error ?? undefined,
        effect: row.fromDefault ? round(effectOf(row.fromDefault, opts)) : null,
        moved: row.fromDefault?.moved,
        metrics: row.metrics && Object.fromEntries(Object.entries(row.metrics).map(([k, v]) => [k, round(v)])),
      })),
    };
  });
  const quiet = controls.filter((c) => isUnseen(c.verdicts));
  const wakers = await pool.all(quiet.map((c) => (p) => findWaker(p, scene, specs.find((s) => s.key === c.key), profile, c.chaotic)), setup);
  quiet.forEach((c, i) => {
    if (Array.isArray(wakers[i]) && wakers[i].length) {
      c.wakesWith = wakers[i].map((w) => ({ text: w.text, effect: round(w.effect) }));
      c.verdicts.push({ fault: "needs another", text: `works only when ${wakers[i].map((w) => w.text).join(", or ")}` });
    }
  });
  const bytes = (b64) => Uint8Array.from(Buffer.from(b64, "base64"));
  const comparable = swept
    .map((r, i) => ({ r, spec: specs[i] }))
    .filter(({ r, spec }) => r.rows && !r.chaotic && !r.own && spec.type !== "enum")
    .map(({ r, spec }) => {
      const rows = r.rows.filter((x) => x.kind !== "past" && x.mini);
      const strongest = rows.reduce((b, x, j) => ((x.fromDefault?.step ?? 0) > (rows[b].fromDefault?.step ?? 0) ? j : b), 0);
      return { key: spec.key, minis: rows.map((x) => bytes(x.mini)), strongest };
    });
  for (const d of base[0].mini ? doubles(comparable, bytes(base[0].mini)) : []) {
    const text = (other) => `does ${pct(d.overlap)} of what ${specs.find((s) => s.key === other).label} does`;
    controls.find((c) => c.key === d.a).verdicts.push({ fault: "double", with: d.b, text: text(d.b) });
    controls.find((c) => c.key === d.b).verdicts.push({ fault: "double", with: d.a, text: text(d.a) });
  }
  return { controls };
}

function sceneLine(id, s) {
  const n = s.numbers;
  return `| ${id} | ${pct(n.used)} | ${n.songOverQuiet === null ? "" : `${n.songOverQuiet.toFixed(1)}x`} | ${n.kick === null ? "" : `${n.kick >= 1 ? "+" : ""}${Math.round((n.kick - 1) * 100)}%`} | ${n.swing ? `${n.swing.toFixed(1)}x` : ""} | ${n.later?.toFixed(1) ?? ""} | ${pct(n.light)} | ${n.energy} | ${n.flashesPerSec} | ${[s.pass ? "pass" : s.faults.join("; "), ...s.notes].join("; ")} |`;
}
const SCENE_HEAD = "| Scene | Frame used | Song against silence | After a kick | Light swings | Change in 10 s | Lightness | Energy | Flashes/s | Verdict |\n|---|---|---|---|---|---|---|---|---|---|";

function controlsTable(controls) {
  const rows = controls.map((c) => {
    const range = Array.isArray(c.range) && typeof c.range[0] === "number" ? `${c.range[0]} to ${c.range[1]}` : `${c.range?.length ?? 2} options`;
    return `| ${c.label} (\`${c.key}\`) | ${range} | ${c.default} | ${pct(c.strength)} | ${c.wire ? pct(c.wire.atDefault) : ""} | ${c.verdicts.map((v) => v.text).join("; ") || "fine"} |`;
  });
  return ["| Control | Range | Default | Changes at most | Its wire moves | Findings |", "|---|---|---|---|---|---|", ...rows].join("\n");
}

/** The songs, each with the stretches the check plays, the one that carries the
 *  sweep (nearest the middle tempo), and the loudest, which carries fast kicks. */
function pickSongs({ dir, index }) {
  const songs = index.feeds.filter((f) => f.kind !== "quiet").map((f) => ({ ...f, from: pickWindow(f, SONG_SEC, index.fps), sweepFrom: pickWindow(f, SWEEP_SEC, index.fps, 16) }));
  const mid = median(songs.map((s) => s.bpm));
  const sweep = [...songs].sort((a, b) => Math.abs(a.bpm - mid) - Math.abs(b.bpm - mid))[0];
  const loud = (s) => s.loud.reduce((a, b) => a + b, 0) / s.loud.length;
  const loudest = songs.reduce((a, b) => (loud(b) > loud(a) ? b : a));
  return { dir, songs, sweep, loudest, synthetic: songs.some((s) => s.kind === "synthetic") };
}

function lastReport(label, id) {
  const file = join(outRoot, label, id, "report.json");
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
}

/** Measures the scenes of the app in `checkout` into `label`'s folder. `like`:
 *  the reports of the version these are compared with, swept the same way. */
async function checkAll(checkout, label, wanted, feeds, like = null) {
  const bundleDir = mkdtempSync(join(tmpdir(), "scene-check-"));
  return cleaning(
    () => rmSync(bundleDir, { recursive: true, force: true }),
    async () => {
      await bundleApp(bundleDir, checkout);
      const server = await serve(bundleDir, feeds.dir, checkout);
      const pool = new Pool(pages, server.url);
      try {
        return await checkScenes(pool, checkout, label, wanted, feeds, like);
      } finally {
        await pool.close();
        server.close();
      }
    },
  );
}

async function checkScenes(pool, checkout, label, wanted, feeds, like) {
  const reports = [];
  const trial = label === "tried" ? { set, playedSec } : { playedSec }; // the other version of --against at the same moment of the song
  const [all] = await pool.all([(p) => p.scenes()]);
  if (all.error) throw new Error(all.error);
  const missing = (wanted ?? []).filter((id) => !all.some((s) => s.id === id));
  if (missing.length && !like) fail(`no scene "${missing[0]}"`);
  for (const id of missing) console.log(`${id}: not in ${against}, so there is no before`);
  for (const scene of all.filter((s) => (wanted ? wanted.includes(s.id) : s.stage !== "draft"))) {
    const unknown = label === "tried" && Object.keys(set).find((k) => !scene.settings.some((s) => s.key === k));
    if (unknown) fail(`${scene.id} has no setting "${unknown}"`);
    const t0 = Date.now();
    const dir = join(outRoot, label, scene.id);
    mkdirSync(dir, { recursive: true });
    // Thrown away: a scene's first run in a page can hold a black frame while its shaders compile.
    const warm = (p) => p.run({ scene: scene.id, feed: feeds.sweep.id, from: feeds.sweep.sweepFrom, sec: 0.6, settleSec: 0.2 });
    // A run of one half keeps the other half's last result; `at` says how old each is.
    const last = lastReport(label, scene.id);
    if (stills) {
      const settleSec = last.settleSec ?? lastReport("now", scene.id).settleSec ?? STILL_SETTLE_SEC;
      const errors = await takeStills(pool, scene, feeds, settleSec, join(dir, "stills"), warm, trial);
      console.log(`${scene.id}: ${errors.join("; ") || `stills in ${join(dir, "stills")}`}`);
      reports.push({ id: scene.id, error: errors[0] });
      continue;
    }
    const swept = like?.find((r) => r.id === scene.id)?.sweep ?? [label, "now", "before"].map((l) => lastReport(l, scene.id).sweep).find(Boolean);
    const profile = await profileScene(pool, scene, feeds, warm, swept);
    if (profile.error) {
      console.log(`${scene.id}: does not draw: ${profile.error}`);
      reports.push({ id: scene.id, error: profile.error });
      continue;
    }
    const report = { id: scene.id, name: scene.name, stage: scene.stage, settleSec: profile.settleSec, sweep: profile.sweep, onSynthetic: feeds.synthetic, scene: last.scene, controls: last.controls, at: last.at ?? {} };
    const now = new Date().toISOString().slice(0, 16);
    if (only !== "controls" && !onlyControls) {
      report.scene = await checkScene(pool, scene, feeds, profile, dir, warm, calmOnPurpose(checkout, scene.id), trial);
      report.at.scene = now;
    }
    const fresh = only === "scene" ? {} : await checkControls(pool, scene, profile, dir, warm);
    if (fresh.controls) {
      report.controls = controlsNow(sweptControls(scene).map((s) => s.key), fresh.controls, last.controls);
      report.at.controls = now;
    }
    const md = [`# ${scene.name} (${scene.id}, ${scene.stage})`, "", ...(feeds.synthetic ? [NO_SONGS, ""] : [])];
    if (report.scene) md.push(`The scene, measured ${report.at.scene}:`, "", SCENE_HEAD, sceneLine(scene.id, report.scene), "");
    if (report.controls) md.push(`Its ${report.controls.length} controls, measured ${report.at.controls}:`, "", controlsTable(report.controls), "");
    writeFileSync(join(dir, "report.json"), JSON.stringify(report, null, 1));
    writeFileSync(join(dir, "report.md"), md.join("\n"));
    const shown = [];
    if (report.at.scene === now) shown.push(`${SCENE_HEAD}\n${sceneLine(scene.id, report.scene)}`);
    if (report.at.controls === now) shown.push(controlsTable(report.controls));
    if (fresh.error) shown.push(`Its controls were not measured: ${fresh.error}`);
    const { quality, values } = profile.sweep;
    const lower = quality === "high" && values === VALUES ? "" : `, controls swept on the ${quality} preset at ${values} values`;
    console.log(`\n# ${scene.name} (${scene.id}, ${scene.stage})\n${shown.join("\n\n")}\n${feeds.synthetic ? `${NO_SONGS}\n` : ""}(${Math.round((Date.now() - t0) / 1000)} s, drawn ${profile.settleSec} s before measuring${lower}, pictures in ${dir})`);
    reports.push({ ...report, error: fresh.error });
  }
  return reports;
}

/** Runs `work` on a temporary checkout of another version, with this one's node_modules. */
async function onCheckout(ref, work) {
  const dir = mkdtempSync(join(tmpdir(), "scene-check-version-"));
  const git = (...a) => spawnSync("git", a, { cwd: ROOT, encoding: "utf8" });
  const added = git("worktree", "add", "--detach", dir, ref);
  if (added.status !== 0) {
    rmSync(dir, { recursive: true });
    fail(`can't check out ${ref}: ${added.stderr.trim()}`);
  }
  return cleaning(
    () => git("worktree", "remove", "--force", dir),
    () => {
      symlinkSync(join(ROOT, "node_modules"), join(dir, "node_modules"));
      return work(dir);
    },
  );
}

/** The two sheets of each scene under names that don't give the new one away.
 *  A pair from an earlier run stays in the file until a new one replaces it. */
function writePairs(ids) {
  const dir = join(outRoot, "pairs");
  const file = join(dir, "pairs.json");
  mkdirSync(dir, { recursive: true });
  const pairs = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).pairs : [];
  const old = new Set(pairs);
  for (const id of ids) {
    const earlier = pairs.findIndex((p) => p.id === id);
    const [now, before] = [target, "against"].map((l) => join(outRoot, l, id));
    if (!sheetsDrawn.has(now) || !sheetsDrawn.has(before)) {
      console.log(`${id}: no new pair for the judges, this run didn't draw both sheets${earlier < 0 ? "" : "; the one in pairs.json is older"}`);
      continue;
    }
    const newIs = randomInt(2) ? "a" : "b";
    const [a, b] = ["a", "b"].map((side) => join(dir, `${id}-${side}.jpg`));
    copyFileSync(join(newIs === "a" ? now : before, "moments.jpg"), a);
    copyFileSync(join(newIs === "a" ? before : now, "moments.jpg"), b);
    const what = existsSync(planFile(id)) ? (JSON.parse(readFileSync(planFile(id), "utf8")).what ?? "") : "";
    if (earlier >= 0) pairs.splice(earlier, 1);
    pairs.push({ id, what, a, b, newIs });
  }
  writeFileSync(file, JSON.stringify({ bar: join(ROOT, "docs/scene-bar.md"), pairs }, null, 1));
  if (pairs.some((p) => !old.has(p))) console.log(`\npairs for the judges: ${file}`);
}

function planFile(id) {
  return join(outRoot, "plans", `${id}.json`);
}

function keepPlans(file) {
  mkdirSync(join(outRoot, "plans"), { recursive: true });
  for (const { id, plan, kept } of JSON.parse(readFileSync(file, "utf8")).result) {
    if (!plan) continue;
    writeFileSync(planFile(id), JSON.stringify({ what: kept.what, plan, keep: kept.keeps, known_faults: kept.known_faults }, null, 1));
    console.log(planFile(id));
  }
}

async function main() {
  const plansFrom = opt("--plans", null);
  if (plansFrom) return keepPlans(plansFrom);
  const stray = args.find((a) => a.startsWith("--") && !SWITCHES.has(a) && !VALUED.has(a));
  if (stray) fail(`no option ${stray}`);
  if (!ids.length && !flag("--all")) fail("name scenes (caustics sky) or pass --all");
  if (stills?.some((s) => !(s >= 0))) fail("--stills takes seconds: --stills 2,12");
  if (args.includes("--played") && !(playedSec > 0)) fail("--played takes seconds: --played 120");
  const feeds = pickSongs(loadFeeds());
  const wanted = ids.length ? ids : null;
  const reports = at ? await onCheckout(at, (dir) => checkAll(dir, target, wanted, feeds)) : await checkAll(ROOT, target, wanted, feeds);
  if (against) {
    const before = await onCheckout(against, (dir) => checkAll(dir, "against", reports.map((r) => r.id), feeds, reports));
    if (!stills) {
      console.log(`\n## ${against}, then ${at ?? "this checkout"}\n${feeds.synthetic ? `${NO_SONGS}\n` : ""}\n${SCENE_HEAD}`);
      for (const r of reports) {
        const old = before.find((b) => b.id === r.id);
        if (old?.scene) console.log(sceneLine(`${r.id} before`, old.scene));
        if (r.scene) console.log(sceneLine(`${r.id} now`, r.scene));
      }
      writePairs(reports.map((r) => r.id));
    }
  }
  if (reports.length > 1) {
    const withScene = reports.filter((r) => r.scene);
    if (withScene.length) console.log(`\n${SCENE_HEAD}\n${withScene.map((r) => sceneLine(r.id, r.scene)).join("\n")}`);
  }
  if (reports.some((r) => r.error || (r.scene && !r.scene.pass))) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e instanceof Refusal ? `scene-check: ${e.message}` : e);
  process.exit(2);
});
