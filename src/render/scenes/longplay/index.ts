// Long Play — one long scene made of many "views", after a VJ set: built
// from `/ref` on Altum's 90-minute "Techno Mix (2022) with 4K Visuals"
// (YouTube kMJVNerOtRI; bundles tools/.cache/refs/alt-*, the record is
// docs/scenes/longplay.md). The VJ holds one looped look for minutes and
// then mixes into the next; every look is centre-framed, mirrored left to
// right, drawn in thin neon strokes on black, with a glitch layer that
// dips parts of it dark.
//
// Structure. Each view is its own fragment shader (views/*.ts) compiled
// into its own child program by createFullscreenScene — compiled lazily,
// the first time the view is shown, so a long list of views costs nothing
// until it plays. All children share this scene's id and settings, so they
// read the same store and drives. A frame draws the view on screen; during
// a mix it draws the next view over it with a constant-alpha blend, so the
// crossfade needs no extra framebuffer. tour.ts decides which view shows
// and when a mix runs; glsl.ts holds what every view shares.
//
// Pro. Views listed in a VIEW's `pro` are Pro content (src/render/pro.ts):
// the View setting's `proOptions` keeps them from being stored or read
// back while Pro is locked, the device menu shows them as locked chips, and
// the tour skips them. Free today: Tunnel, Reactor, Ocean.
//
// Sync, from the reference's measurements (the record's "Decisions and
// pivots" has the evidence):
// - View changes are a timer, not the music (Hold); the mix starts on a
//   phrase start of our 16-beat count and runs two bars (tour.ts).
// - Launch: a hit sends a new square (Tunnel) / ring burst (Reactor) out
//   from the centre, a band of light in from the horizon (Ocean) — drive default the onset, as measured in those views.
// - Flash: brightness on hits, scaled per view by its FLASH_W (strongest in
//   Reactor).
// - Phrase starts (uPhrase/uPhraseN): the within-view change the reference
//   favours — Ocean surges and turns colour, Tunnel bends,
//   Reactor moves nearer or further.
// - Flicker: the glitch layer is a timer — holds of 67–333 ms (the
//   measured median holds between hard cuts), never on the beat — plus a
//   strobe stretch of one flash per beat for a bar after a phrase start
//   (Tunnel's measured ≈1-beat strobe). Both need sound (flickerAt): our beat
//   count runs on in silence, where a lit view would blink. Each view picks which of its
//   layers the mask may dip: a view the reference never hard-cuts
//   (Wings, Circuit) gives it only a minor layer, since a big one dipping
//   reads as a cut.
import { createFullscreenScene } from "../../fullscreenScene.ts";
import { isProLocked, type SceneSetting } from "../../sceneSettings.ts";
import { resolveSceneSetting } from "../../autoTune.ts";
import type { Scene, SceneContext } from "../../scene.ts";
import { PASSTHROUGH_DRIVES } from "../../drives.ts";
import { levelOf } from "../../signals.ts";
import { LONGPLAY_UNIFORMS_GLSL, viewFragBody } from "./glsl.ts";
import { createLaunches, stepLaunches, type Launches } from "./launches.ts";
import { createTour, mixWeight, stepTour, PHRASE_BEATS, type TourState } from "./tour.ts";
import { TUNNEL_GLSL } from "./views/tunnel.ts";
import { REACTOR_GLSL } from "./views/reactor.ts";
import { OCEAN_GLSL } from "./views/ocean.ts";
import { BLOOM_GLSL } from "./views/bloom.ts";
import { WINGS_GLSL } from "./views/wings.ts";
import { CIRCUIT_GLSL } from "./views/circuit.ts";
import { CHIP_GLSL } from "./views/chip.ts";
import { card, LONGPLAY_SETTINGS, VIEW_CHIPS } from "./card.ts";

const ID = card.id;
const NAME = card.name;

interface ViewDef {
  name: string;
  glsl: string;
  pro?: boolean;
}

const VIEW_GLSL: Readonly<Record<string, string>> = {
  Tunnel: TUNNEL_GLSL,
  Reactor: REACTOR_GLSL,
  Ocean: OCEAN_GLSL,
  Bloom: BLOOM_GLSL,
  Wings: WINGS_GLSL,
  Circuit: CIRCUIT_GLSL,
  Chip: CHIP_GLSL,
};

/** Each card chip with its shader; the chips' order is the tour order. */
export const VIEWS: readonly ViewDef[] = VIEW_CHIPS.map((chip) => ({ ...chip, glsl: VIEW_GLSL[chip.name] }));

/** Flicker holds, log-uniform between the measured shortest and median-ish
 *  longest hold between hard cuts (alt-tunnel/alt-hud: 67–333 ms). */
const FLICK_HOLD_MIN_SEC = 0.067;
const FLICK_HOLD_MAX_SEC = 0.333;
/** Strobe stretch after a phrase start, in beats. */
const STROBE_BEATS = 4;
const PHRASE_DECAY_SEC = 0.9;
/** The loudness Flicker starts at, and where it is whole. A song's quietest
 *  second reads above the second. */
const FLICKER_FROM = 0.05;
const FLICKER_FULL = 0.2;

/** What the Flicker setting comes to at this loudness. */
export function flickerAt(setting: number, level: number): number {
  return setting * Math.min(1, Math.max(0, (level - FLICKER_FROM) / (FLICKER_FULL - FLICKER_FROM)));
}

