import type { FeatureFrame } from "../audio/types.ts";
import type { AnimFrame } from "./animClock.ts";
import { createCrossfade, type Crossfade, type CrossfadeOptions, type CrossfadeView } from "./crossfade.ts";
import type { SceneDrives } from "./drives.ts";
import { createFilterStage, filterLook, type FilterLook } from "./filterLook.ts";
import type { FilterStage } from "./filterStage.ts";
import { createFullscreenQuad, createProgram, drawFullscreenQuad, type ColorTarget, type GLProgram } from "./gl.ts";
import { effectLook, NO_EFFECTS, stepFade, type EffectLook, type HeldEffects } from "./heldEffects.ts";
import type { Palette } from "./palette.ts";
import { createPictureStage, FINISH_GLSL, glowLevels, type PictureStage } from "./pictureStage.ts";
import { gradeUniform, isNeutralGrade, NEUTRAL_GRADE, type PictureGrade } from "./pictureGrade.ts";
import type { Scene, SceneContext, Viewport } from "./scene.ts";
import { resolveSceneSetting } from "./autoTune.ts";
import { SceneRenderError } from "./sceneGuard.ts";
import { FINISH_KEY } from "./sharedSettings.ts";
import { createWholeStage, wholeLook, type WholeLook } from "./wholePicture.ts";
import type { WholeStage } from "./wholePictureStage.ts";

/**
 * "Draw this frame": the one place app.ts, output.ts and tv.ts call instead of
 * a bare `scene.render(...)`. It adds six things on top of a scene — the
 * Whole picture sliders (wholePictureStage.ts), the filter picked for it
 * (filterStage.ts), a crossfade from the scene that was
 * on screen to the one that replaced it (timing: crossfade.ts), the house
 * finish at the scene's own amount (pictureStage.ts), the held effects
 * (heldEffects.ts) and the output's projector grade (pictureGrade.ts) — and
 * when none is in play it IS a bare
 * `scene.render(...)`: no viewport call, no texture, no pass, nothing extra
 * on the GPU, the same pixels as before.
 *
 * Scenes draw straight into the default framebuffer, and many bind
 * framebuffer null at the end of their own passes, so their target cannot be
 * redirected. Capturing is done with blits instead: render a scene, blit the
 * default framebuffer into a texture (legal because the canvas is not
 * multisampled — see pictureReadback.ts's header), render the next, then draw
 * a tiny pass of our own into the default framebuffer that mixes the two
 * captures and applies the finish and the effects (heldEffects.ts's EffectLook).
 * The default framebuffer is cleared before each scene of a pair, since a
 * scene that does not clear would otherwise paint over the other one's picture.
 *
 * Crossfade. The caller mounts the new scene next to the old one and calls
 * `begin(outgoing)`; the outgoing scene stays mounted and is drawn (with its
 * own drives, `drivesFor`) until the blend is done, when `onOutgoingDone`
 * tells the caller to unmount it. Until the beat the blend waits for, only the
 * outgoing scene is drawn. A scene never crossfades with itself, so the caller
 * only begins one for a different scene. `cancel()` drops the outgoing scene
 * at once (a new scene change mid-blend, leaving for the gallery, a remount).
 * A frame with two scenes is the expensive one: `render` says so
 * (`governable: false`) and the caller skips the quality governor for it, or
 * the doubled cost would step quality down for good.
 *
 * Freeze. Engaging it captures the finished picture (sliders, filter,
 * crossfade and finish included, other effects and the grade not) once; while held, that texture is presented and
 * the scene is not rendered at all, so the scene carries on from where it was
 * on release.
 *
 * Afterwards the GL state is what scenes expect: framebuffer null, BLEND,
 * DEPTH_TEST, SCISSOR_TEST and CULL_FACE off, texture unit 0 active with
 * nothing of ours bound, the viewport the full canvas. Capture textures follow
 * the canvas size (the freeze texture keeps the size it was taken at). If our
 * own program or a texture cannot be built on this GPU, effects switch off and
 * a crossfade becomes a cut, instead of throwing into the render loop.
 * A lost GL context is handled by the page reload gl.ts's watchContextLoss
 * arranges, so nothing here tries to rebuild.
 *
 * A throwing scene surfaces as `SceneRenderError`, so the caller can tell the
 * outgoing scene from the incoming one (see sceneGuard.ts).
 */

