// Chaikin Curves — round-cornered Voronoi cells with lit walls streaming
// outward from a small dark eye, a dot with a short trail on every seed and
// faint threads between neighbours. Built from `/ref` on "Dann hebt er ab
// und…" by u/BennyPendentes (r/creativecoding, 2020, silent; bundle
// tools/.cache/refs/hebt-ab/, the record is docs/scenes/chaikin.md), whose
// author made it in Processing from Voronoi cells smoothed with Chaikin's
// corner cutting. This is written independently: the seeds are laid out on
// a lattice on the CPU (seeds.ts), the cells computed per pixel on the GPU
// (glsl.ts) and the corners rounded with a tangent circle, not by Chaikin's
// algorithm.
//
// The scene opens on that eye, about a third of the frame high; births fill in
// from a ring toward the centre while the field speeds up. launch.ts owns that
// clock (zoom, birth front, relaunch, kicks and their rings, where the eye is);
// this file resolves settings and drives into it, fills the seed texture from
// it once a frame and uploads both.
//
// Sync, as drives (drives.ts's header) — the reference is silent, so these
// are design choices on top of its measured motion:
// - Speed: the zoom rate rides the overall level (All level), over a floor
//   so silence still drifts (launch.ts's SPEED_FLOOR). The same reading runs
//   the opening's clock, and the rate sets the light streaming from the eye.
// - Ring (`births`): a kick sends a ring of light outward that lights and
//   pushes the cells it crosses, flares the eye, throws the zoom forward
//   (as far as Speed allows) and stamps a band of extra seeds near the centre
//   that merge back within about a second (launch.ts's KICK_LIFE_SEC).
// - Relaunch: a drop pulls the birth front back out, swallowing the inner
//   cells into the eye and replaying the opening from there. The same drop
//   puts every firefly on the beat, whatever Relaunch is set to.
// - Threads (`lines`): they brighten with the treble level.
// - Swell: the waves' height, and how lit the whole field is, ride the
//   overall level (All level).
// - Fireflies: their light and size ride the overall level; squared, it also
//   sets how strongly they pull each other into step (In step) — scattered in
//   a quiet intro, together in a loud section.
//
// Motion on top of the zoom, in two layers mixed by their own amounts
// (Swell, Fireflies): motion.ts steps them, and seeds.ts moves each seed by
// them as it lays it out. Swell keeps the waves on the bar and Fireflies runs
// near the tempo, both off the beat clock (anim.barPhase, anim.beatPhase,
// anim.tempoBpm).
import { createFullscreenScene } from "../../fullscreenScene.ts";
import type { Scene, SceneContext, Viewport } from "../../scene.ts";
import type { GLProgram } from "../../gl.ts";
import { CHAIKIN_FRAG, CHAIKIN_UNIFORMS_GLSL } from "./glsl.ts";
import {
  createLaunchState,
  createRings,
  eyeAt,
  kickDeltaZ,
  kickFlare,
  kickRing,
  ringsNow,
  latticeU,
  KICK_SLOTS,
  splitZoom,
  stepLaunch,
  FRONT_START,
  K_CRUISE,
  CORE_R,
  SPEED_REST,
  type LaunchState,
} from "./launch.ts";
import { CHILD_BAND_HI, CHILD_BAND_LO, CHILD_BAND_SOFT, fillSeeds, PHASE_COL, rowsFor, TEX_H, TEX_W, type SeedMove } from "./seeds.ts";
import {
  addPop,
  addSwell,
  createFireflies,
  fireOrder,
  resetFireflies,
  stepFireflies,
  swellBar,
  swellFrame,
  SWELL_FLOOR,
  SWELL_GAIN,
  SWELL_REST,
  type Swell,
} from "./motion.ts";
import { card, CHAIKIN_SETTINGS } from "./card.ts";
import { levelOf } from "../../signals.ts";

/** The longest frame step that still counts as motion; a hidden-tab gap is
 *  clamped so it can't fling the zoom. */
const MAX_STEP_SEC = 0.5;

let state: LaunchState = createLaunchState();
let front = FRONT_START;
let frontU = latticeU(Math.exp(FRONT_START));
let rate = 0;
let eye: [number, number] = [0, 0];
let lastTimeSec = -1;
let timeSec = 0;
const rings = createRings();
const kickDZ = new Float32Array(KICK_SLOTS);

/** The swell's shape: cells between crests, crests per bar, every cell on the
 *  one wave, and how hard it surges on each beat (motion.ts). */
const SWELL_LENGTH = 9;
const SWELL_TRAVEL = 1;
const SWELL_ORDER = 1;
const SWELL_PUNCH = 0.7;
/** How far apart the fireflies' own tempos lie (motion.ts's SPREAD_RANGE). */
const FLY_SPREAD = 0.6;
/** The beat's pull on every firefly with In step at 1. */
const FLY_LOCK = 0.4;
/** What is left of the fireflies in silence. */
const FLY_FLOOR = 0.1;
/** A kick ring's push on the cells it crosses: weight in cell areas, offset in
 *  cells. */