function settingFor(key: string): SceneSetting {
  const s = LONGPLAY_SETTINGS.find((x) => x.key === key);
  if (!s) throw new Error(`longplay: unknown setting ${key}`);
  return s;
}
const VIEW_SPEC = settingFor("view");
const get = (key: string): number => resolveSceneSetting(ID, settingFor(key));
const viewLocked = (i: number): boolean => isProLocked(VIEW_SPEC, i);

// ---- per-frame shared state, uploaded to whichever children draw ----
let launches: Launches = createLaunches();
let t = 0;
let phrase = 0;
let phraseN = 0;
let phraseAge = 0;
let phraseSec = 0;
let lastPhraseIdx = -1;
let flickMask = 0;
let flickLeft = 0;
let strobeUntilBeat = -1;
let strobe = 0;
let lastTimeSec = -1;
let tour: TourState = createTour(0);

function resetState(): void {
  launches = createLaunches();
  t = 0;
  phrase = 0;
  phraseN = 0;
  phraseAge = 0;
  phraseSec = 0;
  lastPhraseIdx = -1;
  flickMask = 0;
  flickLeft = 0;
  strobeUntilBeat = -1;
  strobe = 0;
  lastTimeSec = -1;
  tour = createTour(get("view"));
}

type Drives = NonNullable<Parameters<Scene["render"]>[5]>;
type Anim = Parameters<Scene["render"]>[4];

function step(anim: Anim, drives: Drives, level: number): void {
  const dt = Math.min(anim.dtSec, 0.1);
  const speed = get("speed");
  t += dt * speed;

  const launch = get("launch");
  const launchFired = drives.fired("launch", anim.onset);
  const fire = launch > 0.02 && launchFired ? launch * drives.hitSize("launch") : 0;
  stepLaunches(launches, dt, speed, fire, Math.random);

  const phraseIdx = Math.floor(anim.beats / PHRASE_BEATS);
  const flicker = flickerAt(get("flicker"), level);
  if (lastPhraseIdx >= 0 && phraseIdx > lastPhraseIdx) {
    phrase = 1;
    phraseN += 1;
    phraseAge = 0;
    phraseSec = 0;
    if (flicker > 0.02) strobeUntilBeat = anim.beats + STROBE_BEATS;
  }
  lastPhraseIdx = phraseIdx;
  phrase *= Math.exp(-dt / PHRASE_DECAY_SEC);
  phraseAge += dt * speed;
  phraseSec += dt;
  strobe = anim.beats < strobeUntilBeat ? flicker * Math.pow(1 - anim.beatPhase, 6) : 0;

  flickLeft -= dt;
  if (flickLeft <= 0) {
    const lo = Math.log(FLICK_HOLD_MIN_SEC);
    const hi = Math.log(FLICK_HOLD_MAX_SEC);
    flickLeft = Math.exp(lo + Math.random() * (hi - lo));
    // Each layer dips with a chance set by Flicker; the base layer
    // (bit 0) less often, so a view never darkens for long.
    flickMask = 0;
    for (let k = 0; k < 4; k++) {
      const chance = flicker * (k === 0 ? 0.15 : 0.45);
      if (Math.random() < chance) flickMask |= 1 << k;
    }
  }

  tour = stepTour(tour, {
    dtSec: dt,
    beats: anim.beats,
    pick: get("view"),
    auto: get("auto") > 0.5,
    holdSec: get("hold") * 60,
    count: VIEWS.length,
    locked: viewLocked,
  });
}

const extraUniforms = () => ({
  uT: t,
  uLaunchAge: launches.age,
  uLaunchAmp: launches.amp,
  uLaunchShare: launches.share,
  uLaunchSeed: launches.seed,
  uPhrase: phrase,
  uPhraseN: phraseN,
  uPhraseAge: phraseAge,
  uPhraseSec: phraseSec,
  uFlickMask: flickMask,
  uStrobe: strobe,
});

const children: Scene[] = VIEWS.map((v) =>
  createFullscreenScene(ID, NAME, viewFragBody(v.glsl), {
    settings: card.settings,
    extraUniformDecls: LONGPLAY_UNIFORMS_GLSL,
    extraUniforms,
  }),
);
const ready = new Set<number>();

function ensure(ctx: SceneContext, i: number): void {
  if (ready.has(i)) return;
  children[i].init(ctx);
  ready.add(i);
}

export const longPlayScene: Scene = {
  ...card,

  probe: () => ({ view: tour.cur, next: tour.next, mix: tour.mixing ? tour.mix : 0 }),

  init() {
    resetState();
  },

  render(ctx, frame, viewport, palette, anim, drives = PASSTHROUGH_DRIVES) {
    // A room's several viewports render the same frame more than once —
    // the state steps once per frame.
    if (anim.timeSec !== lastTimeSec) {
      // A microphone in a quiet room still reads some loudness; the gate knows better.
      step(anim, drives, levelOf(frame) * anim.gateDimmer);
      lastTimeSec = anim.timeSec;
    }
    ensure(ctx, tour.cur);
    children[tour.cur].render(ctx, frame, viewport, palette, anim, drives);
    const w = mixWeight(tour);
    if (w > 0) {
      ensure(ctx, tour.next);
      const g = ctx.gl;
      g.enable(g.BLEND);
      g.blendColor(0, 0, 0, w);
      g.blendFunc(g.CONSTANT_ALPHA, g.ONE_MINUS_CONSTANT_ALPHA);
      children[tour.next].render(ctx, frame, viewport, palette, anim, drives);
      g.disable(g.BLEND);
    }
  },

  dispose(ctx) {
    for (const i of ready) children[i].dispose(ctx);
    ready.clear();
  },
};
