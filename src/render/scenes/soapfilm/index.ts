/**
 * Soap Film: a close look at a draining soap film, lit by one soft lamp on
 * black. The top of the film is too thin to reflect anything and is black; its
 * edge, a bright wavy line, crosses the frame like a horizon, and below it
 * lie the bands of colour a film goes through as it thickens, folded by the
 * flow. The bass stirs the film, a kick punches a pair of swirls into it and
 * throws a tongue of colour up into the black, the hi-hats set off
 * glints on the folds, a held note slides the whole film through its colours, a
 * loud part lifts the edge, a quiet one lets it sink, and a drop tears the film
 * open before a fresh one slides down. Over half a minute the
 * black grows, until fresh film flows in from the edges by itself.
 *
 * film.ts owns thickness and colour, motion.ts the clocks and events, sim.ts
 * the flow, glsl.ts the picture. This file reads the settings and their
 * drives, steps those, and draws. docs/scenes/soapfilm.md has the record.
 */

import { NUM_BANDS } from "../../../audio/types.ts";
import { resolveSceneSetting } from "../../autoTune.ts";
import { PASSTHROUGH_DRIVES } from "../../drives.ts";
import { createColorTarget, createFullscreenQuad, createProgram, destroyTarget, drawFullscreenQuad, type ColorTarget, type GLProgram } from "../../gl.ts";
import { wrapFlow } from "../../noiseHash.ts";
import type { Palette } from "../../palette.ts";
import { paletteVecs } from "../../palette.ts";
import type { Scene } from "../../scene.ts";
import { DRIVE_GLSL, settingUniformName, uploadCommonUniforms } from "../../sceneCommon.ts";
import { levelOf } from "../../signals.ts";
import { detectSimFormat } from "../fluidSim.ts";
import { card, SETTINGS } from "./card.ts";
import { buildRamp, edgeOf, RAMP_SIZE, SLIDE_MAX, SLIDE_TOP } from "./film.ts";
import { BEAD_VERT, beadFrag, focusFrag, lightFrag, SPARK_WRAP } from "./glsl.ts";
import {
  advanceFilm,
  BEADS,
  createBeads,
  createFilmClock,
  curtainEdge,
  drainShown,
  idlePatch,
  idlePunch,
  joltOf,
  PATCHES,
  PUNCHES,
  readingOf,
  SPRAY,
  startTear,
  stepBeads,
  stretchBeads,
  tearRadius,
  tearRim,
  throwSpray,
  type Bead,
  type Patch,
  type Punch,
} from "./motion.ts";
import { createFilmSim, filmSizeFor, type FilmSim } from "./sim.ts";

const ID = card.id;
const STEP_MAX = 1 / 30;
const MAX_DT_SEC = 0.1;
/** Steps run before the first picture, so the scene opens on folds that already flow. */
const WARM_STEPS = 70;
const WARM_STIR = 0.7;
/** The strip along the walls the flow runs into, never shown at Closeness 1. */
const SHOWN = 0.94;
/** The push of the stirring with no bass, and what full bass adds. */
const STIR_REST = 0.18;
const STIR_BASS = 0.89;
/** The speed a kick's jet reaches, in film heights a second. */
const PUNCH_SPEED = 3.8;
/** Where these stop, however strong the wire and however far past its end the slider: more stirring mixes
 *  the levels until the horizon is gone, a harder kick or a wider tear throws the film out of the frame, and
 *  brighter glints are only white. */
const STIR_TOP = 2.2;
const SWIRL_TOP = 3;
const TEAR_TOP = 1.5;
const RIPPLE_TOP = 3;
const DRAG = 0.6;
/** How fast parcels are put back at their height: the film sorting itself. */
const LEVEL_RATE = 0.3;
const STREAK_RATE = 0.22;
const PATCH_EVERY_SEC = 1.5;
/** Rise and fall: how far the edge climbs in the loudest part and sinks in the
 *  quietest (a kick's tongues need black above them), how much one side can hang below the other, and how slowly. */
