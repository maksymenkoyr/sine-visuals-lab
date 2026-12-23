import { NUM_BANDS } from "../../audio/types.ts";
import { createProgram, createFullscreenQuad, drawFullscreenQuad, type GLProgram } from "../gl.ts";
import { PALETTE_GLSL } from "../palette.ts";
import type { SceneSetting } from "../sceneSettings.ts";
import type { Scene, SceneContext, Viewport } from "../scene.ts";
import { FULL_VIEWPORT } from "../scene.ts";
import { COMMON_UNIFORMS_GLSL, DRIVE_GLSL, ROOM_UV_GLSL, settingUniformName, uploadCommonUniforms } from "../sceneCommon.ts";
import { resolveSceneSetting } from "../autoTune.ts";
import { targetFrameIntervalMs } from "../framePace.ts";
import { grainTextureSide } from "./grainTexture.ts";
import { FLOAT_HASH_GLSL } from "../noiseHash.ts";
import { PASSTHROUGH_DRIVES } from "../drives.ts";
import { packUnit, SEED_RISE_REFRACTORY_SEC } from "./physarumPack.ts";
import {
  createStandoutTrigger,
  standoutLine,
  standoutThreshold,
  stepStandoutHit,
  type StandoutTrigger,
} from "../standout.ts";
import { publishSettingMarks } from "../settingMarks.ts";
import { ATTRACT_ROWS, packTouch, smellWeight } from "./physarum2Affinity.ts";
import {
  advanceInkLight,
  advanceInkRings,
  advanceLean,
  advancePath,
  brightnessLight,
  createInkLight,
  createInkRings,
  lineAlone,
  litRegion,
  loudLight,
  PATH_LEAN_REST,
  pathNet,
  RING_COUNT,
} from "./physarum2Path.ts";
import { createSynergyTracker, wrapTurn } from "./physarum2Synergy.ts";
import { createAgentSorter } from "./physarum2Sort.ts";
import {
  angleSettings,
  attSettings,
  card,
  exciteSettings,
  lifeSettings,
  MOTION_JACK_GAIN,
  sensorSettings,
  SETTINGS,
  SPECIES_COUNT,
  STAIN_JACK_GAIN,
  stainSettings,
  touchSettings,
  turnSettings,
} from "./physarum2.card.ts";
import {
  clamp01,
  DEPOSIT,
  hueRotateRGB,
  resolveStrainEffective,
  rgbToHsl,
  STRAINS,
  type StrainDriveValues,
  type StrainRawValues,
} from "./physarum2Strains.ts";
import type { FeatureFrame } from "../../audio/types.ts";
import { levelOf } from "../signals.ts";
export { ATTRACT_ROWS };

// Physarum 2: a second slime-mould scene, after Michael Fogleman's
// fogleman/physarum (Go, MIT — https://github.com/fogleman/physarum), studied
// for its multi-species idea (also described at https://sagejenson.com/physarum)
// and written independently rather than ported from his Go — CLAUDE.md's
// standing rule, the same one physarum.ts's own header cites for Mesh Grid.
// Where physarum.ts grows one shared trail split by band group, this scene
// runs SPECIES_COUNT independent strains (STRAINS), each with its own motion
// (sensor angle/distance, turn angle, step length) and its own trail
// channel. Every strain senses *every* strain's trail at once, through a
// weighted sum (the `att<i><j>` settings, defaulting to ATTRACT_ROWS):
// strongly its own trail (the diagonal), weakly or negatively everyone
// else's (the off-diagonal, scaled live by the Cross-smell setting). A strain
// pulled away from every other strain's ink carves out its own territory
// instead of merging into one shared network — that's the entire visual
// difference from physarum.ts, and the one idea taken from Fogleman's model
// rather than any of his code. Strains can also change each other's trails
// directly, independent of sensing: the `touch<i><j>` settings (2026-09-27,
// "Touch" below) let a strain feed or eat another's ink as it steps.
//
// Packing follows physarum.ts's playbook — RGBA8 ping-pong, no
// EXT_color_buffer_float dependency, gl_VertexID point deposits, a
// REPEAT/LINEAR torus trail — see that file's header for the shared
// reasoning (8-bit evaporation precision, frame.time vs anim.dtSec, why
// LINEAR+REPEAT on the trail). While Touch is eating, a second RGBA8 render
// target (the "footprint") counts each strain's landings per texel so next
// step's diffuse can charge the right decay — see "Touch" below. Two things
// are genuinely different here:
//
// - The trail is one RGBA8 texture with one live channel per strain, not
//   physarum.ts's three band-group channels: a deposit's ONE,ONE blend adds
//   into every channel, including alpha, which here is a strain's own ink —
//   never real transparency.
// - The model is defined per *simulation step*, not per second: Fogleman's
//   rule turns an agent by a fixed angle each iteration and diffuses/decays
//   the trail by a fixed amount each iteration, so this scene runs a
//   fixed-rate stepper (crawlStepRate: STEP_RATE_MIN/MAX across the Crawl
//   speed setting plus Speed boost and Speed pump on top,
//   stepAccumulator's carry-over) in render(), rather than scaling every
//   rate by frame.time's dt the way physarum.ts's continuous model does. Each
//   step is diffuse -> sense/turn/move -> deposit, in that order, for the
//   same reason physarum.ts keeps that order (a deposit is never blurred in
//   the step it lands — see that file's header) — just repeated up to
//   MAX_STEPS_PER_FRAME times when a slow frame owes the sim more than one
//   step, and skipped (composite-only) on a frame that owes none. A frame
//   that owes far more steps than the cap drops the backlog rather than ever
//   catching up in one burst (stepAccumulator's own comment).
// - Agent order (2026-10-05): a step walks the agents in storage order, and
//   agents stored in random screen order made every trail read and deposit
//   miss the GPU's caches — most of a step's cost. physarum2Sort.ts puts
//   them back in screen order every so often, on the GPU, ahead of render()'s
//   step loop; it only permutes slots, so nothing on screen changes (that
//   file's header).
//
// Turning: an agent samples its own weighted sum straight ahead and to each
// side, at its own STRAINS entry's fixed sensor angle and its own live
// Sensor range. Centre strongest holds course; centre weakest (both sides
// beat it) turns its own live Turn angle in a random direction; anything
// else turns toward whichever side read stronger. Reseeding on a beat reads
// the driver the way Caustics' Beat ripple does (standout.ts's
// StandoutTrigger: a climb that stands out from the everyday ones, with
// Dose's own "Dose threshold" jack and graph line) behind physarum.ts's own
// reseed refractory, but doesn't scatter the chosen agents across the whole field
// the way physarum.ts's reseed does: they drop into a soft disc (doseRadius: a
// bigger Dose makes a wider bloom, not a denser one) around one hash-chosen
// point on screen per epoch, so a beat reads as a new colony sprouting from a
// point. Only one strain jumps per epoch and the strains take turns: four at
// once in one small spot add up to a white disc. A reseeded agent's strain
// never changes.
//
// Per-strain settings and the Strains panel (2026-09-27): every strain got
// its own Sensor range/Turn angle/Excitability/Stain controls
// (src/render/sceneItems.ts's `defineItems`, family "strain") plus a full
// Affinity matrix (`defineItemPairs`, `att<i><j>`, defaulting to
// ATTRACT_ROWS) instead of the old fixed SPECIES/ATTRACT_ROWS/PALETTE
// constants and one shared "Band feed"/"Surge" pair. `panel` below (a
// `PanelSection` naming the `itemBoxes` widget) renders them as specimen
// boxes + the selected strain's rows + the Affinity block, inside the
// device menu's Scene card — see src/ui/widgets/itemBoxes.ts. STRAINS is now
// the one source of truth for a strain's *identity* (code, base colour, the
// fixed sensor-layout angle and step length); its *motion and reactivity* are the generated
// settings, resolved live in JS each frame (see "Uniform budget" below) —
// LEGACY_MOTION exists only to derive the sensor/turn sliders'
// defaults so the shipped look is unchanged (tests/physarum2.test.ts checks
// the round trip). Touch (`defineItemPairs`, `touch<i><j>`, `diagonal:
// false` — a strain doesn't touch its own trail through this control,
// unlike Affinity's diagonal "own trail" pair) sits alongside Affinity: both
// are exempt from the device-wide scene master (`masterScale: false` — see
// sceneSettings.ts/autoTune.ts) since a signed relation value's meaning is
// its exact position. Touch has no panel UI of its own yet — see "Touch"
// below for what it does on the GPU.
//
// Uniform budget: a setting tagged `item` (sceneItems.ts) has no GLSL
// uniform of its own — SETTINGS_UNIFORMS_GLSL/DRIVE_GLSL below are built
// from NON_ITEM_SETTINGS only. Every per-strain effective value is instead
// resolved in JS each frame render() by `resolveStrainEffective` (below) —
// the one function that turns a strain's stored setting values plus its live
// drive readings into motion (sensor distance, turn angle, step length,
// already surge-multiplied), a deposit multiplier and a stain-shifted colour,
// all in the same reference-texel units SIM_FRAG works in. `resolveStrains`
// calls it once per strain per frame for the GPU packing below; the specimen
// boxes' live pure-culture previews (`physarum2Preview.ts`,
// `src/ui/widgets/previews.ts`) call the exact same function from the device
// menu's own live setting/drive reads, so a box can never show a strain
// behaving differently than the strain actually does in the main dish. Packed
// into plain vec4/vec3 uniform arrays every program already declared:
// `uSpecies[4]` (sensor angle, sensor distance, rotation, step — the step
// already includes Excitability's beat-surge multiplier, so SIM_FRAG never
// needs a separate per-strain surge uniform), `uAttractRow[4]` (arrives
// already Cross-smell-scaled — `smellWeight` in physarum2Affinity.ts folds
// Cross-smell in once per strain in `resolveStrains`, so SIM_FRAG just reads
// the row straight; `uRivalry` itself stays declared, a plain non-item
// setting still uploaded generically, but SIM_FRAG no longer reads it),
// `uStrainFeed` (deposit multiplier per strain) and `uStrainColor[4]` (the
// composite's per-strain colour, after any Stain hue shift). Touch adds two
// more, both built by `packTouch` (physarum2Affinity.ts) from that frame's
// `touch<i><j>` values: `uTouchFeedRow[4]` (the deposit vertex shader — what
// a strain's own deposit adds to every strain's trail) and `uEatCol[4]` plus
// `uEatOn` (DIFFUSE_FRAG — the diffuse's per-channel decay against last
// step's footprint). Item settings still have no uniforms of their own.
//
// Touch (2026-09-27): `touch<i><j>` lets a strain feed or eat another
// strain's trail as it steps, independent of Affinity's sensing. Feeding
// needs no new pass: it's folded straight into the deposit's colour, as an
// extra row (`uTouchFeedRow`) added to the plain onehot the deposit already
// wrote — at touch = 0 the row IS onehot, so the deposit is bit-identical to
// the no-Touch scene. Eating needs one more render target, the "footprint"
// (a second RGBA8 attachment on the deposit draw, counting each strain's
// landings per texel — see the file header above and the DIFFUSE_FRAG
// eating block), consumed by the *next* step's diffuse pass. This (MRT on
// the existing deposit draw) was chosen over a second, separate multiply
// draw over the agents because the deposit's cost is almost entirely the
// per-point vertex/raster work on hundreds of thousands of randomly ordered
// agents (docs/scenes/physarum2.md, Measurements) — repeating that work for
// a second draw would cost nearly as much as the whole deposit again, where
// MRT shares it and only adds a second blended write per fragment. The
// footprint texture and both `depositFbo`s are built lazily
// (`ensureFootprintTargets`), only the first time `packTouch` reports
// something actually eats (`eatOn`) — so the default scene, and any
// feed-only table (a "Gardens"-style preset), never allocates the second
// attachment or touches the extra code path at all. `TOUCH_FEED_GAIN`/
// `TOUCH_EAT_GAIN`/`TOUCH_MAX_BITE` (physarum2Affinity.ts) are the only
// tuning constants, shared with the Affinity pads' own CPU preview cultures
// once those exist, so a pad's preview and the main dish read the same
// gains. The deposit draw itself runs one of two programs built from the
// same template (`depositVertSrc`/`depositFragSrc`, keyed by `mrt`):
// `depositProgMrt` (the footprint varying/output above) only while `eatOn`,
// and `depositProg` — the plain single-output shader, identical otherwise —
// every other step. A 2026-09-27 perf follow-up found the footprint
// varying/output alone cost the common (no-Touch) path ~5-10% of a step's
// time across 800k points even at touch = 0, hence the split.
//
// Render: black background; each channel's trail goes through a fixed
// exposure and a 1/2.2 gamma before being weighted by its strain's own
// colour (uStrainColor) and summed — Fogleman's own render step (see the
// links above), reproduced with our own colours and exposure curve rather
// than his. The final clamp is a hard min(), not physarum.ts's softer
// Reinhard roll-off — that's what keeps the strains reading as discrete,
// saturated territories instead of bleeding toward white where they overlap.
// The ink is lit from the upper left as if it stood off the plate (inkHeight),
// so roads read as wet tubes; the haze between them stays flat. Last comes how
// much light falls on it: one lit region (litMask) with the rest of the net
// thin and dim behind it, a light that rises on a hit and falls within half a
// second, and a ring that runs out through the lines from the lit place.
//
// The net also travels by itself, between long roads and a maze and between
// threads and ribbons, about once a minute (the `travel` setting):
// physarum2Path.ts's header has that path, the region, the light and the rings.
//
// Fogleman's extras (2026-10-02) — more ideas from studying his repo, each
// written independently and each its own control (the scene record's
// Decisions entry has why):
//
// - **Auto level** (`level`): his renderer scales each species' grid to its
//   own brightness range before colouring. Here LEVEL_FRAG max-pools the
//   trail into LEVEL_SIDE² blocks, read back as one part of the same census
//   as Territory (createPixelReadback, kickCensus) — but on every device while `level` is
//   above 0, since it changes the picture. levelPeaks/levelGainsFull turn
//   that into one gain per strain that evens their brightest roads out
//   around the geometric mean (so Brightness still owns the overall
//   brightness), glided over LEVEL_TAU and blended in by the setting
//   (`uLevelGain`, exactly 1 at 0).
// - **Wander** (`wander`): his alternative, unused turn rule picks among the
//   directions at random, weighted by how much stronger each reads. A
//   `uWander` share of agent-steps take SIM_FRAG's weightedTurn instead of
//   the strongest-wins rule; at 0 the old rule runs exactly.
// - **Start ink** (`startInk`) and **Fresh dish** (command("fresh")): his
//   grids start as random noise, not black. ensureTrailTargets fills a new
//   trail with fillStartInk's uniform roll; Fresh dish reseeds every agent
//   (seedAgents) and refills the trail on the next render(), phone-local
//   like Rebalance.
// - Random Smell/Touch and random motion/colour live in the panel rather
//   than here: physarum2Affinity.ts's `randomSmell`/`randomTouch` (the Pairs
//   card's half of the Strains card's one Random), and the Strain Console's
//   mix row (MOTION_PRESETS below, its Random) and colour row
//   (physarum2Synergy.ts's Shuffle/New palette, which only write the stains).
//
// Phase 3 (2026-09-27): probe()/command() (scene.ts) — phone-local, cheap,
// never reaching the TV — give the device menu's Strains widget three more
// things without a second settings system:
//
// - **Territory** per strain: SIM_FRAG's trail, box-downsampled by
//   TERRITORY_FRAG into a 16x16 RGBA8 target, read back through a
//   PIXEL_PACK_BUFFER + fenceSync (never a synchronous readPixels — see
//   createPixelReadback) at most every TERRITORY_INTERVAL_MS, and only
//   while probe() has actually been called within PROBE_IDLE_MS (a closed
//   panel or the TV never triggers a single readback). `classifyTerritory`
//   (pure, tested) turns the 256 texels into a share per strain — the cells
//   where that strain's channel reads largest, above TERRITORY_THRESHOLD.
// - **Population** per strain (the Headcount): *measured* — POP_FRAG counts
//   the agents' strain channel into a POP_SIDE-square target of block fractions, read
//   back in the same census as Territory (`createPixelReadback`)
//   every POP_INTERVAL_MS while the panel is open *or* Switching is on
//   (recruiting reads the shares every step), and `populationFromBlocks`
//   (pure, tested) turns the blocks into shares. Since agents can change
//   strain on their own (Switching, below) it can no longer be tracked
//   analytically; `equalPopulation`/`applyInjection` still give the instant,
//   expected value right after a Rebalance or a pipette tap, until the next
//   readback lands.
// - **Switching** (Headcount): SIM_FRAG lets an agent join the strain whose
//   ink *per agent* under it outweighs its own — see SWITCH_MAX's comment
//   for the rule and why it is per agent. The split between strains is a
//   result of the other settings (Excitability, Trail life, Sensor range, …),
//   not a setting; `switching` only says how readily agents move, 0 keeping
//   every agent in its strain.
// - **command("inject", {x,y,strain})**: x,y are 0..1 in the *screen* space
//   of this device's own viewport (the same space SIM_FRAG's fragment
//   coordinates start from before roomUv/coverUv) — `screenToFieldUv` (a pure
//   JS twin of PHYSARUM2_GLSL's roomAspect()/coverUv(), with `uncoverUv` as
//   its exact inverse) maps that tap through the last viewport/resolution
//   this scene actually rendered at into field space, queuing a one-shot the
//   next render() applies on its first SIM step: agents chosen by the
//   existing per-agent hash, with a probability from the "seed" (Dose) setting's
//   *stored* amount (no drive — the drive only decides the automatic
//   trigger, see GLOBAL_SETTINGS below), move into the same soft disc
//   (doseRadius) around the point and are converted to `strain`. It
//   draws from all four strains, so it takes PIPETTE_SHARE of Dose to move
//   about as many agents as a hit moves of one.
// - **command("rebalance")**: a one-shot SIM pass setting every agent's
//   species back to its texel index mod SPECIES_COUNT — the exact
//   distribution seedAgents() starts from.
// - **command("fresh")**: Fresh dish — see "Fogleman's extras" above.
// - **command("spotlight", {a,b})**: while an Affinity pad is touched, the
//   pairs widget (pairPads.ts) sends its two strains here every tick and the
//   composite dims the other strains' trails to SPOT_DIM (eased over
//   SPOT_EASE_MS by `easeSpot`), so the person sees what that pair is doing.
//   `a < 0` clears. The spotlight only lasts SPOT_HOLD_MS past the last
//   message, so a closed panel or a lost pointer can never leave the dish
//   dimmed. Phone-local like every command: the pop-out output and a TV never
//   get it (src/net/outputSync.ts carries settings and stores, not commands).
const ID = card.id;

