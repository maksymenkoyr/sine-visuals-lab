// Turns the owner's local songs into the feature frames the app would have
// made from them, so tools/scene-check.mjs can play the same music into every
// scene on a virtual clock (tools/scene-check/shell.mjs), faster than real time
// and the same on every run.
//
//   node tools/scene-check/feeds.ts [--out DIR] [--force]
//
// The song layer keeps state at module level, so each song is heard in its own
// process (--song <n> is that child), AT_ONCE of them side by side.
//
// The chain is src/app.ts's readLocalCapture() for a file or tab input (no
// silence gate): FeatureExtractor with auto gain, the audio engine fed in
// worklet-sized blocks up to each frame's own time, the song layer, and the
// Hats/Lead split. tests/tempoEval/run.ts mirrors the same path for the tempo
// scoreboard; it leaves the song layer and the split out, which scenes need.
//
// Songs come from the main checkout's tools/.cache/tempo-tracks (private
// recordings, see tests/tempoEval/recordings.ts). They never enter the repo,
// and a feed is named by its tempo alone, because the check's tables are
// posted in public pull requests. Without that folder there is one feed made
// by src/audio/synthetic.ts, and the check says so.
//
// Output, per feed: <id>.f32 (frames x FIELDS, little-endian floats) and one
// index.json with the fields, the rate, and what scene-check needs to pick
// moments: hit times, and a loudness curve. `quiet` is a feed of digital
// silence through the same chain, not zeros, so the extractor's own idle
// behaviour is in it.

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { FeatureExtractor } from "../../src/audio/features.ts";
import { AudioEngine } from "../../src/audio/engine/engine.ts";
import { SongLayer } from "../../src/audio/song/songLayer.ts";
import { createStemSplitter } from "../../src/audio/stemSplit.ts";
import { feedAutoGainMeasurement, resetAutoGain, resolveAutoGain } from "../../src/audio/autoGain.ts";
import { MAX_HZ_CAP, bandEdgesHz } from "../../src/audio/bandScale.ts";
import { BAND_SPLIT } from "../../src/audio/bandSplit.ts";
import { createSyntheticFeed } from "../../src/audio/synthetic.ts";
import { NUM_BANDS, type FeatureFrame } from "../../src/audio/types.ts";
import { readBandsDb, readBinsDb } from "../../tests/tempoEval/bands.ts";
import { cacheDir, loadRecordings } from "../../tests/tempoEval/recordings.ts";
import { SR } from "../../tests/tempoEval/synth.ts";
import { songIds } from "../sceneCheckLib.mjs";
import { ENGINE_FIELDS, FEED_FPS, FEED_VERSION, FIELDS, FRAME_FIELDS, SONG_FIELDS } from "./feedFormat.mjs";

const args = process.argv.slice(2);
const opt = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

/** The AudioWorklet's block, as engineSource.ts pushes it. */
const PUSH_BLOCK = 128;
const QUIET_SEC = 24;
const SYNTHETIC_SEC = 60;
const BIN_COUNT = 1024;
const AT_ONCE = 3;

/** app.ts's stemRanges(): Lead covers the band split's Mid range. */
const LEAD_RANGE = (() => {
  const edges = bandEdgesHz(MAX_HZ_CAP);
  return { lead: { lo: edges[BAND_SPLIT.lowMid]!, hi: edges[BAND_SPLIT.midHigh]! } };
})();

type Row = Float32Array;

function toRow(f: FeatureFrame): Row {
  const row = new Float32Array(FIELDS.length);
  let i = 0;
  for (let b = 0; b < NUM_BANDS; b++) row[i++] = f.bands[b]!;
  for (const k of FRAME_FIELDS) row[i++] = Number(f[k as keyof FeatureFrame] ?? 0);
  for (const k of ENGINE_FIELDS) row[i++] = Number((f.engine as unknown as Record<string, unknown> | null)?.[k] ?? 0);
  for (const k of SONG_FIELDS) row[i++] = Number((f.song as unknown as Record<string, unknown> | null)?.[k] ?? 0);
  return row;
}

/** One pass of the app's hearing over a whole file. */
function hear(mono: Float32Array): Row[] {
  resetAutoGain();
  const dt = 1 / FEED_FPS;
  const extractor = new FeatureExtractor();
  const engine = new AudioEngine(SR);
  const song = new SongLayer(SR);
  const stems = createStemSplitter(BIN_COUNT, SR / 2 / BIN_COUNT);
  const rows: Row[] = [];
  let pushed = 0;
  const frames = Math.floor((mono.length / SR) * FEED_FPS);
  for (let i = 0; i < frames; i++) {
    const now = i * dt;
    const f = extractor.update(readBandsDb(mono, now, SR), now, resolveAutoGain(), 1);
    feedAutoGainMeasurement(extractor.bandSpanDb, extractor.dtSec);
    const upTo = Math.min(mono.length, Math.round(now * SR));
    while (pushed < upTo) {
      const end = Math.min(upTo, pushed + PUSH_BLOCK);
      const block = mono.subarray(pushed, end);
      engine.push(block, pushed / SR);
      song.push(block, pushed / SR);
      pushed = end;
    }
    const reading = engine.read(dt);
    f.engine = reading;
    f.song = song.read(now, dt, reading);
    f.gateOff = true;
    f.bpm = engine.bpm;
    const strongest = Math.max(reading.kick, reading.snare, reading.hat);
    f.onset = strongest > 0;
    f.pulseOnset = strongest > 0;
    const split = stems.update(readBinsDb(mono, now, SR), now, LEAD_RANGE);
    f.hats = split.hats;
    f.lead = split.lead;
    rows.push(toRow(f));
  }
  return rows;
}

