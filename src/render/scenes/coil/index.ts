// Coil -- Raup's shell-coiling rule (as in the author's "Museum of all
// Shells") turned into a fractal feedback loop: built from `/ref` on
// "Brush your teeth" by u/matigekunst (r/creativecoding, 2026-09-11, silent
// — tools/.cache/refs/brush-teeth/, docs/scenes/coil/scripts/measure_*.py).
// The picture is two mechanisms:
//
// 1. A recursive tiled background. Every frame is the previous frame
//    scaled by half, rotated 90 degrees, and tiled on a grid whose tile
//    centres sit at the quarter points -- so each tile shows what the whole
//    picture looked like one frame ago, and each of *those* tiles shows the
//    frame before that, and so on: the "fractal" look is nothing but a
//    ping-pong feedback loop read back at a fixed offset every frame. The
//    texture holds coverage in alpha and no ground, so each generation fades
//    to nothing (glsl.ts's FEEDBACK_FADE) and out before its tile's edge
//    (TILE_FADE); the blit lays it over the graded ground. The figure drops a
//    shadow on the copies. The tiling lives in screen space (the coil spins,
//    the grid doesn't). glsl.ts's buildSceneFrag background branch has the
//    tile-centre/rotation math; docs/scenes/coil.md's Measurements have
//    where each number came from.
// 2. The coil itself: nested copies of one silhouette G, each copy scaled
//    down and rotated relative to the next (coilMotion.ts's ShapeParams —
//    verm/lobeA/lobeB/wobble/twist), painted smallest-on-top. Per pixel,
//    glsl.ts's findVisibleCopy marches outward through the stack to the
//    smallest copy that contains that pixel; its own log-size, less how far
//    the bands have streamed, picks the band colour off paletteRamp. Each band
//    is lit as a rounded ridge from the upper left, and the bands too thin to
//    draw, at the centre, open into light.
//
// State split: everything about *where the coil's timers are* (the
// streamed bands, log-size L/Ltarget, the kick, the reset morph, spin) lives in
// coilMotion.ts as a pure, unit-tested module (tests/coil.test.ts) --
// stepCoil() takes plain numbers (already resolved from settings + drives
// down here) and returns the next CoilState, so none of that logic needs a
// GL context to test. This file is everything that DOES need one: the
// ping-pong render target pair, wiring settings/drives into stepCoil's
// inputs, and the two draw calls (glsl.ts's SCENE_FRAG into an offscreen
// target, then BLIT_FRAG copying it to the screen) -- a real two-pass
// scene, unlike most fullscreen scenes in this repo, because this frame's
// own output has to be sampled back as next frame's recursive background
// (see render() below for why that rules out createFullscreenScene).
//
// Sync mapping (defaults; every one is a wire): Flow reads the bass level,
// which also sets how large the coil may grow, so a song opens it and silence
// lets it settle. A kick (Push) swells the figure, surges the bands and sends a
// ring of light to the rim. Breathe (the partial fall-back) and New shape (the
// reset) sit on the beat grid, since the reference's own cadence is periodic.
// Spin rides the treble. At rest the figure keeps a slow turn, a crawl of
// bands and a breath (REST_BREATH).
import { NUM_BANDS } from "../../../audio/types.ts";
import { createProgram, createFullscreenQuad, drawFullscreenQuad, type GLProgram } from "../../gl.ts";
import type { SceneSetting } from "../../sceneSettings.ts";
import { resolveSceneSetting } from "../../autoTune.ts";
import type { Scene, SceneContext } from "../../scene.ts";
import { COMMON_UNIFORMS_GLSL, uploadCommonUniforms } from "../../sceneCommon.ts";
import { PASSTHROUGH_DRIVES } from "../../drives.ts";
import type { QualityPreset } from "../../quality.ts";
import { buildSceneFrag, stripePeriod, BLIT_FRAG } from "./glsl.ts";
import { createCoilState, stepCoil, coilTargetSize, newShapeDivisor, shapeReach, L_BIG, L_SMALL, type CoilState } from "./coilMotion.ts";
import { card, SETTINGS } from "./card.ts";

const ID = card.id;

// Offscreen render-target scale per quality preset -- the ping-pong pair is
// sized off the canvas (capped here) rather than a fixed grid the way
// petri.ts's sim is, because this scene's own output *is* the picture the
// next frame samples back, not a decoupled simulation lattice.
const TARGET_SCALE: Record<QualityPreset, number> = { high: 1.5, mid: 0.9, low: 0.55, floor: 0.4 };
const MAX_TARGET_DIM = 2880;

const DEG2RAD = Math.PI / 180;

// Silence keeps a crawl so the picture never freezes; the song brings the rest.
const FLOW_FLOOR_PER_SEC = 0.05;
const FLOW_GAIN = 1.2;
const FLOW_SILENT_SHARE = 0.1;
/** What Flow and Spin read with nothing plugged in: a steady middle, so the
 *  slider alone sets the pace. */