const RING_WEIGHT = 0.6;
const RING_PUSH = 0.6;

// Motion (motion.ts): this frame's swell, the fireflies' phases, and what
// step() read for them from the settings and drives, for beforeDraw to use.
let swell: Swell | null = null;
const flies = createFireflies();
const fly = { dt: 0, pull: 0, lock: 0, spread: FLY_SPREAD, bpm: 0, beatPhase: 0, snap: 0 };
let popAmount = 0;
/** How awake the light is: the Swell drive, smoothed over AWAKE_SEC so a beat
 *  doesn't pump it. */
let awake = 0;
const AWAKE_SEC = 0.8;

function moveSeed(u: number, th: number, g: number, t: number, c: number, out: SeedMove): void {
  if (swell) addSwell(swell, u, th, g, c, out);
  addPop(flies, popAmount, g, t, c, out);
  const ring = kickRing(rings, CORE_R * Math.sinh(u));
  out.dw += RING_WEIGHT * ring;
  out.du += RING_PUSH * ring;
}

// The seed texture: filled once a frame (or again if a later viewport of
// the same frame needs more rows), uploaded, and bound to unit 0.
const seedData = new Float32Array(TEX_W * TEX_H * 4);
let seedTex: WebGLTexture | null = null;
let seedGl: WebGL2RenderingContext | null = null;
let filledAt = -1;
let filledRows = 0;
let kidLo = 1e9;
let kidHi = -1e9;

function reset(): void {
  state = createLaunchState();
  front = FRONT_START;
  frontU = latticeU(Math.exp(FRONT_START));
  rate = 0;
  awake = 0;
  lastTimeSec = -1;
  filledAt = -1;
  resetFireflies(flies);
  fly.snap = 0;
}

type Drives = NonNullable<Parameters<Scene["render"]>[5]>;
type Anim = Parameters<Scene["render"]>[4];
type Frame = Parameters<Scene["render"]>[1];

let getSetting: (key: string) => number = (key) => CHAIKIN_SETTINGS.find((s) => s.key === key)?.default ?? 0;

function deltaFor(cells: number): number {
  return (2 * Math.PI) / Math.round(cells);
}

function step(frame: Frame, anim: Anim, get: (key: string) => number, drives: Drives): void {
  const births = get("births");
  const birthsFired = drives.fired("births", anim.song.kickOnset);
  const kick =
    births > 0 && birthsFired
      ? births * (0.5 + 0.5 * Math.min(1, drives.value("births", anim.song.kickPulse))) * drives.hitSize("births")
      : null;
  const relaunch = get("relaunch");
  const relaunchFired = drives.fired("relaunch", anim.dropOnset);
  const drop = relaunch > 0 && relaunchFired ? relaunch * drives.hitSize("relaunch") : null;
  const out = stepLaunch(state, {
    timeSec: anim.timeSec,
    dtSec: Math.min(anim.dtSec, MAX_STEP_SEC),
    speed: get("speed"),
    speedDrive: drives.value("speed", levelOf(frame), SPEED_REST),
    relaunch: drop,
    kick,
  });
  front = out.front;
  frontU = out.frontU;
  rate = out.k;
  eye = eyeAt(state.z);
  ringsNow(state, rings);

  const level = drives.value("swell", levelOf(frame), SWELL_REST);
  awake += (Math.min(1, level) - awake) * (1 - Math.exp(-Math.min(anim.dtSec, MAX_STEP_SEC) / AWAKE_SEC));
  const height = get("swell") * (SWELL_FLOOR + SWELL_GAIN * level);
  swell =
    height > 0
      ? swellFrame({
          height,
          wavelength: SWELL_LENGTH,
          arms: get("swellArms"),
          travel: SWELL_TRAVEL,
          order: SWELL_ORDER,
          bar: swellBar(anim.barPhase, anim.beatPhase, SWELL_PUNCH),
          delta: deltaFor(get("cells")),
        })
      : null;
  // Rests at 1, so with nothing plugged in the slider alone sets the pops.
  const flyDrive = drives.value("fireflies", levelOf(frame), 1);
  popAmount = get("fireflies") * (FLY_FLOOR + (1 - FLY_FLOOR) * flyDrive);
  const inStep = get("fliesPull");
  fly.dt = Math.min(anim.dtSec, MAX_STEP_SEC);
  fly.pull = inStep * flyDrive * flyDrive;
  fly.lock = FLY_LOCK * inStep * inStep;
  fly.bpm = anim.tempoBpm;
  fly.beatPhase = anim.beatPhase;
  if (popAmount <= 0) fly.snap = 0;
  else if (relaunchFired) fly.snap = 1;
}

