// The app's half of the scene check: one scene played the way src/app.ts's
// loop() plays it once a frame has been heard. shell.mjs evaluates the bundle
// of this file (driver.mjs builds it) again for every run, so each run starts
// from modules nobody has touched: a scene that keeps its drift position when
// it is unmounted, a slider store, the auto stages all begin at zero.
//
// Differences from the app: the extractor ran beforehand at its default
// smoothing (feeds.ts), and every frame is drawn, as on a display at FEED_FPS.

import { createAnimClock } from "../../src/render/animClock.ts";
import {
  advanceAutoTune,
  getExpansionSpec,
  getSensitivitySpec,
  getSmoothingSpec,
  resolveExpansion,
  resolveSensitivity,
  resolveSmoothing,
  seedAuto,
} from "../../src/render/autoTune.ts";
import { applySensitivity } from "../../src/audio/sensitivity.ts";
import { toggleDriveMute } from "../../src/render/driveMute.ts";
import { createDriveEngine, defaultDriveSetting, DRIVE_WEIGHT_MAX, type DriveSetting, PASSTHROUGH_DRIVES } from "../../src/render/drives.ts";
import { setDriveSetting } from "../../src/render/driveStore.ts";
import { createGL } from "../../src/render/gl.ts";
import { getHitShape } from "../../src/audio/hitStrength.ts";
import { loadScene } from "../../src/render/lazyScene.ts";
import { getPalette } from "../../src/render/palette.ts";
import { createCompositor } from "../../src/render/compositor.ts";
import { qualitySettings, type QualityPreset } from "../../src/render/quality.ts";
import { createRenderLatch } from "../../src/render/renderLatch.ts";
import { FULL_VIEWPORT, listScenes, type SceneSetting } from "../../src/render/scene.ts";
import { createSceneHost } from "../../src/render/sceneHost.ts";
import { settingDefault } from "../../src/render/sceneSettings.ts";
import { sceneStage } from "../../src/render/scenes/index.ts";
import { SILENCE_GATE_OFF } from "../../src/audio/silenceGate.ts";
import { setOverride } from "../../src/tuning/overrides.ts";
import type { FeatureFrame } from "../../src/audio/types.ts";

interface OpenOptions {
  scene: string;
  /** Slider values, not clamped: the check looks past a slider's ends too. */
  set: Record<string, number>;
  /** Drive settings whose wires are unplugged. */
  mute: string[];
  /** Drive settings that get strongWires. */
  strong: string[];
  palette: string;
  quality: QualityPreset;
  dt: number;
}

/** The hardest a person can drive a setting with two wires, both at full weight:
 *  its own first signal, or a hit where it has none, and a hit beside it. */
function strongWires(spec: SceneSetting): DriveSetting {
  const own = defaultDriveSetting(spec);
  const first = own === "scene" || !own.sources[0] ? "feature.onset" : own.sources[0].choice;
  const second = first === "feature.onset" ? "anim.kickOnset" : "feature.onset";
  return { mix: "add", sources: [first, second].map((choice) => ({ choice, weight: DRIVE_WEIGHT_MAX })) };
}

async function open(gl: WebGL2RenderingContext, o: OpenOptions) {
  const scene = listScenes().find((s) => s.id === o.scene);
  if (!scene) throw new Error(`no scene "${o.scene}"`);
  await loadScene(scene);
  for (const [k, v] of Object.entries(o.set)) setOverride(scene.id, k, v);
  for (const k of o.mute) toggleDriveMute(scene.id, k);
  for (const spec of scene.settings ?? []) if (o.strong.includes(spec.key)) setDriveSetting(scene.id, spec, strongWires(spec));
  for (const spec of [getSensitivitySpec(), getExpansionSpec(), getSmoothingSpec()]) seedAuto(scene.id, spec.key, spec.default);
  const host = createSceneHost(gl, qualitySettings(o.quality));
  const palette = getPalette(o.palette);
  const settings = scene.settings ?? [];
  const animClock = createAnimClock();
  const latch = createRenderLatch();
  const engine = createDriveEngine();
  // What the app itself draws with, so a finish or anything else laid over the
  // scene is in the pictures too.
  const compositor = createCompositor(gl, { onOutgoingDone: () => {} });
  const wired = settings.filter((s) => s.drive).map((s) => s.key);
  let drives = PASSTHROUGH_DRIVES;
  return {
    mount: () => host.mount(scene),
    unmount: () => {
      compositor.dispose();
      host.unmount(scene);
    },
    /** One tick of the app's loop. "hear": this tick isn't drawn, as under the
     *  app's own render cap; what it heard waits for the next drawn one.
     *  "warm": nor is it waited for. */
    tick(frame: FeatureFrame, ms: number, mode: "draw" | "hear" | "warm"): void {
      const anim = animClock.advance(o.dt, frame, resolveSmoothing(scene.id), SILENCE_GATE_OFF, { shape: getHitShape() }, ms);
      advanceAutoTune(o.dt, anim.profile);
      latch.accumulate(anim);
      const shown = applySensitivity(frame, resolveSensitivity(scene.id), resolveExpansion(scene.id));
      engine.accumulate(o.dt, frame, shown.energy, anim, scene.id, settings);
      if (mode === "hear") return;
      const latched = latch.consume(anim, ms);
      drives = engine.forScene(scene.id, settings, latched);
      if (mode === "draw") compositor.render({ ctx: host.ctx, scene, frame: shown, viewport: FULL_VIEWPORT, palette, anim: latched, drives, drivesFor: () => drives, nowMs: ms });
    },
    wired,
    /** What each wired setting reads now, in `wired`'s order; 0 for a scene's own mix. */
    readings: () => wired.map((k) => drives.valueOf(k, 0)),
  };
}

function describe() {
  return listScenes().map((s) => ({
    id: s.id,
    name: s.name,
    stage: sceneStage(s.id),
    settings: (s.settings ?? []).map((x) => ({
      key: x.key,
      label: x.label,
      description: x.description,
      group: x.group,
      family: x.family,
      min: x.min,
      max: x.max,
      step: x.step,
      default: settingDefault(s.id, x),
      type: x.type,
      options: x.options,
      advanced: x.advanced,
      dev: x.dev,
      shared: x.shared,
      random: x.random,
      variant: x.variant,
      item: x.item,
      // Through JSON: a drive's default can hold frozen or shared objects.
      drive: x.drive ? (JSON.parse(JSON.stringify(x.drive)) as unknown) : undefined,
      macro: x.macro ? { driver: x.macro.driver.key, weight: x.macro.weight } : undefined,
    })),
  }));
}

export type SceneCheckApp = { createGL: typeof createGL; describe: typeof describe; open: typeof open };
(globalThis as unknown as { __sceneCheckApp: SceneCheckApp }).__sceneCheckApp = { createGL, describe, open };
