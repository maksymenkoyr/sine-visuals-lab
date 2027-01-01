// Shards — a close cluster of extruded triangular plates on a star field that
// hard-cuts to a new arrangement on the music. Built from the /ref measurement
// of a YouTube short (tools/.cache/refs/AcUcijyvpVc): layout.ts's header says
// what was measured and how a shot is built; glsl.ts owns the material.
//
// Sync: the cut rides a beatListener.ts listener (CUT_LISTENER, layout.ts)
// fed the render-latched anim (never frame directly — see renderLatch.ts),
// which owns the trigger + hold + refractory decision; layout.ts's
// advanceShards only reacts to what it decided. Cut mode picks what the
// listener listens to (cutSource): bars by default, because a shot has to be
// held for a few kicks before their push on the plates can be seen. Bars falls
// back to the raw beat without a tempo lock (beatListener.ts's sourceEdge).
//
// Draw: the ground and the depth-tested instanced prisms go into a
// multisampled target, because the canvas has no antialiasing of its own
// (gl.ts) and every plate is a long straight edge, and are resolved into it.
// At floor quality (bloomPasses 0), or where the browser refuses that resolve,
// the same passes draw to the canvas.

import type { Scene, SceneContext } from "../../scene.ts";
import type { SceneSetting } from "../../sceneSettings.ts";
import { createProgram, createFullscreenQuad, drawFullscreenQuad, type GLProgram } from "../../gl.ts";
import {
  COMMON_UNIFORMS_GLSL,
  ROOM_UV_GLSL,
  settingUniformName,
  uploadCommonUniforms,
} from "../../sceneCommon.ts";
import { PASSTHROUGH_DRIVES } from "../../drives.ts";
import { isAutoEnabled, resolveSceneSetting } from "../../autoTune.ts";
import { levelOf } from "../../signals.ts";
import { NUM_BANDS } from "../../../audio/types.ts";
import { createBeatListener, type BeatListener } from "../../beatListener.ts";
import {
  CUT_LISTENER,
  HARDEST_PUSH,
  MAX_SHARDS,
  PRISM_VERTS,
  advanceShards,
  cameraBasis,
  roomAspect,
  createShardState,
  cutSource,
  packShards,
  viewCamera,
  type AdvanceOptions,
  type ShardState,
} from "./layout.ts";
import { bgFrag, prismFrag, prismVert } from "./glsl.ts";
import { card, SETTINGS } from "./card.ts";

const ID = card.id;
/** Fixed so a headless shot of the same beats is the same cluster. */
const SEED = 0x5ca1ab1e;
/** Samples per pixel. A canvas with this many lines has pixels small enough for
 *  half of them, and all of them there cost a sixth more than two. */
const SAMPLES = 4;
const DENSE_LINES = 1600;
/** What Push and Spin read with nothing plugged in: a steady half. */
const UNPLUGGED = 0.5;

function settingFor(key: string): SceneSetting {
  const spec = SETTINGS.find((s) => s.key === key);
  if (!spec) throw new Error(`shards: unknown setting "${key}"`);
  return spec;
}

const settingsUniformsGlsl = SETTINGS.map((s) => `uniform float ${settingUniformName(s.key)};`).join("\n");

const BG_FRAG = bgFrag(COMMON_UNIFORMS_GLSL, settingsUniformsGlsl, ROOM_UV_GLSL);
const PRISM_VERT = prismVert(COMMON_UNIFORMS_GLSL, settingsUniformsGlsl);
const PRISM_FRAG = prismFrag(COMMON_UNIFORMS_GLSL, settingsUniformsGlsl);