const SWELL_RISE = 0.09;
const SWELL_SINK = 0.14;
const SWELL_TILT = 0.3;
const SWELL_SEC = 2.5;
/** Closer than this the same movement would carry the edge out of the frame. */
const SWELL_ZOOM = 1.3;
/** The lamp with no music, and what full loudness adds, at Lamp 1. */
const LAMP_REST = 0.17;
const LAMP_SONG = 1.2;
/** The lamp follows the song's phrases against the song's own average, so a
 *  steady passage keeps its light and only a change swings it. */
const PHRASE_SEC = 3;
const SONG_SEC = 25;
const PHRASE_SWING = 1.6;

const SETTINGS_GLSL = SETTINGS.map((s) => `uniform float ${settingUniformName(s.key)};`).join("\n");
const setting = (key: string): number => {
  const s = SETTINGS.find((x) => x.key === key);
  return s ? resolveSceneSetting(ID, s) : 0;
};
const ease = (from: number, to: number, dt: number, sec: number) => from + (to - from) * (1 - Math.exp(-dt / sec));

function createSoapFilmScene(): Scene {
  let quad: WebGLVertexArrayObject | null = null;
  let flows = false;
  let sim: FilmSim | null = null;
  let simAspect = 0;
  let light: ColorTarget | null = null;
  let lightProg: GLProgram | null = null;
  let focusProg: GLProgram | null = null;
  let beadProg: GLProgram | null = null;
  let beadVao: WebGLVertexArrayObject | null = null;
  let cornerBuf: WebGLBuffer | null = null;
  let beadBuf: WebGLBuffer | null = null;
  let ramp: WebGLTexture | null = null;
  let rampFor: Palette | "film" | null = null;
  const bandsBuf = new Float32Array(NUM_BANDS);
  const beadData = new Float32Array((BEADS + SPRAY * 2) * 4);
  const joltBuf = new Float32Array(PUNCHES * 4);
  let clock = createFilmClock();
  let punches: Punch[] = [];
  let patches: Patch[] = [];
  let beads: Bead[] = [];
  let nextPunch = 0;
  let nextPatch = 0;
  let patchIn = 0;
  /** The flow's own time, ahead by the warm-up. */
  let time = 0;
  /** Seconds this scene has been drawn: `anim.timeSec` starts again when the audio source changes. */
  let now = 0;
  let beadAspect = 0;
  let lead = 0;
  let swell = 0.5;
  let shift = 0;
  let tilt = 0;
  let lampLevel = 0;
  let phrase = -1;
  let song = 0;
  let playing = 0;
  let ripple = 0;
  let lastTear = 0;

  /** Height of the black's edge at x, 0..1 across the film. */
  const edgeHeight = (x: number) => 1 - edgeOf(drainShown(clock), shift + tilt * (x - 0.5));

  function uploadRamp(gl: WebGL2RenderingContext, palette: Palette, room: boolean) {
    const want = room ? palette : "film";
    if (rampFor === want && ramp) return;
    rampFor = want;
    ramp ??= gl.createTexture();
    let data: Float32Array;
    if (room) {
      const inks = paletteVecs(palette).inks;
      const lin = (i: number) => [0, 1, 2].map((c) => inks[i * 3 + c] ** 2.2 * 1.5) as [number, number, number];
      data = buildRamp([lin(0), lin(1), lin(2)]);
    } else data = buildRamp();
    gl.bindTexture(gl.TEXTURE_2D, ramp);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, RAMP_SIZE, 1, 0, gl.RGBA, gl.FLOAT, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  function letGo(aspect: number) {
    const k = patches[nextPatch++ % PATCHES];
    const low = Math.random() < 0.6;
    k.x = aspect * (0.1 + 0.8 * Math.random());
    k.y = low ? 0.04 + 0.14 * Math.random() : edgeHeight(k.x / aspect) - 0.12 - 0.2 * Math.random();
    k.r = low ? 0.05 + 0.05 * Math.random() : 0.03 + 0.05 * Math.random();
    k.age = 0;
    k.life = 1.1;
    k.depth = low ? 0.8 + 0.8 * Math.random() : 5;
  }

  function stepFilm(dt: number, stir: number, activity: number) {
    if (!sim) return;
    time += dt;
    for (const k of patches) k.age += dt;
    patchIn -= dt * activity;
    if (patchIn <= 0) {
      letGo(simAspect);
      patchIn = PATCH_EVERY_SEC * (0.5 + Math.random());
    }
    const r = tearRadius(clock);
    // Exactly the rim's own speed: any other leaves a gap or buries the film under it.
    sim.step({
      dt,
      clock: time,
      stir,
      drag: DRAG,
      level: LEVEL_RATE,
      streaks: STREAK_RATE,
      punches,
      patches,
      wipe: clock.wipe,
      flowIn: clock.flowIn,
      curtain: curtainEdge(clock),
      tear: { x: clock.tearX * simAspect, y: clock.tearY, r, push: Math.max(0, r - lastTear) / Math.max(dt, 1e-4) },
    });
    // After the step: it takes the punch's share from the age it starts at.
    for (const k of punches) k.age += dt;
    clock.wipe = false;
    lastTear = r;
  }

  return {
    ...card,

    init(ctx) {
      const { gl } = ctx;
      quad = createFullscreenQuad(gl);
      flows = detectSimFormat(gl) === "half";
      lightProg = createProgram(gl, lightFrag(flows, SETTINGS_GLSL, DRIVE_GLSL(SETTINGS)));
      focusProg = createProgram(gl, focusFrag());
      beadProg = createProgram(gl, beadFrag(), BEAD_VERT);
      beadVao = gl.createVertexArray();
      gl.bindVertexArray(beadVao);
      cornerBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      beadBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, beadBuf);
      gl.bufferData(gl.ARRAY_BUFFER, beadData.byteLength, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
      gl.vertexAttribDivisor(1, 1);
      gl.bindVertexArray(null);
      clock = createFilmClock();
      punches = Array.from({ length: PUNCHES }, idlePunch);
      patches = Array.from({ length: PATCHES }, idlePatch);
      beads = [];
      nextPunch = nextPatch = patchIn = time = now = beadAspect = lead = lampLevel = playing = ripple = lastTear = song = shift = tilt = 0;
      swell = 0.5;
      phrase = -1;
      rampFor = null;
    },

    render(ctx, frame, viewport, palette, anim, drives = PASSTHROUGH_DRIVES) {
      const { gl } = ctx;
      if (!quad || !lightProg || !focusProg || !beadProg) return;
      const w = gl.drawingBufferWidth;
      const h = gl.drawingBufferHeight;
      const aspect = Math.max(0.2, w / viewport.w / Math.max(1, h / viewport.h));
      const dt = Math.min(Math.max(anim.dtSec, 0), MAX_DT_SEC);
      now += dt;
      const zoom = Math.max(1, setting("zoom"));

      const level = levelOf(frame);
      playing = ease(playing, Math.min(1, level * 4), dt, 0.8);
      lead = ease(lead, readingOf(drives.value("slide", anim.lead)), dt, 0.35);
      const loud = readingOf(drives.value("lamp", level, 0.5));
      lampLevel = ease(lampLevel, loud, dt, 0.18);
      // Both start at the first reading, or the scene would open with a swing.
      if (phrase < 0) phrase = song = loud;
      phrase = ease(phrase, loud, dt, PHRASE_SEC);
      song = ease(song, loud, dt, SONG_SEC);
      const hats = Math.min(RIPPLE_TOP, readingOf(drives.value("shimmer", anim.hats)) * setting("shimmer"));
      ripple = Math.max(hats, ripple * Math.exp(-dt / 0.16));

      swell = ease(swell, Math.min(1, drives.value("swell", anim.sectionIntensity, 0.5)), dt, SWELL_SEC);
      const reach = setting("swell") * (SWELL_ZOOM / Math.max(SWELL_ZOOM, zoom));
      shift = reach * (1 - 2 * swell) * (swell > 0.5 ? SWELL_RISE : SWELL_SINK);
      tilt = reach * SWELL_TILT * Math.sin(now * 0.11);

      // Both every frame, unconditionally: fired() must see every frame.
      const kicked = drives.fired("swirl", anim.song.kickOnset);
      const dropped = drives.fired("tear", anim.dropOnset);
      const swirl = kicked ? Math.min(SWIRL_TOP, setting("swirl") * readingOf(drives.hitSize("swirl"))) : 0;
      const tear = dropped ? Math.min(TEAR_TOP, setting("tear") * readingOf(drives.hitSize("tear"))) * Math.min(1, aspect) : 0;
      if (beads.length === 0) beads = createBeads(aspect, Math.random);
      else if (aspect !== beadAspect) stretchBeads(beads, aspect / beadAspect);
      beadAspect = aspect;
      if (swirl > 0) {
        const k = punches[nextPunch % PUNCHES];
        // Left, middle and right in turn, so no two kicks land in one place.
        k.x = aspect * (0.2 + 0.3 * ((nextPunch * 2) % 3) + 0.12 * (Math.random() - 0.5));
        k.y = edgeHeight(k.x / aspect) - 0.13 - 0.08 * Math.random();
        const a = (Math.random() - 0.5) * 1.5;
        k.dx = Math.sin(a);
        k.dy = Math.cos(a);
        k.size = 0.1 + 0.05 * Math.random();
        k.power = PUNCH_SPEED * swirl;
        k.age = 0;
        nextPunch++;
      }
      const shownY = SHOWN / zoom;
      // Close up, the camera follows the black's edge, held a third from the top. It leaves Rise and fall out, or it would cancel it.
      const half = shownY / 2;
      const midY = Math.min(1 - (1 - SHOWN) / 2 - half, Math.max((1 - SHOWN) / 2 + half, 0.5 + (1 - edgeOf(drainShown(clock)) - 0.14 - 0.5) * Math.min(1, (zoom - 1) * 1.2)));
      // Only the simulation can cut the hole.
      if (flows && tear > 0 && startTear(clock, tear, Math.random)) {
        throwSpray(beads, (clock.tearX - 0.5) / shownY * aspect + 0.5 * aspect, (clock.tearY - midY) / shownY + 0.5, Math.min(1.2, tear), Math.random);
      }

      if (flows) {
        const want = filmSizeFor(ctx.quality.detail, aspect);
        const stir = Math.min(STIR_TOP, setting("stir") * (STIR_REST + STIR_BASS * readingOf(drives.value("stir", anim.low))));
        if (sim && (sim.size.filmW !== want.filmW || sim.size.filmH !== want.filmH)) {
          sim.resize(want, aspect);
          simAspect = aspect;
        }
        if (!sim) {
          sim = createFilmSim(gl, quad, want, aspect);
          simAspect = aspect;
          for (let i = 0; i < WARM_STEPS; i++) stepFilm(STEP_MAX, WARM_STIR, 1);
        }
        const steps = Math.max(1, Math.ceil(dt / STEP_MAX - 0.01));
        for (let i = 0; i < steps; i++) {
          advanceFilm(clock, dt / steps, setting("drain"), playing);
          stepFilm(dt / steps, stir, 0.25 + 0.75 * playing);
        }
      } else advanceFilm(clock, dt, setting("drain"), playing);
      stepBeads(beads, dt, aspect);

      if (!light || light.w !== w || light.h !== h) {
        destroyTarget(gl, light);
        light = createColorTarget(gl, w, h, {
          ...(flows ? { internalFormat: gl.RGBA16F, type: gl.HALF_FLOAT } : {}),
          minFilter: gl.LINEAR_MIPMAP_LINEAR,
          mipmap: true,
          label: "soapfilm light",
        });
      }
      gl.activeTexture(gl.TEXTURE0);
      uploadRamp(gl, palette, setting("roomColor") > 0.5);

      const swing = Math.min(1.5, Math.max(0.5, 1 + (PHRASE_SWING * (phrase - song)) / Math.max(0.15, song)));
      const lampLight = setting("lamp") * (LAMP_REST + LAMP_SONG * lampLevel * swing);
      // The lamp is carried slowly round, so a minute later another part of the film is lit,
      // and hangs under the black's edge, where the gold is.
      const turn = now * 0.09 + 0.6;
      const lampY = Math.min(0.3, Math.max(-0.3, (edgeHeight(0.5) - midY) / shownY - 0.16 + 0.06 * Math.cos(turn * 1.7)));
      const lampHalf = (0.4 + 0.15 * (1 - playing)) * Math.min(1, aspect);
      const lampSet = (p: GLProgram) => {
        p.setV4("uLampAt", 0.42 * aspect * Math.sin(turn) * 0.8, lampY, lampHalf, 0.25 + 0.2 * Math.sin(turn * 0.8));
        p.setF("uLampLight", lampLight);
        p.setF("uAspect", aspect);
      };

      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, light.fbo);
      gl.viewport(0, 0, w, h);
      lightProg.use();
      uploadCommonUniforms(lightProg, ctx, frame, viewport, palette, anim, ID, SETTINGS, bandsBuf, drives);
      lampSet(lightProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, sim?.film() ?? null);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, ramp);
      lightProg.setI("uFilm", 0);
      lightProg.setI("uRamp", 1);
      lightProg.setV2("uFilmSize", sim?.size.filmW ?? 1, sim?.size.filmH ?? 1);
      lightProg.setV3v("uView", [0.5, midY, shownY]);
      // Without the simulation no parcel is marked fresh, so the whole film gets there at once.
      lightProg.setF("uDrained", flows ? clock.drain : drainShown(clock));
      lightProg.setF("uSlideBy", Math.min(SLIDE_TOP, 1 + SLIDE_MAX * setting("slide") * lead));
      lightProg.setV2("uShift", shift, tilt);
      lightProg.setF("uRipple", ripple);
      lightProg.setV3v("uGust", [wrapFlow(-2.3 * now), wrapFlow(0.9 * now), wrapFlow(0.7 * now)]);
      lightProg.setF("uRipplePhase", (24 * now) % (2 * Math.PI));
      lightProg.setF("uSparkClock", now % SPARK_WRAP);
      lightProg.setF("uSway", 0.12 * Math.sin(now * 0.13));
      lightProg.setV3v("uFold", [wrapFlow(0.05 * now), wrapFlow(-0.05 * now), wrapFlow(0.1 * now)]);
      punches.forEach((k, i) => joltBuf.set([k.x, k.y, joltOf(k), 0], i * 4));
      lightProg.setV4v("uJolt", joltBuf);
      lightProg.setV4("uRim", clock.tearX * aspect, clock.tearY, tearRadius(clock), tearRim(clock));
      drawFullscreenQuad(gl, quad);
      gl.bindTexture(gl.TEXTURE_2D, null);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, light.tex);
      gl.generateMipmap(gl.TEXTURE_2D);
      const lean = 0.95 + 0.25 * Math.sin(now * 0.037);
      focusProg.use();
      focusProg.setI("uLight", 0);
      focusProg.setV2("uLightSize", w, h);
      focusProg.setV4("uViewport", viewport.x, viewport.y, viewport.w, viewport.h);
      focusProg.setF("uAspect", aspect);
      focusProg.setV4("uFocus", Math.cos(lean), Math.sin(lean), 0.03, 4.4 + Math.log2(h / 1080));
      focusProg.setF("uDim", 1);
      drawFullscreenQuad(gl, quad);

      beads.forEach((b, i) => beadData.set([b.x, b.y, b.r, b.soft], i * 4));
      beadProg.use();
      beadProg.setI("uLight", 0);
      beadProg.setV4("uViewport", viewport.x, viewport.y, viewport.w, viewport.h);
      beadProg.setF("uDim", 1);
      beadProg.setF("uPixel", viewport.h / h);
      lampSet(beadProg);
      gl.bindBuffer(gl.ARRAY_BUFFER, beadBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, beadData, 0, beads.length * 4);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(beadVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, beads.length);
      gl.bindVertexArray(null);
      gl.disable(gl.BLEND);
      // The gallery draws every scene in one context: never leak a texture onto the next tile.
      gl.bindTexture(gl.TEXTURE_2D, null);
    },

    dispose({ gl }) {
      sim?.dispose();
      destroyTarget(gl, light);
      lightProg?.dispose();
      focusProg?.dispose();
      beadProg?.dispose();
      if (ramp) gl.deleteTexture(ramp);
      if (beadVao) gl.deleteVertexArray(beadVao);
      if (cornerBuf) gl.deleteBuffer(cornerBuf);
      if (beadBuf) gl.deleteBuffer(beadBuf);
      if (quad) gl.deleteVertexArray(quad);
      sim = null;
      light = null;
      lightProg = focusProg = beadProg = null;
      ramp = null;
      rampFor = null;
      beadVao = quad = null;
      cornerBuf = beadBuf = null;
    },
  };
}

export const soapFilmScene = createSoapFilmScene();
