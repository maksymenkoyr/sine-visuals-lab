/**
 * Nebula (in development): a slow flight through a glowing violet gas
 * cloud whose edges burn white-blue with a red-orange fringe outside them,
 * between dark voids full of stars. flight.ts moves the camera, volume.ts
 * bakes the gas, glsl.ts marches through it, stars.ts lays the stars over it.
 *
 * Four draws: the march runs into an offscreen target no taller than
 * `GAS_HEIGHT` for the quality preset, with its rays shifted a little every
 * frame; a resolve folds that into a history twice as tall, moved for the
 * camera's motion (history.ts); a full-resolution pass scales the history up
 * with its glare; and the stars go on top as points. The march at full
 * Retina resolution measured 112 ms a frame on an M1 Pro, and the history
 * gets most of a taller march's detail for a fraction of its cost.
 *
 * The look and the motion were measured from a silent Blender screensaver
 * (the `/ref` bundles `violet-filament` and `violet-loop`); nothing in it
 * reacts to sound, so every reaction here is this scene's own design: the
 * cloud glows brighter with the music's loudness (Glow), pockets inside it light up
 * and its edges flare on kicks (Flare), the flight speeds up as a section builds (Surge), the melody
 * lights the gas from inside (Inner light), a drop sends a burning wave
 * through it (Drop shock), the colours lean with the sound's brightness
 * (Colour tilt), and the hats make the stars flash (Twinkle); reactions.ts
 * holds the state of Flare and those four. Gas drift starts with no wire and takes one.
 * docs/scenes/nebula.md has the record: the measurements, the decisions,
 * and what is still to tune.
 */

import { NUM_BANDS } from "../../../audio/types.ts";
import { resolveSceneSetting } from "../../autoTune.ts";
import {
  createColorTarget,
  createFullscreenQuad,
  createProgram,
  destroyTarget,
  drawFullscreenQuad,
  type ColorTarget,
  type GLProgram,
} from "../../gl.ts";
import { PASSTHROUGH_DRIVES } from "../../drives.ts";
import { PALETTE_GLSL } from "../../palette.ts";
import type { QualityPreset } from "../../quality.ts";
import type { Scene, SceneContext } from "../../scene.ts";
import {
  COMMON_UNIFORMS_GLSL,
  DRIVE_GLSL,
  ROOM_UV_GLSL,
  settingUniformName,
  uploadCommonUniforms,
} from "../../sceneCommon.ts";
import { card, SETTINGS } from "./card.ts";
import {
  advanceFlight,
  cameraUniforms,
  cameraWorld,
  churnOffset,
  createFlight,
  gasDriftRate,
  hueWander,
  OPENINGS,
  pathUniforms,
  pickOpening,
  type Flight,
} from "./flight.ts";
import { EXTRA_UNIFORMS, FOV_TAN, GAS_BODY, HIST_NEW, OCCLUDE, OUT_BODY, RESOLVE_BODY, T_MAX } from "./glsl.ts";
import {
  captureCamera,
  createCameraFrame,
  frameNoiseAt,
  HISTORY_SCALE,
  jitterAt,
  MAX_JUMP,
  prevCamUniforms,
} from "./history.ts";
import {
  advanceReactions,
  createReactions,
  historyShare,
  igniteAmp,
  KICK_PICKS,
  shockAmp,
  shockUniforms,
  triggerKick,
  triggerShock,
  triggerTwinkle,
  twinkleUniforms,
  type Reactions,
} from "./reactions.ts";
import { buildStars, STAR_COUNT, STAR_FRAG, STAR_INSTANCES, STAR_STRIDE, starVert } from "./stars.ts";
import { bakeVolume } from "./volume.ts";

const ID = card.id;
/** World units per second at Flight speed 1, matched to the reference's frame-to-frame change (docs/scenes/nebula.md). */
const BASE_SPEED = 0.22;
/** How much faster the flight runs at full drive at Surge 1. */
const SURGE_GAIN = 2.5;
/** The longest frame step that counts as flight; a stalled tab's gap is clamped to this. */
const MAX_DT_SEC = 0.25;
/** The gas target's height cap per quality preset, in pixels; its width follows the canvas's aspect. */
const GAS_HEIGHT: Record<QualityPreset, number> = { high: 540, mid: 432, low: 324, floor: 270 };

