// Shards — the pure side: what a cluster is, how one is built from a seed,
// how the camera frames it, and how a hard cut is chosen and applied per
// onset. No GL in here; index.ts owns the drawing and tests/shards.test.ts
// pins the behaviour.
//
// The arrangement and its motion are from the /ref measurement of the
// reference short (tools/.cache/refs/AcUcijyvpVc/report.md, "Picture,
// measured"): one close cluster of extruded triangular plates — big panels,
// long thin blades, small fragments — hard-cutting to a new arrangement, and
// between cuts extending outward along their own axes while the camera rolls
// slowly clockwise. How a shot is framed and coloured is our own: settle()
// keeps the camera out of the plates, keeps any one plate from filling the
// frame, and gives every shot all three colour families.
//
// Two things follow the music inside a held shot: each kick drives the plates
// out along their axes (ShardState.push), and the loudness sets how fast the
// view turns and recedes. There is no cut without a trigger, so silence stops
// the cuts (index.ts's CUT_LISTENER, driven by beatListener.ts, has no
// free-run option by design — see that file's own header) and nearly stops the
// view. Growth and recede are capped (GROW_CAP, DOLLY_MAX_FACTOR), so a long
// cut-free stretch settles rather than running on.
//
// One primitive draws everything: a triangular prism — a triangle in the
// (axis, across) plane, extruded ±thickness/2 along its normal. PRISM_VERTS
// vertices per instance, derived from gl_VertexID in glsl.ts with the same
// arithmetic as faceOf()/cornerOf() below, so a test can pin it.

import type { BeatListenerSpec, BeatSource, ListenResult } from "../../beatListener.ts";

export interface Rng {
  (): number;
}

/** mulberry32 — the same shape ambience.ts and storm.ts use, kept local so
 *  no scene imports another scene. */
export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const KIND = { PANEL: 0, BLADE: 1, FRAGMENT: 2, BACKDROP: 3 } as const;
type ShardKind = (typeof KIND)[keyof typeof KIND];

/** Face colours, from the reference's lit-area hues. GREEN is never drawn: a
 *  fourth hue broke the three families, and its slot stays so the indices
 *  after it don't shift. The last entry is the dark ground plate. */
export const PALETTE: readonly [number, number, number][] = [
  [0.93, 0.76, 0.24], // yellow
  [0.94, 0.19, 0.49], // rose
  [0.25, 0.37, 0.88], // blue
  [0.37, 0.78, 0.21], // green
  [0.93, 0.9, 0.86], // pale
  [0.36, 0.3, 0.78], // violet
  [0.3, 0.05, 0.14], // backdrop magenta
];
export const COLOUR = { YELLOW: 0, ROSE: 1, BLUE: 2, GREEN: 3, PALE: 4, VIOLET: 5, BACKDROP: 6 } as const;

/** Which of the three colour families a PALETTE index counts to, -1 for the
 *  neutrals (balanceColours). */
const FAMILY: readonly number[] = [0, 1, 2, -1, -1, 2, -1];

/** Colour weights per kind (index = PALETTE index, backdrop excluded). */
const COLOUR_WEIGHTS: Record<number, number[]> = {
  [KIND.PANEL]: [0.34, 0.28, 0.2, 0.0, 0.0, 0.18],
  [KIND.BLADE]: [0.2, 0.15, 0.08, 0.0, 0.57, 0.0],
  [KIND.FRAGMENT]: [0.3, 0.2, 0.15, 0.0, 0.22, 0.1],
};

export interface Shard {
  kind: ShardKind;
  /** Centre of the prism, world units, cluster origin at 0. */
  x: number;
  y: number;
  z: number;
  /** Long direction (unit). The triangle's tip is at +axis. */
  ax: number;
  ay: number;
  az: number;
  /** Face normal (unit), perpendicular to the axis. */
  nx: number;
  ny: number;
  nz: number;
  /** Base length along the axis, width across, extrusion thickness. */
  length: number;
  width: number;
  thickness: number;
  /** Where the tip sits across the base, -1..1 (0 = isosceles). */
  taper: number;
  /** PALETTE index. */
  colour: number;
  /** Extension rate, as a fraction of length per second under a full push. */
  extend: number;
  /** Accumulated extension since the last cut, fraction of length. */
  grow: number;
}

export interface Camera {
  yaw: number;
  pitch: number;
  roll: number;
  dist: number;
  /** The distance this viewpoint was rolled at: every composition of the shot
   *  starts from it. */
  rolled: number;
  /** The distance the shot was composed at (fillFrame) — the recede between
   *  cuts is capped relative to it (DOLLY_MAX_FACTOR). */
  dist0: number;
  /** Look-at offset from the cluster origin, so the cluster sits off-centre
   *  and is cut by the frame edges the way the reference's is. */
  tx: number;
  ty: number;
  /** Roll rate in rad/s at Spin = 1; always clockwise on screen (negative),
   *  as measured in both regimes. */
  rollRate: number;
  /** Recede rate in units/s at full loudness, so a shot lands close and then
   *  opens up. */
  dollyRate: number;
  /** Phase of the turn around the cluster (viewCamera), 0 at a new camera. */
  sway: number;
}

export interface ClusterOptions {
  /** Shard-count multiplier, the Density slider. */
  density: number;
  /** Cluster radius multiplier, the Spread slider. */
  spread: number;
  /** Share of blades among the non-panel shards, 0..1. */
  blades: number;
  /** Quality detail proxy 0..1 — scales the count like Density does. */
  detail: number;
}

