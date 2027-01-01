/**
 * Ember (draft): red fire rising out of black. A row of burners along the
 * bottom pushes red dye up into a full-screen fluid sim (fluidSim.ts, the
 * stable-fluids solver Neon Fluid and Sky share), so the fire rolls over
 * itself, curls and sheds blobs the way a real fluid does; the dye fades as
 * it climbs, which is where the black above comes from. Over a few bars the
 * fire swells up toward the top and sinks back, lowest on a downbeat. Kicks
 * surge the burners, flash at the fuel and throw sparks; the start of a bar
 * pushes too; the bass heats the fire, loudness speeds it up, louder sections
 * churn the fluid harder and the highs bring more sparks and make them
 * glitter.
 *
 * The look was measured from a silent ambient loop (the `/ref` bundle
 * `vg2cB1EeJpo`), itself a fluid simulation; nothing in it syncs to music,
 * so every reaction here is our own design. docs/scenes/ember.md has the
 * record. motion.ts owns the swell, the kick envelopes and the burners;
 * glsl.ts draws the dye, haze.ts blurs the warm air around it and sparks.ts
 * flies the sparks over it.
 *
 * The passes are hand-rolled, not createFullscreenScene, because the display
 * samples textures of the scene's own (Sky does the same, for the same
 * reason).
 */

import { NUM_BANDS } from "../../../audio/types.ts";
import { resolveSceneSetting } from "../../autoTune.ts";
import { PASSTHROUGH_DRIVES } from "../../drives.ts";
import { createFullscreenQuad, createProgram, drawFullscreenQuad, type GLProgram } from "../../gl.ts";
import type { Scene, SceneContext } from "../../scene.ts";
import { PALETTE_ROLES_GLSL, paletteVecs } from "../../palette.ts";
import { DRIVE_GLSL, settingUniformName, uploadCommonUniforms } from "../../sceneCommon.ts";
import { createFluidSim, detectSimFormat, MIRROR_OFF, sameSimSize, simResolutionFor, type FluidSim, type Splat } from "../fluidSim.ts";
import { buildDisplayFrag, HEAT_RAMP_GLSL } from "./glsl.ts";
import { createHaze, type Haze } from "./haze.ts";
import { advanceFlash, advanceLift, advanceSwell, barSurge, BURNERS, burnerAt, createLiftState, planSteps, STIRRERS, stirrerAt, swellAt } from "./motion.ts";
import { createSparkPool, MAX_SPARKS, packSparks, SPARK_FLOATS, SPARK_VERT, sparkFrag, stepSparks } from "./sparks.ts";
import { card, SETTINGS } from "./card.ts";
import { levelOf } from "../../signals.ts";

const ID = card.id;

/** Upward push of one burner at full flare, in the sim's force units
 *  (texels/s² at FORCE_REF_ROWS rows — fluidSim.ts's header). */
const BURN_FORCE = 140;
/** Sideways push at full sway, as a share of the upward one. */
const BURN_SWAY = 0.2;
/** Dye per second at a burner's centre at full flare. */
const BURN_DYE = 2.2;
/** Burner radius, in screen heights. */
const BURN_SIGMA = 0.065;
/** How much harder the burners push, and how much more dye they lay, at a full kick lift. */
const LIFT_PUSH = 0.8;
const LIFT_DYE = 0.25;
/** What the start of a bar adds to the burners' push, their dye and the heat.
 *  More dye than this fills the frame on a steady kick. */
const BAR_PUSH = 0.35;
const BAR_DYE = 0.15;
const BAR_HEAT = 0.12;
/** Sim seconds per real second at Rise speed 1: in silence, and what a full
 *  level adds. */
const PACE_REST = 0.75;
const PACE_SONG = 0.75;
/** The burners' push at the bottom and the top of Fire height's range. */
const PUSH_LOW = 0.75;
const PUSH_HIGH = 1.2;
/** Fire height is the inverse of how fast the dye fades as it climbs: this is
 *  the sim's dissipation at height 0. */