const SETTINGS_BY_KEY = new Map(SETTINGS.map((s) => [s.key, s]));

function setting(key: string): number {
  const spec = SETTINGS_BY_KEY.get(key);
  return spec ? resolveSceneSetting(ID, spec) : 0;
}

/** `aux`: the gas pass, which also writes its light's depth to a second attachment (glsl.ts). */
function fragSource(body: string, aux = false): string {
  const outs = aux ? "layout(location = 0) out vec4 outColor;\nlayout(location = 1) out vec4 outAux;" : "out vec4 outColor;";
  return `#version 300 es
precision highp float;
in vec2 vUv;
${outs}
${COMMON_UNIFORMS_GLSL}
${SETTINGS.map((s) => `uniform float ${settingUniformName(s.key)};`).join("\n")}
${DRIVE_GLSL(SETTINGS)}
${EXTRA_UNIFORMS}
${PALETTE_GLSL}
${ROOM_UV_GLSL}
${body}
`;
}

function createNebulaScene(): Scene {
  let gasProg: GLProgram | null = null;
  let outProg: GLProgram | null = null;
  let starProg: GLProgram | null = null;
  let vao: WebGLVertexArrayObject | null = null;
  let starVao: WebGLVertexArrayObject | null = null;
  let starBuf: WebGLBuffer | null = null;
  let resolveProg: GLProgram | null = null;
  let maxPointSize = 64;
  // The gas target, its light's depth (a second attachment) and the history pair; all sized together.
  let target: ColorTarget | null = null;
  let aux: WebGLTexture | null = null;
  let hist: ColorTarget[] = [];
  let front = 0;
  let histOk = false;
  let frameNo = 0;
  // Baked once per mount; a bake that failed isn't retried every frame.
  let volume: WebGLTexture | null = null;
  let baked = false;
  // The last mount's opening, kept across mounts.
  let opening = -1;
  let flight: Flight = createFlight();
  let reactions: Reactions = createReactions();
  const shockAt = new Float32Array(4);
  const tw = new Float32Array(4);
  const cam = new Float32Array(16);
  const path = new Float32Array(8);
  const jitter = new Float32Array(2);
  const prevCam = new Float32Array(16);
  let camNow = createCameraFrame();
  let camThen = createCameraFrame();
  const churn = new Float32Array(3);
  const bandsBuf = new Float32Array(NUM_BANDS);

  function sizedTarget(gl: WebGL2RenderingContext, preset: QualityPreset): ColorTarget {
    const fullW = gl.drawingBufferWidth;
    const fullH = gl.drawingBufferHeight;
    const h = Math.max(1, Math.min(fullH, GAS_HEIGHT[preset]));
    const w = Math.max(1, Math.round((fullW * h) / fullH));
    if (target && target.w === w && target.h === h) return target;
    freeTargets(gl);
    const t = createColorTarget(gl, w, h, { label: ID, minFilter: gl.LINEAR_MIPMAP_LINEAR, mipmap: true });
    target = t;
    aux = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, aux);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, aux, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const hh = Math.min(fullH, h * HISTORY_SCALE);
    const hw = Math.max(1, Math.round((fullW * hh) / fullH));
    hist = [createColorTarget(gl, hw, hh, { label: ID }), createColorTarget(gl, hw, hh, { label: ID })];
    histOk = false;
    return t;
  }

  function freeTargets(gl: WebGL2RenderingContext): void {
    destroyTarget(gl, target);
    target = null;
    if (aux) gl.deleteTexture(aux);
    aux = null;
    for (const h of hist) destroyTarget(gl, h);
    hist = [];
    histOk = false;
  }

  return {
    ...card,

    init(ctx: SceneContext) {
      const { gl } = ctx;
      gasProg = createProgram(gl, fragSource(GAS_BODY, true));
      resolveProg = createProgram(gl, fragSource(RESOLVE_BODY));
      outProg = createProgram(gl, fragSource(OUT_BODY));
      starProg = createProgram(gl, STAR_FRAG, starVert(FOV_TAN, T_MAX, OCCLUDE));
      vao = createFullscreenQuad(gl);
      starVao = gl.createVertexArray();
      starBuf = gl.createBuffer();
      gl.bindVertexArray(starVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, starBuf);
      gl.bufferData(gl.ARRAY_BUFFER, buildStars(), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, STAR_STRIDE * 4, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, STAR_STRIDE * 4, 16);
      gl.bindVertexArray(null);
      maxPointSize = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1];
      opening = pickOpening(opening);
      flight = createFlight(OPENINGS[opening]);
      reactions = createReactions();
      baked = false;
      histOk = false;
      frameNo = 0;
    },

    render(ctx, frame, viewport, palette, anim, drives = PASSTHROUGH_DRIVES) {
      if (!gasProg || !resolveProg || !outProg || !starProg || !vao || !starVao) return;
      const { gl } = ctx;
      if (!baked) {
        volume = bakeVolume(gl);
        baked = true;
      }
      const dt = Math.min(Math.max(anim.dtSec, 0), MAX_DT_SEC);
      gasProg.use();
      uploadCommonUniforms(gasProg, ctx, frame, viewport, palette, anim, ID, SETTINGS, bandsBuf, drives);
      const surge = 1 + SURGE_GAIN * setting("surge") * drives.value("surge", anim.sectionIntensity);
      const gasDrift = gasDriftRate(setting("gasDrift"), drives.value("gasDrift", 0));
      advanceFlight(flight, dt, BASE_SPEED * setting("speed") * surge, setting("drift"), gasDrift);
      cameraUniforms(flight, setting("spin"), cam);
      pathUniforms(flight, path);
      const camPos = cameraWorld(flight);
      // fired() consumes the edge, so all are read every frame whatever their settings.
      if (drives.fired("twinkle", anim.song.hatOnset)) triggerTwinkle(reactions, drives.hitSize("twinkle"));
      if (drives.fired("flare", anim.song.kickOnset)) triggerKick(reactions, drives.hitSize("flare"));
      if (drives.fired("shock", anim.dropOnset)) triggerShock(reactions, camPos, [cam[12], cam[13], cam[14]]);
      advanceReactions(reactions, dt, drives.value("inner", anim.lead), drives.value("tilt", anim.centroid));
      shockUniforms(reactions, camPos, shockAt);
      const hueDrift = hueWander(flight);

      const tgt = sizedTarget(gl, ctx.quality.preset);
      const [histIn, histOut] = [hist[front], hist[1 - front]];
      captureCamera(camPos, cam, camNow);
      if (histOk && prevCamUniforms(camThen, camNow, prevCam) > MAX_JUMP) histOk = false;
      [camNow, camThen] = [camThen, camNow];
      jitterAt(frameNo, jitter);
      const frameNoise = frameNoiseAt(frameNo);
      frameNo = (frameNo + 1) % 1_000_000;

      gl.bindFramebuffer(gl.FRAMEBUFFER, tgt.fbo);
      gl.viewport(0, 0, tgt.w, tgt.h);
      gasProg.setV2("uResolution", tgt.w, tgt.h);
      gasProg.setV2("uJitter", jitter[0], jitter[1]);
      gasProg.setF("uFrameNoise", frameNoise);
      // A history pixel's size at unit distance: the fine detail is drawn down to it (glsl.ts).
      gasProg.setF("uPixel", (2 * FOV_TAN) / histOut.h);
      gasProg.setV4v("uCam", cam);
      gasProg.setV4v("uPath", path);
      gasProg.setF("uHueDrift", hueDrift);
      gasProg.setV3v("uChurn", churnOffset(flight, churn));
      gasProg.setV4v("uShockAt", shockAt);
      gasProg.setF("uShockAmp", setting("shock") * shockAmp(reactions));
      gasProg.setF("uIgnite", setting("shock") * igniteAmp(reactions));
      gasProg.setF("uKick", reactions.kick);
      gasProg.setV3v("uKickPick", KICK_PICKS[reactions.kickPick]);
      gasProg.setF("uInnerLevel", reactions.inner);
      gasProg.setF("uTiltLean", reactions.tilt);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_3D, volume);
      gasProg.setI("uVol", 0);
      drawFullscreenQuad(gl, vao);
      gl.bindTexture(gl.TEXTURE_3D, null);
      // OUT_BODY's glare reads the gas through its mip chain.
      gl.bindTexture(gl.TEXTURE_2D, tgt.tex);
      gl.generateMipmap(gl.TEXTURE_2D);

      gl.bindFramebuffer(gl.FRAMEBUFFER, histOut.fbo);
      gl.viewport(0, 0, histOut.w, histOut.h);
      resolveProg.use();
      uploadCommonUniforms(resolveProg, ctx, frame, viewport, palette, anim, ID, SETTINGS, bandsBuf, drives);
      resolveProg.setV2("uResolution", histOut.w, histOut.h);
      resolveProg.setV4v("uCam", cam);
      resolveProg.setV4v("uPrevCam", prevCam);
      resolveProg.setV2("uJitter", jitter[0], jitter[1]);
      resolveProg.setF("uFrameNoise", frameNoise);
      resolveProg.setF("uHistNew", historyShare(reactions, HIST_NEW));
      resolveProg.setF("uHistOk", histOk ? 1 : 0);
      gl.bindTexture(gl.TEXTURE_2D, tgt.tex);
      resolveProg.setI("uGasTex", 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, aux);
      resolveProg.setI("uAuxTex", 1);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, histIn.tex);
      resolveProg.setI("uHistTex", 2);
      drawFullscreenQuad(gl, vao);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, null);
      front = 1 - front;
      histOk = true;

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      outProg.use();
      uploadCommonUniforms(outProg, ctx, frame, viewport, palette, anim, ID, SETTINGS, bandsBuf, drives);
      gl.bindTexture(gl.TEXTURE_2D, tgt.tex);
      outProg.setI("uGasTex", 1);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, histOut.tex);
      outProg.setI("uHistTex", 0);
      outProg.setF("uKick", reactions.kick);
      drawFullscreenQuad(gl, vao);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tgt.tex);

      if (setting("stars") > 0) {
        starProg.use();
        starProg.setV4v("uCam", cam);
        starProg.setV2("uResolution", gl.drawingBufferWidth, gl.drawingBufferHeight);
        starProg.setV4("uViewport", viewport.x, viewport.y, viewport.w, viewport.h);
        starProg.setF("uStars", setting("stars"));
        starProg.setF("uMaxPt", maxPointSize);
        starProg.setV4v("uTw", twinkleUniforms(reactions, tw));
        starProg.setF("uTwAmt", setting("twinkle"));
        starProg.setI("uGasTex", 0);
        starProg.setV2("uJitterUv", jitter[0] / tgt.w, jitter[1] / tgt.h);
        // Screen blend: a star brightens the gas under it without clipping it to white.
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE_MINUS_DST_COLOR, gl.ONE);
        gl.bindVertexArray(starVao);
        gl.drawArraysInstanced(gl.POINTS, 0, STAR_COUNT, STAR_INSTANCES);
        gl.bindVertexArray(null);
        gl.disable(gl.BLEND);
      }
      // The gallery renders every scene into one shared context each tick: leave nothing bound.
      gl.bindTexture(gl.TEXTURE_2D, null);
    },

    dispose(ctx: SceneContext) {
      const { gl } = ctx;
      freeTargets(gl);
      if (volume) gl.deleteTexture(volume);
      volume = null;
      baked = false;
      gasProg?.dispose();
      resolveProg?.dispose();
      outProg?.dispose();
      starProg?.dispose();
      if (vao) gl.deleteVertexArray(vao);
      if (starVao) gl.deleteVertexArray(starVao);
      if (starBuf) gl.deleteBuffer(starBuf);
      gasProg = null;
      resolveProg = null;
      outProg = null;
      starProg = null;
      vao = null;
      starVao = null;
      starBuf = null;
    },
  };
}

export const nebulaScene = createNebulaScene();
