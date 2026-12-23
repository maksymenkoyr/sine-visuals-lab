// Swarm ("Entropic Collapse") -- a few hundred particles, each with a position
// and a phase, drawn as a graph of thin additive lines between near
// neighbours on black. Quiet music leaves them an open net across the frame;
// loud music pulls them into one body: a bright mesh of in-step particles
// inside a coloured rim of out-of-step ones, with a few free particles webbing
// the space around it. Colour follows crowding (collectEdges). The physics is
// swarmSim.ts (pure, tested in tests/swarmSim.test.ts); glsl.ts draws it; this
// file is the wiring: settings, drives, the fixed-step loop, framing, and the
// two instanced draws. docs/scenes/swarm.md is the record (what it was built
// from, what was tried).
//
// Sync mapping (drives, not fixed couplings -- see drives.ts's header). Two
// speeds, because the physics is slow: the core's attraction takes most of a
// beat to move it, so anything that must land *on* a hit is drawn, not
// simulated.
// - Simulated, slow: Gather sizes the body by the music's level (GATHER_TAU),
//   from an ellipse that fills the frame down to gatheredBody. Drop burst
//   throws the net out on a drop and lets it fall back over COLLAPSE_SECONDS,
//   as it also does once on start. Scatter knocks a small share of the
//   particles out of step on a kick; they fly out past the rim and fall back
//   in as they re-sync.
// - Drawn, on the hit: Thump swells the whole swarm on screen (THUMP_SCALE)
//   and Beat flash lifts the lines and dots (FLASH_GAIN) in a wave that runs
//   out from the centre (FLASH_SPEED), both riding the hit's own pulse. Kick hits by default for all three hit
//   settings: a DJ track fires onsets several times a beat, which dissolved
//   the core (Scatter) and blurred the flash into flicker.
//
// Time: the sim runs on a fixed 1/60 step with an accumulator, at most four
// steps a frame (the remainder is dropped on a stall), from this scene's own
// delta of anim.timeSec -- the gallery preview hands render() an un-latched
// anim, so anim.dtSec is not used (same reasoning as coil, slats, powder).
//
// Drawing: no float target exists in this repo, so glsl.ts folds the soft
// tone curve into a screen blend; the quads' edge buffer is refilled from the
// sim every frame (bufferSubData into a buffer sized for the worst case).
import { createProgram, type GLProgram } from "../../gl.ts";
import type { SceneSetting } from "../../sceneSettings.ts";
import { resolveSceneSetting } from "../../autoTune.ts";
import type { Scene, SceneContext } from "../../scene.ts";
import { PASSTHROUGH_DRIVES } from "../../drives.ts";
import type { QualityPreset } from "../../quality.ts";
import { EDGE_VERT, EDGE_FRAG, NODE_VERT, NODE_FRAG, PULSE_STEPS } from "./glsl.ts";
import {
  createSwarm,
  stepSwarm,
  scatterPhases,
  rescatter,
  collapseTrap,
  collectEdges,
  project,
  trapForEllipse,
  freeCount,
  createRng,
  DEFAULT_SWARM_PARAMS,
  EDGE_STRIDE,
  EDGES_PER_PARTICLE,
  WORLD_HALF_HEIGHT,
  type Swarm,
  type SwarmParams,
} from "./swarmSim.ts";
import { card, SETTINGS } from "./card.ts";
import { levelOf } from "../../signals.ts";

const ID = card.id;

const STEP_DT = 1 / 60;
const MAX_STEPS_PER_FRAME = 4;
/** Floats per dot: where it is drawn, its colour coordinate, its depth. */
const NODE_STRIDE = 4;
const SEED = 20260903;

/** Particle count by quality preset, used while the Particles setting sits
 *  at its default; moving the slider overrides it. */
const TIER_PARTICLES: Record<QualityPreset, number> = { high: 480, mid: 400, low: 224, floor: 160 };

/** The reference frame's height in world units, the stroke and node sizes'
 *  pixel basis: stroke and node radius are in pixels at this canvas height. */