const UNPLUGGED_LEVEL = 0.5;
const BREATHE_DROP_PER_UNIT = L_BIG - L_SMALL; // Breathe = 1 falls back to the size a reset starts from
const SPIN_BASE_DEG_PER_SEC = 3;
const SPIN_DRIVE_DEG_PER_SEC = 22;
const PUSH_SWELL = 0.25; // e-folds at a full push
const KICK_RING_SEC = 0.4; // how long the ring of light lasts
const REST_BREATH = 0.03; // e-folds, over REST_BREATH_SEC
const REST_BREATH_SEC = 9;

function settingFor(key: string): SceneSetting {
  const s = SETTINGS.find((x) => x.key === key);
  if (!s) throw new Error(`coil: unknown setting ${key}`);
  return s;
}

const SCENE_FRAG = buildSceneFrag(SETTINGS, COMMON_UNIFORMS_GLSL);

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

interface Target {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
}

function createCoilScene(): Scene {
  let sceneProg: GLProgram | null = null;
  let blitProg: GLProgram | null = null;
  let quadVao: WebGLVertexArrayObject | null = null;
  let scenePrevLoc: WebGLUniformLocation | null = null;
  let blitFrameLoc: WebGLUniformLocation | null = null;

  const targets: (Target | null)[] = [null, null];
  let targetW = 0;
  let targetH = 0;
  let read = 0;

  const bandsBuf = new Float32Array(NUM_BANDS);
  let state: CoilState = createCoilState();
  let lastTime: number | null = null;
  let newShapePulses = 0;

  function freeTargets(gl: WebGL2RenderingContext): void {
    for (const t of targets) {
      if (t) {
        gl.deleteFramebuffer(t.fbo);
        gl.deleteTexture(t.tex);
      }
    }
    targets[0] = null;
    targets[1] = null;
    targetW = 0;
    targetH = 0;
  }

  function makeTarget(gl: WebGL2RenderingContext, w: number, h: number): Target {
    const tex = gl.createTexture();
    if (!tex) throw new Error("coil: createTexture failed");
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    // Always mip-filtered (unlike petri's Beads-only toggle): the tiled
    // background is always a 2x minification onto itself (see glsl.ts's
    // header), every frame, at every quality.
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer();
    if (!fbo) throw new Error("coil: createFramebuffer failed");
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error(`coil: framebuffer incomplete (0x${status.toString(16)})`);
    }
    // Init/resize: clear to nothing, then seed a full mip chain
    // so the very first frame's background sample (LINEAR_MIPMAP_LINEAR at
    // lod 1.0 — see glsl.ts) doesn't hit an incomplete texture.
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.generateMipmap(gl.TEXTURE_2D);
    return { tex, fbo };
  }

  function ensureTargets(gl: WebGL2RenderingContext, preset: QualityPreset): void {
    const scale = TARGET_SCALE[preset];
    const { w, h } = coilTargetSize(gl.drawingBufferWidth, gl.drawingBufferHeight, scale, MAX_TARGET_DIM);
    if (w === targetW && h === targetH && targets[0] && targets[1]) return;
    freeTargets(gl);
    targetW = w;
    targetH = h;
    targets[0] = makeTarget(gl, w, h);
    targets[1] = makeTarget(gl, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    read = 0;
  }

  return {
    ...card,

    init(ctx: SceneContext) {
      const { gl } = ctx;
      sceneProg = createProgram(gl, SCENE_FRAG);
      blitProg = createProgram(gl, BLIT_FRAG);
      scenePrevLoc = gl.getUniformLocation(sceneProg.program, "uPrevB");
      blitFrameLoc = gl.getUniformLocation(blitProg.program, "uFrame");
      quadVao = createFullscreenQuad(gl);
      freeTargets(gl);
      state = createCoilState();
      lastTime = null;
      newShapePulses = 0;
    },

    render(ctx, frame, viewport, palette, anim, drives = PASSTHROUGH_DRIVES) {
      if (!sceneProg || !blitProg || !quadVao) return;
      const { gl } = ctx;
      ensureTargets(gl, ctx.quality.preset);
      const a = targets[0];
      const b = targets[1];
      if (!a || !b) return;

      // Own delta from anim.timeSec rather than anim.dtSec: the gallery
      // preview hands render() an un-latched anim, same reasoning as
      // slats/ambience/powder/caustics.
      const dt = lastTime === null ? 1 / 60 : Math.max(0, Math.min(0.25, anim.timeSec - lastTime));
      lastTime = anim.timeSec;

      const flowAmount = resolveSceneSetting(ID, settingFor("flow"));
      const pushAmount = resolveSceneSetting(ID, settingFor("push"));
      const breatheAmount = resolveSceneSetting(ID, settingFor("breathe"));
      const newShapeStep = resolveSceneSetting(ID, settingFor("resets"));
      const spinAmount = resolveSceneSetting(ID, settingFor("spin"));
      const twistAmount = resolveSceneSetting(ID, settingFor("twist"));

      const flowLevel = clamp01(drives.value("flow", anim.low, UNPLUGGED_LEVEL));
      const flowRatePerSec =
        FLOW_FLOOR_PER_SEC + flowAmount * FLOW_GAIN * (FLOW_SILENT_SHARE + (1 - FLOW_SILENT_SHARE) * flowLevel);

      const pushFired = drives.fired("push", anim.song.kickOnset);
      const breatheFired = drives.fired("breathe", anim.onset) && breatheAmount > 0.02;

      // The beat grid's coarsest stop is two bars, so slower steps count its
      // pulses here.
      let newShapeFired = false;
      const newShapeEdge = drives.fired("resets", anim.onset);
      const resetEvery = newShapeDivisor(newShapeStep);
      if (resetEvery > 0 && newShapeEdge && ++newShapePulses >= resetEvery) {
        newShapePulses = 0;
        newShapeFired = true;
      }

      const spinLevel = clamp01(drives.value("spin", anim.high, UNPLUGGED_LEVEL));
      const spinRateDegPerSec = spinAmount * (SPIN_BASE_DEG_PER_SEC + SPIN_DRIVE_DEG_PER_SEC * spinLevel);

      const period = stripePeriod(resolveSceneSetting(ID, settingFor("stripes")));

      state = stepCoil(state, {
        dt,
        flowRatePerSec,
        twistAmount,
        level: flowLevel,
        pushFired,
        pushAmount: pushAmount * drives.hitSize("push"),
        breatheFired,
        breatheDrop: BREATHE_DROP_PER_UNIT * breatheAmount * drives.hitSize("breathe"),
        newShapeFired,
        spinRateDegPerSec,
      });

      const effectiveTwist = state.shape.twist * twistAmount;

      const write = 1 - read;
      const writeTarget = targets[write]!;
      const readTarget = targets[read]!;

      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, writeTarget.fbo);
      gl.viewport(0, 0, targetW, targetH);
      sceneProg.use();
      uploadCommonUniforms(sceneProg, ctx, frame, viewport, palette, anim, ID, SETTINGS, bandsBuf, drives);
      // Override to the offscreen target's own pixel size — this pass's
      // per-pixel math (lMin, aspect) needs the texture it's actually
      // writing, not the canvas uploadCommonUniforms assumed.
      sceneProg.setV2("uResolution", targetW, targetH);
      sceneProg.setF("uStreamed", state.bands % 1);
      sceneProg.setF("uWound", state.wound % (Math.PI * 2));
      sceneProg.setF("uPeriod", period);
      sceneProg.setF("uL", state.L);
      sceneProg.setF("uSpinAngle", state.spinDeg * DEG2RAD);
      sceneProg.setF("uShapeBaseAngle", state.shape.baseAngle);
      sceneProg.setF("uShapeVerm", state.shape.verm);
      sceneProg.setF("uShapeLobeA", state.shape.lobeA);
      sceneProg.setF("uShapeLobeB", state.shape.lobeB);
      sceneProg.setF("uShapeWobble", state.shape.wobble);
      sceneProg.setF("uShapeTwist", effectiveTwist);
      sceneProg.setF("uShapeArmsBlend", state.shape.armsBlend);
      sceneProg.setF("uShapeReach", shapeReach(state.shape));
      const breath = REST_BREATH * Math.sin((anim.timeSec / REST_BREATH_SEC) * Math.PI * 2);
      sceneProg.setF("uSwell", breath + PUSH_SWELL * state.push);
      sceneProg.setF("uKick", state.pushSize * Math.max(0, 1 - state.pushAge / KICK_RING_SEC));
      sceneProg.setF("uKickAge", state.pushAge);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, readTarget.tex);
      gl.uniform1i(scenePrevLoc, 0);
      drawFullscreenQuad(gl, quadVao);

      // This frame's finished picture becomes next frame's "previous frame"
      // — generate its mip chain now while it's fresh (glsl.ts's header:
      // the tile sample is always a 2x minification).
      gl.bindTexture(gl.TEXTURE_2D, writeTarget.tex);
      gl.generateMipmap(gl.TEXTURE_2D);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      blitProg.use();
      blitProg.setV4("uViewport", viewport.x, viewport.y, viewport.w, viewport.h);
      blitProg.setF("uAspect", targetW / Math.max(targetH, 1));
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, writeTarget.tex);
      gl.uniform1i(blitFrameLoc, 0);
      drawFullscreenQuad(gl, quadVao);

      // The gallery renders every scene into one shared context each tick
      // — must not leak a bound texture onto the next scene's own draws.
      gl.bindTexture(gl.TEXTURE_2D, null);

      read = write;
    },

    dispose(ctx: SceneContext) {
      const { gl } = ctx;
      freeTargets(gl);
      sceneProg?.dispose();
      blitProg?.dispose();
      if (quadVao) gl.deleteVertexArray(quadVao);
      sceneProg = null;
      blitProg = null;
      quadVao = null;
      scenePrevLoc = null;
      blitFrameLoc = null;
    },
  };
}

export const coilScene = createCoilScene();