/** The measured mix: ~6 panels, ~9 blades, ~7 fragments per frame. */
const BASE_PANELS = 6;
const BASE_OTHERS = 16;
/** Uniform-array budget in glsl.ts; buildCluster never exceeds it. */
export const MAX_SHARDS = 40;
/** Chance a cluster gets the regime-2 backdrop panel behind it. */
const BACKDROP_SHARE = 0.25;
/** How far a plate's normal is pulled toward the camera when it is placed:
 *  the reference never shows a plate edge-on (that reads as a black bar). */
const FACE_MIX = 0.6;
/** The most a plate's axis may point along the view (a cosine). Past it no
 *  normal turns its face to the camera, and the plate is a bar across the
 *  frame: only its base side shows. */
const POINTS_AT_EYE = 0.5;

const TAU = Math.PI * 2;

function pickWeighted(rng: Rng, weights: number[]): number {
  let total = 0;
  for (const w of weights) total += w;
  let r = rng() * total;
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i];
    if (r <= 0) return i;
  }
  return weights.length - 1;
}

function randomDir(rng: Rng): [number, number, number] {
  const z = rng() * 2 - 1;
  const a = rng() * TAU;
  const r = Math.sqrt(Math.max(0, 1 - z * z));
  return [r * Math.cos(a), r * Math.sin(a), z];
}