const TWO_PI = Math.PI * 2;

/** Cap on the square trail map's side, and the floor physarum2TrailSide
 *  clamps to for a degenerate agent count. */
export const TRAIL_SIDE_CAP = 1024;
export const TRAIL_SIDE_MIN = 32;

/** Agents per trail texel the map is sized to hold — see physarum.ts's own
 *  AGENTS_PER_TEXEL for why density, not screen size, decides this. */
export const AGENTS_PER_TEXEL = 1.0;

/** Agents are cheap relative to the trail map, and Fogleman's own renders
 *  run far more of them than pixels on screen — so this scene seeds more
 *  agents than quality.maxParticles alone would give a particle scene. */
export const AGENT_MULTIPLIER = 4;

/** Side of the square trail map for `agentCount` agents, clamped to
 *  [TRAIL_SIDE_MIN, maxSide]. Pure and tested so the sizing holds at every
 *  quality preset without a GL context — physarum.ts's own trailSide, sized
 *  for this scene's own AGENTS_PER_TEXEL. */
export function physarum2TrailSide(agentCount: number, maxSide: number): number {
  const count = Number.isFinite(agentCount) && agentCount > 0 ? agentCount : 0;
  const cap = Number.isFinite(maxSide) && maxSide > 0 ? Math.floor(maxSide) : TRAIL_SIDE_MIN;
  const raw = Math.round(Math.sqrt(count / AGENTS_PER_TEXEL));
  return Math.max(1, Math.min(cap, Math.max(TRAIL_SIDE_MIN, raw)));
}

/** Steps per second the fixed-rate stepper runs at across the Crawl speed
 *  setting — see the file header for why this scene steps at a fixed rate
 *  rather than scaling every rate by dt. */
const STEP_RATE_MIN = 30;
const STEP_RATE_MAX = 120;

/** Ceiling on how many simulation steps one rendered frame can run —
 *  stepAccumulator's own comment covers why a frame owing more than this
 *  drops the backlog instead of ever catching up in one burst. */
export const MAX_STEPS_PER_FRAME = 3;

/** A new dish is noise until its lines have found each other, so for this many
 *  steps it grows at GROW_RATE, whatever the music does. */
export const GROW_STEPS = 270;
/** Two steps in a 60 fps frame, what a fast Crawl speed costs anyway. More, and
 *  a slower GPU can miss its frame budget for so long that governor.ts lowers
 *  the resolution. */
export const GROW_RATE = 120;
/** A frame this much longer than the usual one is late (governor.ts's own line
 *  is close). */
const GROW_LATE_MULT = 1.3;

/** How much of GROW_RATE a growing dish may use, 0..1: halved by every late
 *  frame, back within a third of a second of frames on time. At 0 it runs at
 *  the music's own pace. `usualSec` is the shortest frame since the dish was
 *  seeded, not the preset's target: Energy saving and the gallery draw fewer
 *  frames on purpose. A dish starts at 0, so that frame is measured without
 *  the extra steps. */
export function growBoost(prev: number, frameSec: number, usualSec: number): number {
  return frameSec > usualSec * GROW_LATE_MULT ? prev * 0.5 : Math.min(1, prev + 0.05);
}

/** A scene that has just been picked stays dark until its net shows. In
 *  seconds, not steps: a slow device must not sit on a black screen. */
export const OPEN_DARK_SEC = 0.6;
export const OPEN_LIT_SEC = 1.2;
/** The most one frame adds to that time, so a stall while shaders compile
 *  doesn't use up the dark before the dish has grown at all. */
const OPEN_FRAME_MAX_SEC = 0.25;

/** The light of a scene `sec` seconds after it was picked, 0..1. */
export function openLight(sec: number): number {
  const x = Math.min(1, Math.max(0, (sec - OPEN_DARK_SEC) / (OPEN_LIT_SEC - OPEN_DARK_SEC)));
  return x * x * (3 - 2 * x);
}

/** Fixed-rate step accumulator: given the elapsed dt and the Crawl-speed-
 *  mapped step rate, returns how many simulation steps render() should run
 *  this frame (capped at MAX_STEPS_PER_FRAME) and the accumulator's next
 *  value. Backlog past the cap is dropped rather than carried forward — a
 *  backgrounded tab that resumes after minutes away would otherwise try to
 *  run thousands of steps in its first frame back. Pure and tested. */
export function stepAccumulator(prevAcc: number, dt: number, stepRate: number): { steps: number; acc: number } {
  const acc0 = Number.isFinite(prevAcc) ? prevAcc : 0;
  const d = Number.isFinite(dt) && dt > 0 ? dt : 0;
  const rate = Number.isFinite(stepRate) && stepRate > 0 ? stepRate : 0;
  let acc = acc0 + d * rate;
  const steps = Math.min(MAX_STEPS_PER_FRAME, Math.floor(acc));
  acc -= steps;
  if (acc > 1) acc = 0;
  return { steps, acc };
}

// --- Crawl speed, Speed boost and Speed pump: the same three-part pace as
// caustics.ts's Drift speed / Speed boost / Speed pump (see its header for the
// user's own "push acceleration in a car" brief), in steps/s instead of phase
// rate. Crawl speed is the base (STEP_RATE_MIN..STEP_RATE_MAX); the other two
// add straight on top of it, so each still moves the sim with the base parked
// at its slowest. Speed boost follows the music's level right now and drops
// back the moment it quietens; Speed pump has its own accumulating velocity
// (advanceCrawlPump) that each hit pushes up and that then coasts back down
// to the base. ---
/** Steps/s Speed boost adds at its full slider with its driver at 1. */
const CRAWL_LEVEL_GAIN = 60;
/** Speed pump's own accumulator: one hit's decaying envelope adds up to about
 *  CRAWL_PUMP_ACCEL * amount * (the envelope's area) steps/s, which then
 *  coasts back with time constant CRAWL_PUMP_RELEASE_SEC; CRAWL_PUMP_VEL_CAP
 *  keeps a dense run of hits from accumulating without bound. The release is
 *  well under a beat on purpose: with Caustics' long coast, kicks half a
 *  second apart pile into one steady speed and none of them shows. */
const CRAWL_PUMP_ACCEL = 600;
const CRAWL_PUMP_RELEASE_SEC = 0.3;
const CRAWL_PUMP_VEL_CAP = 60;
/** Hard ceiling on the summed rate. Past this the stepper only drops backlog
 *  (MAX_STEPS_PER_FRAME at 60 fps is 180 steps/s) and costs GPU for nothing. */
const STEP_RATE_CAP = 150;

export interface CrawlPumpState {
  vel: number;
}

export function createCrawlPumpState(): CrawlPumpState {
  return { vel: 0 };
}

/** Advances Speed pump's velocity in place: `input` (0..1, whatever the
 *  "speedPump" driver is wired to — a kick's decaying envelope by default)
 *  accelerates `vel` by `CRAWL_PUMP_ACCEL * amount * input² * dtSec` (squared
 *  because a kick's own envelope still holds a sixth of its height when the
 *  next kick lands), then `vel`
 *  decays exponentially toward 0 with time constant CRAWL_PUMP_RELEASE_SEC and
 *  is capped at CRAWL_PUMP_VEL_CAP. `amount` is the Speed pump slider (0..1);
 *  a maxed amount with no input still decays to 0 rather than holding a floor.
 *  Pure aside from `st`, exported so tests pin the accelerate/release shape. */
export function advanceCrawlPump(st: CrawlPumpState, dtSec: number, input: number, amount: number): void {
  const dt = Number.isFinite(dtSec) && dtSec > 0 ? dtSec : 0;
  const x = Number.isFinite(input) ? Math.max(0, input) : 0;
  const a = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  st.vel += CRAWL_PUMP_ACCEL * a * x * x * dt;
  st.vel *= Math.exp(-dt / CRAWL_PUMP_RELEASE_SEC);
  if (st.vel > CRAWL_PUMP_VEL_CAP) st.vel = CRAWL_PUMP_VEL_CAP;
}

export interface CrawlRateInputs {
  /** The Crawl speed slider, 0..1. */
  speed: number;
  /** The Speed boost slider, 0..1. */
  boost: number;
  /** What Speed boost's driver reads right now, 0..1 (0 when unplugged). */
  level: number;
  /** advanceCrawlPump's `vel`, already scaled by the Speed pump slider. */
  pumpVel: number;
}

/** Steps per second: the Crawl speed base plus Speed boost's level term plus
 *  Speed pump's velocity, capped at STEP_RATE_CAP. Additive, like caustics.ts's
 *  driftRatePerSec, so boost and pump still move the sim with the base at its
 *  slowest. Pure and tested. */
export function crawlStepRate(s: CrawlRateInputs): number {
  const base = STEP_RATE_MIN + (STEP_RATE_MAX - STEP_RATE_MIN) * clamp01(s.speed);
  const level = CRAWL_LEVEL_GAIN * clamp01(s.boost) * clamp01(s.level);
  return Math.min(base + level + Math.max(0, s.pumpVel), STEP_RATE_CAP);
}

// --- command("spotlight") — see the file header. ---

/** How long a spotlight outlives the last `command("spotlight")` message. The
 *  pairs widget re-sends every tick while a pad is active, so this only ever
 *  matters when messages stop (panel closed, pointer lost). */
const SPOT_HOLD_MS = 300;
/** What a strain outside the spotlit pair is multiplied by in the composite. */
const SPOT_DIM = 0.15;
/** Time constant of the dim/undim glide (exponential). */
export const SPOT_EASE_MS = 120;

/** One frame of the spotlight glide: `cur` moves toward `target` by the
 *  exponential share of `dtMs` over `SPOT_EASE_MS` — frame-rate independent,
 *  never overshooting, unchanged for dt 0. Pure and tested. */
export function easeSpot(cur: number, target: number, dtMs: number): number {
  const k = 1 - Math.exp(-Math.max(0, dtMs) / SPOT_EASE_MS);
  return cur + (target - cur) * k;
}

// --- Dose's bloom (field units, the trail map's side = 1). The area grows
// with the share that jumps, so its density, and with it the brightness,
// stays put. ---
const BLOOM_RADIUS = 0.12;
/** The Dose that BLOOM_RADIUS holds; below it the radius stays. */
const BLOOM_DOSE = 0.1;
const BLOOM_RADIUS_MAX = 0.45;
/** The unit the composite's light measures its reach in, in field units: one
 *  trail texel of the high preset. The map has far fewer on the lower ones,
 *  while roads keep their spacing, so a reach in the map's own texels would
 *  read the neighbouring roads there. */
const LIGHT_UNIT = 1 / 894;
/** The pipette draws from every strain, a hit from one of four. */
const PIPETTE_SHARE = 1 / SPECIES_COUNT;

/** The bloom's radius for a Dose value; `dose` is the share that really jumps, a
 *  Sized hit's size included. SIM_FRAG's bloomOffset is its twin. */
export function doseRadius(dose: number): number {
  return Math.min(BLOOM_RADIUS_MAX, BLOOM_RADIUS * Math.sqrt(Math.max(1, dose / BLOOM_DOSE)));
}

// --- Sensor/step geometry at Line scale 0 and 1 (the slider runs past 1) — multiplies
// every strain's own live Sensor range and its step, never its
// sensorAngleRad. ---
const SCALE_MIN = 0.5;
const SCALE_MAX = 1.8;

// Headcount: the split of agents between strains is a result, not a setting.
// Each step an agent, with probability SWITCH_MAX * Switching, compares the
// ink under it *per agent* (a strain's trail there divided by its share of the
// headcount, so a big strain has to earn its size); if another strain's beats
// its own by SWITCH_MARGIN it joins that strain, provided that ink is at least
// SWITCH_MIN_INK (trail units). No strain is left below SWITCH_FLOOR of the
// agents: nobody leaves one at the floor, and a strain's share is never
// divided by less than it. Comparing raw ink instead snowballed one strain to
// 88% (docs/scenes/physarum2/scripts/recruit.mjs is the headless check of this
// rule). The shares come from a GPU count (POP_FRAG, read back a few times a
// second) — not tracked in JS, since a strain can now change under any agent.
const SWITCH_MAX = 0.05;
const SWITCH_MARGIN = 1.5;
const SWITCH_FLOOR = 0.04;
const SWITCH_MIN_INK = 0.03;
// How hard a strain's size counts against its ink: ink is divided by
// (share * strains)^SWITCH_PRESSURE. At 1 (the prototype's plain "ink per
// agent") a strain that lays a dense trail on this GPU dish (Turn/Sensor range
// packed tight) still ended near 50% and another sat on the floor; 2 makes the
// split settle on roughly the square root of each strain's ink density instead.
const SWITCH_PRESSURE = 2;

// --- Trail decay, per *step* (see the file header) — the Fade speed
// setting's range, and the small per-step floor that keeps 8-bit evaporation
// monotone (physarum.ts's file header covers why a bare multiply stalls). ---
const DECAY_MIN = 0.04;
const DECAY_MAX = 0.25;
const EVAP_FLOOR = 0.6 / 255;
/** Dither amplitude on the trail write, in quantisation steps. */
const EVAP_DITHER = 1.0;

// --- Composite exposure and gamma — Fogleman's own render step (file
// header), our own numbers. ---
const GLOW_MIN = 0.45;
const GLOW_MAX = 2.2;
const FLASH_GAIN = 0.8;
/** The trail value that counts as a road for Beat flash. */
const FLASH_ROAD = 0.35;
const GAMMA_INV = 1 / 2.2;

// --- Auto level (the `level` setting, 2026-10-02): each strain's brightness
// scaled to its own range before the colours are summed, after the
// per-channel auto-levelling in Fogleman's renderer (file header, "Auto
// level"). LEVEL_FRAG max-pools the trail into LEVEL_SIDE² blocks; levelPeaks
// takes, per strain, the block peak that LEVEL_TOP_SHARE of blocks reach; and
// levelGainsFull evens those peaks out around their geometric mean, so the
// strains match each other while Brightness keeps setting how bright the dish
// is overall. The setting blends from 1 (off) to that gain in log space. ---
const LEVEL_SIDE = 64;
/** Share of blocks whose peak sets a strain's level — its bright roads. Below
 *  a tenth every strain's peak is a full channel, and the gains never leave 1. */
const LEVEL_TOP_SHARE = 0.12;
/** A strain with almost no trail (extinct, or just reseeded) reads its peak
 *  as at least this, so its gain can't blow the dither floor up into grain. */
export const LEVEL_PEAK_FLOOR = 0.08;
export const LEVEL_GAIN_MIN = 0.35;
export const LEVEL_GAIN_MAX = 3;
/** Time constant, seconds, of the glide toward a new level — a readback
 *  lands every LEVEL_INTERVAL_MS, and the picture shouldn't step with it. */