export const shardsScene: Scene = (() => {
  let bgProg: GLProgram | null = null;
  let prismProg: GLProgram | null = null;
  let quadVao: WebGLVertexArrayObject | null = null;
  let emptyVao: WebGLVertexArrayObject | null = null;
  let msFbo: WebGLFramebuffer | null = null;
  let msColour: WebGLRenderbuffer | null = null;
  let msDepth: WebGLRenderbuffer | null = null;
  let msW = 0;
  let msH = 0;
  /** Whether the canvas takes the resolve; null until the first one is tried. */
  let resolves: boolean | null = null;
  let state: ShardState | null = null;
  let listener: BeatListener | null = null;
  const bandsBuf = new Float32Array(NUM_BANDS);
  const shardA = new Float32Array(MAX_SHARDS * 4);
  const shardB = new Float32Array(MAX_SHARDS * 4);
  const shardC = new Float32Array(MAX_SHARDS * 4);
  const shardD = new Float32Array(MAX_SHARDS * 4);

  function freeTargets(gl: WebGL2RenderingContext): void {
    gl.deleteFramebuffer(msFbo);
    gl.deleteRenderbuffer(msColour);
    gl.deleteRenderbuffer(msDepth);
    msFbo = msColour = msDepth = null;
  }

  /** Rebuilt whenever the drawing buffer changes size (the governor moves
   *  renderScale at runtime, so the size is compared every frame). */
  function ensureTargets(gl: WebGL2RenderingContext): void {
    const w = Math.max(1, gl.drawingBufferWidth);
    const h = Math.max(1, gl.drawingBufferHeight);
    if (msFbo && msW === w && msH === h) return;
    freeTargets(gl);
    msW = w;
    msH = h;
    const samples = Math.min(h >= DENSE_LINES ? SAMPLES / 2 : SAMPLES, gl.getParameter(gl.MAX_SAMPLES) as number);
    const buffer = (format: number, attachment: number): WebGLRenderbuffer => {
      const rb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, attachment, gl.RENDERBUFFER, rb);
      return rb;
    };
    msFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, msFbo);
    // The canvas has no alpha, and a resolve between formats is an error.
    msColour = buffer(gl.RGB8, gl.COLOR_ATTACHMENT0);
    // 24-bit: 16 bits z-fight between near-coplanar plates with glsl.ts's FAR.
    msDepth = buffer(gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT);
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (status !== gl.FRAMEBUFFER_COMPLETE) throw new Error(`shards: framebuffer incomplete (0x${status.toString(16)})`);
  }

  /** Resolves the samples into the canvas and drops them, as they are cleared
   *  before they are drawn: a tile-based GPU would otherwise write all of them
   *  to memory and read them back each frame. */
  function present(gl: WebGL2RenderingContext): void {
    // Reading an error waits for the GPU, so only the first frame asks.
    const ask = resolves === null;
    if (ask) while (gl.getError() !== gl.NO_ERROR);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, msFbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.blitFramebuffer(0, 0, msW, msH, 0, 0, msW, msH, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    if (ask) resolves = gl.getError() === gl.NO_ERROR;
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  function options(detail: number, aspect: number): AdvanceOptions {
    return {
      density: resolveSceneSetting(ID, settingFor("density")),
      spread: resolveSceneSetting(ID, settingFor("spread")),
      blades: resolveSceneSetting(ID, settingFor("blades")),
      detail,
      // A typed value may lie past the slider, and shots are only composed for
      // pushes inside it.
      extend: Math.max(0, Math.min(HARDEST_PUSH, resolveSceneSetting(ID, settingFor("extend")))),
      spin: resolveSceneSetting(ID, settingFor("spin")),
      distance: resolveSceneSetting(ID, settingFor("distance")),
      aspect,
      autoDensity: isAutoEnabled(ID, "density"),
    };
  }

  return {
    ...card,

    init(ctx: SceneContext) {
      const { gl } = ctx;
      bgProg = createProgram(gl, BG_FRAG);
      prismProg = createProgram(gl, PRISM_FRAG, PRISM_VERT);
      quadVao = createFullscreenQuad(gl);
      // No vertex attributes at all — corner from gl_VertexID, shard from
      // gl_InstanceID — so the prisms draw from an empty VAO (ambience.ts).
      emptyVao = gl.createVertexArray();
      const aspect = gl.drawingBufferWidth / gl.drawingBufferHeight;
      state = createShardState(SEED, options(ctx.quality.detail, aspect), aspect);
      listener = createBeatListener(CUT_LISTENER);
    },

    render(ctx, frame, viewport, palette, anim, drives = PASSTHROUGH_DRIVES) {
      if (!bgProg || !prismProg || !quadVao || !emptyVao || !state || !listener) return;
      const { gl } = ctx;

      const aspect = roomAspect(gl.drawingBufferWidth, gl.drawingBufferHeight, viewport);
      // resolveSceneSetting (not getSceneSetting) everywhere — a raw read
      // would re-stomp an auto-tuned slider to manual (autoTune.ts).
      const opts = options(ctx.quality.detail, aspect);
      const mode = Math.round(resolveSceneSetting(ID, settingFor("cutMode")));
      const hit = listener.advance(anim, cutSource(mode));
      const kick = drives.value("extend", anim.song.kickPulse, UNPLUGGED);
      const level = drives.value("spin", levelOf(frame), UNPLUGGED);
      advanceShards(state, anim.dtSec, hit, kick, level, opts);

      const cam = viewCamera(state.camera, opts.distance);
      const basis = cameraBasis(cam);
      const count = packShards(state.shards, state.push * opts.extend, shardA, shardB, shardC, shardD);

      const smooth = ctx.quality.bloomPasses > 0 && resolves !== false;
      if (smooth) ensureTargets(gl);
      gl.bindFramebuffer(gl.FRAMEBUFFER, smooth ? msFbo : null);
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);

      // 1. Ground: opaque, covers the frame. Nothing else clears depth
      // (gl.ts) — this scene owns clearing its own each frame, and the clear
      // honours depthMask (meshGrid.ts).
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(true);
      if (smooth) gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      else gl.clear(gl.DEPTH_BUFFER_BIT);
      bgProg.use();
      uploadCommonUniforms(bgProg, ctx, frame, viewport, palette, anim, ID, SETTINGS, bandsBuf, drives);
      bgProg.setF("uRollBg", state.camera.roll);
      bgProg.setF("uAspect", aspect);
      drawFullscreenQuad(gl, quadVao);

      // 2. Prisms, depth-tested.
      gl.enable(gl.DEPTH_TEST);
      gl.bindVertexArray(emptyVao);
      prismProg.use();
      uploadCommonUniforms(prismProg, ctx, frame, viewport, palette, anim, ID, SETTINGS, bandsBuf, drives);
      prismProg.setV4v("uShardA", shardA);
      prismProg.setV4v("uShardB", shardB);
      prismProg.setV4v("uShardC", shardC);
      prismProg.setV4v("uShardD", shardD);
      prismProg.setV3v("uCamPos", basis.pos);
      prismProg.setV3v("uCamRight", basis.right);
      prismProg.setV3v("uCamUp", basis.up);
      prismProg.setV3v("uCamFwd", basis.fwd);
      prismProg.setF("uAspect", aspect);
      prismProg.setF("uCamDist", cam.dist);
      prismProg.setF("uWarmth", state.warmth);
      prismProg.setF("uPush", Math.min(1, state.push * opts.extend));
      gl.drawArraysInstanced(gl.TRIANGLES, 0, PRISM_VERTS, count);
      gl.bindVertexArray(null);
      gl.disable(gl.DEPTH_TEST);

      if (smooth) present(gl);

      // The gallery renders every scene into one shared context each tick —
      // must not leak depth, blend or a bound VAO onto the next tile.
      gl.bindVertexArray(null);
      gl.depthMask(true);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ZERO);
    },

    dispose(ctx: SceneContext) {
      const { gl } = ctx;
      bgProg?.dispose();
      prismProg?.dispose();
      if (quadVao) gl.deleteVertexArray(quadVao);
      if (emptyVao) gl.deleteVertexArray(emptyVao);
      freeTargets(gl);
      bgProg = prismProg = null;
      quadVao = emptyVao = null;
      resolves = null;
      state = null;
      listener = null;
    },
  };
})();
