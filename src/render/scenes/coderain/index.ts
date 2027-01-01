// Code Rain -- a 3D field of falling glyph columns, with a dancer drawn in
// glyphs among them, that a viewer can walk through. Built from a measured
// reference (docs/scenes/coderain.md has the record: the bundle, the numbers,
// and why each choice was made). glyphs.ts draws the glyph set and its
// atlas, figure.ts poses the dancer (the Dancers scene's rig, reused),
// glsl.ts draws both; this file is the wiring: settings, drives, the camera,
// the fall clock, the burst ring and the draws.
//
// The rain: columns, each trail an instanced camera-facing vertical quad, on a
// jittered grid that wraps around the camera (FIELD world units square), so
// the field never ends. Glyphs are fixed in their cells; a bright head steps
// down each column lighting a trail behind it (glsl.ts's RAIN_FRAG). Heads
// fall on one fall clock integrated here, in rows, so a speed change never
// makes a head jump. The field is drawn as LAYERS, the same columns three times
// at different distances and sizes: a dim curtain far back and the middle rain
// go down before the figure, which covers them, and a few big soft columns pass
// in front of it.
//
// Sync mapping (drives, not fixed couplings -- see drives.ts's header). The
// reference syncs to nothing (a hand-flown camera over a soundtrack), so
// these are this scene's own choices:
// - Rush: how far the overall level speeds the fall up and thickens the rain,
//   or slows and thins it, centred on a mid reading.
// - Kick wave (key `downpour`): on a kick, a bright front runs down the rain
//   and over the figure (glsl.ts's WAVE_GLSL), and a share of the columns
//   starts a fresh head at the top of the view (the burst ring, BURST_SLOTS
//   deep).
// The camera moves only by hand (the card's `freeLook`, src/render/freeLook.ts)
// and otherwise stands still: the owner's call, in docs/scenes/coderain.md.
//
// Time: this scene's own delta of anim.timeSec -- the gallery preview hands
// render() an un-latched anim, so anim.dtSec is not used (as swarm, coil). The
// bursts are timed on the sum of those deltas (burstClock): anim.timeSec starts
// again near 0 when the audio source changes, so a stored one can lie ahead.
import { createProgram, type GLProgram } from "../../gl.ts";
import type { SceneSetting } from "../../sceneSettings.ts";
import { resolveSceneSetting } from "../../autoTune.ts";
import type { Scene, SceneContext } from "../../scene.ts";
import { PASSTHROUGH_DRIVES } from "../../drives.ts";
import { paletteVecs, PALETTE_RAMP_STOPS, type Palette } from "../../palette.ts";
import type { QualityPreset } from "../../quality.ts";
import { sceneMedia } from "../../../pinnedAssets.ts";
import { CLIP_LIBRARY_URL, decodeClipLibrary, type ClipLibrary } from "../dancers/clipFormat.ts";
import { ATLAS_PX, buildGlyphAtlas } from "./glyphs.ts";
import { createFigure, FIGURE_HEIGHT, type Figure } from "./figure.ts";
import { createWalker, takeFreeLook, type Walker } from "../../freeLook.ts";
import { BURST_SLOTS, FIGURE_FRAG, FIGURE_VERT, RAIN_FRAG, RAIN_VERT, WAVE_LIFE_SEC } from "./glsl.ts";
import { card, SETTINGS } from "./card.ts";
import { levelOf } from "../../signals.ts";

const ID = card.id;

// The Dancers scene's clip library (src/pinnedAssets.ts's header, "Scene
// media"): sceneMedia keys by path, so this is the same copy Dancers holds.
const clips = sceneMedia(CLIP_LIBRARY_URL);

/** Vertical field of view. */
const FOV_Y = (60 * Math.PI) / 180;
const NEAR = 0.05;
const FAR = 300;
/** Glyph cell width at Glyph size 1, world units -- the unit the rest of
 *  the geometry is measured in. */
