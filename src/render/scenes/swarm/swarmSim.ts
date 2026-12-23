// Swarm simulation -- the pure half of the Entropic Collapse scene (no GL, no
// DOM, so tests/swarmSim.test.ts runs it directly). Our own design, found in
// a numpy prototype (docs/scenes/swarm.md's Materials names where it is kept)
// before it was ported here; nothing in it is taken from anyone else's code.
//
// Every particle has a position, a velocity and a phase. Three couplings:
//
// 1. All pairs repel with a 1/r force. With the trap (below) this sets the
//    rim's radius by Gauss's law -- the repulsion from everything inside a
//    ring balances the trap at the same radius however packed the core is --
//    so the core can breathe while the rim holds still.
// 2. Close pairs (inside `mind`) attract, but only as much as both particles
//    are *locked*: a particle's lock is a slow average of how closely its
//    phase follows its own neighbourhood's mean phase (over the same reach),
//    so drifters (whose natural rate differs, `omegaSpread`) average out near
//    zero and never pull in, while in-step particles pull together -- first
//    as local clumps, then as one dense core. A core packed tighter than its
//    share of the trap expels the drifters into a thin annulus: the dark gap
//    and the rim. The attraction strength `attract` can swing with
//    the caller's `breathWave`; the scene holds it at the middle.
// 3. Phases pull toward neighbours (a Kuramoto coupling weighted by
//    closeness, `phaseLength`) with a little noise (`noise`, the "heat").
//
// A weak trap toward the centroid keeps the swarm from drifting off; its
// strength is the collapse ramp (`collapseTrap`) -- the scattered start only
// falls into one body as the ramp rises, which is what makes the collapse
// take seconds instead of one.
//
// Some particles are free (`freeShare`): the core never pulls them, and each has
// its own loose trap and its own slow wandering, so they web the space around
// the body. Every particle also has a fixed depth; `project` turns it into
// parallax and the draw into size and brightness. Neither feeds the physics.
//
// World units are the prototype's pixels: the reference frame was 720 px
// tall, so a world length L is L / WORLD_HALF_HEIGHT half-heights on screen.
// The origin is (0, 0). Equal and opposite pair forces make the swarm's total
// momentum a constant (tests/swarmSim.test.ts checks it with the trap off).
//
// Inputs the scene supplies each step, not state kept here: `breathWave`
// (0..1) and `trapScale` (a factor on the trap). A hit is `scatterPhases`; a
// drop is `rescatter`.

/** Half the reference frame's height, in world units. */
export const WORLD_HALF_HEIGHT = 360;
/** Half-height of the scattered start box, in world units. */
const SPAWN_HALF_H = 280;
/** The prototype's start box half-width; the scene passes a wider one. */
const DEFAULT_SPAWN_HALF_W = 355;

export interface SwarmParams {
  /** Rim: all-pairs repulsion strength, force = -repulsion / max(r, repulsionFloor). */
  repulsion: number;
  repulsionFloor: number;
  /** Core: peak attraction between two fully locked particles. */
  attract: number;
  /** Locked particles closer than this push apart hard, so the core packs into
   *  a mesh and never into a dot; 0 turns it off. */
  coreSpacing: number;
  /** How much `breathWave` swings the attraction (1 = 0..2x at the extremes). */
  breath: number;
  /** Attraction reaches this far (world units), fading to 0 at the edge. */
  mind: number;
  /** Exponent on the lock gate: higher = only the most locked pull. */
  sharp: number;
  /** Seconds the lock average takes to follow the swarm phase. */
  lockTau: number;
  /** Phase coupling strength (Kuramoto K). */
  phaseCoupling: number;
  /** How far (world units) the phase coupling reaches (exponential falloff). */
  phaseLength: number;
  /** Spread of the particles' natural rates (a Cauchy draw times this). */
  omegaSpread: number;
  /** Phase noise: the swarm's temperature. */
  noise: number;
  /** Pull toward the centroid at trapScale = 1. */
  trap: number;
  /** Velocity drag (per second is drag * 4). */
  drag: number;
  /** The body trap's own factor along each axis, on top of trapScale. */
  trapX: number;
  trapY: number;
  /** Share of the particles that stay free: never pulled into the core, held
   *  only by a loose trap of their own, wandering at their own pace. */
  freeShare: number;
  /** The free particles' trap along each axis, before their own factor. */
  freeTrapX: number;
  freeTrapY: number;
  /** Strength of a free particle's wandering push. */
  wander: number;
}