function normalize(v: [number, number, number]): [number, number, number] {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function cross(a: [number, number, number], b: [number, number, number]): [number, number, number] {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function dot(a: [number, number, number], b: [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** A unit normal perpendicular to `axis`, at a random angle around it. */
function perpendicular(rng: Rng, axis: [number, number, number]): [number, number, number] {
  const helper: [number, number, number] = Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = normalize(cross(axis, helper));
  const v = cross(axis, u);
  const a = rng() * TAU;
  return [
    u[0] * Math.cos(a) + v[0] * Math.sin(a),
    u[1] * Math.cos(a) + v[1] * Math.sin(a),
    u[2] * Math.cos(a) + v[2] * Math.sin(a),
  ];
}

/** How many shards a cluster gets at these options, split by kind. */
export function shardCounts(opts: ClusterOptions): { panels: number; blades: number; fragments: number } {
  const scale = Math.max(0.2, opts.density) * (0.5 + 0.5 * Math.max(0, Math.min(1, opts.detail)));
  // Three at least: a shot needs one plate per colour family.
  const panels = Math.max(3, Math.round(BASE_PANELS * scale));
  const others = Math.round(BASE_OTHERS * scale);
  const blades = Math.round(others * Math.max(0, Math.min(1, opts.blades)));
  const fragments = others - blades;
  const total = panels + blades + fragments;
  if (total <= MAX_SHARDS - 1) return { panels, blades, fragments };
  const f = (MAX_SHARDS - 1) / total;
  return { panels: Math.floor(panels * f), blades: Math.floor(blades * f), fragments: Math.floor(fragments * f) };
}

function makeShard(rng: Rng, kind: ShardKind, radius: number): Shard {
  const dir = randomDir(rng);
  // Panels crowd the middle; blades and fragments reach further out.
  const reach = kind === KIND.PANEL ? 0.45 : kind === KIND.BLADE ? 0.6 : 1.0;
  const r = radius * reach * Math.pow(rng(), 0.6);
  const pos: [number, number, number] = [dir[0] * r, dir[1] * r, dir[2] * r];
  // Axis: about half the elongated objects lie radially — bias a random
  // direction toward "away from the origin".
  const radial = normalize(pos.every((c) => c === 0) ? randomDir(rng) : pos);
  const rnd = randomDir(rng);
  const bias = 0.35 + 0.65 * rng();
  const axis = normalize([
    rnd[0] + radial[0] * bias * 2,
    rnd[1] + radial[1] * bias * 2,
    rnd[2] + radial[2] * bias * 2,
  ]);
  const normal = perpendicular(rng, axis);
  let length: number;
  let width: number;
  let thickness: number;
  let extend: number;
  if (kind === KIND.PANEL) {
    // A couple of huge plates and a spread of medium ones, as measured.
    length = 0.8 + 1.9 * Math.pow(rng(), 1.4);
    width = length * (0.45 + 0.6 * rng());
    thickness = 0.035 * length;
    extend = 0.05 + 0.1 * rng();
  } else if (kind === KIND.BLADE) {
    length = 1.1 + 1.9 * rng();
    width = length * (0.025 + 0.045 * rng());
    thickness = Math.min(0.05, Math.max(0.012, width * 0.5));
    extend = 0.25 + 0.35 * rng();
    // Spokes: a spike that starts near the middle always sticks out past the
    // plates. Placed anywhere, most of them lay hidden among them.
    const out = length * 0.42;
    for (let k = 0; k < 3; k++) pos[k] = pos[k] * 0.35 + axis[k] * out;
  } else {
    length = 0.2 + 0.45 * rng();
    width = length * (0.3 + 0.7 * rng());
    thickness = 0.03 * length + 0.008;
    extend = 0.1 + 0.2 * rng();
  }
  return {
    kind,
    x: pos[0],
    y: pos[1],
    z: pos[2],
    ax: axis[0],
    ay: axis[1],
    az: axis[2],
    nx: normal[0],
    ny: normal[1],
    nz: normal[2],
    length,
    width,
    thickness,
    taper: (rng() * 2 - 1) * 0.9,
    colour: pickWeighted(rng, COLOUR_WEIGHTS[kind]),
    extend,
    grow: 0,
  };
}

/** One arrangement. Deterministic in `rng`; the same seed and options give
 *  the same cluster. Panels first (index 0 is the largest), then blades,
 *  then fragments, then the optional backdrop last. */
export function buildCluster(rng: Rng, opts: ClusterOptions): Shard[] {
  const counts = shardCounts(opts);
  const radius = 1.1 * Math.max(0.2, opts.spread);
  const out: Shard[] = [];
  for (let i = 0; i < counts.panels; i++) out.push(makeShard(rng, KIND.PANEL, radius));
  out.sort((a, b) => b.length - a.length);
  if (out.length && rng() < 0.35) out[0].colour = COLOUR.YELLOW;
  for (let i = 0; i < counts.blades; i++) out.push(makeShard(rng, KIND.BLADE, radius));
  for (let i = 0; i < counts.fragments; i++) out.push(makeShard(rng, KIND.FRAGMENT, radius));
  if (rng() < BACKDROP_SHARE) {
    const s = makeShard(rng, KIND.PANEL, 0);
    s.kind = KIND.BACKDROP;
    s.colour = COLOUR.BACKDROP;
    s.length = BACKDROP_SIZE;
    s.width = BACKDROP_SIZE;
    s.thickness = 0.2;
    s.extend = 0;
    s.taper = (rng() * 2 - 1) * 0.6;
    out.push(s);
  }
  return out;
}

/** A fresh viewpoint. Distance puts the cluster across roughly 70 % of the
 *  short side at 60° vertical FOV (glsl.ts's FOCAL), before settle() backs it off;
 *  the look-at offset and pitch keep it off-centre like the reference. */
export function randomCamera(rng: Rng): Camera {
  const yaw = rng() * TAU;
  const pitch = (rng() * 2 - 1) * 0.6;
  const roll = rng() * TAU;
  const dist = 1.9 + 1.0 * rng();
  return {
    yaw,
    pitch,
    roll,
    dist,
    rolled: dist,
    dist0: dist,
    tx: (rng() * 2 - 1) * 0.5,
    ty: (rng() * 2 - 1) * 0.35,
    rollRate: -(0.025 + 0.035 * rng()),
    dollyRate: 0.1 + 0.15 * rng(),
    sway: 0,
  };
}

/** The camera's basis from its pose: position, right, up, forward (all in
 *  world units; forward points from the eye toward the look-at point). */
export function cameraBasis(cam: Camera): {
  pos: [number, number, number];
  right: [number, number, number];
  up: [number, number, number];
  fwd: [number, number, number];
} {
  const cp = Math.cos(cam.pitch);
  const dir: [number, number, number] = [cp * Math.cos(cam.yaw), Math.sin(cam.pitch), cp * Math.sin(cam.yaw)];
  const pos: [number, number, number] = [dir[0] * cam.dist, dir[1] * cam.dist, dir[2] * cam.dist];
  // Look-at offset lives in the camera's own right/up, so it reads as a
  // reframing rather than a world shift.
  const fwd = normalize([-dir[0], -dir[1], -dir[2]]);
  let right = normalize(cross(fwd, [0, 1, 0]));
  if (!Number.isFinite(right[0]) || Math.hypot(...right) < 1e-6) right = [1, 0, 0];
  let up = cross(right, fwd);
  const c = Math.cos(cam.roll);
  const s = Math.sin(cam.roll);
  const rr: [number, number, number] = [
    right[0] * c + up[0] * s,
    right[1] * c + up[1] * s,
    right[2] * c + up[2] * s,
  ];
  const uu: [number, number, number] = [
    up[0] * c - right[0] * s,
    up[1] * c - right[1] * s,
    up[2] * c - right[2] * s,
  ];
  right = rr;
  up = uu;
  // Shift the eye sideways by the look-at offset so the origin lands off-centre.
  const eye: [number, number, number] = [
    pos[0] - right[0] * cam.tx - up[0] * cam.ty,
    pos[1] - right[1] * cam.tx - up[1] * cam.ty,
    pos[2] - right[2] * cam.tx - up[2] * cam.ty,
  ];
  return { pos: eye, right, up, fwd };
}

export const CUT = { CLUSTER: 0, CAMERA: 1, RECOLOUR: 2 } as const;
export type CutKind = (typeof CUT)[keyof typeof CUT];

/** Cut flavours and their shares, from the burst: most cuts are a new
 *  cluster with a new camera; some are a camera jump on the same cluster;
 *  a few recolour a big shard in place. */
const CUT_SHARES = [0.6, 0.25, 0.15];
export function pickCut(rng: Rng): CutKind {
  return pickWeighted(rng, CUT_SHARES) as CutKind;
}

export const CUT_MODE_NAMES = ["Every beat", "Kick", "Bars"] as const;
export const CUT_MODE = { BEAT: 0, BASS: 1, BARS: 2 } as const;

/** Two cuts inside this window are one cut: the reference's only
 *  consecutive-frame "cut" was a recolour ramp, not two arrangements. */
const CUT_REFRACTORY_SEC = 0.1;

/** index.ts's beatListener.ts spec: cuts on the broadband beat edge, with
 *  the reference's own cadence as the hold — see the pre-listener
 *  minHoldSec this reproduces (beatListener.ts's resolveHold doc). The
 *  reference cuts at beat rate while the track (and our detector) has about
 *  twice as many onsets — hi-hats between the beats — so a raw onset inside
 *  most of a beat is the same beat; without a tempo lock, a fixed quarter
 *  second still lets a 160 bpm track's beat through every time. */
export const CUT_LISTENER: BeatListenerSpec = {
  source: "beat",
  refractorySec: CUT_REFRACTORY_SEC,
  hold: { beats: 0.7, fallbackSec: 0.25, lockMin: 0.35 },
};

/** What the Cut mode setting listens to — "Every beat"/"Bars" both start
 *  from the broadband beat (bar falls back to it without a tempo lock — see
 *  beatListener.ts's sourceEdge); "Kick" cuts on each kick
 *  instead, for a track whose broadband onset is too busy. */
export function cutSource(mode: number): BeatSource {
  if (mode === CUT_MODE.BASS) return "bass";
  if (mode === CUT_MODE.BARS) return "bar";
  return "beat";
}

export interface ShardState {
  rng: Rng;
  /** The cluster as buildCluster made it. */
  built: Shard[];
  /** The same pieces as this shot has them: placed, turned and shrunk for its
   *  camera and grown since. The colours live here. */
  shards: Shard[];
  camera: Camera;
  /** Cuts applied so far, by kind — for tests and the probe. */
  cuts: [number, number, number];
  /** How far the last kick still drives the plates out, 0..1 (drawnGrowth). */
  push: number;
  /** How lit the plates are, 0..1: a slow follower of `push`, so they dim over
   *  a few seconds without kicks. */
  warmth: number;
  /** Aspect of the room the shot was composed for. */
  aspect: number;
  /** The options the current cluster was built with; a change rebuilds. */
  builtWith: ClusterOptions | null;
}

export interface AdvanceOptions extends ClusterOptions {
  /** Push slider: how fast plates creep out under a kick. packShards takes the
   *  same slider for the throw itself. */
  extend: number;
  /** Spin slider: how fast the view rolls and turns. */
  spin: number;
  /** Distance slider: see viewCamera. */
  distance: number;
  /** Aspect of the whole room (roomAspect). */
  aspect: number;
  /** Whether Density follows the music (Auto) instead of a hand. */
  autoDensity: boolean;
}

const WIDE = 16 / 9;
/** How much the room's aspect must change, as a ratio, before the held shot is
 *  composed again: a phone's address bar sliding away stays below it. */
const ASPECT_STEP = 1.15;

export function createShardState(seed: number, opts: ClusterOptions, aspect = WIDE): ShardState {
  const rng = createRng(seed);
  const state: ShardState = {
    rng,
    built: [],
    shards: [],
    camera: randomCamera(rng),
    cuts: [0, 0, 0],
    push: 0,
    warmth: 0,
    aspect,
    builtWith: null,
  };
  rebuild(state, opts);
  return state;
}

/** How far a Form option must move before the cluster is rebuilt in place.
 *  Below it a change waits for the next cut. Density on Auto always waits:
 *  its value creeps with the song, and a new cluster in the middle of a bar
 *  would be a cut nobody hears. */
export const FORM_REBUILD_STEP = 0.1;

function formDrift(a: ClusterOptions, b: AdvanceOptions): number {
  return Math.max(
    b.autoDensity ? 0 : Math.abs(a.density - b.density),
    Math.abs(a.spread - b.spread),
    Math.abs(a.blades - b.blades),
    Math.abs(a.detail - b.detail),
  );
}

function rebuild(state: ShardState, opts: ClusterOptions): void {
  state.built = buildCluster(state.rng, opts);
  state.shards = state.built;
  state.builtWith = { density: opts.density, spread: opts.spread, blades: opts.blades, detail: opts.detail };
  settle(state);
}

/** Everything that depends on where the camera is: runs after a cluster is
 *  built, after a camera jump and when the frame changes shape. Starts from the
 *  built pieces and the rolled distance, because every step below only shrinks
 *  or comes closer: from its own result it would wear the cluster down. */
function settle(state: ShardState): void {
  state.shards = state.built.map((b, i) => ({ ...b, colour: state.shards[i].colour }));
  state.camera.dist = state.camera.rolled;
  frontLargest(state);
  faceCamera(state);
  // Before fillFrame looks, because a new one lies at the origin, inside the
  // cluster; and after it has moved the camera.
  placeBackdrop(state);
  fillFrame(state);
  placeBackdrop(state);
  balanceColours(state);
}

/** The turn around the cluster, in radians either way. Bounded, because plates
 *  only face the camera at a cut (faceCamera) and would end up edge-on. */
const SWAY = 0.35;

/** The camera a frame is drawn from: `distance` is the Distance slider. A
 *  number typed below its range stops at CLOSEST, the nearest clearCamera()
 *  makes room for. */
export function viewCamera(cam: Camera, distance: number): Camera {
  return { ...cam, yaw: cam.yaw + SWAY * Math.sin(cam.sway) * (cam.tx < 0 ? -1 : 1), dist: cam.dist * Math.max(CLOSEST, distance) };
}

/** How near the eye a corner may come, and the closest and hardest-pushed
 *  view it must hold in: the low end of Distance, the high end of Push. */
const CLEAR = 0.3;
const CLOSEST = 0.8;
export const HARDEST_PUSH = 2;
const BACK_MAX = 0.9;

type Eye = ReturnType<typeof cameraBasis>;

/** How far in front of an eye each corner of a piece is; the tip comes last.
 *  `push` as in drawnGrowth. */
function cornerDepths(s: Shard, eye: Eye, push: number): [number, number, number] {
  const g = drawnGrowth(s, push);
  const ac = cross([s.nx, s.ny, s.nz], [s.ax, s.ay, s.az]);
  const depth = (u: number, v: number): number =>
    (s.x + s.ax * u + ac[0] * v - eye.pos[0]) * eye.fwd[0] +
    (s.y + s.ay * u + ac[1] * v - eye.pos[1]) * eye.fwd[1] +
    (s.z + s.az * u + ac[2] * v - eye.pos[2]) * eye.fwd[2];
  const base = s.length * (g.base - 0.5);
  return [depth(base, -0.5 * s.width), depth(base, 0.5 * s.width), depth(s.length * (0.5 + g.tip), s.taper * 0.5 * s.width)];
}

/** How far the nearest corner of a piece is inside CLEAR of any eye the shot
 *  can reach; 0 or less when it is clear. */
function intrusion(s: Shard, eyes: Eye[]): number {
  return CLEAR - Math.min(...eyes.flatMap((eye) => cornerDepths(s, eye, HARDEST_PUSH)));
}

/** How far a piece may creep: GROW_CAP, or less for one that points at the eye.
 *  Reads the live Distance and Push, because making room for the whole creep
 *  at the nearest and hardest ones, in clearCamera, would push half of the
 *  spikes away from the start. */
function growthRoom(s: Shard, eyes: Eye[], push: number): number {
  let room = GROW_CAP[s.kind];
  for (const eye of eyes) {
    const nearer = -s.length * dot([s.ax, s.ay, s.az], eye.fwd);
    if (nearer > 0) room = Math.min(room, s.grow + (cornerDepths(s, eye, push)[2] - CLEAR) / nearer);
  }
  return Math.max(0, room);
}

/** The view at both ends and the middle of its turn. */
function eyesOf(cam: Camera, distance: number): Eye[] {
  return [-SWAY, 0, SWAY].map((d) => cameraBasis({ ...cam, yaw: cam.yaw + d, dist: cam.dist * Math.max(CLOSEST, distance) }));
}

/** Keeps the eye out of every plate for the whole of a shot: a piece that
 *  reaches it moves back along the view, which hardly changes the composition,
 *  and only one that still does shrinks. */
function clearCamera(state: ShardState): void {
  const eyes = eyesOf(state.camera, CLOSEST);
  const { fwd } = cameraBasis(state.camera);
  for (const s of state.shards) {
    if (s.kind === KIND.BACKDROP) continue;
    const back = Math.min(BACK_MAX, Math.max(0, intrusion(s, eyes)) * 1.1);
    s.x += fwd[0] * back;
    s.y += fwd[1] * back;
    s.z += fwd[2] * back;
    for (let i = 0; i < 24 && intrusion(s, eyes) > 0; i++) scalePiece(s, 0.88);
  }
}

function scalePiece(s: Shard, by: number): void {
  s.length *= by;
  s.width *= by;
  s.x *= by;
  s.y *= by;
  s.z *= by;
}

/** The grid coverage() looks through, whatever the frame's shape, and half
 *  the frame's height at a distance of 1 (glsl.ts's FOCAL). */
const GRID_W = 32;
const GRID_H = 18;
const HALF_HEIGHT = Math.tan(Math.PI / 6);

/** Which piece is seen in each cell of the frame at Distance 1, -1 for none.
 *  Counts the cells per piece into `share`, as fractions of the frame. */
export function coverage(state: ShardState): { seen: Int16Array; share: number[] } {
  const { pos, right, up, fwd } = cameraBasis(state.camera);
  const seen = new Int16Array(GRID_W * GRID_H).fill(-1);
  const near = new Float32Array(seen.length).fill(Infinity);
  const share = state.shards.map(() => 0);
  // Each dot product with a ray is linear over the grid, so only its three
  // coefficients are worked out per piece: this runs many times in one frame.
  const onRay = (v: [number, number, number]): [number, number, number] => [dot(fwd, v), dot(right, v), dot(up, v)];
  state.shards.forEach((s, i) => {
    const n: [number, number, number] = [s.nx, s.ny, s.nz];
    const axis: [number, number, number] = [s.ax, s.ay, s.az];
    const ac = cross(n, axis);
    const rel: [number, number, number] = [s.x - pos[0], s.y - pos[1], s.z - pos[2]];
    const [n0, n1, n2] = onRay(n);
    const [a0, a1, a2] = onRay(axis);
    const [c0, c1, c2] = onRay(ac);
    const plane = dot(rel, n);
    const relA = dot(rel, axis);
    const relC = dot(rel, ac);
    for (let c = 0; c < seen.length; c++) {
      const px = ((((c % GRID_W) + 0.5) / GRID_W) * 2 - 1) * HALF_HEIGHT * state.aspect;
      const py = (((Math.floor(c / GRID_W) + 0.5) / GRID_H) * 2 - 1) * HALF_HEIGHT;
      const t = plane / (n0 + n1 * px + n2 * py);
      if (!(t > 0) || t >= near[c]) continue;
      const along = ((a0 + a1 * px + a2 * py) * t - relA) / s.length + 0.5;
      if (along < 0 || along > 1) continue;
      const v = ((c0 + c1 * px + c2 * py) * t - relC) / (0.5 * s.width);
      if (Math.abs(v - s.taper * along) > 1 - along) continue;
      near[c] = t;
      seen[c] = i;
    }
  });
  for (const i of seen) if (i >= 0) share[i] += 1 / seen.length;
  return { seen, share };
}

/** The most of the frame one plate may cover at the cut, and how much of it
 *  the cluster should: less is a toy in a dark room. */
export const PLATE_MAX = 0.42;
/** The most of the lit part one plate may be: a front plate that hides the rest
 *  leaves a sheet with a few splinters round it. */
const PLATE_MAX_LIT = 0.55;
const LIT_WANTED = 0.33;
const NEAREST = 1.6;

/** Stands the camera where the cluster fills the frame and no plate swallows
 *  it. */
function fillFrame(state: ShardState): void {
  const cam = state.camera;
  clearCamera(state);
  for (let closer = 6, i = 0; i < 40; i++) {
    const { share } = coverage(state);
    let lit = 0;
    let big = 0;
    state.shards.forEach((s, k) => {
      if (s.kind === KIND.BACKDROP) return;
      lit += share[k];
      if (share[k] > share[big]) big = k;
    });
    if (share[big] > PLATE_MAX || share[big] > PLATE_MAX_LIT * lit) {
      scalePiece(state.shards[big], 0.93);
    } else if (lit < LIT_WANTED && cam.dist > NEAREST && closer-- > 0) {
      cam.dist = Math.max(NEAREST, cam.dist * Math.min(0.97, Math.max(0.8, Math.sqrt(lit / LIT_WANTED))));
      clearCamera(state);
    } else break;
  }
  // A piece shrunk towards the origin may have come nearer the eye.
  clearCamera(state);
  cam.dist0 = cam.dist;
}

/** The most of the frame and of the lit part one colour family may hold, and
 *  the least of the lit part each must have. */
const FAMILY_MAX_FRAME = 0.5;
const FAMILY_MAX_LIT = 0.6;
const FAMILY_MIN_LIT = 0.06;

/** How much of the frame each colour family covers. */
export function familyShares(state: ShardState, share = coverage(state).share): [number, number, number] {
  const out: [number, number, number] = [0, 0, 0];
  state.shards.forEach((s, i) => {
    const f = FAMILY[s.colour];
    if (f >= 0) out[f] += share[i];
  });
  return out;
}

/** Gives every shot all three families, none of them over about half: plates of
 *  the biggest family take the smallest one's colour. `just` are plates a
 *  recolour cut has swapped, which keep their new colour, or the cut would be
 *  undone in the frame it lands. */
function balanceColours(state: ShardState, just: readonly number[] = []): void {
  const { share } = coverage(state);
  // How uneven three shares are; a missing family is worse than any imbalance.
  const uneven = (f: number[]): number => {
    const least = Math.min(...f);
    return Math.max(...f) - least + (least < FAMILY_MIN_LIT * (f[0] + f[1] + f[2]) ? 1 : 0);
  };
  for (let i = 0; i < 8; i++) {
    const families = familyShares(state, share);
    const lit = families[0] + families[1] + families[2];
    if (lit <= 0) return;
    const most = families.indexOf(Math.max(...families));
    const least = families.indexOf(Math.min(...families));
    if (families[most] <= FAMILY_MAX_FRAME && families[most] <= FAMILY_MAX_LIT * lit && families[least] >= FAMILY_MIN_LIT * lit) return;
    // The plate that leaves the three closest to even.
    let pick = -1;
    let best = uneven(families);
    state.shards.forEach((s, k) => {
      const f = FAMILY[s.colour];
      if (s.kind === KIND.BLADE || f < 0 || f === least || just.includes(k) || share[k] <= 0) return;
      const after = families.slice();
      after[f] -= share[k];
      after[least] += share[k];
      const gap = uneven(after);
      if (gap < best) {
        best = gap;
        pick = k;
      }
    });
    if (pick < 0) return;
    state.shards[pick].colour = least === 0 ? COLOUR.YELLOW : least === 1 ? COLOUR.ROSE : pick % 2 ? COLOUR.VIOLET : COLOUR.BLUE;
  }
}

/** The regime-2 ground: a big dark plate behind the cluster, square to the
 *  camera, its edges still in frame the way the reference's are. */
const BACKDROP_BEHIND = 2.4;
const BACKDROP_SIZE = 9;
function placeBackdrop(state: ShardState): void {
  const b = state.shards.find((s) => s.kind === KIND.BACKDROP);
  if (!b) return;
  const toCam = normalize(cameraBasis(state.camera).pos);
  b.x = -toCam[0] * BACKDROP_BEHIND;
  b.y = -toCam[1] * BACKDROP_BEHIND;
  b.z = -toCam[2] * BACKDROP_BEHIND;
  b.nx = toCam[0];
  b.ny = toCam[1];
  b.nz = toCam[2];
  const helper: [number, number, number] = Math.abs(toCam[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const axis = normalize(cross(toCam, helper));
  b.ax = axis[0];
  b.ay = axis[1];
  b.az = axis[2];
  b.length = BACKDROP_SIZE;
  b.width = BACKDROP_SIZE;
}

/** Plates turn part-way toward the camera (FACE_MIX), staying perpendicular
 *  to their own axis; blades are thin enough to be left alone. */
function faceCamera(state: ShardState): void {
  const { pos } = cameraBasis(state.camera);
  for (const s of state.shards) {
    if (s.kind === KIND.BLADE) continue;
    // From the piece itself: a plate near the eye and off its axis is seen
    // from quite another side than the cluster is.
    const toCam = normalize([pos[0] - s.x, pos[1] - s.y, pos[2] - s.z]);
    let axis: [number, number, number] = [s.ax, s.ay, s.az];
    let d = dot(toCam, axis);
    if (Math.abs(d) > POINTS_AT_EYE) {
      const flat = normalize([axis[0] - toCam[0] * d, axis[1] - toCam[1] * d, axis[2] - toCam[2] * d]);
      const keep = Math.sqrt(1 - POINTS_AT_EYE * POINTS_AT_EYE);
      d = Math.sign(d) * POINTS_AT_EYE;
      axis = [flat[0] * keep + toCam[0] * d, flat[1] * keep + toCam[1] * d, flat[2] * keep + toCam[2] * d];
      [s.ax, s.ay, s.az] = axis;
    }
    const perp: [number, number, number] = [toCam[0] - axis[0] * d, toCam[1] - axis[1] * d, toCam[2] - axis[2] * d];
    if (Math.hypot(perp[0], perp[1], perp[2]) < 1e-4) continue;
    const nCam = normalize(perp);
    let n: [number, number, number] = [s.nx, s.ny, s.nz];
    if (n[0] * nCam[0] + n[1] * nCam[1] + n[2] * nCam[2] < 0) n = [-n[0], -n[1], -n[2]];
    const mixed: [number, number, number] = [
      n[0] * (1 - FACE_MIX) + nCam[0] * FACE_MIX,
      n[1] * (1 - FACE_MIX) + nCam[1] * FACE_MIX,
      n[2] * (1 - FACE_MIX) + nCam[2] * FACE_MIX,
    ];
    const dm = mixed[0] * axis[0] + mixed[1] * axis[1] + mixed[2] * axis[2];
    const out = normalize([mixed[0] - axis[0] * dm, mixed[1] - axis[1] * dm, mixed[2] - axis[2] * dm]);
    s.nx = out[0];
    s.ny = out[1];
    s.nz = out[2];
  }
}

/** The largest panel starts nearest the camera, so a shot has a front. */
function frontLargest(state: ShardState): void {
  const s = state.shards[0];
  if (!s || s.kind !== KIND.PANEL) return;
  const { pos } = cameraBasis(state.camera);
  const d = normalize(pos);
  const k = 0.55 * state.camera.dist * 0.3;
  s.x = d[0] * k;
  s.y = d[1] * k;
  s.z = d[2] * k;
}

function applyCut(state: ShardState, kind: CutKind, opts: AdvanceOptions): void {
  if (kind === CUT.CLUSTER) {
    state.camera = randomCamera(state.rng);
    rebuild(state, opts);
  } else if (kind === CUT.CAMERA) {
    state.camera = randomCamera(state.rng);
    settle(state);
  } else {
    // Recolour the one to three shards built biggest, never to the same colour.
    const n = 1 + Math.floor(state.rng() * 3);
    const just: number[] = [];
    for (let i = 0; i < n && i < state.shards.length; i++) {
      const s = state.shards[i];
      if (s.kind === KIND.BACKDROP) continue;
      const w = COLOUR_WEIGHTS[s.kind].slice();
      w[s.colour] = 0;
      s.colour = pickWeighted(state.rng, w);
      just.push(i);
    }
    balanceColours(state, just);
  }
  state.cuts[kind]++;
}

/** Between-cut caps (advanceShards): a shot held for minutes settles, instead
 *  of the cluster shrinking to a speck or a plate growing into the eye. */
export const DOLLY_MAX_FACTOR = 1.5;
export const GROW_CAP: Record<ShardKind, number> = { [KIND.PANEL]: 0.25, [KIND.BLADE]: 1.2, [KIND.FRAGMENT]: 0.8, [KIND.BACKDROP]: 0 };

/** How long a push takes to ease back, once the pulse that made it is gone. */
const PUSH_EASE_SEC = 0.25;
const WARM_UP_SEC = 0.1;
const COOL_DOWN_SEC = 3;
/** How far a full push throws the tip out and shifts the whole plate, as
 *  fractions of its length. */
const PUSH_TIP: Record<ShardKind, number> = { [KIND.PANEL]: 0.12, [KIND.BLADE]: 0.6, [KIND.FRAGMENT]: 0.3, [KIND.BACKDROP]: 0 };
const PUSH_SHIFT: Record<ShardKind, number> = { [KIND.PANEL]: 0.08, [KIND.BLADE]: 0, [KIND.FRAGMENT]: 0, [KIND.BACKDROP]: 0 };

/** Where the two ends of a piece are drawn, in fractions of its length past
 *  where it was built. `push` is ShardState.push times the Push slider. */
function drawnGrowth(s: Shard, push: number): { tip: number; base: number } {
  const base = PUSH_SHIFT[s.kind] * push;
  return { tip: base + s.grow + PUSH_TIP[s.kind] * push, base };
}

/** Aspect of the whole room-space canvas, not this device's slice of it: a
 *  slice w x h (fractions of the room) of a drawing buffer bw x bh is a
 *  room (bw / w) x (bh / h) px. Same formula as meshGrid.ts's roomAspect()
 *  in GLSL; 1 slice = the buffer's own aspect. */
export function roomAspect(bufferW: number, bufferH: number, slice: { w: number; h: number }): number {
  return (bufferW * slice.h) / Math.max(1e-6, bufferH * slice.w);
}

/** One frame. `hit` is this frame's beatListener.ts reading (index.ts's
 *  CUT_LISTENER, already resolved against hold/refractory) — no cut without
 *  a trigger, so silence freezes the picture (see the file header). `fired`
 *  is a fresh arrangement: rolls a cut kind and applies it outright.
 *  `reason === "held" | "refractory"` is a trigger landing on the same
 *  beat/onset a previous one already spent: the first roll still applies immediately if it happens to land on a
 *  recolour on its own; only an arranging first roll (cluster/camera) is
 *  gated behind a second roll that must also land on a recolour, or nothing
 *  cuts at all. Nothing else cuts. `kick` and `level` are the readings of the
 *  Push and Spin wires; past 1 (several sources on one) they count as 1.
 *  Returns the cut applied, or null. */
export function advanceShards(
  state: ShardState,
  dt: number,
  hit: Pick<ListenResult, "fired" | "reason">,
  kick: number,
  level: number,
  opts: AdvanceOptions,
): CutKind | null {
  dt = Math.max(0, Math.min(0.25, dt));
  level = Math.max(0, Math.min(1, level));
  let applied: CutKind | null = null;

  const reshaped = Math.max(opts.aspect / state.aspect, state.aspect / opts.aspect) > ASPECT_STEP;
  if (reshaped || hit.fired) state.aspect = opts.aspect;
  if (state.builtWith && formDrift(state.builtWith, opts) > FORM_REBUILD_STEP) {
    // A Form slider was dragged: rebuild in place so the change shows now.
    rebuild(state, opts);
  } else if (reshaped) {
    settle(state);
  }

  if (hit.fired) {
    const kind = pickCut(state.rng);
    applyCut(state, kind, opts);
    applied = kind;
  } else if (hit.reason === "held" || hit.reason === "refractory") {
    const kind = pickCut(state.rng);
    if (kind === CUT.RECOLOUR) {
      applyCut(state, kind, opts);
      applied = kind;
    } else if (pickCut(state.rng) === CUT.RECOLOUR) {
      applyCut(state, CUT.RECOLOUR, opts);
      applied = CUT.RECOLOUR;
    }
  }

  state.push = Math.max(Math.min(1, kick), state.push * Math.exp(-dt / PUSH_EASE_SEC));
  const catchUp = state.push > state.warmth ? WARM_UP_SEC : COOL_DOWN_SEC;
  state.warmth += (state.push - state.warmth) * (1 - Math.exp(-dt / catchUp));
  const rate = opts.extend * state.push;
  const eyes = eyesOf(state.camera, opts.distance);
  for (const s of state.shards) s.grow = Math.min(s.grow + s.extend * rate * dt, growthRoom(s, eyes, opts.extend));
  // A little of the view's motion is left at zero loudness, so silence drifts
  // instead of freezing.
  const cam = state.camera;
  cam.roll += cam.rollRate * opts.spin * (0.3 + 4 * level) * dt;
  cam.sway += opts.spin * (0.1 + 0.9 * level) * dt;
  cam.dist = Math.min(cam.dist + cam.dollyRate * level * dt, cam.dist0 * DOLLY_MAX_FACTOR);
  return applied;
}

/** Vertices per prism instance: two triangular caps plus three quad sides. */
export const PRISM_VERTS = 24;

/** Which face a vertex id belongs to: 0/1 = front/back cap, 2..4 = the side
 *  along edge (k, k+1) of the triangle. Mirrors glsl.ts. */
export function faceOf(vertexId: number): number {
  if (vertexId < 3) return 0;
  if (vertexId < 6) return 1;
  return 2 + Math.floor((vertexId - 6) / 6);
}

/** The triangle corner (0..2) and side (+1 front / -1 back) a vertex id
 *  sits at. Mirrors glsl.ts. */
export function cornerOf(vertexId: number): { corner: number; side: number } {
  if (vertexId < 3) return { corner: vertexId, side: 1 };
  if (vertexId < 6) return { corner: 2 - (vertexId - 3), side: -1 };
  const k = Math.floor((vertexId - 6) / 6);
  const s = (vertexId - 6) % 6;
  // Quad (k front, k+1 front, k+1 back) + (k front, k+1 back, k back).
  const cornerA = k;
  const cornerB = (k + 1) % 3;
  switch (s) {
    case 0:
      return { corner: cornerA, side: 1 };
    case 1:
      return { corner: cornerB, side: 1 };
    case 2:
      return { corner: cornerB, side: -1 };
    case 3:
      return { corner: cornerA, side: 1 };
    case 4:
      return { corner: cornerB, side: -1 };
    default:
      return { corner: cornerA, side: -1 };
  }
}

/** Packs the cluster into the four vec4 uniform arrays glsl.ts reads.
 *  `push` as in drawnGrowth. Returns how many instances to draw. */
export function packShards(
  shards: Shard[],
  push: number,
  a: Float32Array,
  b: Float32Array,
  c: Float32Array,
  d: Float32Array,
): number {
  const n = Math.min(shards.length, MAX_SHARDS);
  for (let i = 0; i < n; i++) {
    const s = shards[i];
    const o = i * 4;
    const g = drawnGrowth(s, push);
    const mid = s.length * (g.tip + g.base) * 0.5;
    a[o] = s.x + s.ax * mid;
    a[o + 1] = s.y + s.ay * mid;
    a[o + 2] = s.z + s.az * mid;
    a[o + 3] = s.length * (1 + g.tip - g.base);
    b[o] = s.ax;
    b[o + 1] = s.ay;
    b[o + 2] = s.az;
    b[o + 3] = s.width;
    c[o] = s.nx;
    c[o + 1] = s.ny;
    c[o + 2] = s.nz;
    c[o + 3] = s.thickness;
    d[o] = s.colour;
    d[o + 1] = s.taper;
    d[o + 2] = s.grow;
    d[o + 3] = s.kind;
  }
  return n;
}