const REF_PX_HEIGHT = 720;
const STROKE_PX = 1.6;
const NODE_RADIUS_PX = 2.5;
/** Edge brightness at Lines = 1. */
const EDGE_ALPHA = 0.6;
const NODE_ALPHA = 0.8;
/** How far Beat flash lifts the lines and dots at full: × (1 + this). */
const FLASH_GAIN = 2;
/** How fast the flash runs out from the centre, world units a second: the edge
 *  of the frame lights about a third of a second after the kick. */
const FLASH_SPEED = 1400;
/** The light a full drop sends out with the burst, and the seconds it fades
 *  over. */
const BURST_GAIN = 3;
const BURST_LIGHT_TAU = 0.9;
/** How far Thump swells the swarm on screen at full: × (1 + this). The
 *  physics is too slow to answer a single hit (its attraction takes most of
 *  a beat to move the core), so the per-hit snap is drawn, not simulated. */
const THUMP_SCALE = 0.28;
const EDGE_REACH_WORLD = 90;
/** World-to-screen zoom at Size 1: the sim's rim settles at 0.41
 *  half-heights (measured on our frames, 2026-10-03) and the reference's at
 *  0.46, so Size 1 frames it the same. */
const FRAME_SCALE = 1.12;
const CENTROID_TAU = 0.3;
/** Seconds the net takes to fall in, at the start and after a full burst. */
const COLLAPSE_SECONDS = 6;
/** Seconds the body's size takes to follow the level: phrases, not beats. */
const GATHER_TAU = 0.8;
/** The body's rim when fully gathered, world units, where the frame is wide
 *  enough for it (BODY_SHARE). */
const TIGHT_RADIUS = 166;
/** How fast the body widens as Sync goes below its default, down to the
 *  slider's end: a custom value under it would widen the body without limit. */
const LOOSE_SPREAD = 0.6;
/** The most of the open net's half-width the gathered body takes. Only a
 *  portrait frame is narrow enough for it to count; there the body stands tall,
 *  because one that is small both ways packs into flat white. */
const BODY_SHARE = 0.68;
/** How far the open net reaches past or short of the frame's edges, at the
 *  Size setting's own default. */
const OPEN_X = 1.1;
const OPEN_Y = 1.08;
/** The core's attraction. Lower is a wider core: its radius goes as
 *  repulsion / attraction. Sync scales it: coupling the phases harder on its
 *  own hardly shows, since crowding already sorts core from rim. */
const ATTRACT = 500;
/** The gap the core's particles keep, world units: enough for the dark to
 *  show between their lines. */
const CORE_SPACING = 14;
/** Of the core's attraction, what is left in the open net. */
const OPEN_ATTRACT = 0.3;
/** Depth: how far near particles spread out against far ones, and the slow
 *  sideways drift of the view (world units, seconds a swing). */
const DEPTH_SPREAD = 0.4;
const SWAY = 90;
const SWAY_SEC_X = 23;
const SWAY_SEC_Y = 31;

