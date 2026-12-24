/**
 * Soap Film's clocks and events, kept out of the GL code: how far the film has
 * drained, the tear a drop makes, the kicks' punches, the thin patches that
 * let go below and rise, and the beads of water in front. Lengths are in film heights, times in
 * seconds, y up. A drop's tear is made smaller on a frame narrower than
 * high (index.ts), or it would empty a portrait screen.
 *
 * The film's life. `drain` climbs from 0 to 1 over DRAIN_SEC at Drain speed 1.
 * Then fresh film flows in from the edges over FLOW_IN_SEC, or, on a drop, a hole opens
 * (TEAR_OPEN_SEC) and a fresh film comes down over it like a curtain. Either
 * way the simulation marks the parcels that are fresh, and when they cover
 * everything `drain` goes back to 0 and the marks are wiped in the same frame:
 * a fresh parcel already looks like one on a film with `drain` 0, so nothing jumps.
 * What goes by the drain without a mark of its own (the camera, the lamp) reads
 * `drainShown`, which gets there as the fresh film does.
 */

/** Where a drive reading stops counting, however strong its wires: two sources at double weight read 4. */
const STRONG_READING = 1.5;
/** A drive reading as it is up to 1, then bending towards STRONG_READING. */
export const readingOf = (x: number): number => (x <= 1 ? x : STRONG_READING - (STRONG_READING - 1) * Math.exp((1 - x) / (STRONG_READING - 1)));

const DRAIN_SEC = 34;
/** Share of the draining that goes on with no music. */
const DRAIN_QUIET = 0.35;
/** A new scene starts part drained: the black's edge at about a third. */
const DRAIN_START = 0.3;
const FLOW_IN_SEC = 6;
const TEAR_OPEN_SEC = 0.75;
/** The hole's radius at Tear 1. */
const TEAR_RADIUS = 0.4;
const CURTAIN_FROM_SEC = 0.65;
const CURTAIN_SEC = 1.35;

export interface FilmClock {
  drain: number;
  /** 0 when no fresh film is flowing in from the edges, else how far it is, up to 1. */
  flowIn: number;
  /** Seconds since the tear began; -1 when there is none. */
  tearAge: number;
  tearX: number;
  tearY: number;
  tearSize: number;
  /** Set for one step when the fresh marks are to be wiped. */
  wipe: boolean;
}

export function createFilmClock(): FilmClock {
  return { drain: DRAIN_START, flowIn: 0, tearAge: -1, tearX: 0.5, tearY: 0.5, tearSize: 0, wipe: false };
}

/** False, and nothing torn, while the last tear's curtain is still coming down: a hit that repeats
 *  faster than that would hold the film open and black. */
export function startTear(c: FilmClock, size: number, rand: () => number): boolean {
  if (c.tearAge >= 0) return false;
  c.tearAge = 0;
  c.tearX = 0.3 + 0.4 * rand();
  c.tearY = 0.4 + 0.15 * rand();
  c.tearSize = size;
  return true;
}

export function advanceFilm(c: FilmClock, dt: number, speed: number, playing: number): void {
  c.wipe = false;
  if (c.tearAge >= 0) {
    c.tearAge += dt;
    if (c.tearAge > CURTAIN_FROM_SEC + CURTAIN_SEC) {
      c.tearAge = -1;
      c.flowIn = 0;
      c.drain = 0;
      c.wipe = true;
    }
    return;
  }
  if (c.flowIn > 0) {
    c.flowIn += dt / FLOW_IN_SEC;
    if (c.flowIn >= 1) {
      c.flowIn = 0;
      c.drain = 0;
      c.wipe = true;
    }
    return;
  }
  c.drain = Math.min(1, c.drain + (dt * Math.max(0, speed) * (DRAIN_QUIET + (1 - DRAIN_QUIET) * playing)) / DRAIN_SEC);
  if (c.drain >= 1 && speed > 0) c.flowIn = 1e-4;
}

/** The hole's radius now, 0 with none. It opens fast and slows. */
export function tearRadius(c: FilmClock): number {
  if (c.tearAge < 0) return 0;
  const t = Math.min(1, c.tearAge / TEAR_OPEN_SEC);
  return TEAR_RADIUS * c.tearSize * (1 - (1 - t) ** 2.2);
}

/** How strongly the rim of the hole shows: gone once it has stopped. */
export function tearRim(c: FilmClock): number {
  if (c.tearAge < 0) return 0;
  return Math.min(1, c.tearAge / 0.05) * Math.max(0, 1 - Math.max(0, c.tearAge - TEAR_OPEN_SEC) / 0.35);
}