const GLYPH_W = 0.24;
/** Row pitch over glyph width (measured on the reference: 1.0-1.17). */
const CELL_ASPECT = 1.1;
/** The grid's wrap period, world units. Sized from the reference's glyph
 *  widths (median 7 px, 90th pct 17, 99th 48 at 720p): with columns spread
 *  evenly over the ground, those percentiles put the farthest visible
 *  column ~127 glyph widths away at this field of view. */
const FIELD = 76;
/** Columns per side of the grid, by quality preset. */
const TIER_GRID: Record<QualityPreset, number> = { high: 40, mid: 34, low: 28, floor: 22 };
/** Rows a second at Fall speed 1 (a column's own factor spreads it 0.55-1.45x;
 *  measured heads fell ~14-27 rows/s). */
const FALL_BASE = 18;
/** Mean trail length, rows, at Trail length 1 (measured 12-25 glyphs). */
const TRAIL_BASE = 18;
/** Mean gap between trails down a column, rows: its own number, not a multiple
 *  of the trail, so a longer trail fills more of the column. */
const GAP = 72;
/** How far Rush moves the fall speed per unit of level above or below the
 *  middle, at Rush 1. */
const RUSH_GAIN = 1.4;
/** The same for how many columns fall, the limits it stays in, and how slowly
 *  it follows: a share that moved with every beat would flicker. */
const RUSH_THICKNESS = 1.6;
const THICKNESS_RANGE = [0.45, 1.6] as const;
const THICKNESS_TAU = 1.2;
/** The share of the columns a full-height hit starts a burst in, at Kick wave 1. */
const DOWNPOUR_SHARE = 0.3;
/** Rows a full-height hit at Kick wave 1 drives the whole rain down, on top of
 *  its fall, and how fast it lands. This is the part of a kick that moves
 *  something; the wave only lights it. */
const SURGE_ROWS = 24;
const SURGE_TAU = 0.05;
/** After the surge the fall hangs back by this share at a full kick, and how
 *  long it takes to pick up again: the rain falls in beats, not evenly with a
 *  jolt in it. */
const HOLD = 1;
const HOLD_TAU = 0.35;
/** Two bursts closer together than this merge into the first. */
const BURST_MIN_GAP_SEC = 0.15;
/** Walking by hand, world units a second: about ten glyph widths, a brisk
 *  walk; climbing and sinking a little slower. */
const WALK_SPEED = 2.6;
const CLIMB_SPEED = 2;
const PITCH_MAX = (80 * Math.PI) / 180;
/** The figure's depth fade, world units: in from NEAR_FADE[0] to [1], full out
 *  to FAR_FADE[0], gone by FAR_FADE[1] (inside FIELD / 2, so the wrap never
 *  shows). */
const NEAR_FADE = [1.4, 2.6] as const;
const FAR_FADE = [20, 36] as const;
interface Layer {
  /** In from [0] to [1], full to [2], gone by [3], which stays inside FIELD / 2. */
  fade: readonly [number, number, number, number];
  /** Glyph width and share of the columns, as multiples of the settings'. */
  width: number;
  share: number;
  gain: number;
  /** Share of the fall clock: near glyphs are so big that rows at the full
   *  rate cross the view in a blink. */
  speed: number;
  soft: number;
  /** How far the rain opens round the figure. */
  part: number;
  /** How far its trails lean to the tail's blue green, as distance does. */
  haze: number;
  offset: readonly [number, number];
  salt: number;
}
/** How much brighter than the tail a hazed trail is. */
const HAZE_LIFT = 2.6;
/** Columns drawn past the share: the shader's fade in, and the unevenness of
 *  random shares against an even count. */
const SHARE_SLACK = 0.12;
/** Trails drawn down one column at most, whatever the settings and the pitch. */
const MAX_TRAILS = 28;
/** Back to front. The middle starts behind the figure (FIG_DIST), which is
 *  drawn after it and covers it. */