function settingFor(key: string): SceneSetting {
  const s = SETTINGS.find((x) => x.key === key);
  if (!s) throw new Error(`swarm: unknown setting ${key}`);
  return s;
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

/** The fully gathered body's half-axes, world units, in a net that opens to
 *  `openX`. */
export function gatheredBody(sync: number, openX: number): [number, number] {
  const { min, default: usual } = settingFor("sync");
  const radius = TIGHT_RADIUS * Math.max(1, (usual / Math.max(min, sync)) ** LOOSE_SPREAD);
  return [Math.min(radius, openX * BODY_SHARE), radius];
}

function createSwarmScene(): Scene {
  let edgeProg: GLProgram | null = null;
  let nodeProg: GLProgram | null = null;
  let edgeVao: WebGLVertexArrayObject | null = null;
  let nodeVao: WebGLVertexArrayObject | null = null;
  let edgeBuf: WebGLBuffer | null = null;
  let nodeBuf: WebGLBuffer | null = null;
  let edgeData = new Float32Array(0);
  let nodeData = new Float32Array(0);
  let offsets = new Float64Array(0);

  let swarm: Swarm | null = null;
  let swarmCount = 0;
  const rng = createRng(SEED ^ 0x9e3779b9);
  const params: SwarmParams = { ...DEFAULT_SWARM_PARAMS, coreSpacing: CORE_SPACING };
  let lastTime: number | null = null;
  /** The flash's lift over the last steps, newest first. */
  const pulse = new Float32Array(PULSE_STEPS);
  let accumulator = 0;
  let simTime = 0;
  let collapseStart = 0;
  /** How much of the net's hold the last burst took (1: all, as at the start). */
  let collapseDepth = 1;
  let gathered = 0;
  let burstLight = 0;
  let centreX = 0;
  let centreY = 0;
  let centreSet = false;

  function freeBuffers(gl: WebGL2RenderingContext): void {
    if (edgeVao) gl.deleteVertexArray(edgeVao);
    if (nodeVao) gl.deleteVertexArray(nodeVao);
    if (edgeBuf) gl.deleteBuffer(edgeBuf);
    if (nodeBuf) gl.deleteBuffer(nodeBuf);
    edgeVao = nodeVao = null;
    edgeBuf = nodeBuf = null;
  }

  function buildBuffers(gl: WebGL2RenderingContext, count: number): void {
    freeBuffers(gl);
    edgeData = new Float32Array(count * EDGES_PER_PARTICLE * EDGE_STRIDE);
    nodeData = new Float32Array(count * NODE_STRIDE);
    offsets = new Float64Array(count);

    edgeVao = gl.createVertexArray();
    edgeBuf = gl.createBuffer();
    if (!edgeVao || !edgeBuf) throw new Error("swarm: edge buffer creation failed");
    gl.bindVertexArray(edgeVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, edgeBuf);
    gl.bufferData(gl.ARRAY_BUFFER, edgeData.byteLength, gl.DYNAMIC_DRAW);
    const stride = EDGE_STRIDE * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, stride, 0);
    gl.vertexAttribDivisor(0, 1);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, 16);
    gl.vertexAttribDivisor(1, 1);

    nodeVao = gl.createVertexArray();
    nodeBuf = gl.createBuffer();
    if (!nodeVao || !nodeBuf) throw new Error("swarm: node buffer creation failed");
    gl.bindVertexArray(nodeVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, nodeBuf);
    gl.bufferData(gl.ARRAY_BUFFER, nodeData.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, NODE_STRIDE * 4, 0);
    gl.vertexAttribDivisor(0, 1);

    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  return {
    ...card,

    init(ctx: SceneContext) {
      const { gl } = ctx;
      edgeProg = createProgram(gl, EDGE_FRAG, EDGE_VERT);
      nodeProg = createProgram(gl, NODE_FRAG, NODE_VERT);
      freeBuffers(gl);
      swarm = null;
      swarmCount = 0;
      lastTime = null;
      accumulator = 0;
      simTime = 0;
      pulse.fill(0);
      burstLight = 0;
      centreSet = false;
    },

    render(ctx, frame, viewport, _palette, anim, drives = PASSTHROUGH_DRIVES) {
      if (!edgeProg || !nodeProg) return;
      const { gl } = ctx;
      const resW = gl.drawingBufferWidth;
      const resH = gl.drawingBufferHeight;
      // The whole room's pixel size and where this device's slice starts in it.
      const roomW = resW / Math.max(viewport.w, 1e-4);
      const roomH = resH / Math.max(viewport.h, 1e-4);
      const spawnHalfW = Math.max(120, (WORLD_HALF_HEIGHT * (roomW / roomH)) / FRAME_SCALE - 80);

      // Particle count: the setting overrides the quality preset's own count
      // only once it has been moved off its default.
      const particlesSpec = settingFor("particles");
      const particlesValue = Math.round(resolveSceneSetting(ID, particlesSpec));
      const wanted = particlesValue === particlesSpec.default ? TIER_PARTICLES[ctx.quality.preset] : particlesValue;
      if (!swarm || swarmCount !== wanted) {
        swarm = createSwarm(wanted, SEED, spawnHalfW);
        swarmCount = wanted;
        buildBuffers(gl, wanted);
        simTime = 0;
        collapseStart = 0;
        collapseDepth = 1;
        gathered = 0;
        centreSet = false;
        accumulator = 0;
      }
      const s = swarm;

      const dt = lastTime === null ? STEP_DT : Math.max(0, Math.min(0.25, anim.timeSec - lastTime));
      lastTime = anim.timeSec;

      const sync = resolveSceneSetting(ID, settingFor("sync"));
      const freeShare = resolveSceneSetting(ID, settingFor("free"));
      const gather = resolveSceneSetting(ID, settingFor("gather"));
      const scatter = resolveSceneSetting(ID, settingFor("scatter"));
      const damping = resolveSceneSetting(ID, settingFor("damping"));
      const collapse = resolveSceneSetting(ID, settingFor("collapse"));
      const lines = resolveSceneSetting(ID, settingFor("lines"));
      const reach = resolveSceneSetting(ID, settingFor("reach"));
      const colours = resolveSceneSetting(ID, settingFor("colours"));
      const size = resolveSceneSetting(ID, settingFor("size"));
      const flash = resolveSceneSetting(ID, settingFor("flash"));
      const thump = resolveSceneSetting(ID, settingFor("thump"));
      const flashPulse = flash > 0.02 ? clamp01(drives.value("flash", anim.song.kickPulse)) : 0;
      const thumpPulse = thump > 0.02 ? clamp01(drives.value("thump", anim.song.kickPulse)) : 0;

      // Edges (a hit, a drop) are consumed once a render, not once a step.
      const scatterFired = drives.fired("scatter", anim.song.kickOnset);
      const collapseFired = drives.fired("collapse", anim.dropOnset);
      const free = freeCount(s.count, freeShare);
      if (scatter > 0.02 && scatterFired) {
        scatterPhases(s, Math.min(1, scatter * drives.value("scatter", anim.song.kickPulse) * drives.hitSize("scatter")), s.rng, free);
      }
      if (collapse > 0.02 && collapseFired) {
        rescatter(s, Math.min(1, collapse), rng, spawnHalfW);
        collapseStart = simTime;
        collapseDepth = Math.min(1, collapse);
        burstLight = BURST_GAIN * Math.min(1, collapse);
      }

      const level = clamp01(drives.value("gather", levelOf(frame), 0.5));
      gathered += (Math.min(1, gather * level) - gathered) * (1 - Math.exp(-dt / GATHER_TAU));
      const openHalfH = WORLD_HALF_HEIGHT / (FRAME_SCALE * settingFor("size").default);
      const openX = openHalfH * (roomW / roomH) * OPEN_X;
      const openY = openHalfH * OPEN_Y;
      params.phaseCoupling = DEFAULT_SWARM_PARAMS.phaseCoupling * sync;
      const pull = (sync / settingFor("sync").default) ** 2;
      const [tightX, tightY] = gatheredBody(sync, openX);
      params.drag = damping;
      params.freeShare = freeShare;
      [params.freeTrapX, params.freeTrapY] = trapForEllipse(params, openX, openY);

      accumulator += dt;
      let steps = 0;
      while (accumulator >= STEP_DT && steps < MAX_STEPS_PER_FRAME) {
        const g = gathered * (1 - collapseDepth * (1 - collapseTrap(simTime - collapseStart, COLLAPSE_SECONDS)));
        [params.trapX, params.trapY] = trapForEllipse(params, openX + (tightX - openX) * g, openY + (tightY - openY) * g);
        params.attract = ATTRACT * pull * (OPEN_ATTRACT + (1 - OPEN_ATTRACT) * g);
        stepSwarm(s, params, STEP_DT);
        pulse.copyWithin(1, 0);
        pulse[0] = FLASH_GAIN * flash * flashPulse + burstLight;
        burstLight *= Math.exp(-STEP_DT / BURST_LIGHT_TAU);
        simTime += STEP_DT;
        accumulator -= STEP_DT;
        steps++;
      }
      if (accumulator >= STEP_DT) accumulator = 0; // a stall: drop the remainder

      // Framing: the body's centroid (smoothed) at the centre of the
      // room; the free particles would pull it off centre.
      let cx = 0;
      let cy = 0;
      for (let i = free; i < s.count; i++) {
        cx += s.x[i];
        cy += s.y[i];
      }
      cx /= s.count - free;
      cy /= s.count - free;
      if (!centreSet) {
        centreX = cx;
        centreY = cy;
        centreSet = true;
      } else {
        const k = 1 - Math.exp(-dt / CENTROID_TAU);
        centreX += (cx - centreX) * k;
        centreY += (cy - centreY) * k;
      }

      const swayX = SWAY * Math.sin((simTime * 2 * Math.PI) / SWAY_SEC_X);
      const swayY = SWAY * 0.6 * Math.cos((simTime * 2 * Math.PI) / SWAY_SEC_Y);
      project(s, DEPTH_SPREAD, swayX, swayY, centreX, centreY);
      const nEdges = collectEdges(s, EDGE_REACH_WORLD * reach, edgeData, offsets);
      for (let i = 0; i < s.count; i++) {
        const b = i * NODE_STRIDE;
        nodeData[b] = s.sx[i];
        nodeData[b + 1] = s.sy[i];
        nodeData[b + 2] = offsets[i];
        nodeData[b + 3] = s.depth[i];
      }

      const pxScale = roomH / REF_PX_HEIGHT;
      const halfW = (STROKE_PX * pxScale) / 2;
      const radius = NODE_RADIUS_PX * pxScale;
      const worldScale = (FRAME_SCALE * size * (1 + THUMP_SCALE * thump * thumpPulse) * roomH * 0.5) / WORLD_HALF_HEIGHT;
    
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, resW, resH);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);

      const common = (prog: GLProgram): void => {
        prog.setV2("uRes", resW, resH);
        prog.setV2("uRoomPx", roomW, roomH);
        prog.setV2("uVpOrigin", viewport.x * roomW, viewport.y * roomH);
        prog.setV2("uCentre", centreX, centreY);
        prog.setF("uScale", worldScale);
        prog.setF("uColours", colours);
        prog.setF("uWaveStep", FLASH_SPEED * STEP_DT);
        prog.setFv("uPulse", pulse);
      };

      if (nEdges > 0 && edgeVao && edgeBuf) {
        edgeProg.use();
        common(edgeProg);
        edgeProg.setF("uHalfW", halfW);
        edgeProg.setF("uGain", EDGE_ALPHA * lines);
        gl.bindVertexArray(edgeVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, edgeBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, edgeData, 0, nEdges * EDGE_STRIDE);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, nEdges);
      }

      if (nodeVao && nodeBuf) {
        nodeProg.use();
        common(nodeProg);
        nodeProg.setF("uRadius", radius);
        nodeProg.setF("uNodeGain", NODE_ALPHA);
        gl.bindVertexArray(nodeVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, nodeBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, nodeData, 0, s.count * NODE_STRIDE);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, s.count);
      }

      // The gallery renders every scene into one shared context each tick --
      // must not leak blend state or a bound VAO onto the next tile.
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      gl.disable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ZERO);
    },

    dispose(ctx: SceneContext) {
      const { gl } = ctx;
      freeBuffers(gl);
      edgeProg?.dispose();
      nodeProg?.dispose();
      edgeProg = null;
      nodeProg = null;
      swarm = null;
      swarmCount = 0;
    },
  };
}

export const swarmScene = createSwarmScene();