const LEVEL_TAU = 0.8;
const LEVEL_INTERVAL_MS = 250;

/** Per strain, the block peak (0..1) that `topShare` of LEVEL_FRAG's blocks
 *  reach or exceed — a histogram walk over the RGBA8 buffer, no sort. Pure
 *  and tested on a synthetic buffer. */
export function levelPeaks(buf: ArrayLike<number>, cellCount: number, count: number, topShare = LEVEL_TOP_SHARE): number[] {
  const need = Math.max(1, Math.ceil(cellCount * topShare));
  const peaks: number[] = [];
  const hist = new Uint32Array(256);
  for (let k = 0; k < count; k++) {
    hist.fill(0);
    for (let i = 0; i < cellCount; i++) hist[buf[i * 4 + k] ?? 0]!++;
    let seen = 0;
    let v = 255;
    for (; v > 0; v--) {
      seen += hist[v]!;
      if (seen >= need) break;
    }
    peaks.push(v / 255);
  }
  return peaks;
}

/** Per strain, the gain that brings its level peak to the peaks' geometric
 *  mean — every strain's brightest roads equally bright, the dish as a whole
 *  no brighter or darker — clamped to [LEVEL_GAIN_MIN, LEVEL_GAIN_MAX]. What
 *  Auto level 1 applies; the setting blends from 1 toward it (`levelGain`). */
export function levelGainsFull(peaks: readonly number[]): number[] {
  const p = peaks.map((v) => Math.max(LEVEL_PEAK_FLOOR, Number.isFinite(v) ? v : 0));
  const mean = Math.exp(p.reduce((a, v) => a + Math.log(v), 0) / Math.max(1, p.length));
  return p.map((v) => Math.max(LEVEL_GAIN_MIN, Math.min(LEVEL_GAIN_MAX, mean / v)));
}

/** A strain's composite gain at Auto level `level`: exactly 1 at 0 (the
 *  shared Brightness alone), `full` at 1, a log-space blend between. */
export function levelGain(full: number, level: number): number {
  const l = clamp01(level);
  return l === 0 ? 1 : Math.pow(full, l);
}

// --- Start ink (the `startInk` setting, 2026-10-02): a fresh dish's trail
// starts as random ink rather than black, as Fogleman's grids do, so a
// network condenses out of it within the first steps instead of growing
// from nothing. START_INK_MAX is the top of one channel's uniform roll at
// startInk 1, in trail units (the record's Measurements has where a busy
// road's level peak sits). ---
const START_INK_MAX = 0.25;

/** Fills an RGBA8 trail buffer with a fresh dish's ink: each live channel an
 *  independent uniform roll over [0, startInk * START_INK_MAX). All zero at
 *  startInk 0 — the old black start, exactly. The rolls are an xorshift32
 *  stream from `seed` (0 takes a fixed non-zero seed): a full-size dish
 *  needs millions of them, too many for Math.random at scene open. Its state
 *  is a local, not a generator closure: in Chrome a fresh closure per mount
 *  made every mount after the first fill several times slower, a freeze on
 *  each revisit (the record's Measurements, 2026-10-16). */
export function fillStartInk(out: Uint8Array, count: number, startInk: number, seed: number): void {
  out.fill(0);
  const top = clamp01(startInk) * START_INK_MAX * 255;
  if (top <= 0) return;
  let x = seed >>> 0 || 0x9e3779b9;
  for (let i = 0; i < out.length; i += 4) {
    for (let k = 0; k < count; k++) {
      x ^= x << 13;
      x >>>= 0;
      x ^= x >>> 17;
      x ^= x << 5;
      x >>>= 0;
      out[i + k] = Math.floor((x / 4294967296) * top);
    }
  }
}

/** Composite smoothing kernel: how much of a channel's read comes from the
 *  centre texel versus each of its neighbours: a fresh deposit is still a
 *  sharp single texel when this reads it. Sums to one. */
const SMOOTH_CENTER = 0.24;
const SMOOTH_SIDE = 0.11;
const SMOOTH_CORNER = 0.08;

// ---------------------------------------------------------------------
// Population bookkeeping (Phase 3): tracked analytically in JS, no GPU
// readback — see the file header. Pure and tested (tests/physarum2.test.ts).
// ---------------------------------------------------------------------

export function equalPopulation(count: number): number[] {
  return new Array(count).fill(1 / count);
}

/** The measured headcount: POP_FRAG writes, per block of agent texels, the
 *  fraction of that block in each strain (RGBA8, channel k = strain k);
 *  averaging every block and normalising gives each strain's share of all
 *  agents. Falls back to an equal split for an empty/all-zero buffer. Pure and
 *  tested on a synthetic buffer. */
export function populationFromBlocks(buf: ArrayLike<number>, cellCount: number, count: number): number[] {
  const sums = new Array<number>(count).fill(0);
  for (let i = 0; i < cellCount; i++) for (let k = 0; k < count; k++) sums[k]! += (buf[i * 4 + k] ?? 0) / 255;
  const total = sums.reduce((a, b) => a + b, 0);
  return total > 0 ? sums.map((v) => v / total) : equalPopulation(count);
}

/** `pop_k <- pop_k*(1-d) + (k===strain ? d : 0)` — matches, in expectation,
 *  what SIM_FRAG's inject pass actually does: a uniform-random `d` share of
 *  ALL agents (regardless of their current species) is moved into `strain`,
 *  so every strain (including `strain` itself) keeps `(1-d)` of its own
 *  share and `strain` alone gains the `d` that left everyone. `dose` is
 *  clamped to [0,1] and treated as 0 if non-finite, so a stale/garbage
 *  reading never pushes a population share out of [0,1]. */
export function applyInjection(pop: readonly number[], strain: number, dose: number): number[] {
  const d = Number.isFinite(dose) ? Math.max(0, Math.min(1, dose)) : 0;
  return pop.map((p, k) => p * (1 - d) + (k === strain ? d : 0));
}

// ---------------------------------------------------------------------
// Territory classification (Phase 3): pure over a downsampled RGBA8 buffer
// — see the file header for the GPU-side downsample/readback this feeds.
// ---------------------------------------------------------------------

/** Below this (out of 255) a cell counts as background for every strain —
 *  small enough that a lightly-used route still classifies, large enough to
 *  exclude the evaporation dither floor's own noise (EVAP_DITHER/EVAP_FLOOR
 *  above) once averaged over a downsample block. */
export const TERRITORY_THRESHOLD = 6;

/** `territory_k` = share of `buf`'s cells (RGBA8, `cellCount` texels, `count`
 *  live channels) where channel k reads largest, strictly above
 *  TERRITORY_THRESHOLD — cells with no channel above threshold count toward
 *  nobody, so shares needn't sum to 1. Pure and tested on a synthetic buffer,
 *  no GL context needed. */
export function classifyTerritory(buf: ArrayLike<number>, cellCount: number, count: number): number[] {
  const counts = new Array(count).fill(0);
  for (let i = 0; i < cellCount; i++) {
    let bestK = -1;
    let bestV = TERRITORY_THRESHOLD;
    for (let k = 0; k < count; k++) {
      const v = buf[i * 4 + k] ?? 0;
      if (v > bestV) {
        bestV = v;
        bestK = k;
      }
    }
    if (bestK >= 0) counts[bestK]++;
  }
  return counts.map((c) => c / cellCount);
}

// ---------------------------------------------------------------------
// Screen -> field mapping (Phase 3's pipette): a pure JS twin of
// PHYSARUM2_GLSL's roomAspect()/coverUv() below, plus coverUv's exact
// mathematical inverse (uncoverUv) — see the file header's command("inject")
// paragraph. `viewport` matches Scene.render()'s own Viewport (scene.ts):
// vec4(x,y,w,h) in the GLSL comes out the same order here.
// ---------------------------------------------------------------------

export function roomAspectJs(resW: number, resH: number, viewport: Viewport): number {
  return (resW * viewport.h) / Math.max(resH * viewport.w, 1e-4);
}

export function roomUvJs(uv: { x: number; y: number }, viewport: Viewport): { x: number; y: number } {
  return { x: viewport.x + uv.x * viewport.w, y: viewport.y + uv.y * viewport.h };
}

export function coverUvJs(ruv: { x: number; y: number }, aspect: number): { x: number; y: number } {
  const s = Math.max(aspect, 1);
  const rectW = aspect;
  const rectH = 1;
  return { x: (ruv.x * rectW + (s - rectW) * 0.5) / s, y: (ruv.y * rectH + (s - rectH) * 0.5) / s };
}

/** coverUvJs's exact inverse: field-space uv back to room-space uv. Only
 *  used by tests/physarum2.test.ts's round-trip check — command("inject")
 *  only ever needs the forward direction. */
export function uncoverUvJs(fuv: { x: number; y: number }, aspect: number): { x: number; y: number } {
  const s = Math.max(aspect, 1);
  const rectW = aspect;
  const rectH = 1;
  return { x: (fuv.x * s - (s - rectW) * 0.5) / rectW, y: (fuv.y * s - (s - rectH) * 0.5) / rectH };
}

/** Screen-space uv (0..1 across this device's own viewport, matching
 *  SIM_FRAG's vUv) all the way to field-space uv — roomUvJs then coverUvJs,
 *  the exact chain the composite's own fragment shader runs to know which
 *  field texel a screen pixel shows. */
export function screenToFieldUv(uv: { x: number; y: number }, viewport: Viewport, resW: number, resH: number): { x: number; y: number } {
  return coverUvJs(roomUvJs(uv, viewport), roomAspectJs(resW, resH, viewport));
}

function attSpecAt(i: number, j: number): SceneSetting {
  return attSettings[i * SPECIES_COUNT + j]!;
}

// Unlike attSpecAt, this can't be a flat `i*n+j` index — defineItemPairs
// skips the diagonal, so the list is 12 long, not 16, and the gaps aren't
// evenly spaced. Built once from each spec's own item tag instead.
const touchSpecGrid: (SceneSetting | undefined)[] = new Array(SPECIES_COUNT * SPECIES_COUNT).fill(undefined);
for (const spec of touchSettings) {
  touchSpecGrid[spec.item!.index * SPECIES_COUNT + spec.item!.other!] = spec;
}
function touchSpecAt(i: number, j: number): SceneSetting | undefined {
  return touchSpecGrid[i * SPECIES_COUNT + j];
}

/** Every non-`item` setting — the only ones with a GLSL uniform of their
 *  own (see the file header's "Uniform budget"). */
const NON_ITEM_SETTINGS = SETTINGS.filter((s) => !s.item);

function settingFor(key: string): SceneSetting {
  const s = SETTINGS.find((x) => x.key === key);
  if (!s) throw new Error(`physarum2: unknown setting ${key}`);
  return s;
}

const SETTINGS_UNIFORMS_GLSL = NON_ITEM_SETTINGS.map((s) => `uniform float ${settingUniformName(s.key)};`).join("\n");
const DRIVE_UNIFORMS_GLSL = DRIVE_GLSL(NON_ITEM_SETTINGS);

// Shared by every pass so the packing, the hashes, the strain decode and
// the room mapping can't drift apart between them.
const PHYSARUM2_GLSL = `
const int SPECIES_COUNT = ${SPECIES_COUNT};
const float TWO_PI = ${TWO_PI.toFixed(6)};
const float REF_FIELD = 1024.0;

// --- 16-bit fixed point over [0, range) — see physarum.ts's file header for
// why position and heading share this one-sided packing (packUnit, the JS
// side of this exact round trip, is imported from there). ---
vec2 packUnitR(float v, float range) {
  float u = floor(clamp(v / range, 0.0, 1.0) * 65535.0 + 0.5);
  float hi = floor(u / 256.0);
  return vec2(hi, u - hi * 256.0) / 255.0;
}
float unpackUnitR(vec2 c, float range) {
  vec2 b = floor(c * 255.0 + 0.5);
  return (b.x * 256.0 + b.y) / 65535.0 * range;
}

// --- hashes: the shared lattice-corner hash family (see noiseHash.ts). ---
${FLOAT_HASH_GLSL}

// Strain index k (0..SPECIES_COUNT-1) is packed into the direction
// texture's B channel as k/(SPECIES_COUNT-1) — see the file header.
int decodeSpecies(float b) {
  return int(floor(b * ${(SPECIES_COUNT - 1).toFixed(1)} + 0.5));
}

vec4 onehot4(int k) {
  if (k == 0) return vec4(1.0, 0.0, 0.0, 0.0);
  if (k == 1) return vec4(0.0, 1.0, 0.0, 0.0);
  if (k == 2) return vec4(0.0, 0.0, 1.0, 0.0);
  return vec4(0.0, 0.0, 0.0, 1.0);
}

ivec2 wrapTexel(ivec2 t, int side) {
  return ivec2(mod(vec2(t), vec2(float(side))));
}

// Aspect of the whole room-space canvas — physarum.ts's/powder.ts's
// roomAspect(), reused so a Panorama pairing keeps every device sampling the
// same field.
float roomAspect() {
  return (uResolution.x * uViewport.w) / max(uResolution.y * uViewport.z, 1e-4);
}

// Cover-fit of the square trail field across a roomAspect()-shaped room —
// see physarum.ts's file header for why the crop is free on a torus.
vec2 coverUv(vec2 ruv) {
  float aspect = roomAspect();
  float s = max(aspect, 1.0);
  vec2 rectSize = vec2(aspect, 1.0);
  return (ruv * rectSize + (vec2(s) - rectSize) * 0.5) / s;
}
`;

const DIFFUSE_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
${COMMON_UNIFORMS_GLSL}
${SETTINGS_UNIFORMS_GLSL}
${DRIVE_UNIFORMS_GLSL}
uniform sampler2D uTrailIn;
uniform float uTrailSide;
uniform float uNoiseSeed;
// Touch's eating (file header, "Touch" paragraph) — uFootprint holds last
// step's per-strain landing counts (exact integers, packed /255 into
// RGBA8); uEatOn is 0 whenever nothing eats (packTouch's return), so the
// footprint sampler is never even read on the scene's default table.
// uEatCol[j] packs L_ij (physarum2Affinity.ts's packTouch) across i in its
// four components, one array entry per *victim* channel j.
uniform sampler2D uFootprint;
uniform float uEatOn;
// Per-strain Trail life: each channel's evaporation is the shared Fade speed
// times this strain's own multiplier (lifeToDecayMul) — 1 at the default.
uniform vec4 uLifeMul;
uniform vec4 uEatCol[${SPECIES_COUNT}];
${PHYSARUM2_GLSL}

const float DECAY_MIN = ${DECAY_MIN.toFixed(4)};
const float DECAY_MAX = ${DECAY_MAX.toFixed(4)};
const float EVAP_FLOOR = ${EVAP_FLOOR.toFixed(6)};
const float EVAP_DITHER = ${EVAP_DITHER.toFixed(4)};

float blurWeight(int d) {
  if (d == -2 || d == 2) return 1.0 / 9.0;
  if (d == -1 || d == 1) return 2.0 / 9.0;
  return 3.0 / 9.0;
}

