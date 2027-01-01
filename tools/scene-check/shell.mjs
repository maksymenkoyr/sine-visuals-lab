// The page of tools/scene-check.mjs: plays a recorded feed (feeds.ts) into a
// real scene (app.ts) on a virtual clock and measures what it draws.
//
// Same music, same settings, same seed: the same picture, on any machine and
// at any load. That is what lets the check try a slider at nine values and
// know that whatever differs is the slider. The canvas, the GL context, the
// feeds and the kept runs live here; everything from the app is evaluated
// again for each run.
//
// Before a run draws, the music plays WARM_SEC without drawing, so tempo,
// levels and the auto stages are where they would be mid-song. Then the scene
// draws `settleSec` unmeasured, for simulations that need to grow, and then
// it is sampled.
//
// Sampling: a shader reduces the drawing buffer to sceneCheckLib.mjs's grid
// and reads it back. The reduce looks at every pixel, so a one-pixel line or a
// spark counts at any canvas size.
//
// window.__check is the whole interface; every call returns plain numbers, or
// one JPEG data URL. A run asked to `keep` stays in memory under that name
// until `drop`, so a sweep compares many runs with one baseline without moving
// pixels out of the page.

import { AB_SCALE, CELL_BYTES, compareRuns, GRID, lookDistance, lookOf, measureRun, miniOf } from "../sceneCheckLib.mjs";
import { FEED_FPS, FIELDS, frameAt, hammer } from "./feedFormat.mjs";

const clock = window.__clock;
const WARM_SEC = 20;
const LEVEL = FIELDS.indexOf("level");
const KICK = FIELDS.indexOf("engine.kick");

const bundle = await (await fetch("/check.js")).text();
/** The app's half, freshly evaluated: no state from any earlier run. */
function freshApp() {
  new Function(bundle)();
  return globalThis.__sceneCheckApp;
}

/** A scene asks for its media (src/pinnedAssets.ts) when it is mounted and draws
 *  something else until it has it, so a run waits. Every run asks again: the
 *  bytes are kept here. */
const media = new Map();
const asked = [];
const realFetch = window.fetch.bind(window);
window.fetch = (url, init) => {
  if (!String(url).startsWith("/media/")) return realFetch(url, init);
  if (!media.has(url)) {
    media.set(
      url,
      realFetch(url).then((res) => {
        if (!res.ok) throw new Error(`the scene's media is missing: ${url} answered ${res.status}`);
        return res.arrayBuffer();
      }),
    );
  }
  const answer = media.get(url).then((bytes) => Object.assign(new Response(bytes), { arrayBuffer: async () => bytes.slice(0) }));
  asked.push(answer);
  return answer;
};
async function mediaArrived() {
  while (asked.length) {
    await Promise.all(asked.splice(0));
    await breathe();
  }
}

const canvas = document.createElement("canvas");
canvas.width = 960;
canvas.height = 540;
document.body.appendChild(canvas);
const first = freshApp();
const gl = first.createGL(canvas);
// A scene that reads its own picture back (Physarum 2) polls a fence and gets
// the answer whenever the GPU is done, a different frame each time. Here the
// first poll waits, so the answer always lands on the same frame.
gl.clientWaitSync = () => {
  gl.finish();
  return gl.ALREADY_SIGNALED;
};