const FADE_MAX = 0.75;
/** Churn's share with no loud section. */
const CHURN_REST = 0.6;
/** fluidSim.ts's CURL_EPS_BASE / CURL_EPS_ENERGY. */
const CURL_PER_ENERGY = 1.875;
/** The longest frame step that counts as motion; a stalled tab's gap is clamped to this. */
const MAX_DT_SEC = 0.25;
const SIM_VISCOSITY = 0.1;
/** A fresh mount starts with an empty tank; for this long the sim takes
 *  WARM_STEPS steps a frame, so the fire is up within a couple of seconds
 *  instead of the many it takes at the reference's slow pace. */
const WARM_SEC = 2.5;
const WARM_STEPS = 3;
/** Push of one stirrer, in the same units as BURN_FORCE. */
const STIR_FORCE = 25;
const STIR_SIGMA = 0.08;
/** The bed: wide dye-only splats just below the bottom edge, so the base of
 *  the fire stays one red mass instead of the box's return flow pulling
 *  black down between the plumes. */
const BED_SPLATS = 3;
const BED_SIGMA = 0.2;
const BED_DYE = 1;
/** Below this Rise speed fewer sparks are born: with no climb to carry them
 *  off they would hang in the air as dots. */
const SPARK_RISE_FULL = 0.3;

const SETTINGS_GLSL = SETTINGS.map((s) => `uniform float ${settingUniformName(s.key)};`).join("\n");
const setting = (key: string): number => {
  const s = SETTINGS.find((x) => x.key === key);
  return s ? resolveSceneSetting(ID, s) : 0;
};