function synthetic(): Row[] {
  const feed = createSyntheticFeed({ bpm: 120 });
  return Array.from({ length: SYNTHETIC_SEC * FEED_FPS }, (_, i) => toRow(feed.frame(i / FEED_FPS)));
}

interface FeedEntry {
  id: string;
  kind: "song" | "quiet" | "synthetic";
  frames: number;
  bpm: number;
  /** Seconds a kick was heard at, from the engine. */
  kicks: number[];
  /** Mean level per half second. */
  loud: number[];
}

function entry(id: string, kind: FeedEntry["kind"], rows: Row[], bpm: number): FeedEntry {
  const at = (k: string) => FIELDS.indexOf(k);
  const kick = at("engine.kick");
  const level = at("level");
  const kicks: number[] = [];
  rows.forEach((r, i) => {
    if (r[kick]! > 0) kicks.push(+(i / FEED_FPS).toFixed(3));
  });
  const loud: number[] = [];
  const half = FEED_FPS / 2;
  for (let i = 0; i + half <= rows.length; i += half) {
    let sum = 0;
    for (let j = i; j < i + half; j++) sum += rows[j]![level]!;
    loud.push(+(sum / half).toFixed(4));
  }
  return { id, kind, frames: rows.length, bpm: Math.round(bpm), kicks, loud };
}

/** Whole or not at all: a scene check in another worktree may be reading. */
function put(file: string, content: Buffer | string): void {
  writeFileSync(`${file}.${process.pid}`, content);
  renameSync(`${file}.${process.pid}`, file);
}

function save(dir: string, id: string, rows: Row[]): void {
  const all = new Float32Array(rows.length * FIELDS.length);
  rows.forEach((r, i) => all.set(r, i * FIELDS.length));
  put(join(dir, `${id}.f32`), Buffer.from(all.buffer));
}

const outDir = opt("--out") ?? join(cacheDir("tempo-tracks"), "..", "scene-check", "feeds");
const indexPath = join(outDir, "index.json");

/** Changes when a recording is added, removed or replaced; hashed, because the
 *  folders are named after the songs. */
function recordingsKey(): string {
  const dir = cacheDir("tempo-tracks");
  const hash = createHash("sha256");
  for (const slug of dir && existsSync(dir) ? readdirSync(dir).sort() : []) {
    for (const file of ["meta.json", "audio.wav"].map((f) => join(dir, slug, f)).filter((f) => existsSync(f))) {
      const { size, mtimeMs } = statSync(file);
      hash.update(`${file} ${size} ${mtimeMs}\n`);
    }
  }
  return hash.digest("hex").slice(0, 16);
}

function upToDate(): boolean {
  if (args.includes("--force") || !existsSync(indexPath)) return false;
  const made = JSON.parse(readFileSync(indexPath, "utf8")) as { version?: number; recordings?: string };
  return made.version === FEED_VERSION && made.recordings === recordingsKey();
}

/** The child's half: hears song `n`, saves its rows and prints its entry. */
function hearSong(n: number): void {
  const tracks = loadRecordings("tempo-tracks");
  const bpms = tracks.map((t) => t.tempo[0]!.bpm);
  const bpm = bpms[n]!;
  const id = songIds(bpms)[n]!;
  const rows = hear(tracks[n]!.mono);
  save(outDir, id, rows);
  console.log(JSON.stringify(entry(id, "song", rows, bpm)));
}

function spawnSong(n: number): Promise<FeedEntry> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "--song", String(n), "--out", outDir], { stdio: ["ignore", "pipe", "inherit"] });
    let out = "";
    child.stdout.on("data", (d: Buffer) => (out += d));
    child.on("close", (code) => (code === 0 ? resolve(JSON.parse(out) as FeedEntry) : reject(new Error(`song ${n} failed (exit ${code})`))));
  });
}

async function build(): Promise<void> {
  mkdirSync(outDir, { recursive: true });
  // Taken before the songs are heard: one that changes meanwhile is heard again next time.
  const recordings = recordingsKey();
  const quiet = hear(new Float32Array(QUIET_SEC * SR));
  save(outDir, "quiet", quiet);
  const entries: FeedEntry[] = [entry("quiet", "quiet", quiet, 0)];
  const count = loadRecordings("tempo-tracks").length;
  const songs: FeedEntry[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(AT_ONCE, count) }, async () => {
      while (next < count) {
        const n = next++;
        songs[n] = await spawnSong(n);
      }
    }),
  );
  entries.push(...songs);
  if (count === 0) {
    const rows = synthetic();
    save(outDir, "synthetic-120", rows);
    entries.push(entry("synthetic-120", "synthetic", rows, 120));
  }
  put(indexPath, JSON.stringify({ version: FEED_VERSION, recordings, fps: FEED_FPS, fields: FIELDS, feeds: entries }));
  console.log(`${count === 0 ? "no local songs, one synthetic feed; " : ""}wrote ${entries.length} feeds to ${outDir}`);
}

const child = opt("--song");
if (child !== undefined) hearSong(Number(child));
else if (upToDate()) console.log(`feeds are up to date: ${outDir}`);
else await build();