interface CompositorFrame {
  ctx: SceneContext;
  /** The scene that should be on screen now (the incoming one during a crossfade). */
  scene: Scene;
  frame: FeatureFrame;
  viewport: Viewport;
  palette: Palette;
  /** The latched AnimFrame the scene gets — its metronomeBeat edge is what a crossfade waits for. */
  anim: AnimFrame;
  /** `scene`'s own drives. */
  drives: SceneDrives;
  /** The drives of any other scene (the outgoing one), built on demand. */
  drivesFor(scene: Scene): SceneDrives;
  nowMs: number;
}

export interface RenderOutcome {
  /** False for a frame the quality governor must not count: two scenes drawn,
   *  or none (frozen). */
  governable: boolean;
}

export interface Compositor {
  /** Replaces the engaged held effects (ui/effectControls.ts on the main
   *  window, the `effects` message on the output). */
  setEffects(effects: HeldEffects): void;
  /** Replaces the projector grade (only output.ts sets one). */
  setGrade(grade: PictureGrade): void;
  /** Starts a crossfade from `outgoing` to the scene `render` is given. Ends
   *  any crossfade already running first (see cancel). */
  begin(outgoing: Scene, opts?: CrossfadeOptions): void;
  /** Ends a crossfade at once, dropping the outgoing scene (onOutgoingDone). */
  cancel(): void;
  transitioning(): boolean;
  render(f: CompositorFrame): RenderOutcome;
  dispose(): void;
}

export interface CompositorOptions {
  /** A crossfade ended (or was cancelled): the caller unmounts this scene. */
  onOutgoingDone(scene: Scene): void;
}

interface Target {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
  w: number;
  h: number;
}