void main() {
  ivec2 texel = ivec2(gl_FragCoord.xy);
  int side = int(uTrailSide);

  // One pass of the separable 5-tap [1,2,3,2,1]/9 kernel in x and y — the
  // fixed-rate equivalent of two radius-1 box blurs per step (see the file
  // header on why every rate here is per *step*, not per second), all four
  // strains' channels at once.
  vec4 sum = vec4(0.0);
  for (int dy = -2; dy <= 2; dy++) {
    float wy = blurWeight(dy);
    for (int dx = -2; dx <= 2; dx++) {
      ivec2 nt = wrapTexel(texel + ivec2(dx, dy), side);
      sum += texelFetch(uTrailIn, nt, 0) * (blurWeight(dx) * wy);
    }
  }

  // Evaporate: multiply, then subtract a floor — physarum.ts's file header
  // covers why a bare multiply stalls in 8-bit.
  vec4 decay = clamp(vec4(mix(DECAY_MIN, DECAY_MAX, uDecay)) * uLifeMul, 0.0, 0.95);
  vec4 trail = max(vec4(0.0), sum * (vec4(1.0) - decay) - EVAP_FLOOR);

  // Touch's eating — see the file header's Touch paragraph: n_i strain-i
  // landings here last step (exact integers in RGBA8); channel j keeps
  // exp(-Σ n_i·L_ij) = Π (1-bite_ij)^n_i.
  if (uEatOn > 0.5) {
    vec4 n = floor(texelFetch(uFootprint, texel, 0) * 255.0 + 0.5);
    trail *= exp(-vec4(dot(n, uEatCol[0]), dot(n, uEatCol[1]), dot(n, uEatCol[2]), dot(n, uEatCol[3])));
  }

  // Dither the write by up to half a quantisation step — same reasoning as
  // physarum.ts's own EVAP_DITHER.
  vec2 fuv = (vec2(texel) + 0.5) / uTrailSide;
  float dither = (hash21(fuv * uTrailSide + uNoiseSeed) - 0.5) * EVAP_DITHER / 255.0;
  outColor = max(vec4(0.0), trail + vec4(dither));
}
`;

const SIM_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
layout(location = 0) out vec4 outPos;
layout(location = 1) out vec4 outDir;
${COMMON_UNIFORMS_GLSL}
${SETTINGS_UNIFORMS_GLSL}
${DRIVE_UNIFORMS_GLSL}
uniform sampler2D uAgentPos;
uniform sampler2D uAgentDir;
uniform sampler2D uTrail;
uniform float uSeedEpoch;
uniform float uSeedFresh;
uniform float uNoiseSeed;
uniform float uAgentSide;
uniform vec4 uSpecies[${SPECIES_COUNT}];
uniform vec4 uAttractRow[${SPECIES_COUNT}];
// Phase 3's pipette/Rebalance one-shots (scene.ts's command()) — see the file
// header's command("inject")/command("rebalance") paragraphs. uInjectX/Y are
// field-space uv, already mapped from the tap's screen coordinate on the CPU
// side (screenToFieldUv) so this shader never needs room/viewport uniforms of
// its own for it.
uniform float uInjectFresh;
uniform float uInjectX;
uniform float uInjectY;
uniform float uInjectStrain;
uniform float uRebalanceFresh;
// Headcount (see SWITCH_MAX's comment): each strain's current share of all
// agents, from the last POP_FRAG readback. uSwitching (the setting) is the
// only thing that turns recruiting on.
uniform vec4 uPop;
// Wander and Line scale where the slow path has taken them (physarum2Path.ts).
uniform float uWanderNow;
uniform float uScaleNow;
${PHYSARUM2_GLSL}

const float SWITCH_MAX = ${SWITCH_MAX.toFixed(4)};
const float SWITCH_MARGIN = ${SWITCH_MARGIN.toFixed(4)};
const float SWITCH_FLOOR = ${SWITCH_FLOOR.toFixed(4)};
const float SWITCH_MIN_INK = ${SWITCH_MIN_INK.toFixed(4)};
const float SWITCH_PRESSURE = ${SWITCH_PRESSURE.toFixed(4)};
const float SCALE_MIN = ${SCALE_MIN.toFixed(4)};
const float SCALE_MAX = ${SCALE_MAX.toFixed(4)};
const float BLOOM_RADIUS = ${BLOOM_RADIUS.toFixed(4)};
const float BLOOM_DOSE = ${BLOOM_DOSE.toFixed(4)};
const float BLOOM_RADIUS_MAX = ${BLOOM_RADIUS_MAX.toFixed(4)};
const float PIPETTE_SHARE = ${PIPETTE_SHARE.toFixed(4)};

// Where in its bloom an agent lands. The second hash scatters the disc's rim,
// so a bloom has no drawn edge.
vec2 bloomOffset(vec2 seed, float theta, float dose) {
  float radius = min(BLOOM_RADIUS_MAX, BLOOM_RADIUS * sqrt(max(1.0, dose / BLOOM_DOSE)));
  float r = radius * sqrt(hash21(seed + 3.7)) * (0.6 + 0.8 * hash21(seed + 6.3));
  return vec2(cos(theta), sin(theta)) * r;
}

vec4 speciesConfig(int k) {
  if (k == 0) return uSpecies[0];
  if (k == 1) return uSpecies[1];
  if (k == 2) return uSpecies[2];
  return uSpecies[3];
}

vec4 attractRowFor(int k) {
  if (k == 0) return uAttractRow[0];
  if (k == 1) return uAttractRow[1];
  if (k == 2) return uAttractRow[2];
  return uAttractRow[3];
}

// Wander's turn (file header, "Wander"): rank the three readings, then take
// the strongest direction or the middle one — the middle with a chance that
// grows as its reading nears the strongest's, measured against how far both
// sit above the weakest. A flat reading (all three equal) holds course rather
// than favouring a side. -1 is left, 0 straight on, +1 right; u is uniform
// [0, 1).
float weightedTurn(float c, float l, float r, float u) {
  vec2 lo = vec2(c, 0.0);
  vec2 mid = vec2(l, -1.0);
  vec2 hi = vec2(r, 1.0);
  vec2 t;
  if (lo.x > mid.x) { t = lo; lo = mid; mid = t; }
  if (lo.x > hi.x) { t = lo; lo = hi; hi = t; }
  if (mid.x > hi.x) { t = mid; mid = hi; hi = t; }
  float below = mid.x - lo.x;
  float above = hi.x - mid.x;
  if (below + above <= 1e-6) return 0.0;
  return u * (below + above) < below ? mid.y : hi.y;
}

void main() {
  ivec2 texel = ivec2(gl_FragCoord.xy);
  vec4 cp = texelFetch(uAgentPos, texel, 0);
  vec4 cd = texelFetch(uAgentDir, texel, 0);
  vec2 pos = vec2(unpackUnitR(cp.rg, 1.0), unpackUnitR(cp.ba, 1.0));
  float heading = unpackUnitR(cd.rg, TWO_PI);
  int k = decodeSpecies(cd.b);

  // Rebalance (Phase 3): a one-shot, full-field pass — every agent, not a
  // hash-selected share — back to the same texel-index-mod-SPECIES_COUNT
  // assignment seedAgents() starts from. Applied before this step's sensing
  // so a rebalanced agent turns using ITS NEW strain's own motion this frame,
  // same as physarum.ts's own convention for a strain that just changed.
  if (uRebalanceFresh > 0.5) {
    int side = int(uAgentSide);
    int idx = texel.y * side + texel.x;
    k = idx - (idx / SPECIES_COUNT) * SPECIES_COUNT;
  }

  // Headcount: an agent may join the strain whose ink per agent, where it
  // stands, beats its own — see SWITCH_MAX's comment in physarum2.ts. Applied
  // before sensing, so a recruited agent turns with its NEW strain's motion,
  // like a rebalanced one. Skipped entirely at Switching 0, and on the frame a
  // Rebalance sets every agent's strain by hand.
  if (uSwitching > 0.0 && uRebalanceFresh < 0.5) {
    vec2 rseed = vec2(texel) * 0.173 + uNoiseSeed * 1.7 + 3.1;
    if (hash21(rseed) < SWITCH_MAX * uSwitching && dot(uPop, onehot4(k)) > SWITCH_FLOOR) {
      vec4 per = texture(uTrail, pos) / pow(max(uPop, vec4(SWITCH_FLOOR)) * float(SPECIES_COUNT), vec4(SWITCH_PRESSURE));
      float own = dot(per, onehot4(k));
      float bestV = own * SWITCH_MARGIN;
      int best = k;
      for (int j = 0; j < SPECIES_COUNT; j++) {
        if (j != k && per[j] > bestV) {
          bestV = per[j];
          best = j;
        }
      }
      if (best != k && bestV > SWITCH_MIN_INK) k = best;
    }
  }

  vec4 cfg = speciesConfig(k);
  float scale = mix(SCALE_MIN, SCALE_MAX, uScaleNow);
  float sensorAngle = cfg.x;
  float sensorDist = cfg.y / REF_FIELD * scale;
  float rotationAngle = cfg.z;

  vec2 dirC = vec2(cos(heading), sin(heading));
  vec2 dirL = vec2(cos(heading - sensorAngle), sin(heading - sensorAngle));
  vec2 dirR = vec2(cos(heading + sensorAngle), sin(heading + sensorAngle));

  // Own channel strongly, everyone else's weakly or negatively — Cross-smell
  // is already folded into uAttractRow on the CPU side (smellWeight, in
  // physarum2Affinity.ts, applied once per strain in resolveStrains), so the
  // diagonal (follow-self) never weakens as strains are pushed further
  // apart. uRivalry itself stays declared (it's a plain non-item setting,
  // still uploaded generically by uploadCommonUniforms) but is no longer
  // read here.
  vec4 w = attractRowFor(k);

  float sC = dot(texture(uTrail, fract(pos + dirC * sensorDist)), w);
  float sL = dot(texture(uTrail, fract(pos + dirL * sensorDist)), w);
  float sR = dot(texture(uTrail, fract(pos + dirR * sensorDist)), w);

  vec2 seed = vec2(texel) * 0.173 + uNoiseSeed;

  // Centre strongest: hold. Both sides beat the centre: turn at random.
  // Otherwise: turn toward whichever side read stronger. Each strain turns
  // by its own live Turn angle — the whole point of that setting. Wander
  // swaps that rule for weightedTurn's chance pick on a uWander share of
  // agent-steps; at 0 the branch is never taken.
  if (uWanderNow > 0.0 && hash21(seed + 21.3) < uWanderNow) {
    heading += weightedTurn(sC, sL, sR, hash21(seed + 8.41)) * rotationAngle;
  } else if (sC >= sL && sC >= sR) {
    // hold
  } else if (sL > sC && sR > sC) {
    heading += (hash21(seed + 5.17) < 0.5 ? -1.0 : 1.0) * rotationAngle;
  } else if (sL > sR) {
    heading -= rotationAngle;
  } else {
    heading += rotationAngle;
  }
  heading = mod(mod(heading, TWO_PI) + TWO_PI, TWO_PI);

  // cfg.w already carries Excitability's beat-surge multiplier — see the
  // file header's "Uniform budget" (resolveStrainEffective folds it in on
  // the CPU side, so this shader needs no separate per-strain surge uniform).
  float moveStep = cfg.w / REF_FIELD * scale;
  pos = fract(pos + vec2(cos(heading), sin(heading)) * moveStep);

  // Seed on the beat: only on the exact tick uSeedFresh says the epoch
  // stepped (physarum.ts's file header covers why), and only for the
  // frame's first sim step — the caller passes the firing's size (1 while
  // Dose reads Flat) once per firing, and 0 otherwise; Sized scales the
  // share moved. The centre is picked in the room's frame, not the field's,
  // so no bloom is spent on the part of the square that is cropped away.
  if (uSeedFresh > 0.0 && k == int(mod(uSeedEpoch, float(SPECIES_COUNT)))) { // probe()'s seedStrain
    if (hash21(seed + uSeedEpoch * 7.919 + 11.3) < uSeed * uSeedFresh) {
      vec2 at = hash22(vec2(uSeedEpoch * 12.9898, uSeedEpoch * 78.233) + 17.0);
      vec2 seed2 = seed + uNoiseSeed * 3.13 + 91.7;
      float theta = hash21(seed2 + 9.1) * TWO_PI;
      pos = fract(coverUv(mix(vec2(0.12), vec2(0.88), at)) + bloomOffset(seed2, theta, uSeed * uSeedFresh));
      heading = hash21(seed2 + 4.71) * TWO_PI;
    }
  }

  // Pipette inject (Phase 3, command("inject")): the same bloom around the
  // tapped point, drawn from every strain and converted to uInjectStrain. Its
  // own hash offsets keep it independent of a beat reseed on the same frame.
  if (uInjectFresh > 0.5 && hash21(seed + 233.71) < uSeed * PIPETTE_SHARE) {
    vec2 seed2 = seed + uNoiseSeed * 4.13 + 151.3;
    float theta = hash21(seed2 + 9.1) * TWO_PI;
    pos = fract(vec2(uInjectX, uInjectY) + bloomOffset(seed2, theta, uSeed));
    heading = hash21(seed2 + 4.71) * TWO_PI;
    k = int(uInjectStrain + 0.5);
  }

  outPos = vec4(packUnitR(pos.x, 1.0), packUnitR(pos.y, 1.0));
  outDir = vec4(packUnitR(heading, TWO_PI), float(k) / float(SPECIES_COUNT - 1), cd.a);
}
`;

// The deposit vertex/fragment sources are built from one template, keyed by
// `mrt`, rather than kept as two hand-copied pairs — see the "Touch" file
// header paragraph and depositVertSrc/depositFragSrc's own comments for why
// two full programs exist instead of one that always carries the footprint.
function depositVertSrc(mrt: boolean): string {
  return `#version 300 es
precision highp float;
${COMMON_UNIFORMS_GLSL}
${SETTINGS_UNIFORMS_GLSL}
${DRIVE_UNIFORMS_GLSL}
uniform sampler2D uAgentPos;
uniform sampler2D uAgentDir;
uniform float uAgentSide;
uniform vec4 uStrainFeed;
// Touch's feeding (file header, "Touch" paragraph): row k = onehot(k) +
// TOUCH_FEED_GAIN·max(0, touch[k][j]) for j≠k (physarum2Affinity.ts's
// packTouch) — at touch = 0 this is exactly onehot, so the deposit is
// bit-identical to the no-Touch scene.
uniform vec4 uTouchFeedRow[${SPECIES_COUNT}];
${PHYSARUM2_GLSL}
out vec4 vDepositColor;
${
  mrt
    ? `// The footprint — this landing's strain as a one-hot /255 unit — only
// exists on this MRT variant, run only while eatOn (render()'s program
// pick); flat means no interpolation, matching the one-texel point this
// shader draws.
flat out vec4 vFootprint;`
    : ""
}

const float DEPOSIT = ${DEPOSIT.toFixed(4)};
${mrt ? "const float FOOT_UNIT = 1.0 / 255.0;" : ""}

// A strain's own deposit multiplier — computed in JS each frame from its
// Excitability setting and drive (see the file header's "Uniform budget").
float strainFeedFor(int k) {
  if (k == 0) return uStrainFeed.x;
  if (k == 1) return uStrainFeed.y;
  if (k == 2) return uStrainFeed.z;
  return uStrainFeed.w;
}

vec4 touchFeedRowFor(int k) {
  if (k == 0) return uTouchFeedRow[0];
  if (k == 1) return uTouchFeedRow[1];
  if (k == 2) return uTouchFeedRow[2];
  return uTouchFeedRow[3];
}

// No vertex attributes at all — every agent is addressed by gl_VertexID into
// the position/direction textures (physarum.ts's/chladni's/powder's trick),
// so this draws from an empty VAO.
void main() {
  int side = int(uAgentSide);
  ivec2 texel = ivec2(gl_VertexID % side, gl_VertexID / side);
  vec4 cp = texelFetch(uAgentPos, texel, 0);
  vec4 cd = texelFetch(uAgentDir, texel, 0);
  vec2 pos = vec2(unpackUnitR(cp.rg, 1.0), unpackUnitR(cp.ba, 1.0));
  int k = decodeSpecies(cd.b);
  vDepositColor = touchFeedRowFor(k) * (DEPOSIT * strainFeedFor(k));
  ${mrt ? "vFootprint = onehot4(k) * FOOT_UNIT;" : ""}
  gl_Position = vec4(pos * 2.0 - 1.0, 0.0, 1.0);
  // The only point size WebGL guarantees, and the mechanic itself: a
  // one-texel deposit.
  gl_PointSize = 1.0;
}
`;
}

function depositFragSrc(mrt: boolean): string {
  return `#version 300 es
precision highp float;
in vec4 vDepositColor;
${
  mrt
    ? `flat in vec4 vFootprint;
// This MRT variant only ever runs while eatOn (render()'s depositProg vs
// depositProgMrt pick) — see the file header's "Touch" paragraph.
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outFootprint;`
    : `// The plain, single-output variant: every step that isn't eating runs
// this one, so the common (no-Touch) path never carries the footprint
// varying or a second blended write — see the file header's "Touch"
// paragraph and the Phase 1 perf follow-up in docs/scenes/physarum2.md
// (Measurements): with 800k points, the unused varying/output cost this
// path ~5-10% of a step even at touch = 0.
out vec4 outColor;`
}
${COMMON_UNIFORMS_GLSL}
${SETTINGS_UNIFORMS_GLSL}
${DRIVE_UNIFORMS_GLSL}

void main() {
  outColor = vDepositColor;
  ${mrt ? "outFootprint = vFootprint;" : ""}
}
`;
}

const COMPOSITE_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
${COMMON_UNIFORMS_GLSL}
${SETTINGS_UNIFORMS_GLSL}
${DRIVE_UNIFORMS_GLSL}
uniform sampler2D uTrail;
uniform float uTrailTexel;
uniform vec3 uStrainColor[${SPECIES_COUNT}];
// Auto level's per-strain gain (levelGain) — exactly 1 per channel at level 0.
uniform vec4 uLevelGain;
// Per-strain spotlight visibility (1 = normal, SPOT_DIM = dimmed) — see
// command("spotlight") in the file header.
uniform vec4 uStrainVis;
${PALETTE_GLSL}
${ROOM_UV_GLSL}
${PHYSARUM2_GLSL}