const LAYERS = {
  curtain: { fade: [15, 20, 28, 35], width: 0.6, share: 1.8, gain: 0.3, speed: 1, soft: 1, part: 0, haze: 0.85, offset: [11.3, 23.7], salt: 4096 },
  middle: { fade: [6, 8, 20, 36], width: 1, share: 1, gain: 0.85, speed: 1, soft: 1, part: 0.75, haze: 0, offset: [0, 0], salt: 0 },
  near: { fade: [2.8, 4, 5.5, 7], width: 1.35, share: 2, gain: 0.55, speed: 0.7, soft: 5, part: 0.85, haze: 0, offset: [42.4, 7.1], salt: 8192 },
} satisfies Record<string, Layer>;
/** The figure: how far ahead of where the camera starts it dances (at eye
 *  height, so a still camera has it in the middle of the view), how many
 *  world units per rig metre, and its glyph cell. It stands in the world,
 *  so a walk goes past it and round it; like the columns it repeats every
 *  FIELD, so a walk away meets it again, and it fades with distance as
 *  they do (NEAR_FADE, FAR_FADE), so no repeat is seen to jump. */
const FIG_DIST = 7;
const FIG_SCALE = 3.1;
const FIG_CELL = FIGURE_HEIGHT / 64;
/** How much of the rain behind it the figure hides. */
const FIG_COVER = 0.95;
type Colours = Record<"head" | "trail" | "tail" | "figure", number[]>;
/** The classic look (sRGB): the head and the trail from the head's side to
 *  the tail, as measured on the reference (head ~#99b379, near the head
 *  ~#4faa1d, the tail ~#1d3a10 -- glyph-edge averages, so the cores here
 *  sit a little brighter); the tail leans to blue so a trail has depth. */
const GREEN: Colours = {
  head: [0.66, 1.0, 0.5],
  trail: [0.38, 0.88, 0.16],
  tail: [0.02, 0.22, 0.17],
  figure: [0.74, 1.0, 0.66],
};
const SEED = 20261005;