/** The tuned values from the prototype (its MODE 3 settings). */
export const DEFAULT_SWARM_PARAMS: SwarmParams = {
  repulsion: 27556,
  repulsionFloor: 6,
  attract: 600,
  coreSpacing: 0,
  breath: 0.5,
  mind: 150,
  sharp: 2,
  lockTau: 0.5,
  phaseCoupling: 8,
  phaseLength: 120,
  omegaSpread: 0.8,
  noise: 0.3,
  trap: 1,
  drag: 0.3,
  trapX: 1,
  trapY: 1,
  freeShare: 0,
  freeTrapX: 0.15,
  freeTrapY: 0.15,
  wander: 14,
};

/** Each free particle's trap is freeTrapX/Y times its own factor between these:
 *  the loosest pass the frame's edge, the tightest cross the body's rim. */
const FREE_TRAP_MIN = 0.75;
const FREE_TRAP_MAX = 2;
/** How much of the repulsion acts between a free particle and the body. At 1
 *  the body sweeps them all to the two ends of a wide frame. */
const FREE_PUSH = 0.3;
/** The push at zero distance under coreSpacing. It has to carry the pull of the
 *  whole core on a few neighbours, hence its size. */
const CORE_PUSH = 150000;
/** A drop's throw covers about two thirds of its distance in this time. */
const BURST_TAU = 0.35;

/** The trap along each axis that holds the whole swarm, spread evenly, in an
 *  ellipse with these half-axes: the uniform charged disc's own field, so the
 *  net can be told how large to open instead of how hard to be pulled. */
export function trapForEllipse(p: SwarmParams, halfX: number, halfY: number): [number, number] {
  const k = (2 * p.repulsion) / (halfX + halfY);
  return [k / halfX, k / halfY];
}

/** How many particles, from the front of the arrays, are free. */
export function freeCount(count: number, share: number): number {
  return Math.round(count * share);
}

export interface Swarm {
  count: number;
  x: Float64Array;
  y: Float64Array;
  vx: Float64Array;
  vy: Float64Array;
  theta: Float64Array;
  /** The unit Cauchy draw behind each particle's natural rate, so the
   *  spread can change live: omega_i = omegaSpread * cauchy_i. */
  cauchy: Float64Array;
  lock: Float64Array;
  /** What is left of a drop's throw, world units per second. */
  bx: Float64Array;
  by: Float64Array;
  /** 0 far .. 1 near, most of them far; fixed for a particle's life. */
  depth: Float64Array;
  /** Where each particle is drawn: its place, spread by depth (`project`). */
  sx: Float64Array;
  sy: Float64Array;
  /** Seconds stepped so far: the clock of the free particles' wandering. */
  time: number;
  /** The swarm's mean phase as of the last step. */
  psi: number;
  /** Scratch for the per-step phase deltas and forces. */
  fx: Float64Array;
  fy: Float64Array;
  dth: Float64Array;
  lk: Float64Array;
  /** Scratch: Σ q·sin θj and Σ q·cos θj over the neighbours inside the
   *  attraction's reach (q its own falloff) -- the local mean phase a lock
   *  measures against -- and each phase's own sin/cos for the step. */
  locSin: Float64Array;
  locCos: Float64Array;
  sinTh: Float64Array;
  cosTh: Float64Array;
  rng: () => number;
}