const float GLOW_MIN = ${GLOW_MIN.toFixed(4)};
const float GLOW_MAX = ${GLOW_MAX.toFixed(4)};
const float FLASH_GAIN = ${FLASH_GAIN.toFixed(4)};
const float FLASH_ROAD = ${FLASH_ROAD.toFixed(4)};
const float GAMMA_INV = ${GAMMA_INV.toFixed(6)};
const float SMOOTH_CENTER = ${SMOOTH_CENTER.toFixed(4)};
const float SMOOTH_SIDE = ${SMOOTH_SIDE.toFixed(4)};
const float SMOOTH_CORNER = ${SMOOTH_CORNER.toFixed(4)};
const float LIGHT_UNIT = ${LIGHT_UNIT.toFixed(8)};
const float LIGHT_MIN_TEXELS = 1.4; // the shortest reach on high; any less, and a coarse map's texels show as beads in the gloss
const float INK_HALF = 0.35; // ink at half the light's full height; lower, and haze gets a relief of its own
const float RELIEF = 1.1;
const float RELIEF_DARK = 0.2; // light left on the side turned away
const float GLOSS = 0.4;
const float GLOSS_POWER = 26.0;
const float SHADE_INK = 0.32; // exposure left outside the lit region: its lines thin out
const float SHADE = 0.22; // light left there
const float LINE_REST = 0.34; // the lines' light between hits; the rest is the hit's, or uAlone's when none lands
const float BEAT_LIGHT = 3.4;
const float RING_LIGHT = 1.5;
const float RING_BAND = 0.1; // half a ring's width, in room heights
uniform float uLight; // Brightness and loudness (physarum2Path.ts)
uniform float uAlone; // the lines' light while no hit lights them
uniform float uBeat; // Beat flash times its hit, falling
uniform vec4 uRegion[2]; // xy, radius
uniform vec4 uRings[${RING_COUNT}]; // xy, radius, strength
uniform float uDrift; // radians
uniform float uOpen; // 0 = a dish not yet grown, 1 = open

// All strains' ink as one height for the light. It levels off, so a road is a
// rounded tube, and thin haze hardly rises.
float inkHeight(vec2 uv) {
  float ink = dot(texture(uTrail, fract(uv)) * uStrainVis, vec4(1.0));
  return ink / (ink + INK_HALF);
}
// \`a\`: one arm of the cross it is read on, a unit vector.
vec2 inkSlope(vec2 uv, vec2 a, float r) {
  vec2 b = vec2(-a.y, a.x);
  return a * (inkHeight(uv + a * r) - inkHeight(uv - a * r)) + b * (inkHeight(uv + b * r) - inkHeight(uv - b * r));
}

// 1 inside the lit region, 0 outside. Its edge is bent and wide, so it reads as
// lines thinning out and not as a spotlight.
float litMask(vec2 p) {
  vec2 q = p + 0.09 * vec2(sin(3.7 * p.y + uDrift) + 0.6 * sin(6.9 * p.x - 2.0 * uDrift), sin(4.3 * p.x - uDrift) + 0.6 * sin(7.7 * p.y + uDrift));
  float a = 1.0 - smoothstep(0.55, 1.35, length(q - uRegion[0].xy) / uRegion[0].z);
  float b = 1.0 - smoothstep(0.55, 1.35, length(q - uRegion[1].xy) / uRegion[1].z);
  return 1.0 - (1.0 - a) * (1.0 - b);
}