function settingFor(key: string): SceneSetting {
  const s = SETTINGS.find((x) => x.key === key);
  if (!s) throw new Error(`coderain: unknown setting ${key}`);
  return s;
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

/** v moved by whole FIELDs to its nearest copy of 0, in [-FIELD / 2, FIELD / 2]. */
function nearestCopy(v: number): number {
  return v - FIELD * Math.round(v / FIELD);
}

const newWalker = (): Walker => createWalker({ walkSpeed: WALK_SPEED, climbSpeed: CLIMB_SPEED, pitchMax: PITCH_MAX, period: FIELD });

/** A small deterministic generator for the grid's jitter and seeds. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Per column: base x, base z (in [0, FIELD)), its share for the Density
 *  cut, and its speed factor. In order of share, so a
 *  draw can stop at the last column the density lets through. */
export function buildColumns(grid: number, seed = SEED): Float32Array {
  const rng = mulberry32(seed);
  const out = new Float32Array(grid * grid * 4);
  const cell = FIELD / grid;
  for (let j = 0; j < grid; j++) {
    for (let i = 0; i < grid; i++) {
      const k = (j * grid + i) * 4;
      out[k] = (i + 0.5 + (rng() - 0.5) * 0.9) * cell;
      out[k + 1] = (j + 0.5 + (rng() - 0.5) * 0.9) * cell;
      out[k + 2] = rng();
      out[k + 3] = 0.55 + 0.9 * rng();
    }
  }
  const order = Array.from({ length: grid * grid }, (_, i) => i).sort((a, b) => out[a * 4 + 2] - out[b * 4 + 2]);
  return Float32Array.from(order.flatMap((i) => [...out.subarray(i * 4, i * 4 + 4)]));
}

/** The rain's and the dancer's colours: the classic green, or a palette's. */
function coloursOf(palette: Palette | null): Colours {
  if (!palette) return GREEN;
  const { accent, ramp } = paletteVecs(palette);
  const lift = (floor: number) => [...accent].map((c) => floor + (1 - floor) * c);
  return { head: lift(0.35), trail: rampAt(ramp, 0.8), tail: rampAt(ramp, 0.35).map((c) => 0.55 * c), figure: lift(0.5) };
}

function rampAt(ramp: Float32Array, t: number): [number, number, number] {
  const x = clamp01(t) * (PALETTE_RAMP_STOPS - 1);
  const i = Math.min(PALETTE_RAMP_STOPS - 2, Math.floor(x));
  const f = x - i;
  return [0, 1, 2].map((c) => ramp[i * 3 + c] * (1 - f) + ramp[(i + 1) * 3 + c] * f) as [number, number, number];
}

function createCodeRainScene(): Scene {
  let rainProg: GLProgram | null = null;
  let figProg: GLProgram | null = null;
  let vao: WebGLVertexArrayObject | null = null;
  let colBuf: WebGLBuffer | null = null;
  let emptyVao: WebGLVertexArrayObject | null = null;
  let atlas: WebGLTexture | null = null;
  let grid = 0;
  /** The palette `colours` was made from, null for the classic green. */
  let coloursFor: Palette | null = null;
  let colours = coloursOf(null);
  const hazedTrail = [0, 0, 0];
  let figure: Figure | null = null;
  let libraryRequested = false;
  /** The decoded library, kept so a later mount's new figure gets it at once. */
  let library: ClipLibrary | null = null;

  // Camera and clocks.
  let lastTime: number | null = null;
  let fallClock = 0;
  let thickness = 1;
  let surge = 0;
  let hold = 0;
  const right = new Float32Array(3);
  const up = new Float32Array(3);
  const fwd = new Float32Array(3);
  let walker = newWalker();

  // The burst ring: per slot (fall clock at start, share, id, burstClock at start).
  const bursts = new Float32Array(BURST_SLOTS * 4);
  const burstStrength = new Float32Array(BURST_SLOTS);
  const burstUniform = new Float32Array(BURST_SLOTS * 4);
  const waveUniform = new Float32Array(BURST_SLOTS);
  let burstCount = 0;
  let burstClock = 0;
  let lastBurstTime = -Infinity;

  function freeGeometry(gl: WebGL2RenderingContext): void {
    if (vao) gl.deleteVertexArray(vao);
    if (colBuf) gl.deleteBuffer(colBuf);
    vao = null;
    colBuf = null;
    grid = 0;
  }

  function buildGeometry(gl: WebGL2RenderingContext, n: number): void {
    freeGeometry(gl);
    const data = buildColumns(n);
    vao = gl.createVertexArray();
    colBuf = gl.createBuffer();
    if (!vao || !colBuf) throw new Error("coderain: column buffer creation failed");
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, colBuf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    grid = n;
  }

  function buildAtlas(gl: WebGL2RenderingContext): void {
    atlas = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, atlas);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, ATLAS_PX, ATLAS_PX, 0, gl.RED, gl.UNSIGNED_BYTE, buildGlyphAtlas());
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  return {
    ...card,

    init(ctx: SceneContext) {
      const { gl } = ctx;
      rainProg = createProgram(gl, RAIN_FRAG, RAIN_VERT);
      figProg = createProgram(gl, FIGURE_FRAG, FIGURE_VERT);
      emptyVao = gl.createVertexArray();
      buildAtlas(gl);
      freeGeometry(gl);
      figure = createFigure();
      walker = newWalker();
      // The clip library arrives asynchronously after the first mount; until
      // it does (or if it can't) the dancer sways. A later mount (context
      // loss, the gallery tile and then the full view) makes a new figure,
      // which gets the library already decoded; libraryRequested keeps a
      // mount during the fetch from asking twice.
      if (library) figure.setLibrary(library);
      else if (!libraryRequested && typeof window !== "undefined" && typeof fetch === "function") {
        libraryRequested = true;
        clips
          .bytes()
          .then((buf) => {
            library = decodeClipLibrary(buf);
            figure?.setLibrary(library);
          })
          .catch((err: unknown) => {
            libraryRequested = false;
            console.warn("coderain: clip library unavailable", err);
          });
      }
      lastTime = null;
      // burstClock stood still while the scene was away, so a wave could still be on its way.
      bursts.fill(0);
      burstStrength.fill(0);
      lastBurstTime = -Infinity;
    },

    render(ctx, frame, viewport, palette, anim, drives = PASSTHROUGH_DRIVES) {
      if (!rainProg || !figProg || !atlas || !emptyVao || !figure) return;
      const { gl } = ctx;
      const wantGrid = TIER_GRID[ctx.quality.preset];
      if (grid !== wantGrid) buildGeometry(gl, wantGrid);
      if (!vao) return;

      const resW = gl.drawingBufferWidth;
      const resH = gl.drawingBufferHeight;
      const roomW = resW / Math.max(viewport.w, 1e-4);
      const roomH = resH / Math.max(viewport.h, 1e-4);

      const dt = lastTime === null ? 1 / 60 : Math.max(0, Math.min(0.25, anim.timeSec - lastTime));
      lastTime = anim.timeSec;
      burstClock += dt;

      const density = resolveSceneSetting(ID, settingFor("density"));
      const glyphSize = resolveSceneSetting(ID, settingFor("glyphSize"));
      const trailLen = resolveSceneSetting(ID, settingFor("trail"));
      const figureGain = resolveSceneSetting(ID, settingFor("figure"));
      const fall = resolveSceneSetting(ID, settingFor("fall"));
      const rush = resolveSceneSetting(ID, settingFor("rush"));
      const downpour = resolveSceneSetting(ID, settingFor("downpour"));
      const brightness = resolveSceneSetting(ID, settingFor("brightness"));
      const colour = Math.round(resolveSceneSetting(ID, settingFor("colour")));

      // The fall clock, in rows at speed factor 1.
      const level = rush > 0.001 ? clamp01(drives.value("rush", levelOf(frame), 0.5)) : 0.5;
      fallClock += FALL_BASE * fall * Math.max(0.25, 1 + RUSH_GAIN * rush * (level - 0.5)) * (1 - HOLD * hold) * dt;
      hold *= Math.exp(-dt / HOLD_TAU);
      const landed = surge * (1 - Math.exp(-dt / SURGE_TAU));
      fallClock += landed;
      surge -= landed;
      const wantThick = Math.min(THICKNESS_RANGE[1], Math.max(THICKNESS_RANGE[0], 1 + RUSH_THICKNESS * rush * (level - 0.5)));
      thickness += (wantThick - thickness) * (1 - Math.exp(-dt / THICKNESS_TAU));

      // Bursts: a hit starts a wave and fresh heads at the top of the view.
      const downpourFired = drives.fired("downpour", anim.song.kickOnset);
      if (downpour > 0.001 && downpourFired && burstClock - lastBurstTime > BURST_MIN_GAP_SEC) {
        const height = clamp01(drives.value("downpour", anim.song.kickPulse));
        const slot = burstCount % BURST_SLOTS;
        const strength = downpour * Math.max(0.35, height) * drives.hitSize("downpour");
        burstStrength[slot] = strength;
        surge += SURGE_ROWS * strength;
        hold = Math.min(1, Math.max(hold, strength));
        bursts[slot * 4] = fallClock;
        bursts[slot * 4 + 1] = DOWNPOUR_SHARE * strength;
        bursts[slot * 4 + 2] = (burstCount % 65536) + 1;
        bursts[slot * 4 + 3] = burstClock;
        burstCount++;
        lastBurstTime = burstClock;
      }
      for (let s = 0; s < BURST_SLOTS; s++) {
        // A burst fades out once its heads have long left the view, so a
        // slot reused later never cuts a trail off mid-screen.
        const age = burstClock - bursts[s * 4 + 3];
        const alive = bursts[s * 4 + 1] > 0 && age < 6 ? 1 : 0;
        burstUniform[s * 4] = bursts[s * 4];
        burstUniform[s * 4 + 1] = alive * bursts[s * 4 + 1] * clamp01((6 - age) / 2);
        burstUniform[s * 4 + 2] = bursts[s * 4 + 2];
        burstUniform[s * 4 + 3] = age;
        waveUniform[s] = age >= 0 && age < WAVE_LIFE_SEC ? burstStrength[s] : 0;
      }

      // The camera: where the walker stands and looks.
      const pose = walker.step(dt, takeFreeLook());
      const { pitch } = pose;
      const camX = pose.x;
      const camY = pose.y;
      const camZ = pose.z;
      const cp = Math.cos(pitch);
      fwd[0] = Math.sin(pose.yaw) * cp;
      fwd[1] = Math.sin(pitch);
      fwd[2] = -Math.cos(pose.yaw) * cp;
      right[0] = Math.cos(pose.yaw);
      right[1] = 0;
      right[2] = Math.sin(pose.yaw);
      up[0] = right[1] * fwd[2] - right[2] * fwd[1];
      up[1] = right[2] * fwd[0] - right[0] * fwd[2];
      up[2] = right[0] * fwd[1] - right[1] * fwd[0];

      const tanHalf = Math.tan(FOV_Y / 2);
      const aspect = roomW / roomH;
      const depthA = (FAR + NEAR) / (FAR - NEAR);
      const depthB = (-2 * FAR * NEAR) / (FAR - NEAR);
      const sliceX = 2 * viewport.x - 1 + viewport.w;
      const sliceY = 2 * viewport.y - 1 + viewport.h;

      const glyphW = GLYPH_W * glyphSize;
      const wanted = colour === 1 ? palette : null;
      if (wanted !== coloursFor) {
        colours = coloursOf(wanted);
        coloursFor = wanted;
      }

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, resW, resH);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, atlas);

      const camera = (prog: GLProgram): void => {
        prog.setV3v("uCamPos", [camX, camY, camZ]);
        prog.setV3v("uRight", right);
        prog.setV3v("uUp", up);
        prog.setV3v("uFwd", fwd);
        prog.setV4("uProj", 1 / (tanHalf * aspect), 1 / tanHalf, depthA, depthB);
        prog.setV4("uSlice", sliceX, sliceY, 1 / Math.max(viewport.w, 1e-4), 1 / Math.max(viewport.h, 1e-4));
        prog.setI("uAtlas", 0);
        prog.setF("uFall", fallClock);
        prog.setF("uTime", anim.timeSec);
        prog.setV4v("uBurst", burstUniform);
        prog.setFv("uWave", waveUniform);
        prog.setV3v("uTrailCol", colours.trail);
        prog.setV3v("uTailCol", colours.tail);
      };

      const figX = nearestCopy(0 - camX);
      const figZ = nearestCopy(-FIG_DIST - camZ);
      const figD = Math.hypot(figX, camY, figZ);
      const figFade = smoothstep(NEAR_FADE[0], NEAR_FADE[1], figD) * smoothstep(FAR_FADE[1], FAR_FADE[0], figD);
      const figShown = figFade * Math.min(1, figureGain);
      // Where the figure stands on the ground, seen from the camera.
      const figBeside = figX * right[0] + figZ * right[2];
      const figAhead = figX * Math.sin(pose.yaw) - figZ * Math.cos(pose.yaw);

      const topSlope = Math.tan(Math.min(pitch + FOV_Y / 2, 1.35));
      const endSlope = Math.tan(Math.max(pitch - FOV_Y / 2, -1.35));
      const drawRain = (layer: Layer): void => {
        const cellW = glyphW * layer.width;
        rainProg?.use();
        rainProg?.setF("uGlyphW", cellW);
        rainProg?.setF("uCellH", cellW * CELL_ASPECT);
        const share = Math.min(1, density * thickness * layer.share);
        rainProg?.setF("uDensity", share);
        rainProg?.setV4("uFade", ...layer.fade);
        rainProg?.setV2("uOffset", ...layer.offset);
        rainProg?.setI("uSalt", layer.salt);
        rainProg?.setF("uSpeed", layer.speed);
        rainProg?.setF("uSoft", layer.soft);
        rainProg?.setF("uGain", brightness * layer.gain);
        for (let i = 0; i < 3; i++) hazedTrail[i] = colours.trail[i] + (HAZE_LIFT * colours.tail[i] - colours.trail[i]) * layer.haze;
        rainProg?.setV3v("uTrailCol", hazedTrail);
        rainProg?.setV3v("uPart", [figBeside, Math.max(figAhead, 0), figAhead > 0 ? layer.part * figShown : 0]);
        // As many trails as the tightest column can show at the layer's far
        // edge; the constants are the smallest its hashes in RAIN_VERT give.
        const rows = (layer.fade[3] * (topSlope - endSlope)) / (cellW * CELL_ASPECT);
        const repeat = Math.max(1, Math.floor(0.6 * (TRAIL_BASE * trailLen + 0.4 * GAP)));
        const trails = Math.min(MAX_TRAILS, Math.ceil((rows + 2.4 * TRAIL_BASE * trailLen) / repeat) + 1) + BURST_SLOTS;
        rainProg?.setI("uTrails", trails);
        gl.bindVertexArray(vao);
        gl.vertexAttribDivisor(0, trails);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, Math.ceil(grid * grid * Math.min(1, share + SHARE_SLACK)) * trails);
      };
      rainProg.use();
      camera(rainProg);
      rainProg.setF("uField", FIELD);
      rainProg.setV2("uSlopes", topSlope, endSlope);
      rainProg.setF("uTrail", TRAIL_BASE * trailLen);
      rainProg.setF("uGap", GAP);
      rainProg.setV3v("uHeadCol", colours.head);

      drawRain(LAYERS.curtain);
      drawRain(LAYERS.middle);
      if (figShown > 0.001) {
        const f = figure.advance(anim, frame.bpm, dt, 1);
        const figH = FIGURE_HEIGHT * FIG_SCALE;
        figProg.use();
        camera(figProg);
        figProg.setV3v("uFigOrigin", [camX + figX, -figH * 0.5, camZ + figZ]);
        figProg.setF("uFigScale", FIG_SCALE);
        figProg.setV4v("uFigBox", f.box);
        figProg.setFv("uNear", f.near);
        figProg.setV4v("uCaps", f.caps);
        figProg.setV4v("uSolids", f.solids);
        figProg.setFv("uDeep", f.deep);
        figProg.setV4v("uSkull", f.skull);
        figProg.setF("uFigCell", FIG_CELL);
        figProg.setF("uFigGain", figureGain * figFade * brightness);
        figProg.setF("uFigCover", FIG_COVER * figShown);
        figProg.setV3v("uFigCol", colours.figure);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.bindVertexArray(emptyVao);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, f.near.length);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
      }
      drawRain(LAYERS.near);

      // The gallery renders every scene into one shared context each tick --
      // must not leak blend state, a bound VAO or the atlas onto the next tile.
      gl.bindVertexArray(null);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.disable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ZERO);
    },

    dispose(ctx: SceneContext) {
      const { gl } = ctx;
      freeGeometry(gl);
      if (emptyVao) gl.deleteVertexArray(emptyVao);
      if (atlas) gl.deleteTexture(atlas);
      emptyVao = null;
      atlas = null;
      rainProg?.dispose();
      figProg?.dispose();
      rainProg = null;
      figProg = null;
    },
  };
}

export const codeRainScene = createCodeRainScene();