/** Height of the falling fresh film's lower edge: above 1 before it shows, below 0 when it has covered everything. */
export function curtainEdge(c: FilmClock): number {
  if (c.tearAge < CURTAIN_FROM_SEC) return 2;
  const t = (c.tearAge - CURTAIN_FROM_SEC) / CURTAIN_SEC;
  return 1.05 - 1.25 * t ** 1.3;
}

/** How drained the film in the frame is by now, 0..1: falls to 0 as fresh film comes in, by either way. */
export function drainShown(c: FilmClock): number {
  const down = Math.min(1, Math.max(0, 1 - curtainEdge(c)));
  return c.drain * (1 - c.flowIn) * (1 - down * down * (3 - 2 * down));
}

/** One kick's push: a pair of counter-turning swirls either side of (x, y) and the jet between them along (dx, dy). */
export interface Punch {
  x: number;
  y: number;
  dx: number;
  dy: number;
  power: number;
  size: number;
  age: number;
}
export const PUNCHES = 3;
/** The push arrives over this long, so the film is moved, never snapped. */
const PUNCH_SEC = 0.04;
/** The share of a punch's push that falls into the next `dt`. `age` is its age before that step, or the first share is lost. */
export const punchShare = (age: number, dt: number): number => Math.max(0, Math.min(dt, PUNCH_SEC - age)) / PUNCH_SEC;

/** How far a punch shoves the film around it outwards, in film heights: there
 *  within a few frames and slowly given back. The swirls take a beat to turn,
 *  and without this a kick is seen late. */
export function joltOf(k: Punch): number {
  return k.power * 0.0205 * Math.min(1, k.age / 0.07) * Math.exp(-Math.max(0, k.age - 0.07) / 0.6);
}

export const idlePunch = (): Punch => ({ x: 0, y: 0, dx: 0, dy: 1, power: 0, size: 0.1, age: 9 });

/** A thin patch: film that lets go below the edge, blackens and rises. */
export interface Patch {
  x: number;
  y: number;
  r: number;
  age: number;
  life: number;
  /** 0..1: how thin it gets. */
  depth: number;
}
export const PATCHES = 5;
export const idlePatch = (): Patch => ({ x: 0, y: 0, r: 0.05, age: 9, life: 1, depth: 0 });

/** A bead of water: on the film, or in front of it and out of focus. */
export interface Bead {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  /** 0 sharp, 1 far out of focus. */
  soft: number;
  /** Seconds left; Infinity for the ones that belong to the picture. */
  life: number;
}
export const BEADS = 30;
export const SPRAY = 14;

export function createBeads(aspect: number, rand: () => number): Bead[] {
  return Array.from({ length: BEADS }, (_, i) => {
    const soft = i % 6 === 0 ? 0.7 + 0.3 * rand() : 0.05 + 0.2 * rand();
    return {
      x: rand() * aspect,
      y: rand(),
      vx: (rand() - 0.5) * 0.008,
      vy: -(0.003 + 0.008 * rand()) * (1 + 2 * soft),
      r: soft > 0.5 ? 0.02 + 0.035 * rand() : 0.0035 + 0.012 * rand() ** 3,
      soft,
      life: Infinity,
    };
  });
}

/** After a rotation or a resize the beads lie across the new width as they did across the old. */
export function stretchBeads(beads: Bead[], by: number): void {
  for (const b of beads) b.x *= by;
}

export function throwSpray(beads: Bead[], x: number, y: number, size: number, rand: () => number): void {
  for (let i = 0; i < SPRAY; i++) {
    const a = rand() * Math.PI * 2;
    const v = (0.7 + 0.9 * rand()) * size;
    beads.push({ x: x + Math.cos(a) * 0.04, y: y + Math.sin(a) * 0.04, vx: Math.cos(a) * v, vy: Math.sin(a) * v + 0.3, r: 0.004 + 0.011 * rand() ** 2, soft: 0.1 + 0.5 * rand() ** 2, life: 2.2 });
  }
  if (beads.length > BEADS + SPRAY * 2) beads.splice(BEADS, beads.length - BEADS - SPRAY * 2);
}

export function stepBeads(beads: Bead[], dt: number, aspect: number): void {
  for (let i = beads.length - 1; i >= 0; i--) {
    const b = beads[i];
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    if (b.life === Infinity) {
      if (b.y < -0.06) b.y = 1.06;
      if (b.x < -0.06) b.x = aspect + 0.06;
      if (b.x > aspect + 0.06) b.x = -0.06;
      continue;
    }
    b.vy -= 1.3 * dt;
    b.life -= dt;
    if (b.life <= 0) beads.splice(i, 1);
  }
}