vec3 toHsv(vec3 c) {
  float v = max(c.r, max(c.g, c.b));
  float d = v - min(c.r, min(c.g, c.b));
  if (d < 1e-5) return vec3(0.0, 0.0, v);
  float h = c.r == v ? (c.g - c.b) / d : c.g == v ? 2.0 + (c.b - c.r) / d : 4.0 + (c.r - c.g) / d;
  return vec3(fract(h / 6.0), d / v, v);
}
// Halfway between two hues by way of the wheel: a plain mix of opposite ones is beige.
vec3 tint(vec3 from, vec3 to, float amount) {
  vec3 a = toHsv(from);
  vec3 b = toHsv(clamp(to, 0.0, 1.0));
  float h = a.x + (fract(b.x - a.x + 0.5) - 0.5) * amount;
  vec2 sv = mix(a.yz, b.yz, amount);
  vec3 k = clamp(abs(fract(h + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
  return sv.y * mix(vec3(1.0), k, sv.x);
}

void main() {
  vec2 ruv = roomUv(vUv);
  vec2 fuv = fract(coverUv(ruv));
  vec2 p = (ruv - 0.5) * vec2(roomAspect(), 1.0);
  float inside = litMask(p);

  // Nine taps — the freshest deposit is still a sharp single texel when this
  // reads it (physarum.ts's file header covers why) — averaged before the
  // exposure/gamma curve below.
  vec2 texel = vec2(uTrailTexel);
  vec4 tC = texture(uTrail, fuv);
  vec4 tL = texture(uTrail, fract(fuv - vec2(texel.x, 0.0)));
  vec4 tR = texture(uTrail, fract(fuv + vec2(texel.x, 0.0)));
  vec4 tD = texture(uTrail, fract(fuv - vec2(0.0, texel.y)));
  vec4 tU = texture(uTrail, fract(fuv + vec2(0.0, texel.y)));
  // The corners take out the grain a hit's fresh ink leaves on the roads, which
  // the light would lift.
  vec2 far = texel * 1.3;
  vec4 corners = texture(uTrail, fract(fuv + far)) + texture(uTrail, fract(fuv - far))
    + texture(uTrail, fract(fuv + vec2(far.x, -far.y))) + texture(uTrail, fract(fuv + vec2(-far.x, far.y)));
  vec4 trail = tC * SMOOTH_CENTER + (tL + tR + tD + tU) * SMOOTH_SIDE + corners * SMOOTH_CORNER;

  // The hit swells the roads and leaves the haze between them alone, so the
  // dark stays dark.
  vec4 punch = smoothstep(vec4(0.0), vec4(FLASH_ROAD), trail) * uFlash * flashDrive(uBeatPulse) * FLASH_GAIN;
  vec4 exposure = mix(GLOW_MIN, GLOW_MAX, uGlow) * (1.0 + punch) * mix(SHADE_INK, 1.0, inside);
  vec4 t = pow(clamp(trail * exposure * uLevelGain, 0.0, 1.0), vec4(GAMMA_INV));

  vec3 col0 = tint(uStrainColor[0], palette(0.1, uPalA, uPalB, uPalC, uPalD), uPaletteMix);
  vec3 col1 = tint(uStrainColor[1], palette(0.35, uPalA, uPalB, uPalC, uPalD), uPaletteMix);
  vec3 col2 = tint(uStrainColor[2], palette(0.6, uPalA, uPalB, uPalC, uPalD), uPaletteMix);
  vec3 col3 = tint(uStrainColor[3], palette(0.85, uPalA, uPalB, uPalC, uPalD), uPaletteMix);

  // Fogleman's own render step (see the file header): gamma each channel,
  // weight by its strain's colour, sum, then a hard clamp rather than
  // physarum.ts's softer Reinhard roll-off — the clamp is what keeps
  // overlapping territories reading as discrete colours instead of bleeding
  // toward white.
  // uStrainVis scales only each strain's own contribution (t is read nowhere
  // else), so a dimmed strain dims and nothing else shifts.
  t *= uStrainVis;
  vec3 col = min(t.r * col0 + t.g * col1 + t.b * col2 + t.a * col3, vec3(1.0));

  // Light from the upper left on the ink's own height: thin lines and wide
  // roads read as wet tubes. The slope is taken at several distances, so a road
  // rounds off all the way across; each pixel turns and stretches them a little,
  // or every distance would show as a step where its arm leaves the road.
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec2 slope = vec2(0.0);
  for (int i = 0; i < 5; i++) {
    float f = float(i);
    float turn = 0.63 * (f + jitter);
    float reach = (2.0 + f * (1.2 + 0.6 * f)) * (0.7 + 0.6 * jitter);
    slope += inkSlope(fuv, vec2(cos(turn), sin(turn)), max(LIGHT_UNIT * reach, texel.x * LIGHT_MIN_TEXELS)) / (1.0 + 0.35 * f);
  }
  vec3 n = normalize(vec3(-slope * RELIEF, 1.0));
  const vec3 LIGHT = vec3(-0.5145, 0.6002, 0.6124);
  const vec3 HALF = vec3(-0.2865, 0.3342, 0.8979);
  // Wrapped round the form: a light that stops at the terminator drew a hard
  // contour along every road.
  float wrap = 0.5 + 0.5 * dot(n, LIGHT);
  float lit = min(wrap * wrap / ((0.5 + 0.5 * LIGHT.z) * (0.5 + 0.5 * LIGHT.z)), 1.5);
  float gloss = pow(max(dot(n, HALF), 0.0), GLOSS_POWER);
  float body = smoothstep(0.12, 0.5, max(col.r, max(col.g, col.b)));
  // Taken before the relief: a stop on the lit colour would level it off.
  float full = max(max(col.r, max(col.g, col.b)), 1e-3);
  col = col * mix(1.0, mix(RELIEF_DARK, 1.0, lit), body) + mix(col, vec3(1.0), 0.6) * gloss * body * GLOSS;

  // A hit lights the lines and leaves the gaps black: the whole net a little, and
  // a ring that runs out through it. Every channel by the same factor, stopped
  // where the first one is full, so a strain keeps its hue.
  float road = smoothstep(0.35, 0.8, max(max(t.r, t.g), max(t.b, t.a)));
  float ring = 0.0;
  for (int i = 0; i < ${RING_COUNT}; i++) {
    float off = (length(p - uRings[i].xy) - uRings[i].z) / RING_BAND;
    ring += uRings[i].w * exp(-off * off);
  }
  float light = uLight * mix(SHADE, 1.0, inside) * (LINE_REST + road * (uAlone + BEAT_LIGHT * uBeat * mix(0.9, 1.0, inside) + RING_LIGHT * ring));
  outColor = vec4(min(col * min(light, 1.0 / full), vec3(1.0)) * uOpen, 1.0);
}
`;

/** Territory (Phase 3): a plain box downsample of the live trail into a
 *  TERRITORY_SIDE x TERRITORY_SIDE target, read back async (see the file
 *  header's Territory paragraph and createPhysarum2Scene's kickCensus).
 *  No COMMON_UNIFORMS_GLSL/settings/drive splice — this pass is a standalone
 *  utility over the trail texture, not part of the scene's own uniform
 *  budget. A dynamic GLSL ES 3.00 loop is fine: at most 16x16 fragments, run
 *  at most twice a second. */
const TERRITORY_FRAG = `#version 300 es
precision highp float;
out vec4 outColor;
uniform sampler2D uTrail;
uniform float uTrailSide;
uniform float uBlock;

void main() {
  ivec2 outTexel = ivec2(gl_FragCoord.xy);
  int block = int(uBlock + 0.5);
  int side = int(uTrailSide);
  vec4 sum = vec4(0.0);
  for (int j = 0; j < block; j++) {
    for (int i = 0; i < block; i++) {
      ivec2 t = ivec2(outTexel.x * block + i, outTexel.y * block + j);
      t = ivec2(mod(vec2(t), vec2(float(side))));
      sum += texelFetch(uTrail, t, 0);
    }
  }
  outColor = sum / float(block * block);
}
`;

/** Auto level: each output texel is the per-channel *peak* over one block of
 *  trail texels (a max-pool, where TERRITORY_FRAG averages), read back in
 *  the same census — levelPeaks reads the strains' levels off it. The
 *  block wraps on the torus, so a side that isn't a multiple of LEVEL_SIDE
 *  just counts a few texels twice, which a max doesn't mind. */
const LEVEL_FRAG = `#version 300 es
precision highp float;
out vec4 outColor;
uniform sampler2D uTrail;
uniform float uTrailSide;
uniform float uBlock;

void main() {
  ivec2 outTexel = ivec2(gl_FragCoord.xy);
  int block = int(uBlock + 0.5);
  int side = int(uTrailSide);
  vec4 peak = vec4(0.0);
  for (int j = 0; j < block; j++) {
    for (int i = 0; i < block; i++) {
      ivec2 t = ivec2(mod(vec2(outTexel * block + ivec2(i, j)), vec2(float(side))));
      peak = max(peak, texelFetch(uTrail, t, 0));
    }
  }
  outColor = peak;
}
`;

// Headcount count: each fragment covers one block of agent texels and writes
// the fraction of them in each strain (channel k = strain k); populationFromBlocks
// averages the blocks. A block's fraction is quantised to 1/255, which the
// average over every block washes out.
const POP_FRAG = `#version 300 es
precision highp float;
out vec4 outColor;
uniform sampler2D uAgentDir;
uniform float uAgentSide;
uniform float uBlock;

void main() {
  ivec2 outTexel = ivec2(gl_FragCoord.xy);
  int block = int(uBlock + 0.5);
  int side = int(uAgentSide + 0.5);
  vec4 sum = vec4(0.0);
  for (int j = 0; j < block; j++) {
    for (int i = 0; i < block; i++) {
      ivec2 t = outTexel * block + ivec2(i, j);
      if (t.x >= side || t.y >= side) continue;
      int k = int(floor(texelFetch(uAgentDir, t, 0).b * ${(SPECIES_COUNT - 1).toFixed(1)} + 0.5));
      sum[k] += 1.0;
    }
  }
  outColor = sum / float(block * block);
}
`;

interface AgentSeed {
  pos: Uint8Array;
  dir: Uint8Array;
}

function writeUnit(out: Uint8Array, off: number, v: number, range: number): void {
  const [hi, lo] = packUnit(v, range);
  out[off] = hi;
  out[off + 1] = lo;
}

/** Seeds every texel of a `side x side` agent texture pair: random position
 *  and heading, strain round-robin over SPECIES_COUNT so every strain
 *  starts with an equal share of agents. */
function seedAgents(side: number): AgentSeed {
  const n = side * side;
  const pos = new Uint8Array(n * 4);
  const dir = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    writeUnit(pos, i * 4, Math.random(), 1);
    writeUnit(pos, i * 4 + 2, Math.random(), 1);
    writeUnit(dir, i * 4, Math.random() * TWO_PI, TWO_PI);
    const k = i % SPECIES_COUNT;
    dir[i * 4 + 2] = Math.round((k / (SPECIES_COUNT - 1)) * 255);
    dir[i * 4 + 3] = 0; // unused
  }
  return { pos, dir };
}

/** Small render targets read back together without ever stalling the CPU on
 *  a synchronous readPixels: each part is drawn into its own target, its
 *  `readPixels` goes to its own offset in ONE PIXEL_PACK_BUFFER (returns
 *  immediately), and one `fenceSync` covers them all; the bytes are only
 *  drained once the fence says the GPU is done. That drain is still a
 *  getBufferSubData, which in Chrome is a synchronous round trip queued
 *  behind everything the GPU process has not got through yet — this scene's
 *  sim steps, the Panel blur's re-filtering of the canvas — so the parts
 *  share one fence and one drain instead of each paying that wait
 *  (Territory, Headcount and Auto level each owned one until 2026-10-04: up
 *  to ten waits a second with the panel open), and render() drains it
 *  before queuing the frame's steps rather than after. Built lazily on the
 *  first `begin`, so a session that never needs it never allocates it. */
interface PixelReadback {
  /** A readback is in flight. */
  readonly busy: boolean;
  /** The moment a readback lands (once): each part's pixels, or null for a
   *  part it didn't include. Null while nothing has landed. */
  poll(gl: WebGL2RenderingContext): readonly (Uint8Array | null)[] | null;
  /** Runs each non-null `draws[i]` into part i's target and starts one
   *  readback of all of them. */
  begin(gl: WebGL2RenderingContext, draws: readonly ((() => void) | null)[]): void;
  dispose(gl: WebGL2RenderingContext): void;
}

function createPixelReadback(sides: readonly number[]): PixelReadback {
  const tex: (WebGLTexture | null)[] = sides.map(() => null);
  const fbo: (WebGLFramebuffer | null)[] = sides.map(() => null);
  let pbo: WebGLBuffer | null = null;
  let sync: WebGLSync | null = null;
  const offsets: number[] = [];
  let bytes = 0;
  for (const side of sides) {
    offsets.push(bytes);
    bytes += side * side * 4;
  }
  const out = new Uint8Array(bytes);
  const views = sides.map((side, i) => out.subarray(offsets[i]!, offsets[i]! + side * side * 4));
  const included = sides.map(() => false);
  const landed: (Uint8Array | null)[] = sides.map(() => null);
  function ensure(gl: WebGL2RenderingContext): void {
    if (pbo) return;
    sides.forEach((side, i) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, side, side, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      tex[i] = t;
      fbo[i] = f;
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    pbo = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, bytes, gl.STREAM_READ);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  }
  return {
    get busy() {
      return sync !== null;
    },
    poll(gl) {
      if (!sync) return null;
      const status = gl.clientWaitSync(sync, 0, 0);
      if (status === gl.ALREADY_SIGNALED || status === gl.CONDITION_SATISFIED) {
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
        gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, out);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        gl.deleteSync(sync);
        sync = null;
        for (let i = 0; i < sides.length; i++) landed[i] = included[i] ? views[i]! : null;
        return landed;
      }
      if (status === gl.WAIT_FAILED) {
        gl.deleteSync(sync);
        sync = null;
      }
      return null;
    },
    begin(gl, draws) {
      ensure(gl);
      sides.forEach((side, i) => {
        const draw = draws[i];
        included[i] = !!draw;
        if (!draw) return;
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo[i]!);
        gl.viewport(0, 0, side, side);
        draw();
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
        gl.readPixels(0, 0, side, side, gl.RGBA, gl.UNSIGNED_BYTE, offsets[i]!);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      });
      sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
    },
    dispose(gl) {
      if (sync) gl.deleteSync(sync);
      for (let i = 0; i < sides.length; i++) {
        if (fbo[i]) gl.deleteFramebuffer(fbo[i]!);
        if (tex[i]) gl.deleteTexture(tex[i]!);
        fbo[i] = null;
        tex[i] = null;
      }
      if (pbo) gl.deleteBuffer(pbo);
      sync = null;
      pbo = null;
    },
  };
}

/** Where on the slow path a dish starts, in rounds. */
const PATH_START = 0;

function createPhysarum2Scene(): Scene {
  let diffuseProg: GLProgram | null = null;
  let simProg: GLProgram | null = null;
  // Two deposit programs, built from the same template (depositVertSrc/
  // depositFragSrc) — depositProg is the plain single-output shader run
  // whenever nothing eats; depositProgMrt adds the footprint varying/output,
  // run only while eatOn (see the file header's "Touch" paragraph and the
  // Phase 1 perf follow-up in docs/scenes/physarum2.md).
  let depositProg: GLProgram | null = null;
  let depositProgMrt: GLProgram | null = null;
  let compositeProg: GLProgram | null = null;
  let quadVao: WebGLVertexArrayObject | null = null;
  let depositVao: WebGLVertexArrayObject | null = null;

  const agentPosTex: (WebGLTexture | null)[] = [null, null];
  const agentDirTex: (WebGLTexture | null)[] = [null, null];
  const agentFbo: (WebGLFramebuffer | null)[] = [null, null];
  const trailTex: (WebGLTexture | null)[] = [null, null];
  const trailFbo: (WebGLFramebuffer | null)[] = [null, null];
  // Touch's eating footprint (file header, "Touch" paragraph) — built lazily,
  // the first time packTouch's eatOn goes true, and freed whenever the trail
  // targets are (they reference the same trailTex attachments). depositFbo[i]
  // = trailTex[i] + footprintTex, a second framebuffer alongside trailFbo[i]
  // rather than a third attachment on it, so the no-Touch deposit path never
  // even binds an MRT framebuffer.
  let footprintTex: WebGLTexture | null = null;
  const depositFbo: (WebGLFramebuffer | null)[] = [null, null];
  // Whether the footprint texture actually holds last step's landings —
  // false right after ensureFootprintTargets first builds it (nothing has
  // landed yet) and whenever a step ran on the plain (non-MRT) trailFbo
  // path, so the diffuse pass's eat term never reads stale or garbage data.
  let footprintFresh = false;
  const FOOT_CLEAR = new Float32Array(4);

  let agentRead = 0;
  // Puts the agents back in screen order every so often — see
  // physarum2Sort.ts (a GPU-cost fix only; the picture doesn't change).
  const sorter = createAgentSorter();
  let trailReadIdx = 0;
  let agentSide = 1;
  let agentCount = 0;
  let trailSideCur = 0;
  let lastFrameTime: number | null = null;
  // The automatic reseed's trigger: a standout, at most once per
  // physarum.ts's refractory.
  let seedTrigger: StandoutTrigger | null = null;
  // How many times a reseed has actually fired; rotates the reseed
  // cluster's centre, same convention as physarum.ts's own seedEpoch.
  let seedEpoch = 0;
  let stepAcc = 0;
  // Steps the dish has run since it was seeded, and its share of GROW_RATE.
  let dishSteps = 0;
  let growShare = 0;
  let usualFrameSec = Infinity;
  // Seconds since the scene was picked, for openLight.
  let openSec = 0;
  let lastFrameMs = -1;
  // A Quality change disposes the running scene and starts it again in the same
  // task, on the same context: that start takes openSec over, so the picture
  // doesn't go dark. Any other start finds null here.
  let restart: { gl: WebGL2RenderingContext; openSec: number } | null = null;
  // The size of the last hit that started a bloom, for probe().
  let seedHitSize = 1;
  const crawlPump = createCrawlPumpState();
  // The slow path's place, the light and the rings (physarum2Path.ts).
  let pathAt = PATH_START;
  let pathLean = 0;
  let inkLight = createInkLight();
  let inkRings = createInkRings();
  const region = new Float32Array(8);
  const ringData = new Float32Array(RING_COUNT * 4);
  const bandsBuf = new Float32Array(NUM_BANDS);

  // Per-strain scratch, resolved fresh every render() call — see the file
  // header's "Uniform budget". Allocated once and reused so a busy render
  // loop never allocates.
  const strainSensorAngle = new Float32Array(SPECIES_COUNT);
  const strainStainDrive = new Float32Array(SPECIES_COUNT);
  const strainSensorDist = new Float32Array(SPECIES_COUNT);
  const strainRotationRad = new Float32Array(SPECIES_COUNT);
  const strainStepDist = new Float32Array(SPECIES_COUNT);
  const strainFeed = new Float32Array(SPECIES_COUNT);
  const strainColor = new Float32Array(SPECIES_COUNT * 3);
  const attRow = new Float32Array(SPECIES_COUNT * SPECIES_COUNT);
  // Touch scratch — see the file header's "Touch" paragraph and
  // physarum2Affinity.ts's packTouch. touchVal is row-major, diagonal always
  // 0 (Touch has no own-strain meaning); touchFeedRows/eatCols are the
  // packed vec4-per-strain arrays the deposit/diffuse programs consume.
  // eatOn gates the whole footprint/MRT path — false (the default scene,
  // and any feed-only table) means it never runs.
  const touchVal = new Float32Array(SPECIES_COUNT * SPECIES_COUNT);
  const touchFeedRows = new Float32Array(16);
  const eatCols = new Float32Array(16);
  let eatOn = false;

  // Phase 3 scene-internal state — see the file header's own paragraph.
  // `population` is the only one with visible bookkeeping (equalPopulation/
  // applyInjection, pure and tested); the rest is GPU orchestration state
  // that never leaves this closure.
  let population: number[] = equalPopulation(SPECIES_COUNT);
  const vigour = new Float32Array(SPECIES_COUNT);
  // Every strain's drive readings as resolveStrains last applied them, Scene
  // defaults included (a band on Sensor range, the beat pulse on Excitability),
  // for probe() — so the panel's live previews move with the music the way
  // the dish does, rather than reading 0 until a source is patched in.
  const liveDrive: StrainDriveValues[] = Array.from({ length: SPECIES_COUNT }, () => ({
    excite: 0,
    sensor: 0,
    turn: 0,
    stain: 0,
    angle: 0,
    life: 0,
  }));
  let lastViewport: Viewport = FULL_VIEWPORT;
  let lastResW = 1;
  let lastResH = 1;
  let pendingInject: { fieldX: number; fieldY: number; strain: number } | null = null;
  let pendingRebalance = false;
  // command("spotlight"): the pair being touched (-1 = none), when the
  // message expires, and each strain's eased visibility the composite reads.
  let spotA = -1;
  let spotB = -1;
  let spotUntilMs = 0;
  const spotVis = new Float32Array(SPECIES_COUNT).fill(1);
  // The beat reseed's one-shot, held the same way (see the `steps > 0` block
  // in render()): drives.fired() consumes its trigger on read, so a frame that
  // owes zero sim steps must not be the one that swallows it. Holds the
  // firing's size (1 while Dose reads Flat), 0 for none.
  let pendingSeed = 0;
  // Territory: a 16x16 downsample of the trail, read back (the census below)
  // at most every TERRITORY_INTERVAL_MS, and only while probe() has been
  // called within the last PROBE_IDLE_MS.
  let territory: number[] = equalPopulation(SPECIES_COUNT);
  let territoryProg: GLProgram | null = null;
  const TERRITORY_SIDE = 16;
  let lastProbeMs = -Infinity;
  let lastTerritoryKickMs = -Infinity;
  const TERRITORY_INTERVAL_MS = 500;
  const PROBE_IDLE_MS = 2000;
  // Headcount: the measured share of agents per strain — POP_FRAG's block
  // fractions, read back every POP_INTERVAL_MS while the panel is open or
  // Switching is on (recruiting needs the shares even with the panel closed).
  let popProg: GLProgram | null = null;
  // Wide on purpose: each output texel serially sums one block of agent
  // texels, so a coarse target leaves the GPU nearly idle behind a few long
  // loops (a multi-ms spike per run). A fine one spreads the same fetches over
  // many fragments; the shares are the same, since populationFromBlocks
  // normalises by the total and texels past the agent grid write 0.
  const POP_SIDE = 128;
  let lastPopKickMs = -Infinity;
  // Bumped by every command() that sets `population` outright (pipette tap,
  // Rebalance); a readback remembers the value it was kicked under, and one
  // kicked before the command is stale — it would overwrite the instant,
  // expected shares with the pre-command agents.
  let popGen = 0;
  let popKickGen = 0;
  const POP_INTERVAL_MS = 250;
  // Auto level (file header): LEVEL_FRAG's block peaks, read back every
  // LEVEL_INTERVAL_MS while the `level` setting is above 0 (on every device —
  // it changes the picture, unlike Territory). levelLog holds each strain's
  // full-level gain as shown (log, gliding toward levelTargetLog at
  // LEVEL_TAU); the setting's blend is applied at upload (levelGain).
  let levelProg: GLProgram | null = null;
  let lastLevelKickMs = -Infinity;
  // The census: Territory, Headcount and Auto level read back as the parts
  // of ONE createPixelReadback, so they share one fence and one drain (its
  // own doc comment says why that matters). A kick takes every part that is
  // due, plus any part past CENSUS_JOIN of its own interval, so parts on the
  // same cadence stay in one readback instead of drifting into two.
  const CENSUS_TERRITORY = 0;
  const CENSUS_POP = 1;
  const CENSUS_LEVEL = 2;
  const census = createPixelReadback([TERRITORY_SIDE, POP_SIDE, LEVEL_SIDE]);
  const CENSUS_JOIN = 0.5;
  const levelLog = new Float32Array(SPECIES_COUNT);
  const levelTargetLog = new Float32Array(SPECIES_COUNT);
  const levelNow = new Float32Array(SPECIES_COUNT).fill(1);
  // Fresh dish (command("fresh")): new agents and a new start-ink trail on
  // the next render().
  let pendingFresh = false;
  // Stain Synergy — remembers which stain was set last (see physarum2Synergy.ts).
  const synergyTracker = createSynergyTracker(STRAINS.map((s) => rgbToHsl(s.color)[0]));
  const strainLifeMul = new Float32Array(SPECIES_COUNT);
  const rawStain = new Array<number>(SPECIES_COUNT).fill(0);
  // The stains as shown (Synergy applied, drive excluded), for probe() — what
  // the Strain Console grabs when a dragged stain starts from what's on screen.
  const shownStain = new Float32Array(SPECIES_COUNT);
  let harmonyIdx = 0;

  function makeAgentTexture(gl: WebGL2RenderingContext, side: number, data: Uint8Array): WebGLTexture | null {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, side, side, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  /** LINEAR — the composite and the sensors both tap between texels — and
   *  REPEAT, because the field is a torus (see physarum.ts's file header). */
  function makeTrailTexture(gl: WebGL2RenderingContext, side: number, data: Uint8Array): WebGLTexture | null {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, side, side, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    return tex;
  }

  /** Frees the footprint texture and both depositFbo MRT framebuffers —
   *  called whenever the trail textures they're attached to are about to be
   *  freed/resized, and from dispose(). Safe to call when nothing was ever
   *  built (every field is already null). */
  function freeFootprintTargets(gl: WebGL2RenderingContext): void {
    for (let i = 0; i < 2; i++) {
      if (depositFbo[i]) gl.deleteFramebuffer(depositFbo[i]);
      depositFbo[i] = null;
    }
    if (footprintTex) gl.deleteTexture(footprintTex);
    footprintTex = null;
    footprintFresh = false;
  }

  function freeTrailTargets(gl: WebGL2RenderingContext): void {
    freeFootprintTargets(gl); // depositFbo's attachments reference trailTex
    for (let i = 0; i < 2; i++) {
      if (trailFbo[i]) gl.deleteFramebuffer(trailFbo[i]);
      if (trailTex[i]) gl.deleteTexture(trailTex[i]);
      trailFbo[i] = null;
      trailTex[i] = null;
    }
  }

  /** Lazily builds the footprint texture and the two depositFbo MRT
   *  framebuffers (trailTex[i] + footprintTex) the first time Touch's
   *  eating actually needs them (render() calls this only while packTouch
   *  said `eatOn`) — see the file header's "Touch" paragraph. A no-op once
   *  built; freeFootprintTargets/freeTrailTargets are what force a rebuild
   *  (a trail resize invalidates the attachment). */
  function ensureFootprintTargets(gl: WebGL2RenderingContext): void {
    if (footprintTex && depositFbo[0] && depositFbo[1]) return;
    footprintTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, footprintTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, trailSideCur, trailSideCur, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
    for (let i = 0; i < 2; i++) {
      const f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, trailTex[i], 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, footprintTex, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      if (status !== gl.FRAMEBUFFER_COMPLETE) {
        throw new Error(`physarum2: deposit MRT framebuffer incomplete (0x${status.toString(16)})`);
      }
      depositFbo[i] = f;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** A fresh dish's trail — Start ink's random fill (fillStartInk) at the
   *  setting's current value. */
  function startInkData(side: number): Uint8Array {
    const buf = new Uint8Array(side * side * 4);
    fillStartInk(buf, SPECIES_COUNT, resolveSceneSetting(ID, settingFor("startInk")), (Math.random() * 4294967296) >>> 0);
    return buf;
  }

  /** Fresh dish: every agent reseeded exactly as init() seeds them (equal
   *  shares, random place and heading) and the trail refilled with Start ink,
   *  written over the textures the next step reads. */
  function freshDish(gl: WebGL2RenderingContext): void {
    const seed = seedAgents(agentSide);
    gl.bindTexture(gl.TEXTURE_2D, agentPosTex[agentRead]);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, agentSide, agentSide, gl.RGBA, gl.UNSIGNED_BYTE, seed.pos);
    gl.bindTexture(gl.TEXTURE_2D, agentDirTex[agentRead]);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, agentSide, agentSide, gl.RGBA, gl.UNSIGNED_BYTE, seed.dir);
    gl.bindTexture(gl.TEXTURE_2D, trailTex[trailReadIdx]);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, trailSideCur, trailSideCur, gl.RGBA, gl.UNSIGNED_BYTE, startInkData(trailSideCur));
    gl.bindTexture(gl.TEXTURE_2D, null);
    footprintFresh = false;
    dishSteps = 0;
    growShare = 0;
    usualFrameSec = Infinity;
  }

  /** Rebuilds the trail map, and refills it with Start ink, only when its
   *  size actually changes — physarum.ts's own ensureTrailTargets. */
  function ensureTrailTargets(gl: WebGL2RenderingContext): void {
    const maxSide = Math.min(TRAIL_SIDE_CAP, Math.max(gl.drawingBufferWidth, gl.drawingBufferHeight));
    const side = physarum2TrailSide(agentCount, maxSide);
    if (side === trailSideCur && trailFbo[0] && trailFbo[1]) return;
    freeTrailTargets(gl);
    trailSideCur = side;
    const ink = startInkData(side);
    for (let i = 0; i < 2; i++) {
      trailTex[i] = makeTrailTexture(gl, side, ink);
      const f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, trailTex[i], 0);
      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      if (status !== gl.FRAMEBUFFER_COMPLETE) {
        throw new Error(`physarum2: trail framebuffer incomplete (0x${status.toString(16)})`);
      }
      trailFbo[i] = f;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    trailReadIdx = 0;
  }

  /** Hands a landed census to its readers: Territory's shares, the
   *  Headcount (unless a command set `population` outright after that
   *  readback was kicked — see popGen) and Auto level's target gains. Called
   *  at the top of render(), before the frame's sim steps are queued: the
   *  drain is a synchronous round trip that waits for whatever the GPU
   *  process has queued ahead of it (createPixelReadback). */
  function drainCensus(gl: WebGL2RenderingContext): void {
    const done = census.poll(gl);
    if (!done) return;
    const terr = done[CENSUS_TERRITORY];
    if (terr) territory = classifyTerritory(terr, TERRITORY_SIDE * TERRITORY_SIDE, SPECIES_COUNT);
    const pop = done[CENSUS_POP];
    if (pop) {
      if (popKickGen === popGen) population = populationFromBlocks(pop, POP_SIDE * POP_SIDE, SPECIES_COUNT);
      // A stale result is dropped; let the next kick take a fresh read.
      else lastPopKickMs = -Infinity;
    }
    const lvl = done[CENSUS_LEVEL];
    if (lvl) {
      const gains = levelGainsFull(levelPeaks(lvl, LEVEL_SIDE * LEVEL_SIDE, SPECIES_COUNT));
      for (let k = 0; k < SPECIES_COUNT; k++) levelTargetLog[k] = Math.log(gains[k]!);
    }
  }

  /** Kicks off the next census, once nothing is in flight and any part is
   *  due, using the freshest trail and agents this frame produced:
   *  - Territory every TERRITORY_INTERVAL_MS, only while probe() has been
   *    called within PROBE_IDLE_MS (the panel is showing it);
   *  - Headcount every POP_INTERVAL_MS while the panel is open (probe()) or
   *    Switching is on — recruiting reads the shares every step, panel or
   *    not — but never while a command's one-shot hasn't reached the agents
   *    yet (a zero-step frame: reading now would measure the pre-command
   *    population);
   *  - Auto level every LEVEL_INTERVAL_MS while `level` is above 0, on every
   *    device, since it changes the picture.
   *  A part that isn't due yet still joins once past CENSUS_JOIN of its own
   *  interval (see the census's comment). */
  function kickCensus(gl: WebGL2RenderingContext, nowMs: number, recruiting: boolean, level: number): void {
    if (census.busy || !quadVao) return;
    const probed = nowMs - lastProbeMs <= PROBE_IDLE_MS;
    const terrOk = probed && !!territoryProg && trailSideCur > 0;
    const popOk = (recruiting || probed) && !pendingInject && !pendingRebalance && !!popProg;
    const levelOk = level > 0 && !!levelProg && trailSideCur > 0;
    const terrAge = (nowMs - lastTerritoryKickMs) / TERRITORY_INTERVAL_MS;
    const popAge = (nowMs - lastPopKickMs) / POP_INTERVAL_MS;
    const levelAge = (nowMs - lastLevelKickMs) / LEVEL_INTERVAL_MS;
    const due = (terrOk && terrAge >= 1) || (popOk && popAge >= 1) || (levelOk && levelAge >= 1);
    if (!due) return;
    const quad = quadVao;
    let drawTerritory: (() => void) | null = null;
    let drawPop: (() => void) | null = null;
    let drawLevel: (() => void) | null = null;
    if (terrOk && terrAge >= CENSUS_JOIN) {
      lastTerritoryKickMs = nowMs;
      const prog = territoryProg!;
      const block = Math.max(1, Math.floor(trailSideCur / TERRITORY_SIDE));
      drawTerritory = () => {
        prog.use();
        prog.setF("uTrailSide", trailSideCur);
        prog.setF("uBlock", block);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, trailTex[trailReadIdx]);
        prog.setI("uTrail", 0);
        drawFullscreenQuad(gl, quad);
      };
    }
    if (popOk && popAge >= CENSUS_JOIN) {
      lastPopKickMs = nowMs;
      popKickGen = popGen;
      const prog = popProg!;
      const block = Math.max(1, Math.ceil(agentSide / POP_SIDE));
      drawPop = () => {
        prog.use();
        prog.setF("uAgentSide", agentSide);
        prog.setF("uBlock", block);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, agentDirTex[agentRead]);
        prog.setI("uAgentDir", 0);
        drawFullscreenQuad(gl, quad);
      };
    }
    if (levelOk && levelAge >= CENSUS_JOIN) {
      lastLevelKickMs = nowMs;
      const prog = levelProg!;
      const block = Math.max(1, Math.ceil(trailSideCur / LEVEL_SIDE));
      drawLevel = () => {
        prog.use();
        prog.setF("uTrailSide", trailSideCur);
        prog.setF("uBlock", block);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, trailTex[trailReadIdx]);
        prog.setI("uTrail", 0);
        drawFullscreenQuad(gl, quad);
      };
    }
    census.begin(gl, [drawTerritory, drawPop, drawLevel]);
  }

  /** Auto level's glide: eases each strain's shown gain toward the target
   *  the last census set. levelNow is what the composite uploads — exactly 1
   *  per strain at level 0. */
  function glideLevel(dt: number, level: number): void {
    const a = 1 - Math.exp(-dt / LEVEL_TAU);
    for (let k = 0; k < SPECIES_COUNT; k++) {
      levelLog[k] = levelLog[k]! + (levelTargetLog[k]! - levelLog[k]!) * a;
      levelNow[k] = levelGain(Math.exp(levelLog[k]!), level);
    }
  }

  /** Resolves every per-strain setting for this frame into the scratch
   *  arrays above — see the file header's "Uniform budget". Pure JS: reads
   *  `resolveSceneSetting` (so a dev pin/override still applies even though
   *  these bypass uploadCommonUniforms) and `drives.value(key, sceneDefault,
   *  rest?)` (the JS twin of the generated `<key>Drive(sceneDefault)` GLSL
   *  helper — see drives.ts's header), one strain at a time. */
  function resolveStrains(dt: number, frame: FeatureFrame, anim: { low: number; mid: number; high: number; beatPulse: number }, drives: Parameters<Scene["render"]>[5]): void {
    const d = drives ?? PASSTHROUGH_DRIVES;
    const rivalry = resolveSceneSetting(ID, settingFor("rivalry"));
    for (let k = 0; k < SPECIES_COUNT; k++) {
      const bandDefault = k === 0 ? anim.low : k === 1 ? anim.mid : k === 2 ? anim.high : levelOf(frame);
      const raw: StrainRawValues = {
        excite: resolveSceneSetting(ID, exciteSettings[k]!),
        sensor: resolveSceneSetting(ID, sensorSettings[k]!),
        turn: resolveSceneSetting(ID, turnSettings[k]!),
        stain: resolveSceneSetting(ID, stainSettings[k]!),
        angle: resolveSceneSetting(ID, angleSettings[k]!),
        life: resolveSceneSetting(ID, lifeSettings[k]!),
      };
      rawStain[k] = raw.stain;
      // Each sceneDefault is the reading that control's own default equals —
      // the strain's band, times the jack's own gain — so a stale stored
      // "scene" preference, or PASSTHROUGH_DRIVES (no engine at all), behaves
      // exactly like the default. Every coupling here is identity at 0.
      const motionDefault = bandDefault * MOTION_JACK_GAIN;
      const drive: StrainDriveValues = {
        excite: d.value(exciteSettings[k]!.key, anim.beatPulse),
        sensor: d.value(sensorSettings[k]!.key, motionDefault),
        turn: d.value(turnSettings[k]!.key, motionDefault),
        stain: d.value(stainSettings[k]!.key, bandDefault * STAIN_JACK_GAIN),
        angle: d.value(angleSettings[k]!.key, motionDefault),
        life: d.value(lifeSettings[k]!.key, motionDefault),
      };
      // What probe() reports as the strain's vigour: how loud its own band is.
      vigour[k] = bandDefault;
      liveDrive[k] = drive;
      const eff = resolveStrainEffective(k, raw, drive);
      strainSensorAngle[k] = eff.sensorAngleRad;
      strainLifeMul[k] = eff.decayMul;
      strainSensorDist[k] = eff.sensorDist;
      strainRotationRad[k] = eff.rotationRad;
      strainStepDist[k] = eff.stepDist;
      strainFeed[k] = eff.feed;
      strainStainDrive[k] = eff.stainShift - raw.stain;

      for (let j = 0; j < SPECIES_COUNT; j++) {
        attRow[k * SPECIES_COUNT + j] = smellWeight(resolveSceneSetting(ID, attSpecAt(k, j)), k, j, rivalry);
        touchVal[k * SPECIES_COUNT + j] = k === j ? 0 : resolveSceneSetting(ID, touchSpecAt(k, j)!);
      }
    }
    // Stain Synergy: the stored stains pulled toward the nearest harmony. At
    // Synergy 0 the shift comes back exactly as stored, so the colour below is
    // bit-identical to `eff.color`. The drive's own (band-driven) term rides on
    // top of the pulled stain, as it always rode on the stored one.
    const synergy = resolveSceneSetting(ID, settingFor("synergy"));
    const pulled = synergyTracker.update(rawStain, synergy, dt);
    harmonyIdx = pulled.harmony;
    for (let k = 0; k < SPECIES_COUNT; k++) {
      shownStain[k] = pulled.shift[k]!;
      const color = hueRotateRGB(STRAINS[k]!.color, pulled.shift[k]! + strainStainDrive[k]!);
      strainColor[k * 3] = color[0];
      strainColor[k * 3 + 1] = color[1];
      strainColor[k * 3 + 2] = color[2];
    }
    eatOn = packTouch(touchVal, SPECIES_COUNT, touchFeedRows, eatCols);
  }

  return {
    ...card,

    init(ctx: SceneContext) {
      const { gl } = ctx;
      diffuseProg = createProgram(gl, DIFFUSE_FRAG);
      simProg = createProgram(gl, SIM_FRAG);
      depositProg = createProgram(gl, depositFragSrc(false), depositVertSrc(false));
      depositProgMrt = createProgram(gl, depositFragSrc(true), depositVertSrc(true));
      compositeProg = createProgram(gl, COMPOSITE_FRAG);
      territoryProg = createProgram(gl, TERRITORY_FRAG);
      popProg = createProgram(gl, POP_FRAG);
      levelProg = createProgram(gl, LEVEL_FRAG);
      quadVao = createFullscreenQuad(gl);
      // No vertex attributes at all — every agent is addressed by
      // gl_VertexID — so this draws from an empty VAO rather than the
      // quad's 3-vertex buffer.
      depositVao = gl.createVertexArray();

      agentCount = Math.max(1, Math.floor(ctx.quality.maxParticles * AGENT_MULTIPLIER));
      agentSide = grainTextureSide(agentCount);
      const seed = seedAgents(agentSide);
      for (let i = 0; i < 2; i++) {
        agentPosTex[i] = makeAgentTexture(gl, agentSide, seed.pos);
        agentDirTex[i] = makeAgentTexture(gl, agentSide, seed.dir);
        const f = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, f);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, agentPosTex[i], 0);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, agentDirTex[i], 0);
        gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
        const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        if (status !== gl.FRAMEBUFFER_COMPLETE) {
          throw new Error(`physarum2: agent framebuffer incomplete (0x${status.toString(16)})`);
        }
        agentFbo[i] = f;
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);

      trailSideCur = 0;
      ensureTrailTargets(gl);

      agentRead = 0;
      sorter.reset();
      lastFrameTime = null;
      seedTrigger = createStandoutTrigger(SEED_RISE_REFRACTORY_SEC);
      seedEpoch = 0;
      stepAcc = 0;
      seedHitSize = 1;
      dishSteps = 0;
      growShare = 0;
      usualFrameSec = Infinity;
      openSec = restart?.gl === gl ? restart.openSec : 0;
      restart = null;
      lastFrameMs = -1;
      crawlPump.vel = 0;
      pathAt = PATH_START;
      pathLean = 0;
      inkLight = createInkLight();
      inkRings = createInkRings();

      // Phase 3 state — see the file header. The territory and headcount
      // readback targets (createPixelReadback) are created lazily the first
      // time one is actually kicked off; dispose() frees them, so a fresh
      // init() never needs to free a previous run's own.
      population = equalPopulation(SPECIES_COUNT);
      territory = new Array(SPECIES_COUNT).fill(0);
      pendingInject = null;
      pendingRebalance = false;
      pendingSeed = 0;
      popGen = 0;
      popKickGen = 0;
      lastProbeMs = -Infinity;
      lastTerritoryKickMs = -Infinity;
      lastPopKickMs = -Infinity;
      lastLevelKickMs = -Infinity;
      levelLog.fill(0);
      levelTargetLog.fill(0);
      levelNow.fill(1);
      pendingFresh = false;
      lastViewport = FULL_VIEWPORT;
      lastResW = gl.drawingBufferWidth || 1;
      lastResH = gl.drawingBufferHeight || 1;
    },

    render(ctx, frame, viewport, palette, anim, drives = PASSTHROUGH_DRIVES) {
      if (!diffuseProg || !simProg || !depositProg || !depositProgMrt || !compositeProg) return;
      if (!quadVao || !depositVao || !seedTrigger) return;
      const { gl } = ctx;
      ensureTrailTargets(gl);
      if (pendingFresh) {
        pendingFresh = false;
        freshDish(gl);
      }
      // Before any of this frame's steps are queued — see drainCensus.
      drainCensus(gl);

      // Cached for command("inject") (screenToFieldUv), which can be called
      // between render()s from a UI click, well outside this function's own
      // scope — see the file header's command("inject") paragraph.
      lastViewport = viewport;
      lastResW = gl.drawingBufferWidth;
      lastResH = gl.drawingBufferHeight;

      // See physarum.ts's file header for why frame.time and not anim.dtSec.
      const dt = lastFrameTime === null ? 1 / 60 : Math.max(0, Math.min(0.05, frame.time - lastFrameTime));
      lastFrameTime = frame.time;

      // The trigger steps every frame so its learned floor/peak keep running
      // whatever drive Dose is patched to; drives.value() is the beat pulse
      // by default, or the patched source's envelope (a hit, a grid tick, a
      // level, a drawn line). seedEpoch rotates the reseed cluster's centre,
      // so every fire lands somewhere new.
      const seedSize = stepStandoutHit(
        seedTrigger,
        dt,
        drives.value("seed", anim.beatPulse),
        standoutThreshold(drives, "seed"),
        drives.readout("seed") ?? "flat",
      );
      // The panel draws the line a climb has to reach, and a dot for each
      // colony started (settingMarks.ts); no line while the threshold is off.
      publishSettingMarks(
        ID,
        "seed",
        { lines: standoutLine(seedTrigger.detector, "reach to start a colony"), reactionLabel: "colony started" },
        seedSize,
      );
      if (seedSize > 0) {
        seedEpoch++;
        pendingSeed = seedSize;
        seedHitSize = seedSize;
      }

      resolveStrains(dt, frame, anim, drives);
      // Lazily build the footprint/MRT targets the first time Touch's
      // eating actually needs them — see the file header's "Touch"
      // paragraph and ensureFootprintTargets's own doc comment.
      if (eatOn) ensureFootprintTargets(gl);
      // Stable for this whole frame's step loop: eatOn only changes on the
      // next resolveStrains() call, and footprintTex is never freed mid-loop
      // (only on a trail resize or dispose) — so the deposit program and
      // its target framebuffer are picked once here, not per step.
      const mrt = eatOn && footprintTex !== null;
      const depositActive = mrt ? depositProgMrt : depositProg;

      // Crawl speed (base) + Speed boost (level, rest 0 unplugged) + Speed
      // pump (its own accelerate-then-coast velocity, advanced first so this
      // frame's push already counts) — see crawlStepRate. Read in JS: the
      // stepper is fixed-rate, not a GLSL uniform.
      const d = drives ?? PASSTHROUGH_DRIVES;
      const pumpSpec = settingFor("speedPump");
      advanceCrawlPump(crawlPump, dt, d.value(pumpSpec.key, anim.song.kickPulse), resolveSceneSetting(ID, pumpSpec));
      const boostSpec = settingFor("speedBoost");
      const stepRate = crawlStepRate({
        speed: resolveSceneSetting(ID, settingFor("speed")),
        boost: resolveSceneSetting(ID, boostSpec),
        level: d.value(boostSpec.key, levelOf(frame)),
        pumpVel: crawlPump.vel,
      });
      const travel = resolveSceneSetting(ID, settingFor("travel"));
      pathAt = advancePath(pathAt, dt, {
        bpm: anim.tempoBpm,
        lock: anim.tempoLock,
        loud: levelOf(frame),
      });
      pathLean = advanceLean(pathLean, dt, d.value("travel", anim.sectionIntensity, PATH_LEAN_REST), levelOf(frame));
      const place = pathAt + pathLean;
      const net = pathNet(place, travel, resolveSceneSetting(ID, settingFor("wander")), resolveSceneSetting(ID, settingFor("scale")));

      // The page's clock, not the music's: that one can stand still.
      const nowMs = performance.now();
      const frameSec = lastFrameMs < 0 ? 0 : (nowMs - lastFrameMs) / 1000;
      lastFrameMs = nowMs;
      openSec += Math.min(OPEN_FRAME_MAX_SEC, frameSec);
      // Never under the target: one short gap would make every later frame late.
      if (frameSec > 0) usualFrameSec = Math.max(targetFrameIntervalMs(ctx.quality.preset) / 1000, Math.min(usualFrameSec, frameSec));
      growShare = growBoost(growShare, frameSec, usualFrameSec);
      const growRate = dishSteps < GROW_STEPS ? Math.max(0, GROW_RATE - stepRate) * growShare : 0;
      const { steps, acc } = stepAccumulator(stepAcc, dt, stepRate + growRate);
      stepAcc = acc;
      dishSteps += steps;

      gl.disable(gl.BLEND);

      // Every uniform below is identical across every step this frame runs
      // — nothing here is scaled by dt (see the file header) — so each
      // program's settings/frame/anim upload and sampler-unit bindings
      // happen once, outside the step loop; only uNoiseSeed/uSeedFresh vary
      // per step, set fresh inside it.
      diffuseProg.use();
      uploadCommonUniforms(diffuseProg, ctx, frame, viewport, palette, anim, ID, NON_ITEM_SETTINGS, bandsBuf, drives);
      diffuseProg.setF("uTrailSide", trailSideCur);
      diffuseProg.setV4v("uEatCol", eatCols);
      diffuseProg.setV4("uLifeMul", strainLifeMul[0]!, strainLifeMul[1]!, strainLifeMul[2]!, strainLifeMul[3]!);
      diffuseProg.setI("uTrailIn", 0);
      diffuseProg.setI("uFootprint", 1);

      simProg.use();
      uploadCommonUniforms(simProg, ctx, frame, viewport, palette, anim, ID, NON_ITEM_SETTINGS, bandsBuf, drives);
      simProg.setF("uSeedEpoch", seedEpoch);
      for (let k = 0; k < SPECIES_COUNT; k++) {
        simProg.setV4(`uSpecies[${k}]`, strainSensorAngle[k]!, strainSensorDist[k]!, strainRotationRad[k]!, strainStepDist[k]!);
        simProg.setV4(
          `uAttractRow[${k}]`,
          attRow[k * SPECIES_COUNT]!,
          attRow[k * SPECIES_COUNT + 1]!,
          attRow[k * SPECIES_COUNT + 2]!,
          attRow[k * SPECIES_COUNT + 3]!,
        );
      }
      simProg.setF("uAgentSide", agentSide);
      simProg.setF("uWanderNow", net.wander);
      simProg.setF("uScaleNow", net.scale);
      simProg.setV4("uPop", population[0]!, population[1]!, population[2]!, population[3]!);
      // Phase 3's one-shots (constant across every step this frame runs;
      // only uInjectFresh/uRebalanceFresh below vary, gated to the frame's
      // first step) — see the file header's command() paragraphs.
      simProg.setF("uInjectX", pendingInject ? pendingInject.fieldX : 0);
      simProg.setF("uInjectY", pendingInject ? pendingInject.fieldY : 0);
      simProg.setF("uInjectStrain", pendingInject ? pendingInject.strain : 0);
      simProg.setI("uAgentPos", 0);
      simProg.setI("uAgentDir", 1);
      simProg.setI("uTrail", 2);

      depositActive.use();
      uploadCommonUniforms(depositActive, ctx, frame, viewport, palette, anim, ID, NON_ITEM_SETTINGS, bandsBuf, drives);
      depositActive.setF("uAgentSide", agentSide);
      depositActive.setV4("uStrainFeed", strainFeed[0]!, strainFeed[1]!, strainFeed[2]!, strainFeed[3]!);
      depositActive.setV4v("uTouchFeedRow", touchFeedRows);
      depositActive.setI("uAgentPos", 0);
      depositActive.setI("uAgentDir", 1);

      // This frame's share of the agent re-sort, ahead of the steps it
      // speeds up; when one lands, the sorted agents are in the other half.
      const sortTarget = { posTex: agentPosTex[agentRead]!, dirTex: agentDirTex[agentRead]!, dstFbo: agentFbo[1 - agentRead]!, side: agentSide };
      if (sorter.advance(gl, sortTarget, quadVao, steps)) agentRead = 1 - agentRead;

      for (let step = 0; step < steps; step++) {
        const trailWrite = 1 - trailReadIdx;
        const agentWrite = 1 - agentRead;

        // 1. Diffuse/decay: trailRead -> trailWrite.
        gl.bindFramebuffer(gl.FRAMEBUFFER, trailFbo[trailWrite]);
        gl.viewport(0, 0, trailSideCur, trailSideCur);
        diffuseProg.use();
        diffuseProg.setF("uNoiseSeed", Math.random() * 100);
        diffuseProg.setF("uEatOn", footprintFresh ? 1 : 0);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, trailTex[trailReadIdx]);
        // Placeholder bind when there's nothing fresh to eat against — keeps
        // a valid texture on the sampler (avoids a "no texture bound"
        // warning) without ever reading stale data, since uEatOn gates the
        // GLSL read. trailTex[read] is never the framebuffer this pass
        // writes to. The sim pass right below rebinds unit 1 to agentDir, so
        // the footprint is never left bound during the MRT deposit.
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, footprintFresh ? footprintTex : trailTex[trailReadIdx]);
        drawFullscreenQuad(gl, quadVao);

        // 2. Sim: agentRead -> agentWrite, sensing the trail diffuse just
        //    wrote.
        gl.bindFramebuffer(gl.FRAMEBUFFER, agentFbo[agentWrite]);
        gl.viewport(0, 0, agentSide, agentSide);
        simProg.use();
        simProg.setF("uSeedFresh", step === 0 ? pendingSeed : 0);
        simProg.setF("uInjectFresh", step === 0 && pendingInject ? 1 : 0);
        simProg.setF("uRebalanceFresh", step === 0 && pendingRebalance ? 1 : 0);
        simProg.setF("uNoiseSeed", Math.random() * 100);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, agentPosTex[agentRead]);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, agentDirTex[agentRead]);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, trailTex[trailWrite]);
        drawFullscreenQuad(gl, quadVao);

        // 3. Deposit: additive points from the agent state sim just wrote,
        //    into the same trail write target diffuse just produced — never
        //    blurred in the step it's laid (see the file header). While
        //    Touch is eating, this also writes the footprint MRT attachment
        //    (depositFbo instead of trailFbo) so next step's diffuse can
        //    read this step's landing counts.
        gl.bindFramebuffer(gl.FRAMEBUFFER, mrt ? depositFbo[trailWrite] : trailFbo[trailWrite]);
        gl.viewport(0, 0, trailSideCur, trailSideCur);
        if (mrt) gl.clearBufferfv(gl.COLOR, 1, FOOT_CLEAR); // the footprint only; the trail (buffer 0) is untouched
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        depositActive.use();
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, agentPosTex[agentWrite]);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, agentDirTex[agentWrite]);
        gl.bindVertexArray(depositVao);
        gl.drawArrays(gl.POINTS, 0, agentCount);
        gl.bindVertexArray(null);
        gl.disable(gl.BLEND);
        footprintFresh = mrt;

        agentRead = agentWrite;
        trailReadIdx = trailWrite;
      }

      // A one-shot (pipette dose, Rebalance, beat reseed) only actually
      // reaches the GPU on the frame's first SIM step (above) — if this frame
      // owed zero steps (sim paused, or Crawl speed very low), keep it pending
      // rather than dropping it silently; it fires on the first frame that
      // actually runs a step.
      if (steps > 0) {
        pendingInject = null;
        pendingRebalance = false;
        pendingSeed = 0;
      }

      // The census (Territory, Headcount, Auto level): maybe kick off the
      // next one from the freshest trail this frame produced — see
      // kickCensus. Never affects the uniforms/bindings the composite pass
      // below sets up itself.
      const level = resolveSceneSetting(ID, settingFor("level"));
      kickCensus(gl, nowMs, resolveSceneSetting(ID, settingFor("switching")) > 0, level);
      glideLevel(dt, level);

      // 4. Composite to the default framebuffer — always, even when this
      //    frame owed zero steps (the picture just doesn't advance).
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      compositeProg.use();
      uploadCommonUniforms(compositeProg, ctx, frame, viewport, palette, anim, ID, NON_ITEM_SETTINGS, bandsBuf, drives);
      compositeProg.setF("uTrailTexel", 1 / trailSideCur);
      compositeProg.setF("uOpen", openLight(openSec));
      const hit = d.value("flash", anim.beatPulse);
      const flash = resolveSceneSetting(ID, settingFor("flash"));
      advanceInkLight(inkLight, dt, d.value("glow", levelOf(frame), 1), hit, flash);
      litRegion(place, travel, roomAspectJs(lastResW, lastResH, viewport), region);
      advanceInkRings(inkRings, dt, hit, region, ringData);
      for (let i = 0; i < RING_COUNT; i++) {
        compositeProg.setV4(`uRings[${i}]`, ringData[i * 4]!, ringData[i * 4 + 1]!, ringData[i * 4 + 2]!, ringData[i * 4 + 3]! * flash);
      }
      for (let i = 0; i < 2; i++) compositeProg.setV4(`uRegion[${i}]`, region[i * 4]!, region[i * 4 + 1]!, region[i * 4 + 2]!, 0);
      compositeProg.setF("uLight", brightnessLight(resolveSceneSetting(ID, settingFor("glow"))) * loudLight(inkLight));
      compositeProg.setF("uAlone", lineAlone(inkLight));
      compositeProg.setF("uBeat", inkLight.beat * flash);
      compositeProg.setF("uDrift", ((place * 3) % 1) * TWO_PI);
      compositeProg.setV4("uLevelGain", levelNow[0]!, levelNow[1]!, levelNow[2]!, levelNow[3]!);
      // Spotlight: ease each strain toward dim or full by the real frame dt,
      // then hand the composite the four visibilities.
      const spotLive = spotA >= 0 && nowMs < spotUntilMs;
      for (let k = 0; k < SPECIES_COUNT; k++) {
        const target = spotLive && k !== spotA && k !== spotB ? SPOT_DIM : 1;
        spotVis[k] = easeSpot(spotVis[k]!, target, dt * 1000);
      }
      compositeProg.setV4("uStrainVis", spotVis[0]!, spotVis[1]!, spotVis[2]!, spotVis[3]!);
      for (let k = 0; k < SPECIES_COUNT; k++) {
        compositeProg.setV3v(`uStrainColor[${k}]`, strainColor.subarray(k * 3, k * 3 + 3));
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, trailTex[trailReadIdx]);
      compositeProg.setI("uTrail", 0);
      drawFullscreenQuad(gl, quadVao);

      // 5. The gallery renders every scene into one shared context each
      //    tick — must not leak blend state or a bound texture onto the
      //    next tile.
      gl.disable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ZERO);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      for (let unit = 2; unit >= 0; unit--) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, null);
      }
    },

    // Phase 3 — phone-local only, never called for the TV (see scene.ts's
    // own doc comment on probe/command). Both are cheap: probe() just reads
    // already-resolved JS state, and command() only ever queues a flag for
    // render()'s next call to pick up.
    probe(): Record<string, number> | null {
      lastProbeMs = performance.now();
      const out: Record<string, number> = {};
      for (let k = 0; k < SPECIES_COUNT; k++) {
        out[`pop${k}`] = population[k]!;
        out[`terr${k}`] = territory[k]!;
        out[`vig${k}`] = vigour[k]!;
        out[`level${k}`] = levelNow[k]!;
        const dr = liveDrive[k]!;
        for (const p of Object.keys(dr) as (keyof StrainDriveValues)[]) out[`drive_${p}${k}`] = dr[p];
      }
      // The automatic beat reseed, for the Affinity pads' own cultures to
      // mirror (pairPads.ts): the counter steps once per reseed, with the
      // strain that jumped, the share of it moved (Dose times the hit's
      // size) and the bloom's radius (doseRadius), both as resolved (Auto
      // included), not as stored.
      // Synergy: each stain as shown (the set shift pulled toward the
      // harmony, in turns, wrapped to the Stain slider's -0.5..0.5) and which
      // harmony (an index into physarum2Synergy.ts's HARMONIES) — the Strain
      // Console starts a dragged stain from what is on screen.
      for (let k = 0; k < SPECIES_COUNT; k++) out[`shownStain${k}`] = wrapTurn(shownStain[k]!);
      out.harmony = harmonyIdx;
      out.seedEpoch = seedEpoch;
      out.seedStrain = seedEpoch % SPECIES_COUNT;
      const seedDose = resolveSceneSetting(ID, settingFor("seed")) * seedHitSize;
      out.seedDose = seedDose;
      out.seedRadius = doseRadius(seedDose);
      return out;
    },

    command(name: string, args: Record<string, number>): void {
      if (name === "inject") {
        const strain = Math.max(0, Math.min(SPECIES_COUNT - 1, Math.round(args.strain ?? 0)));
        const x = clamp01(args.x ?? 0.5);
        const y = clamp01(args.y ?? 0.5);
        const field = screenToFieldUv({ x, y }, lastViewport, lastResW, lastResH);
        pendingInject = { fieldX: field.x, fieldY: field.y, strain };
        // The dose is this setting's plain stored amount — no drive; see the
        // file header and the "seed" setting's own comment above.
        const dose = resolveSceneSetting(ID, settingFor("seed")) * PIPETTE_SHARE;
        population = applyInjection(population, strain, dose);
        popGen++;
      } else if (name === "rebalance") {
        pendingRebalance = true;
        population = equalPopulation(SPECIES_COUNT);
        popGen++;
      } else if (name === "fresh") {
        // A fresh dish replaces the agents outright, so any queued one-shot
        // aimed at the old ones is moot.
        pendingFresh = true;
        pendingInject = null;
        pendingRebalance = false;
        population = equalPopulation(SPECIES_COUNT);
        popGen++;
      } else if (name === "spotlight") {
        const a = Math.round(args.a ?? -1);
        if (a < 0) {
          spotA = -1;
          spotB = -1;
          spotUntilMs = 0;
        } else {
          spotA = Math.min(SPECIES_COUNT - 1, a);
          spotB = Math.max(-1, Math.min(SPECIES_COUNT - 1, Math.round(args.b ?? -1)));
          spotUntilMs = performance.now() + SPOT_HOLD_MS;
        }
      }
    },

    dispose(ctx: SceneContext) {
      const { gl } = ctx;
      restart = { gl, openSec };
      queueMicrotask(() => {
        restart = null;
      });
      diffuseProg?.dispose();
      simProg?.dispose();
      depositProg?.dispose();
      depositProgMrt?.dispose();
      compositeProg?.dispose();
      territoryProg?.dispose();
      popProg?.dispose();
      levelProg?.dispose();
      if (quadVao) gl.deleteVertexArray(quadVao);
      if (depositVao) gl.deleteVertexArray(depositVao);
      for (let i = 0; i < 2; i++) {
        if (agentFbo[i]) gl.deleteFramebuffer(agentFbo[i]);
        if (agentPosTex[i]) gl.deleteTexture(agentPosTex[i]);
        if (agentDirTex[i]) gl.deleteTexture(agentDirTex[i]);
        agentFbo[i] = null;
        agentPosTex[i] = null;
        agentDirTex[i] = null;
      }
      freeTrailTargets(gl);
      census.dispose(gl);
      sorter.dispose(gl);
      diffuseProg = null;
      simProg = null;
      depositProg = null;
      depositProgMrt = null;
      compositeProg = null;
      territoryProg = null;
      popProg = null;
      levelProg = null;
      quadVao = null;
      depositVao = null;
      lastFrameTime = null;
      seedTrigger = null;
      seedEpoch = 0;
      stepAcc = 0;
      crawlPump.vel = 0;
      trailSideCur = 0;
      pendingInject = null;
      pendingRebalance = false;
      pendingSeed = 0;
      spotA = -1;
      spotB = -1;
      spotUntilMs = 0;
      spotVis.fill(1);
      popGen = 0;
      popKickGen = 0;
      pendingFresh = false;
    },
  };
}

export const physarum2Scene = createPhysarum2Scene();