const VERT = `#version 300 es
void main() { gl_Position = vec4(vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2.0 - 1.0, 0.0, 1.0); }`;
const FRAG = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D uTex;
uniform ivec2 uGrid;
uniform int uBase;
out vec4 o;
vec3 lab(vec3 s) {
  vec3 c = mix(s / 12.92, pow((s + 0.055) / 1.055, vec3(2.4)), step(0.04045, s));
  vec3 lms = pow(vec3(
    0.4122214708 * c.r + 0.5363325363 * c.g + 0.0514459929 * c.b,
    0.2119034982 * c.r + 0.6806995451 * c.g + 0.1073969566 * c.b,
    0.0883024619 * c.r + 0.2817188376 * c.g + 0.6299787005 * c.b), vec3(1.0 / 3.0));
  return vec3(
    0.2104542553 * lms.x + 0.7936177850 * lms.y - 0.0040720468 * lms.z,
    1.9779984951 * lms.x - 2.4285922050 * lms.y + 0.4505937099 * lms.z,
    0.0259040371 * lms.x + 0.7827717662 * lms.y - 0.8086757660 * lms.z);
}
void main() {
  ivec2 size = textureSize(uTex, 0);
  ivec2 at = ivec2(gl_FragCoord.xy) - ivec2(0, uBase);
  bool second = at.y >= uGrid.y;
  if (second) at.y -= uGrid.y;
  ivec2 lo = at * size / uGrid;
  ivec2 hi = max(lo + 1, (at + 1) * size / uGrid);
  vec3 sum = vec3(0.0);
  float edge = 0.0, top = 0.0, low = 1.0, clip = 0.0, dark = 0.0, n = 0.0;
  for (int y = lo.y; y < hi.y; y++) for (int x = lo.x; x < hi.x; x++) {
    vec3 s = texelFetch(uTex, ivec2(x, y), 0).rgb;
    vec3 c = lab(s);
    sum += c; n += 1.0;
    top = max(top, c.x); low = min(low, c.x);
    clip += step(0.97, min(s.r, min(s.g, s.b)));
    dark += step(max(s.r, max(s.g, s.b)), 0.035);
    if (!second) {
      float r = lab(texelFetch(uTex, min(ivec2(x + 1, y), size - 1), 0).rgb).x;
      float u = lab(texelFetch(uTex, min(ivec2(x, y + 1), size - 1), 0).rgb).x;
      edge += abs(r - c.x) + abs(u - c.x);
    }
  }
  sum /= n;
  o = second ? vec4(top, low, clip / n, dark / n)
             : vec4(sum.x, 0.5 + sum.y * ${AB_SCALE.toFixed(3)}, 0.5 + sum.z * ${AB_SCALE.toFixed(3)}, min(1.0, edge / n * 2.0));
}`;

function makeProgram() {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  return p;
}
const reduce = makeProgram();
const uGrid = gl.getUniformLocation(reduce, "uGrid");
const uTex = gl.getUniformLocation(reduce, "uTex");
const uBase = gl.getUniformLocation(reduce, "uBase");
const vao = gl.createVertexArray();

function target(w, h) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  return { tex, fbo, w, h };
}
/** Samples wait here, one above the other, until collect() reads them back in
 *  one go: a read waits for the GPU, and one wait per sample was most of a run. */
const PER_READ = 40;
const out = target(GRID.w, GRID.h * 2 * PER_READ);
let waiting = [];
let grab = null;

/** Takes a sample of the drawing buffer. Its bytes arrive with collect().
 *  Leaves the GL state the way the compositor does (its header lists it). */
function sample() {
  const w = canvas.width;
  const h = canvas.height;
  if (grab?.w !== w || grab.h !== h) {
    if (grab) {
      gl.deleteTexture(grab.tex);
      gl.deleteFramebuffer(grab.fbo);
    }
    grab = target(w, h);
  }
  if (waiting.length === PER_READ) collect();
  const base = waiting.length * GRID.h * 2;
  for (const cap of [gl.SCISSOR_TEST, gl.BLEND, gl.DEPTH_TEST, gl.CULL_FACE]) gl.disable(cap);
  gl.colorMask(true, true, true, true);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, grab.fbo);
  gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo);
  gl.viewport(0, base, GRID.w, GRID.h * 2);
  gl.useProgram(reduce);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, grab.tex);
  gl.bindSampler(0, null);
  gl.uniform1i(uTex, 0);
  gl.uniform1i(uBase, base);
  gl.uniform2i(uGrid, GRID.w, GRID.h);
  gl.bindVertexArray(vao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindVertexArray(null);
  gl.bindTexture(gl.TEXTURE_2D, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, w, h);
  const px = new Uint8Array(GRID.w * GRID.h * CELL_BYTES);
  waiting.push(px);
  return px;
}

/** Fills every sample still waiting. */
function collect() {
  if (!waiting.length) return;
  const rows = GRID.h * 2 * waiting.length;
  const raw = new Uint8Array(GRID.w * rows * 4);
  gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo);
  gl.readPixels(0, 0, GRID.w, rows, gl.RGBA, gl.UNSIGNED_BYTE, raw);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  // GL's rows start at the bottom, and a sample's two halves lie one above the other.
  const half = GRID.w * GRID.h * 4;
  waiting.forEach((px, n) => {
    const o = n * half * 2;
    for (let y = 0; y < GRID.h; y++) {
      for (let x = 0; x < GRID.w; x++) {
        const from = o + ((GRID.h - 1 - y) * GRID.w + x) * 4;
        const to = (y * GRID.w + x) * CELL_BYTES;
        for (let b = 0; b < 4; b++) {
          px[to + b] = raw[from + b];
          px[to + 4 + b] = raw[half + from + b];
        }
      }
    }
  });
  waiting = [];
}

const feeds = new Map();
async function feed(id) {
  if (!feeds.has(id)) {
    const res = await fetch(`/feeds/${id}.f32`);
    if (!res.ok) throw new Error(`no feed "${id}"`);
    feeds.set(id, new Float32Array(await res.arrayBuffer()));
  }
  return feeds.get(id);
}

function photograph(width) {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = Math.round((width * canvas.height) / canvas.width);
  const g = c.getContext("2d");
  g.imageSmoothingQuality = "high";
  g.drawImage(canvas, 0, 0, c.width, c.height);
  return c;
}

const LABEL_W = 132;
const GAP = 4;

/** Kept runs as one picture: a labelled row per run, a column per photographed
 *  moment. `rows`: [{ run, label, note, mark, shots }]; a marked row is the
 *  default, and `shots` [from, to] takes only those photographs of the run. */
function strip(rows, quality = 0.84) {
  const shots = rows.map((r) => (kept.get(r.run)?.shots ?? []).slice(...(r.shots ?? [])));
  const w = Math.max(...shots.flat().map((c) => c.width));
  const h = Math.max(...shots.flat().map((c) => c.height));
  const cols = Math.max(...shots.map((s) => s.length));
  const c = document.createElement("canvas");
  c.width = LABEL_W + cols * (w + GAP);
  c.height = rows.length * (h + GAP);
  const g = c.getContext("2d");
  g.fillStyle = "#1b1b1f";
  g.fillRect(0, 0, c.width, c.height);
  g.textBaseline = "top";
  rows.forEach((r, i) => {
    const y = i * (h + GAP);
    g.fillStyle = r.mark ? "#ffd166" : "#e8e8ee";
    g.font = "600 17px system-ui";
    g.fillText(r.label, 8, y + 8, LABEL_W - 12);
    g.fillStyle = r.mark ? "#ffd166" : "#9a9aa6";
    g.font = "13px system-ui";
    (r.note ?? "").split("\n").forEach((line, n) => g.fillText(line, 8, y + 32 + n * 17, LABEL_W - 12));
    shots[i].forEach((s, x) => g.drawImage(s, LABEL_W + x * (w + GAP), y));
  });
  return c.toDataURL("image/jpeg", quality);
}

const kept = new Map();
function breathe() {
  return new Promise((r) => setTimeout(r, 0));
}

/** One run. `req`: scene, feed, from and sec (the measured window on the
 *  feed's clock), and optionally settleSec, fps (drawn frames; the music always
 *  ticks at the feed's own rate, and `hz` must divide it), hz, seed,
 *  set {key: value}, mute [keys], strong [keys: two full-weight wires on each], palette, quality (a preset of the app's), size [w, h],
 *  kickEvery (seconds: hammer() in place of the song's own kicks), playedSec (seconds the song has gone round before the run draws, at least WARM_SEC: signals that settle
 *  over minutes are then where a long song leaves them), shots [seconds into the window], shotWidth, keep (a name), mini (send a small copy out), lookEvery (seconds: also a look
 *  for each such stretch). */
async function run(req) {
  const data = await feed(req.feed);
  const frames = data.length / FIELDS.length;
  const hz = req.hz ?? 15;
  const every = Math.round(FEED_FPS / hz);
  const drawEvery = Math.round(FEED_FPS / (req.fps ?? FEED_FPS));
  const [w, h] = req.size ?? [960, 540];
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const dt = 1 / FEED_FPS;
  const start = Math.round(req.from * FEED_FPS);
  const end = Math.min(frames, start + Math.round(req.sec * FEED_FPS));
  const drawFrom = Math.max(0, start - Math.round((req.settleSec ?? 1.5) * FEED_FPS));
  const warmFrom = req.playedSec ? drawFrom - Math.round(Math.max(WARM_SEC, req.playedSec) * FEED_FPS) : Math.max(0, drawFrom - WARM_SEC * FEED_FPS);
  const clockFrom = Math.min(0, warmFrom); // the app's clock never runs below 0
  const samples = [];
  const level = [];
  const kicks = [];
  const photos = [];
  const wanted = [...(req.shots ?? [])];
  const t0 = clock.realNow();
  let error = null;
  let player = null;
  const cost = { open: 0, warm: 0, draw: 0, sample: 0, measure: 0 };
  const spend = (what, since) => {
    const now = clock.realNow();
    cost[what] += now - since;
    return now;
  };
  clock.on = true;
  clock.ms = 1000;
  clock.calls = 0;
  clock.state = (req.seed ?? 1) * 7919;
  asked.length = 0;
  try {
    gl.viewport(0, 0, w, h);
    localStorage.clear(); // a strong wire is saved like a person's own, and would be there for the next run
    player = await freshApp().open(gl, { scene: req.scene, set: req.set ?? {}, mute: req.mute ?? [], strong: req.strong ?? [], palette: req.palette ?? "neon", quality: req.quality ?? "high", dt });
    player.mount();
    await mediaArrived();
    let slice = clock.realNow();
    let mark = spend("open", t0);
    for (let i = warmFrom; i < end; i++) {
      clock.ms = 1000 + (i - warmFrom) * dt * 1000;
      clock.calls = 0;
      // The canvas is only sure to hold the picture right after a draw, so
      // samples and photographs wait for one.
      const draws = i >= drawFrom && (start - i) % drawEvery === 0;
      const row = ((i % frames) + frames) % frames;
      const frame = frameAt(data, row, (i - clockFrom) * dt);
      if (req.kickEvery) hammer(frame, (i - warmFrom) * dt, req.kickEvery);
      player.tick(frame, clock.ms, draws ? "draw" : i >= drawFrom ? "hear" : "warm");
      mark = spend(i >= drawFrom ? "draw" : "warm", mark);
      if (i >= start && data[i * FIELDS.length + KICK] > 0) kicks.push((i - start) * dt);
      if (i >= start && draws) {
        if ((i - start) % every === 0) {
          samples.push(sample());
          level.push(data[i * FIELDS.length + LEVEL]);
        }
        if (wanted.length && (i - start) * dt >= wanted[0]) {
          wanted.shift();
          photos.push(photograph(req.shotWidth ?? 256));
        }
        mark = spend("sample", mark);
      }
      if (clock.realNow() - slice > 400) {
        await breathe();
        slice = clock.realNow();
      }
    }
  } catch (e) {
    error = String(e?.message ?? e).slice(0, 600);
  } finally {
    clock.on = false;
    const reading = clock.realNow();
    collect();
    spend("sample", reading);
    try {
      player?.unmount();
    } catch {
      // The run's own error is the one worth reporting.
    }
  }
  const glError = gl.getError();
  const measuring = clock.realNow();
  const look = samples.length ? lookOf(samples, { hz, kicks }) : [];
  if (req.keep) kept.set(req.keep, { samples, look, shots: photos });
  const metrics = samples.length ? { ...measureRun(samples, { hz, kicks, level }), windowSec: samples.length / hz } : null;
  spend("measure", measuring);
  return {
    error: error ?? (glError ? `GL error ${glError}` : null),
    ms: Math.round(clock.realNow() - t0),
    cost,
    samples: samples.length,
    metrics,
    look,
    looks: req.lookEvery ? stretches(samples, hz, kicks, req.lookEvery) : null,
    mini: req.mini && samples.length ? btoa(String.fromCharCode(...miniOf(samples, hz))) : null,
  };
}

function stretches(samples, hz, kicks, sec) {
  const n = Math.round(sec * hz);
  const looks = [];
  for (let i = 0; i + n <= samples.length; i += n) {
    const at = i / hz;
    looks.push(lookOf(samples.slice(i, i + n), { hz, kicks: kicks.filter((k) => k >= at && k < at + sec).map((k) => k - at) }));
  }
  return looks;
}

/** What each wired setting of a scene reads over whole songs, without drawing:
 *  { key: { feed id: [lowest, highest] per half second } }. */
async function listen({ scene, feeds: ids }) {
  const heard = {};
  const dt = 1 / FEED_FPS;
  for (const id of ids) {
    const data = await feed(id);
    clock.on = true;
    clock.ms = 1000;
    clock.state = 7919;
    try {
      const player = await freshApp().open(gl, { scene, set: {}, mute: [], strong: [], palette: "neon", dt });
      const bins = player.wired.map(() => []);
      for (let i = 0; i < data.length / FIELDS.length; i++) {
        clock.ms = 1000 + i * dt * 1000;
        clock.calls = 0;
        player.tick(frameAt(data, i, i * dt), clock.ms, "warm");
        const at = Math.floor((i * dt) / 0.5);
        player.readings().forEach((v, k) => {
          const b = (bins[k][at] ??= [v, v]);
          b[0] = Math.min(b[0], v);
          b[1] = Math.max(b[1], v);
        });
      }
      player.wired.forEach((key, k) => ((heard[key] ??= {})[id] = bins[k]));
    } finally {
      clock.on = false;
    }
    await breathe();
  }
  return heard;
}

window.__check = {
  run,
  listen,
  strip,
  compare(a, b, floor) {
    const x = kept.get(a);
    const y = kept.get(b);
    if (!x || !y) throw new Error(`compare: no run kept as "${x ? b : a}"`);
    return { ...compareRuns(x.samples, y.samples), ...lookDistance(x.look, y.look, floor) };
  },
  /** One photograph of a kept run as a file, or null when it took fewer. */
  photo: (name, i) => kept.get(name)?.shots[i]?.toDataURL("image/jpeg", 0.92) ?? null,
  drop(names) {
    if (names) for (const n of names) kept.delete(n);
    else kept.clear();
  },
  scenes: () => first.describe(),
  gpu() {
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    return gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  },
  lost: () => gl.isContextLost(),
};