function createEmberScene(): Scene {
  let quadVao: WebGLVertexArrayObject | null = null;
  let sim: FluidSim | null = null;
  let displayProg: GLProgram | null = null;
  let haze: Haze | null = null;
  let sparkProg: GLProgram | null = null;
  let sparkVao: WebGLVertexArrayObject | null = null;
  let cornerBuf: WebGLBuffer | null = null;
  let sparkBuf: WebGLBuffer | null = null;
  let sparks = createSparkPool();
  const sparkData = new Float32Array(MAX_SPARKS * SPARK_FLOATS);
  const bandsBuf = new Float32Array(NUM_BANDS);
  const splats: Splat[] = Array.from({ length: BURNERS + STIRRERS + BED_SPLATS }, (_, i) => ({
    x: i < BURNERS + STIRRERS ? 0 : (i - BURNERS - STIRRERS + 0.5) / BED_SPLATS,
    y: i < BURNERS + STIRRERS ? 0 : -0.04,
    sigma: i < BURNERS ? BURN_SIGMA : i < BURNERS + STIRRERS ? STIR_SIGMA : BED_SIGMA,
    fx: 0,
    fy: 0,
    dye: 0,
    // The tag channel fades faster than the dye, so it tells the display which
    // fuel is fresh and hot.
    tag: i < BURNERS ? 1 : 0,
    ring: 0,
  }));
  let lift = createLiftState();
  let flash = createLiftState();
  let swellPhase = 0;
  let burnClock = 0;
  let warmSec = 0;

  const simSize = (ctx: SceneContext) =>
    simResolutionFor(ctx.quality.detail, Math.max(1, ctx.gl.drawingBufferWidth), Math.max(1, ctx.gl.drawingBufferHeight), MIRROR_OFF);

  return {
    ...card,

    init(ctx: SceneContext) {
      const { gl } = ctx;
      quadVao = createFullscreenQuad(gl);
      const format = detectSimFormat(gl);
      sim = createFluidSim(gl, quadVao, simSize(ctx), format, { splatSlots: BURNERS + STIRRERS + BED_SPLATS, edge: false });
      displayProg = createProgram(gl, buildDisplayFrag(format, SETTINGS_GLSL, DRIVE_GLSL(SETTINGS)));
      haze = createHaze(gl, format);
      sparkProg = createProgram(gl, sparkFrag(HEAT_RAMP_GLSL, PALETTE_ROLES_GLSL), SPARK_VERT);
      sparkVao = gl.createVertexArray();
      gl.bindVertexArray(sparkVao);
      cornerBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      sparkBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, sparkBuf);
      gl.bufferData(gl.ARRAY_BUFFER, sparkData.byteLength, gl.DYNAMIC_DRAW);
      for (const slot of [1, 2]) {
        gl.enableVertexAttribArray(slot);
        gl.vertexAttribPointer(slot, 4, gl.FLOAT, false, SPARK_FLOATS * 4, (slot - 1) * 16);
        gl.vertexAttribDivisor(slot, 1);
      }
      gl.bindVertexArray(null);
      sparks = createSparkPool();
      lift = createLiftState();
      flash = createLiftState();
      swellPhase = 0;
      burnClock = 0;
      warmSec = 0;
    },

    render(ctx, frame, viewport, palette, anim, drives = PASSTHROUGH_DRIVES) {
      if (!displayProg || !quadVao || !sim || !haze) return;
      const { gl } = ctx;
      const want = simSize(ctx);
      if (!sameSimSize(want, sim.size)) sim.resize(want);

      // Two sources at double weight add up to 4, which would race the flow and
      // turn the body one flat colour.
      const reading = (key: string, fallback: number, unplugged?: number) => Math.min(1, drives.value(key, fallback, unplugged));
      const dt = Math.min(Math.max(anim.dtSec, 0), MAX_DT_SEC);
      // Called every frame, unconditionally: fired() must see every frame.
      const fired = drives.fired("lift", anim.song.kickOnset);
      const kick = fired ? Math.min(1, drives.hitSize("lift")) * setting("lift") : 0;
      const lvl = advanceLift(lift, dt, kick);
      const flashLvl = advanceFlash(flash, dt, kick);
      const bar = barSurge(anim.barPhase, anim.tempoBpm, anim.tempoLock);
      swellPhase = advanceSwell(swellPhase, dt, anim.beats, anim.tempoBpm, anim.tempoLock);
      const swell = swellAt(swellPhase);
      const rise = setting("rise");
      // Unplugged, the flow runs at the slider's own speed.
      const pace = rise * (PACE_REST + PACE_SONG * reading("rise", levelOf(frame), (1 - PACE_REST) / PACE_SONG));
      const warm = warmSec < WARM_SEC;
      warmSec += dt;
      const plan = planSteps(dt, pace);
      const steps = warm ? WARM_STEPS : plan.steps;
      // The burners keep the time the fluid really stepped, or they would sweep
      // faster than the flow can carry their dye. The warm start's extra steps
      // only fill the tank.
      burnClock += plan.steps * plan.dt;

      const level = setting("level");
      const push = BURN_FORCE * (PUSH_LOW + (PUSH_HIGH - PUSH_LOW) * level) * (0.6 + 0.4 * swell) * (1 + LIFT_PUSH * lvl) * (1 + BAR_PUSH * bar);
      const dyeRate = BURN_DYE * (0.35 + 0.65 * swell) * (1 + LIFT_DYE * lvl) * (1 + BAR_DYE * bar);
      for (let i = 0; i < BURNERS; i++) {
        const b = burnerAt(i, burnClock);
        const s = splats[i];
        s.x = b.x;
        s.y = b.y;
        s.fx = push * BURN_SWAY * b.sway;
        s.fy = push * b.flare;
        s.dye = dyeRate * b.flare;
      }
      for (let i = 0; i < STIRRERS; i++) {
        const st = stirrerAt(i, burnClock);
        const s = splats[BURNERS + i];
        s.x = st.x;
        s.y = st.y;
        s.fx = STIR_FORCE * st.dx;
        s.fy = STIR_FORCE * st.dy;
      }
      for (let i = 0; i < BED_SPLATS; i++) splats[BURNERS + STIRRERS + i].dye = BED_DYE * (0.35 + 0.65 * swell);
      const churn = setting("churn") * (CHURN_REST + (1 - CHURN_REST) * reading("churn", anim.sectionIntensity, 1));
      for (let n = 0; n < steps; n++) {
        sim.step({
          dt: plan.dt,
          // The sim's curl stops at 1; its energy input carries the strength on
          // in a straight line from there.
          curl: Math.min(1, churn),
          energy: Math.min(1, Math.max(0, (churn - 1) * CURL_PER_ENERGY)),
          dissipation: Math.min(1, FADE_MAX * Math.max(0, 1 - level) ** 2),
          viscosity: SIM_VISCOSITY,
          splats,
        });
      }

      haze.update(gl, quadVao, sim.dyeTexture(), sim.size.dyeW / sim.size.dyeH);
      gl.disable(gl.BLEND);
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      displayProg.use();
      uploadCommonUniforms(displayProg, ctx, frame, viewport, palette, anim, ID, SETTINGS, bandsBuf, drives);
      displayProg.setF("uHeatAmt", setting("heat") * (0.85 + 0.6 * reading("heat", anim.low, 0.25)) * (1 + BAR_HEAT * bar));
      // The fluid answers a push over a beat or so; the flash is what makes
      // each kick read at once.
      displayProg.setF("uFlash", flashLvl);
      displayProg.setI("uDye", 0);
      displayProg.setI("uHazeNear", 1);
      displayProg.setI("uHazeWide", 2);
      const textures = [sim.dyeTexture(), haze.near(), haze.wide()];
      textures.forEach((tex, i) => {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, tex);
      });
      drawFullscreenQuad(gl, quadVao);
      // The gallery renders every scene into one shared context each tick:
      // never leak a bound texture onto the next tile.
      for (let i = textures.length - 1; i >= 0; i--) {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, null);
      }

      const highs = reading("sparks", anim.high);
      // Sparks live in room space, so a screen showing a slice of the room
      // needs the room's aspect, as SPARK_VERT takes it.
      const aspect = gl.drawingBufferWidth / viewport.w / (gl.drawingBufferHeight / viewport.h);
      const amount = setting("sparks") * Math.min(1, rise / SPARK_RISE_FULL);
      const step = { dt, amount, drive: highs, kick, rise, aspect, burnClock };
      stepSparks(sparks, step);
      const count = packSparks(sparks, rise, highs, sparkData);
      if (count === 0 || !sparkProg || !sparkVao || !sparkBuf) return;
      sparkProg.use();
      sparkProg.setV2("uResolution", gl.drawingBufferWidth, gl.drawingBufferHeight);
      sparkProg.setV4("uViewport", viewport.x, viewport.y, viewport.w, viewport.h);
      sparkProg.setF("uRoomColor", setting("roomColor"));
      sparkProg.setV3v("uPalRamp", paletteVecs(palette).ramp);
      gl.bindBuffer(gl.ARRAY_BUFFER, sparkBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, sparkData, 0, count * SPARK_FLOATS);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.bindVertexArray(sparkVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
      gl.bindVertexArray(null);
      gl.disable(gl.BLEND);
    },

    dispose(ctx: SceneContext) {
      sim?.dispose();
      displayProg?.dispose();
      haze?.dispose(ctx.gl);
      sparkProg?.dispose();
      if (sparkVao) ctx.gl.deleteVertexArray(sparkVao);
      if (cornerBuf) ctx.gl.deleteBuffer(cornerBuf);
      if (sparkBuf) ctx.gl.deleteBuffer(sparkBuf);
      sparkProg = null;
      sparkVao = null;
      cornerBuf = null;
      sparkBuf = null;
      if (quadVao) ctx.gl.deleteVertexArray(quadVao);
      sim = null;
      displayProg = null;
      quadVao = null;
      haze = null;
    },
  };
}

export const emberScene = createEmberScene();