/** mulberry32 -- a small seeded PRNG in [0, 1). */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One standard normal draw (Box-Muller) from `rng`. */
function gauss(rng: () => number): number {
  const u = 1 - rng(); // (0, 1]
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

const TWO_PI = Math.PI * 2;
/** Steps of this, modulo 1, spread any number of particles evenly. */
const GOLDEN = 0.6180339887;

function wrapPi(a: number): number {
  a = (a + Math.PI) % TWO_PI;
  if (a < 0) a += TWO_PI;
  return a - Math.PI;
}

function scatterPositions(s: Swarm, spawnHalfW: number): void {
  for (let i = 0; i < s.count; i++) {
    s.x[i] = (s.rng() * 2 - 1) * spawnHalfW;
    s.y[i] = (s.rng() * 2 - 1) * SPAWN_HALF_H;
    s.vx[i] = 0;
    s.vy[i] = 0;
    s.lock[i] = 0;
    s.bx[i] = 0;
    s.by[i] = 0;
  }
}

export function createSwarm(count: number, seed: number, spawnHalfW = DEFAULT_SPAWN_HALF_W): Swarm {
  const rng = createRng(seed);
  const s: Swarm = {
    count,
    x: new Float64Array(count),
    y: new Float64Array(count),
    vx: new Float64Array(count),
    vy: new Float64Array(count),
    theta: new Float64Array(count),
    cauchy: new Float64Array(count),
    lock: new Float64Array(count),
    bx: new Float64Array(count),
    by: new Float64Array(count),
    depth: new Float64Array(count),
    sx: new Float64Array(count),
    sy: new Float64Array(count),
    time: 0,
    psi: 0,
    fx: new Float64Array(count),
    fy: new Float64Array(count),
    dth: new Float64Array(count),
    lk: new Float64Array(count),
    locSin: new Float64Array(count),
    locCos: new Float64Array(count),
    sinTh: new Float64Array(count),
    cosTh: new Float64Array(count),
    rng,
  };
  scatterPositions(s, spawnHalfW);
  for (let i = 0; i < count; i++) {
    s.theta[i] = wrapPi(rng() * TWO_PI);
    const c = Math.tan(Math.PI * (rng() - 0.5));
    s.cauchy[i] = Math.max(-20, Math.min(20, c));
    s.depth[i] = Math.pow(rng(), DEPTH_BIAS);
  }
  project(s);
  return s;
}

/** Above 1 leaves most particles far away and a few near. */
const DEPTH_BIAS = 2.2;
/** The depth that doesn't move when the view does. */
const DEPTH_PIVOT = 0.3;

/** Places every particle on screen (world units): `spread` moves near ones out
 *  from the centre and far ones in, `swayX`/`swayY` shift near ones against far
 *  ones, as a camera that drifts sideways would. */
export function project(s: Swarm, spread = 0, swayX = 0, swayY = 0, centreX = 0, centreY = 0): void {
  for (let i = 0; i < s.count; i++) {
    const d = s.depth[i] - DEPTH_PIVOT;
    s.sx[i] = s.x[i] + d * (spread * (s.x[i] - centreX) + swayX);
    s.sy[i] = s.y[i] + d * (spread * (s.y[i] - centreY) + swayY);
  }
}

/** Mean phase of the swarm. */
function meanPhase(s: Swarm): number {
  let sn = 0;
  let cs = 0;
  for (let i = 0; i < s.count; i++) {
    sn += Math.sin(s.theta[i]);
    cs += Math.cos(s.theta[i]);
  }
  return Math.atan2(sn, cs);
}

/** The collapse ramp: the trap strength factor, eased in (cubic) from 0.04
 *  to 1 over `seconds`, `tSinceStart` seconds after the collapse began. Eased
 *  in rather than smoothstepped so the first seconds belong to the local
 *  clumps, not the trap: a strong early trap shrank the whole net as one
 *  box. */
export function collapseTrap(tSinceStart: number, seconds: number): number {
  const u = seconds <= 0 ? 1 : Math.max(0, Math.min(1, tSinceStart / seconds));
  return 0.04 + 0.96 * u * u * u;
}

/** exp(-x) in steps fine enough for the phase pull, up to where it is nothing:
 *  Math.exp was the dearest part of the pair loop. */
const FALLOFF_PER_UNIT = 128;
const FALLOFF = Float64Array.from({ length: 6 * FALLOFF_PER_UNIT }, (_, i) => Math.exp(-(i + 0.5) / FALLOFF_PER_UNIT));

/** One fixed step of dt seconds. `breathWave` is 0..1 (a beat wave: 1 on the
 *  beat), `trapScale` the collapse ramp (collapseTrap). */
export function stepSwarm(s: Swarm, p: SwarmParams, dt: number, breathWave = 0.5, trapScale = 1): void {
  const n = s.count;
  const { x, y, vx, vy, theta, lock, fx, fy, dth, lk, locSin, locCos, sinTh, cosTh } = s;

  // Lock: a slow average of how closely each phase sits to its own
  // neighbourhood's mean phase (updated after the pair loop below, so this step attracts
  // on last step's locks). Local, not the swarm's mean: with random starting
  // phases the global mean is ~0 and nothing would pull until the whole swarm
  // had synced; locally, in-step clumps form first and merge -- the way the
  // reference's scattered net gathers.
  s.psi = meanPhase(s);
  const free = freeCount(n, p.freeShare);
  const lockRate = Math.min(1, dt / p.lockTau);
  for (let i = 0; i < n; i++) {
    const l = i >= free && lock[i] > 0 ? lock[i] : 0;
    lk[i] = p.sharp === 2 ? l * l : Math.pow(l, p.sharp);
    fx[i] = 0;
    fy[i] = 0;
    dth[i] = 0;
    locSin[i] = 0;
    locCos[i] = 0;
    sinTh[i] = Math.sin(theta[i]);
    cosTh[i] = Math.cos(theta[i]);
  }

  const a = p.attract * (1 + p.breath * (2 * breathWave - 1));
  const invN = 1 / n;
  const push = p.repulsion * FREE_PUSH;
  /** The share of the whole swarm's repulsion a free particle feels. */
  const felt = (free + (n - free) * FREE_PUSH) * invN;
  const mind = p.mind;
  const invMind2 = 1 / (mind * mind);
  const invPl = 1 / p.phaseLength;
  const k = p.phaseCoupling * invN;

  let cx = 0;
  let cy = 0;
  for (let i = free; i < n; i++) {
    cx += x[i];
    cy += y[i];
  }
  cx /= Math.max(1, n - free);
  cy /= Math.max(1, n - free);

  for (let i = 0; i < n; i++) {
    const xi = x[i];
    const yi = y[i];
    const lki = lk[i];
    let fxi = fx[i];
    let fyi = fy[i];
    let di = dth[i];
    let si = locSin[i];
    let ci = locCos[i];
    const sThi = sinTh[i];
    const cThi = cosTh[i];
    for (let j = i + 1; j < n; j++) {
      const ddx = x[j] - xi;
      const ddy = y[j] - yi;
      const r = Math.max(Math.sqrt(ddx * ddx + ddy * ddy), 1e-6);
      let f = -(i < free && j >= free ? push : p.repulsion) / (r > p.repulsionFloor ? r : p.repulsionFloor);
      if (r < mind) {
        const q = 1 - r * r * invMind2;
        f += a * lki * lk[j] * q;
        if (r < p.coreSpacing) f -= CORE_PUSH * lki * lk[j] * (1 - r / p.coreSpacing);
        // The local mean phase, over the neighbours this pair force reaches.
        si += q * sinTh[j];
        ci += q * cosTh[j];
        locSin[j] += q * sThi;
        locCos[j] += q * cThi;
      }
      const fr = (f * invN) / r;
      const gx = fr * ddx;
      const gy = fr * ddy;
      fxi += gx;
      fyi += gy;
      fx[j] -= gx;
      fy[j] -= gy;
      const at = (r * invPl * FALLOFF_PER_UNIT) | 0;
      if (at < FALLOFF.length) {
        const t = k * FALLOFF[at] * (sinTh[j] * cThi - cosTh[j] * sThi);
        di += t;
        dth[j] -= t;
      }
    }
    fx[i] = fxi;
    fy[i] = fyi;
    dth[i] = di;
    locSin[i] = si;
    locCos[i] = ci;
  }
  for (let i = 0; i < n; i++) {
    // cos(θi − local mean phase) = (cos θi·C + sin θi·S) / |(S, C)|.
    const m = Math.hypot(locSin[i], locCos[i]);
    const target = m > 1e-9 ? (cosTh[i] * locCos[i] + sinTh[i] * locSin[i]) / m : 0;
    lock[i] += (target - lock[i]) * lockRate;
  }

  const trap = p.trap * trapScale;
  const damp = Math.exp(-p.drag * 4 * dt);
  const noiseAmp = p.noise * Math.sqrt(dt);
  const rng = s.rng;
  const burstLeft = Math.exp(-dt / BURST_TAU);
  s.time += dt;
  for (let i = 0; i < n; i++) {
    let tx = trap * p.trapX;
    let ty = trap * p.trapY;
    let ax = fx[i];
    let ay = fy[i];
    if (i < free) {
      const own = FREE_TRAP_MIN + (FREE_TRAP_MAX - FREE_TRAP_MIN) * ((i * GOLDEN) % 1);
      tx = p.freeTrapX * felt * own;
      ty = p.freeTrapY * felt * own;
      const pace = 0.25 + 0.35 * ((i * GOLDEN * 7) % 1);
      ax += p.wander * Math.sin(s.time * pace + i * 2.4);
      ay += p.wander * Math.cos(s.time * pace * 0.83 + i * 4.1);
    }
    vx[i] = (vx[i] + (ax + tx * (cx - x[i])) * dt) * damp;
    vy[i] = (vy[i] + (ay + ty * (cy - y[i])) * dt) * damp;
    x[i] += (vx[i] + s.bx[i]) * dt;
    y[i] += (vy[i] + s.by[i]) * dt;
    s.bx[i] *= burstLeft;
    s.by[i] *= burstLeft;
    let th = theta[i] + (p.omegaSpread * s.cauchy[i] + dth[i]) * dt;
    if (noiseAmp > 0) th += noiseAmp * gauss(rng);
    theta[i] = wrapPi(th);
  }
}

/** The most of the swarm one full-strength hit flings out of step. */
export const SCATTER_MAX_SHARE = 0.1;
/** About how far a hit throws a particle, world units: from inside the body
 *  to clear of its rim. */
const SCATTER_THROW = 170;

/** A hit: a random share of the particles (`amount` * SCATTER_MAX_SHARE,
 *  amount 0..1) each get a phase kick of half to a whole turn, the rest are
 *  untouched. A flung particle loses its lock, is thrown outwards
 *  (SCATTER_THROW) and rejoins the core when it re-syncs -- the "trying to escape" look -- while
 *  the core itself stays whole. (Kicking every phase a little dissolved the
 *  core outright at one hit per beat.) The first `free` particles are left out. */
export function scatterPhases(s: Swarm, amount: number, rng: () => number = s.rng, free = 0): void {
  if (amount <= 0) return;
  const share = Math.min(1, amount) * SCATTER_MAX_SHARE;
  let cx = 0;
  let cy = 0;
  for (let i = free; i < s.count; i++) {
    cx += s.x[i];
    cy += s.y[i];
  }
  cx /= Math.max(1, s.count - free);
  cy /= Math.max(1, s.count - free);
  for (let i = free; i < s.count; i++) {
    if (rng() >= share) continue;
    const kick = Math.PI * (0.5 + 0.5 * rng()) * (rng() < 0.5 ? -1 : 1);
    s.theta[i] = wrapPi(s.theta[i] + kick);
    s.lock[i] = 0;
    const dx = s.x[i] - cx;
    const dy = s.y[i] - cy;
    const r = Math.max(1, Math.hypot(dx, dy));
    const v = (SCATTER_THROW * (0.6 + 0.8 * rng())) / BURST_TAU;
    s.bx[i] += (dx / r) * v;
    s.by[i] += (dy / r) * v;
  }
}

/** A drop: every particle is thrown from where it is towards its own random
 *  place in the start box, `amount` (0..1) of the way there, and that share of
 *  them lose their phase and lock. The scene lets the net fall back in. */
export function rescatter(s: Swarm, amount: number, rng: () => number = s.rng, spawnHalfW = DEFAULT_SPAWN_HALF_W): void {
  for (let i = 0; i < s.count; i++) {
    s.bx[i] = ((rng() * 2 - 1) * spawnHalfW - s.x[i]) * (amount / BURST_TAU);
    s.by[i] = ((rng() * 2 - 1) * SPAWN_HALF_H - s.y[i]) * (amount / BURST_TAU);
    if (rng() >= amount) continue;
    s.theta[i] = wrapPi(rng() * TWO_PI);
    s.lock[i] = 0;
  }
}

/** Floats per edge written by collectEdges: x0, y0, x1, y1, c0, c1,
 *  alpha, depth. */
export const EDGE_STRIDE = 8;

/** Neighbour counts (within the edge reach) between which a particle's colour
 *  coordinate runs in a straight line from 0 to 1 (the far end of the ramp).
 *  Dense = white, sparse = coloured: the reference's core is white, its rim
 *  rose, its loosest tips orange and yellow-green, and its spread-out sheet
 *  magenta in the middle and green at the edge -- colour follows crowding, not
 *  phase.
 *  Counted within CROWD_REACH whatever the lines' own reach, and as if the swarm
 *  had NEIGHBOUR_REF_COUNT particles, so the Reach and Particles settings don't
 *  repaint it. The settled core then counts well over a hundred and the rim
 *  around a dozen; NEIGHBOUR_REF_COUNT itself is the most a count can reach, so
 *  it has to stay above WHITE_NEIGHBOURS. */
const DENSE_NEIGHBOURS = 50;
const SPARSE_NEIGHBOURS = 0;
const NEIGHBOUR_REF_COUNT = 151.5;
/** World units: the lines' reach at the Reach setting's default. */
const CROWD_REACH = 117;

/** Below MAGENTA_AT, where phaseRamp (glsl.ts) turns from magenta to white, the
 *  line is stretched and reaches 0 only here. Every particle of a gathered body
 *  has more than DENSE_NEIGHBOURS, so unstretched all of it is one flat white;
 *  this leaves a white heart in a magenta body. */
const WHITE_NEIGHBOURS = 120;
const MAGENTA_AT = 0.25;

/** A particle's colour coordinate from its neighbour count: 0 crowded, 1 nearly alone. */
export function crowdColour(neighbours: number): number {
  const at = (DENSE_NEIGHBOURS - neighbours) / (DENSE_NEIGHBOURS - SPARSE_NEIGHBOURS);
  if (at >= MAGENTA_AT) return Math.min(1, at);
  const magenta = DENSE_NEIGHBOURS - MAGENTA_AT * (DENSE_NEIGHBOURS - SPARSE_NEIGHBOURS);
  return MAGENTA_AT * Math.max(0, (WHITE_NEIGHBOURS - neighbours) / (WHITE_NEIGHBOURS - magenta));
}

/** About how many neighbours a particle keeps lines to. A crowded one reaches
 *  less far, so that the packed core stays a mesh with holes in it: with every
 *  pair in reach drawn, it is a flat white ball. */
const LINK_NEIGHBOURS = 14;
/** How much further than the net's reach a lonely particle's lines may go, so
 *  that the loose web stays joined up. */
const LONELY_REACH = 1.5;

/** Edge-buffer room per particle -- every near pair past this is dropped. The
 *  net's own limit (LINK_NEIGHBOURS) stays well under it. */
export const EDGES_PER_PARTICLE = 24;

/** Lines dimmer than this aren't drawn: nobody sees them, and they cost as much
 *  as a bright one. */
const UNSEEN = 0.08;

/** Lines whose reach is shorter than this (world units) dim with it: they lie
 *  so close that at full light a tight knot is flat white. */
const PACKED_REACH = 26;

/** Below 1 keeps a long line brighter before it lets go. */
const LINE_FADE = 0.75;

/** Writes the lines of the net into `out` (EDGE_STRIDE floats each: where both
 *  ends are drawn, each end's colour coordinate -- 0 crowded, 1 nearly alone,
 *  from its neighbour count -- alpha, fading to 0 at the pair's own reach, and
 *  the pair's mean depth). A particle with more than LINK_NEIGHBOURS neighbours
 *  within `reach` has its own shorter reach, one with fewer a longer one, and a pair uses the shorter of its
 *  two. Returns the edge count, dropping the rest past the buffer's capacity.
 *  `colourOut`, when given, receives every particle's colour coordinate. */
export function collectEdges(s: Swarm, reach: number, out: Float32Array, colourOut?: Float64Array): number {
  const cap = Math.floor(out.length / EDGE_STRIDE);
  const n = s.count;
  const { sx, sy } = s;
  // Scratch, free between steps.
  const o = s.dth; // crowd counts, then colour coordinates
  const own = s.fy; // neighbour counts, then each particle's own reach
  const reach2 = reach * reach;
  o.fill(0, 0, n);
  own.fill(0, 0, n);
  for (let i = 0; i < n; i++) {
    const xi = sx[i];
    const yi = sy[i];
    for (let j = i + 1; j < n; j++) {
      const dx = sx[j] - xi;
      const dy = sy[j] - yi;
      const d2 = dx * dx + dy * dy;
      if (d2 < reach2) {
        own[i] += 1;
        own[j] += 1;
      }
      if (d2 < CROWD_REACH * CROWD_REACH) {
        o[i] += 1;
        o[j] += 1;
      }
    }
  }
  const norm = NEIGHBOUR_REF_COUNT / Math.max(1, n - 1);
  for (let i = 0; i < n; i++) {
    own[i] = reach * Math.min(LONELY_REACH, Math.sqrt(LINK_NEIGHBOURS / Math.max(1, own[i])));
    o[i] = crowdColour(o[i] * norm);
  }
  if (colourOut) colourOut.set(o.subarray(0, n));
  let m = 0;
  for (let i = 0; i < n && m < cap; i++) {
    const xi = sx[i];
    const yi = sy[i];
    const ri = own[i];
    const ri2 = ri * ri;
    for (let j = i + 1; j < n; j++) {
      const dx = sx[j] - xi;
      const dy = sy[j] - yi;
      const d2 = dx * dx + dy * dy;
      if (d2 >= ri2) continue;
      const r = Math.min(ri, own[j]);
      if (d2 >= r * r) continue;
      const light = Math.pow(1 - Math.sqrt(d2) / r, LINE_FADE) * Math.min(1, (r / PACKED_REACH) ** 1.5);
      if (light < UNSEEN) continue;
      const b = m * EDGE_STRIDE;
      out[b] = xi;
      out[b + 1] = yi;
      out[b + 2] = sx[j];
      out[b + 3] = sy[j];
      out[b + 4] = o[i];
      out[b + 5] = o[j];
      out[b + 6] = light;
      out[b + 7] = 0.5 * (s.depth[i] + s.depth[j]);
      if (++m >= cap) break;
    }
  }
  return m;
}

function percentile(sorted: number[], q: number): number {
  if (sorted.length === 0) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export interface SwarmMetrics {
  /** 90th percentile distance from the centroid, all particles (world units). */
  r90: number;
  /** The same over particles with lock > 0.6 (NaN with fewer than 10). */
  coreR90: number;
  /** Share of particles with lock > 0.6. */
  lockedShare: number;
  /** Kuramoto order parameter |mean e^(i theta)|. */
  order: number;
}

export function swarmMetrics(s: Swarm): SwarmMetrics {
  const n = s.count;
  let cx = 0;
  let cy = 0;
  let sn = 0;
  let cs = 0;
  for (let i = 0; i < n; i++) {
    cx += s.x[i];
    cy += s.y[i];
    sn += Math.sin(s.theta[i]);
    cs += Math.cos(s.theta[i]);
  }
  cx /= n;
  cy /= n;
  const all: number[] = [];
  const core: number[] = [];
  for (let i = 0; i < n; i++) {
    const r = Math.hypot(s.x[i] - cx, s.y[i] - cy);
    all.push(r);
    if (s.lock[i] > 0.6) core.push(r);
  }
  all.sort((a, b) => a - b);
  core.sort((a, b) => a - b);
  return {
    r90: percentile(all, 0.9),
    coreR90: core.length >= 10 ? percentile(core, 0.9) : NaN,
    lockedShare: core.length / n,
    order: Math.hypot(sn, cs) / n,
  };
}