const PASS_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uB;
uniform sampler2D uA;
uniform float uMix;
uniform float uInvert;
uniform float uFlash;
uniform float uBlack;
uniform vec3 uGrade;
out vec4 o;
${FINISH_GLSL}
void main() {
  vec3 c = texture(uB, vUv).rgb;
  if (uMix < 1.0) c = mix(texture(uA, vUv).rgb, c, uMix);
  if (uFinish > 0.0) c = houseFinish(c);
  if (uInvert > 0.5) c = 1.0 - c;
  c = mix(c, vec3(1.0), uFlash);
  c = max(c - uGrade.x, 0.0) / (1.0 - uGrade.x);
  c = pow(c, vec3(uGrade.y));
  c = clamp(mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, uGrade.z), 0.0, 1.0);
  // After the grade, so a blackout fades evenly whatever the floor cuts.
  c *= 1.0 - uBlack;
  o = vec4(c, 1.0);
}`;

const NO_LOOK: EffectLook = { invert: false, flash: 0, black: 0 };
/** A frame gap longer than this is a stall, not time passing for a fade. */
const MAX_FADE_STEP_MS = 100;

function makeTarget(gl: WebGL2RenderingContext, w: number, h: number): Target {
  const tex = gl.createTexture();
  const fbo = gl.createFramebuffer();
  if (!tex || !fbo) throw new Error("compositor: could not create a capture target");
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindTexture(gl.TEXTURE_2D, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (status !== gl.FRAMEBUFFER_COMPLETE) {
    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(tex);
    throw new Error(`compositor: capture framebuffer incomplete (0x${status.toString(16)})`);
  }
  return { tex, fbo, w, h };
}

function freeTarget(gl: WebGL2RenderingContext, t: Target | null): null {
  if (t) {
    gl.deleteFramebuffer(t.fbo);
    gl.deleteTexture(t.tex);
  }
  return null;
}

export function createCompositor(gl: WebGL2RenderingContext, opts: CompositorOptions): Compositor {
  let transition: { crossfade: Crossfade; outgoing: Scene } | null = null;
  let effects: HeldEffects = NO_EFFECTS;
  let grade: PictureGrade = NEUTRAL_GRADE;
  let blackLevel = 0;
  let lastNowMs: number | null = null;
  /** The outgoing capture (only during a blend), the live picture, and the frozen one. */
  let capA: Target | null = null;
  let capB: Target | null = null;
  let frozen: Target | null = null;
  /** Where a layer draws to; it then trades places with the capture it read. */
  let spare: Target | null = null;
  let program: GLProgram | null = null;
  let vao: WebGLVertexArrayObject | null = null;
  let stage: PictureStage | null = null;
  /** Our own GL objects could not be built here: effects off, crossfade a cut. */
  let broken = false;
  /** Only the finish could not be built here: scenes show without it, the rest works. */
  let finishBroken = false;
  let filters: FilterStage | null = null;
  /** The filters that could not be built here: scenes show plain with them. */
  const brokenFilters = new Set<string>();
  let whole: WholeStage | null = null;
  /** Only the Whole picture sliders could not be built here. */
  let wholeBroken = false;

  function fail(err: unknown): void {
    if (!broken) console.warn("Compositor: effects and crossfades are off on this GPU:", err);
    broken = true;
    capA = freeTarget(gl, capA);
    capB = freeTarget(gl, capB);
    frozen = freeTarget(gl, frozen);
    spare = freeTarget(gl, spare);
    stage?.dispose();
    stage = null;
    filters?.dispose();
    filters = null;
    whole?.dispose();
    whole = null;
  }

  function ensureProgram(): void {
    if (program) return;
    program = createProgram(gl, PASS_FRAG);
    program.use();
    program.setI("uB", 0);
    program.setI("uA", 1);
    program.setI("uGlow", 2);
    gl.useProgram(null);
    vao = createFullscreenQuad(gl);
  }

  /** `t`, sized to the canvas (re-made on a resize). */
  function sized(t: Target | null): Target {
    const w = gl.drawingBufferWidth;
    const h = gl.drawingBufferHeight;
    if (t && t.w === w && t.h === h) return t;
    freeTarget(gl, t);
    return makeTarget(gl, w, h);
  }

  /** Puts the GL state back after a scene threw part-way: a binding it left
   *  would be inherited by the next scene or by our own passes. */
  function resetGlState(): void {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindVertexArray(null);
    gl.useProgram(null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.CULL_FACE);
  }

  /** `scene.render` for this frame; a throw comes out as the SceneRenderError that names `scene`. */
  function renderOne(f: CompositorFrame, scene: Scene): void {
    try {
      scene.render(f.ctx, f.frame, f.viewport, f.palette, f.anim, drivesOf(f, scene));
    } catch (err) {
      resetGlState();
      throw new SceneRenderError(scene, err);
    }
  }

  /** Renders `scene` onto a cleared canvas and blits what it drew into `into`. */
  function drawSceneInto(f: CompositorFrame, scene: Scene, into: Target): void {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    renderOne(f, scene);
    const w = gl.drawingBufferWidth;
    const h = gl.drawingBufferHeight;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, into.fbo);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, into.w, into.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  const drivesOf = (f: CompositorFrame, scene: Scene): SceneDrives => (scene === f.scene ? f.drives : f.drivesFor(scene));

  /** One thing drawn over a scene's own picture, from its capture into another
   *  (null = the canvas). False where this GPU can't build it: `into` is then
   *  untouched. */
  type Layer = (from: Target, into: Target | null) => boolean;
  const NO_LAYERS: readonly Layer[] = [];

  /** What lies over `scene`'s own picture now, first to last. */
  function layersOf(f: CompositorFrame, scene: Scene): readonly Layer[] {
    let layers = NO_LAYERS;
    if (broken) return layers;
    const drives = (): SceneDrives => drivesOf(f, scene);
    const sliders = wholeBroken ? null : wholeLook(scene, drives);
    if (sliders) layers = [(from, into) => drawWhole(f, scene, sliders, from, into)];
    const filter = filterLook(scene, drives);
    if (filter && !brokenFilters.has(filter.name)) layers = [...layers, (from, into) => drawFilter(f, scene, filter, from, into)];
    return layers;
  }

  function drawWhole(f: CompositorFrame, scene: Scene, look: WholeLook, from: Target, into: Target | null): boolean {
    try {
      whole ??= createWholeStage(gl);
      whole.draw(look, { sceneId: scene.id, nowMs: f.nowMs, part: f.viewport }, from.tex, from.w, from.h, into?.fbo ?? null);
      return true;
    } catch (err) {
      console.warn("Compositor: the Whole picture sliders are off on this GPU:", err);
      wholeBroken = true;
      return false;
    } finally {
      resetGlState();
    }
  }

  function drawFilter(f: CompositorFrame, scene: Scene, look: FilterLook, from: Target, into: Target | null): boolean {
    try {
      filters ??= createFilterStage(gl);
      filters.draw(look, { sceneId: scene.id, nowMs: f.nowMs, playing: f.anim.song.playing }, from.tex, from.w, from.h, into?.fbo ?? null);
      return true;
    } catch (err) {
      console.warn(`Compositor: the filter "${look.name}" is off on this GPU:`, err);
      brokenFilters.add(look.name);
      return false;
    } finally {
      resetGlState();
    }
  }

  /** A capture with the first `count` of `layers` over it. Each is drawn into
   *  the spare target, which is the capture from then on. */
  function layered(cap: Target, layers: readonly Layer[], count = layers.length): Target {
    for (let i = 0; i < count; i++) {
      const into = (spare = sized(spare));
      if (!layers[i](cap, into)) continue;
      spare = cap;
      cap = into;
    }
    return cap;
  }

  /** A scene's finish amount on this preset (sharedSettings.ts). */
  function finishOf(scene: Scene, levels: number): number {
    const spec = scene.settings?.find((s) => s.key === FINISH_KEY && s.shared);
    return spec && levels > 0 ? resolveSceneSetting(scene.id, spec) : 0;
  }

  /** What a pass finishes the picture with, or null for none. */
  interface HouseFinish {
    amount: number;
    levels: number;
    nowMs: number;
    part: Viewport;
  }

  /** The finish's glow for a mix of `a` and `b`, or null where it can't be
   *  built. That costs the finish and nothing else: blackout and the fades
   *  run on the pass's own small program. */
  function glowFor(house: HouseFinish, a: Target, b: Target, mix: number): ColorTarget | null {
    try {
      stage ??= createPictureStage(gl);
      return stage.glow(a.tex, b.tex, mix, b.w, b.h, house.levels);
    } catch (err) {
      console.warn("Compositor: the finish is off on this GPU:", err);
      finishBroken = true;
      stage?.dispose();
      stage = null;
      return null;
    }
  }

  /** Mixes `a` -> `b` by `mix` (1 = only `b`) with `house`, `look`'s effects and `g`
   *  into `into` (null = the canvas), then puts the GL state back for the scenes. */
  function pass(into: Target | null, a: Target, b: Target, mix: number, look: EffectLook, g: PictureGrade, house: HouseFinish | null): void {
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.CULL_FACE);
    gl.colorMask(true, true, true, true);
    const glow = house && glowFor(house, a, b, mix);
    gl.bindFramebuffer(gl.FRAMEBUFFER, into ? into.fbo : null);
    gl.viewport(0, 0, into ? into.w : gl.drawingBufferWidth, into ? into.h : gl.drawingBufferHeight);
    const p = program!;
    p.use();
    p.setF("uFinish", glow ? house!.amount : 0);
    if (house && stage) {
      p.setV2("uGrain", ...stage.grain(b.h, house.nowMs));
      p.setV4("uPart", house.part.x, house.part.y, house.part.w, house.part.h);
    }
    p.setF("uMix", mix);
    p.setF("uInvert", look.invert ? 1 : 0);
    p.setF("uFlash", look.flash);
    p.setF("uBlack", look.black);
    p.setV3v("uGrade", gradeUniform(g));
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, glow?.tex ?? null);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, a.tex);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, b.tex);
    drawFullscreenQuad(gl, vao!);
    for (const unit of [gl.TEXTURE2, gl.TEXTURE1, gl.TEXTURE0]) {
      gl.activeTexture(unit);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    gl.useProgram(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
  }

  function finish(): void {
    const t = transition;
    if (!t) return;
    transition = null;
    capA = freeTarget(gl, capA);
    opts.onOutgoingDone(t.outgoing);
  }

  const compositor: Compositor = {
    setEffects(next) {
      if (effects.freeze && !next.freeze) frozen = freeTarget(gl, frozen);
      effects = next;
    },
    setGrade(next) {
      grade = next;
    },
    begin(outgoing, o) {
      finish();
      transition = { crossfade: createCrossfade(o), outgoing };
    },
    cancel: finish,
    transitioning: () => transition !== null,

    render(f) {
      const dtMs = lastNowMs === null ? 0 : Math.min(MAX_FADE_STEP_MS, Math.max(0, f.nowMs - lastNowMs));
      lastNowMs = f.nowMs;
      blackLevel = stepFade(blackLevel, effects.blackout, dtMs);

      let view: CrossfadeView | null = null;
      if (transition) {
        view = transition.crossfade.step(f.nowMs, { tempoOn: f.anim.metronomeOn, bpm: f.anim.metronomeBpm, beat: f.anim.metronomeBeat });
        if (view.stage === "done") {
          finish();
          view = null;
        }
      }
      // Without our own program a crossfade is a cut: the outgoing scene goes
      // as soon as it would have started to blend.
      if (broken && transition && view && view.stage === "blend") {
        finish();
        view = null;
      }
      const blend = !broken && view !== null && view.stage === "blend";
      const fx = broken ? NO_EFFECTS : effects;
      const g = broken ? NEUTRAL_GRADE : grade;
      // While a blend waits for its beat the picture is the outgoing scene alone.
      const shown = !blend && transition && view ? transition.outgoing : f.scene;
      const levels = broken || finishBroken ? 0 : glowLevels(f.ctx.quality.bloomPasses);
      let amount = finishOf(shown, levels);
      if (blend && transition && view) amount = finishOf(transition.outgoing, levels) * (1 - view.mix) + amount * view.mix;
      const house: HouseFinish | null = amount > 0 ? { amount, levels, nowMs: f.nowMs, part: f.viewport } : null;
      const layers = layersOf(f, shown);
      whole?.sweep(f.nowMs);
      const needsPass = blend || house !== null || fx.invert || fx.strobe || fx.freeze || blackLevel > 0 || !isNeutralGrade(g);

      if (!needsPass && layers.length === 0) {
        spare = freeTarget(gl, spare);
        renderOne(f, shown);
        return { governable: true };
      }

      try {
        if (!needsPass) {
          if (layers.length === 1) spare = freeTarget(gl, spare);
          capB = sized(capB);
          drawSceneInto(f, shown, capB);
          const last = layers.length - 1;
          capB = layered(capB, layers, last);
          if (!layers[last](capB, null)) renderOne(f, shown);
          return { governable: true };
        }
        ensureProgram();
        const look = effectLook(fx, blackLevel);
        if (fx.freeze && frozen) {
          pass(null, frozen, frozen, 1, look, g, null);
          return { governable: false };
        }
        capB = sized(capB);
        let mix = 1;
        let a = capB;
        if (blend && transition && view) {
          capA = sized(capA);
          drawSceneInto(f, transition.outgoing, capA);
          a = capA = layered(capA, layersOf(f, transition.outgoing));
          mix = view.mix;
        } else {
          capA = freeTarget(gl, capA);
        }
        drawSceneInto(f, shown, capB);
        capB = layered(capB, layers);
        if (!blend) a = capB;
        if (fx.freeze) {
          frozen = makeTarget(gl, capB.w, capB.h);
          pass(frozen, a, capB, mix, NO_LOOK, NEUTRAL_GRADE, house);
        }
        pass(null, a, capB, mix, look, g, house);
        return { governable: !blend };
      } catch (err) {
        // A scene's own throw is not a GPU failure: effects stay on for the next frame.
        if (err instanceof SceneRenderError) throw err;
        fail(err);
        // Whatever the failure left half-drawn is replaced by a plain frame.
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        renderOne(f, f.scene);
        return { governable: false };
      }
    },

    dispose() {
      finish();
      capA = freeTarget(gl, capA);
      capB = freeTarget(gl, capB);
      frozen = freeTarget(gl, frozen);
      spare = freeTarget(gl, spare);
      program?.dispose();
      program = null;
      if (vao) gl.deleteVertexArray(vao);
      vao = null;
      stage?.dispose();
      stage = null;
      filters?.dispose();
      filters = null;
      whole?.dispose();
      whole = null;
    },
  };
  return compositor;
}