/** The span of U where a live kick's children can be, padded by two rows —
 *  the shader searches the child rows only inside it. */
function kidSpan(delta: number): void {
  kidLo = 1e9;
  kidHi = -1e9;
  for (let k = 0; k < KICK_SLOTS; k++) {
    if (state.kickAmp[k] <= 0) continue;
    const dz = state.z - state.kickZ[k];
    kidLo = Math.min(kidLo, CHILD_BAND_LO - CHILD_BAND_SOFT + dz - 2 * delta);
    kidHi = Math.max(kidHi, CHILD_BAND_HI + CHILD_BAND_SOFT + dz + 2 * delta);
  }
  if (kidHi < frontU) {
    kidLo = 1e9;
    kidHi = -1e9;
  }
}

function ensureTexture(gl: WebGL2RenderingContext): WebGLTexture | null {
  if (seedTex && seedGl === gl) return seedTex;
  seedGl = gl;
  seedTex = gl.createTexture();
  if (!seedTex) return null;
  gl.bindTexture(gl.TEXTURE_2D, seedTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, TEX_W, TEX_H, 0, gl.RGBA, gl.FLOAT, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  filledAt = -1;
  return seedTex;
}

function beforeDraw(ctx: SceneContext, prog: GLProgram, viewport: Viewport): void {
  const { gl } = ctx;
  const tex = ensureTexture(gl);
  if (!tex) return;
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  const cells = getSetting("cells");
  // The room's farthest point from the eye, in half-heights.
  const roomAspect = gl.drawingBufferWidth / Math.max(viewport.w, 1e-4) / (gl.drawingBufferHeight / Math.max(viewport.h, 1e-4));
  const rows = rowsFor(Math.hypot(roomAspect + Math.abs(eye[0]), 1 + Math.abs(eye[1])), cells);
  if (filledAt !== timeSec || rows > filledRows) {
    const zoom = splitZoom(state.z, deltaFor(cells));
    const kicks = { dz: kickDeltaZ(state, kickDZ), age: state.kickAge, amp: state.kickAmp };
    // The fireflies step once a frame; a later viewport that needs more rows
    // only brings the new rows in.
    if (popAmount > 0) {
      const newFrame = filledAt !== timeSec;
      stepFireflies(flies, {
        ...fly,
        dtSec: newFrame ? fly.dt : 0,
        snap: newFrame ? fly.snap : 0,
        rows,
        cols: Math.min(Math.round(cells), PHASE_COL),
        zRow: zoom.row,
      });
      if (newFrame) fly.snap = 0;
    }
    fillSeeds(seedData, { cols: cells, jitter: getSetting("jitter"), zRow: zoom.row, zFrac: zoom.frac, frontU, rows, kicks, move: moveSeed });
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TEX_W, TEX_H, gl.RGBA, gl.FLOAT, seedData);
    filledAt = timeSec;
    filledRows = rows;
  }
  prog.setI("uSeeds", 0);
  gl.uniform1f(gl.getUniformLocation(prog.program, "uRows"), filledRows);
  gl.uniform1f(gl.getUniformLocation(prog.program, "uKidLo"), kidLo);
  gl.uniform1f(gl.getUniformLocation(prog.program, "uKidHi"), kidHi);
}

const inner = createFullscreenScene(card.id, card.name, CHAIKIN_FRAG, {
  settings: card.settings,
  extraUniformDecls: CHAIKIN_UNIFORMS_GLSL,
  onInit: reset,
  extraUniforms: (frame, anim, get, drives) => {
    getSetting = get;
    timeSec = anim.timeSec;
    // A room's several viewports render the same frame more than once —
    // the clock steps once per frame.
    if (anim.timeSec !== lastTimeSec) {
      step(frame, anim, get, drives);
      lastTimeSec = anim.timeSec;
    }
    const delta = deltaFor(get("cells"));
    kidSpan(delta);
    return {
      uZFrac: splitZoom(state.z, delta).frac,
      uFront: frontU,
      uAwake: awake,
      uTrail: state.trail,
      uFlow: rate / K_CRUISE,
      uFlare: kickFlare(state),
      uEyeX: eye[0],
      uEyeY: eye[1],
      uRingR: rings.r,
      uRingAmp: rings.amp,
    };
  },
  beforeDraw,
  onDispose: (ctx) => {
    if (seedTex) ctx.gl.deleteTexture(seedTex);
    seedTex = null;
    seedGl = null;
  },
});

export const chaikinScene: Scene = {
  ...inner,
  probe: () => ({ front, tau: state.tau, k: rate, z: state.z, sync: fireOrder(flies) }),
};
