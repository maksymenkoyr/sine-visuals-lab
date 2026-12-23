// Sweep's pure model: one generator, the *stack*, and everything it needs
// that isn't GL — the measured palettes, rolling a path from a seed, the
// head/tail span, and packing a frame into the shader's one vec4 array
// (glsl.ts). tests/sweep.test.ts pins it.
//
// The stack (docs/scenes/sweep.md, "Deconstruction"): N copies of one shape,
// each copy's place, size and turn blended between a tail end and a head
// end of a path, coloured by its place in the stack on a cyclic five-stop
// palette, the head on top. Every piece of the reference reel is this one
// generator at different knob values; the knobs are the scene's settings
// (index.ts), and `Knobs` below is their effective (drive-applied) values.
//
// Paths. A path is a cubic Bézier of length `travel` in the direction a
// seed rolled (`rollPath`, flattened so long paths run across a wide frame),
// bent sideways by `bend` (a C or an S, also rolled), and placed by the
// rolled `aim`: below 0 the head arrives near the frame centre, above 0 it
// leaves from there, 0 centres the path.
//
// Bodies. Up to MAX_STACKS stacks are drawn, `BODIES` saying what each one
// makes of the knobs: the lead is the knobs as they are, the partner crosses
// it the other way, the giant lies behind everything on a roll of its own,
// the small one goes in front.
//
// Span. A body's progress `h` (index.ts's eased motion) moves the copies'
// span along the path parameter u in [0, 1]: both ends start at `spread`/2
// (rolled: 0 = the path's start, 1 = its middle); the head runs to u = 1
// while the tail runs back to u = 0 at the same pace, so a middle start
// spreads both ways.
//
// Shape drift and Morph. A copy's shape is a place on the cyclic SHAPES
// list, blended between its two neighbours (glsl.ts's copy loop, a
// smoothstep between the two shapes' distance fields): the picked Shape,
// plus Morph's phase (index.ts — the same for every copy, so a whole stack
// morphs together; the giant has its own), plus Shape drift's steps per unit of the path parameter
// counted from where the span starts (`spanOrigin`). Drift ties a shape to
// a place on the path, so only movement changes it: the head turns into the
// next shapes as it travels and the trail keeps the ones it passed.
//
// Coordinates are half-heights from the frame centre, y up.

export const SHAPES = ["Blob", "Disc", "Box", "Cube", "Drop"] as const;
export const OUTLINE_STYLES = ["Ink", "Bevel", "Alternate", "Palette"] as const;

export interface PaletteDef {
  name: string;
  /** The reel piece it was measured from (video seconds). */
  ref: string;
  /** The Paper ground, as the reel has it. */
  ground: string;
  /** The Song ground in a quiet, a middling and a loud part of a song. */
  grounds: readonly [string, string, string];
  /** Five stops, read cyclically. */
  stops: readonly [string, string, string, string, string];
  /** Outline colour. */
  ink: string;
  /** The lead's head. */
  accent: string;
}

/** The reel's palettes, one per piece, from
 *  docs/scenes/sweep/scripts/measure_pieces.py's k-means colours (stop order
 *  read off the frames; the record's Measurements). The enum's last option,
 *  after these, is the room's own palette (`ROOM_PALETTE`). */
export const PALETTES: readonly PaletteDef[] = [
  { name: "Mint", ref: "0–2 s", ground: "#dedee0", grounds: ["#1d0826", "#0f4f6b", "#127a5a"], stops: ["#52e8a6", "#3390b2", "#950f4e", "#2d0c37", "#b6cdc4"], ink: "#2d0c37", accent: "#950f4e" },
  { name: "Lilac", ref: "2–4 s", ground: "#e4e4e4", grounds: ["#1a1248", "#2f1a86", "#0d6b74"], stops: ["#e6e3ee", "#cabec4", "#7665c1", "#532eb6", "#679ea3"], ink: "#2a1f6e", accent: "#da4244" },
  { name: "Opal", ref: "4–6 s", ground: "#d8d6d9", grounds: ["#25144f", "#43246f", "#8f1f62"], stops: ["#cbbea6", "#5fcec4", "#6477b3", "#593891", "#be2c80"], ink: "#3a2470", accent: "#cbbea6" },
  { name: "Honey", ref: "6–8 s", ground: "#d7dfec", grounds: ["#1a2347", "#2f4a78", "#1f6b74"], stops: ["#c76193", "#dbb672", "#7cb0ba", "#afc5d0", "#416091"], ink: "#24305a", accent: "#c76193" },
  { name: "Prism", ref: "8–10 s", ground: "#b6c1cc", grounds: ["#17253a", "#1f5a44", "#1f3a9c"], stops: ["#bb44c8", "#3a5ad8", "#4ec9d8", "#3f8f5a", "#c9a35a"], ink: "#273a50", accent: "#b04ad8" },
  { name: "Candy", ref: "10–12 s", ground: "#c8c6e8", grounds: ["#3a1830", "#7a2f4c", "#4a1f6e"], stops: ["#c182d2", "#cc6e94", "#b88858", "#c1aabd", "#af4966"], ink: "#5a2a4a", accent: "#b88858" },
  { name: "Pool", ref: "12–14 s", ground: "#dedee0", grounds: ["#141d52", "#3a2f7a", "#7a2a58"], stops: ["#2a95b9", "#6d5cac", "#1e3b88", "#cc85ae", "#95d9e3"], ink: "#1e2a6e", accent: "#2a95b9" },
  { name: "Ember", ref: "14–16 s", ground: "#dedde4", grounds: ["#1f1638", "#2a2080", "#c26a12"], stops: ["#d60b10", "#e0882a", "#c6bcbf", "#7245ca", "#31258e"], ink: "#3a2a5a", accent: "#d60b10" },
  { name: "Peach", ref: "16–18 s", ground: "#e7ece6", grounds: ["#18215c", "#2a3a9c", "#4a35a0"], stops: ["#2a3a9c", "#9c85d7", "#eef0ec", "#f2b9a0", "#e86a3a"], ink: "#2a3a9c", accent: "#e86a3a" },
  { name: "Flame", ref: "18–20 s", ground: "#e9e4ec", grounds: ["#140423", "#8a1f1c", "#3c22a8"], stops: ["#140423", "#5a3be0", "#f4d8e8", "#f5b52a", "#d23a2a"], ink: "#140423", accent: "#f5b52a" },
];

/** The Palette enum's index for the room palette (after the measured ones). */
export const ROOM_PALETTE = PALETTES.length;

/** Every shape fits inside this of its centre at scale 1 and Stretch 1
 *  (glsl.ts's shapeSdf) — the copy reject and the bounding boxes. */
export const SHAPE_REACH = 1.3;

export const MAX_COPIES = 80;

/** What each body makes of the knobs. `pal` is its step round the palette:
 *  the reel's pairs sit one stop apart (Pool's blue and purple). */
export const BODIES = [
  { name: "lead", size: 1, travel: 1, copies: 1, pal: 0 },
  { name: "partner", size: 0.5, travel: 1, copies: 0.5, pal: 0.2 },
  { name: "giant", size: 2.4, travel: 1.6, copies: 0.45, pal: 0.4 },
  { name: "small", size: 0.35, travel: 1, copies: 0.5, pal: 0.6 },
] as const;
export const MAX_STACKS = BODIES.length;
const PARTNER = 1;
export const GIANT = 2;
const SMALL = 3;
/** The giant's size stops here: past it one flat disc is the whole frame. */
const GIANT_SIZE_MAX = 1.2;

/** The steepest a smoothstep blend between two shapes gets per unit of
 *  its own input — boundarySpeed's bound on how fast a drifting shape
 *  changes along the path. */
export const SHAPE_BLEND_SLOPE = 1.5;

type Vec2 = readonly [number, number];

/** Effective knob values (settings with their drives applied). */
export interface Knobs {
  shape: number;
  /** 0..1: 1 goes once round SHAPES over the whole path. */
  shapeDrift: number;
  stretch: number;
  copies: number;
  size: number;
  /** The lead's own size: `size` with the Size wire's lift on it. */
  leadSize: number;
  taper: number;
  /** How many bodies, 1..MAX_STACKS. */
  sweeps: number;
  travel: number;
  bend: number;
  palette: number;
  bands: number;
  outline: number;
  outlineStyle: number;
  /** Soft tail, 0..1. */
  soft: number;
}

/** A setting's value lifted by its wire. A full reading (1, and no more past
 *  it) goes `lift` of the way to the slider's end, and adds at most `share` of
 *  the value itself, so that a small body isn't tripled by what swells a big
 *  one a little. A typed value past the end stays where it is. */
export function liftKnob(value: number, max: number, reading: number, lift: number, share?: number): number {
  const room = Math.max(0, max - value) * lift;
  const most = share === undefined ? room : Math.min(room, share * value);
  return value + most * Math.min(1, Math.max(0, reading));
}

/** What Soft tail does to the old end: blur (half-heights) and fade grow
 *  together, and only near its top does the softness reach the head. */
export function softTail(v: number): { blur: number; fade: number; headBlur: number } {
  return { blur: 0.5 * v * v, fade: 0.9 * smoothstep(0, 0.6, v), headBlur: 0.7 * smoothstep(0.7, 1, v) };
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// ---------------------------------------------------------------- rng

/** mulberry32: small, seedable, good enough for picking a path. */
function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- paths

/** One body's course over the frame. */
interface Course {
  theta: number;
  bendSign: number;
  centre: Vec2;
}

/** What a seed decides about a piece: everything the knobs don't. */
export interface PathRoll {
  lead: Course;
  partner: Course;
  small: Course;
  /** An S (handles on opposite sides) rather than a C. */
  sCurve: boolean;
  /** Where the path sits round the frame centre (this file's header). */
  aim: number;
  /** Whether the stacks grow from their middle (1) or from one end (0). */
  spread: number;
  /** Which way round the palette the other bodies' colours step. */
  palSign: number;
  /** A small turn for the shapes that sit upright (Box, Cube). */
  tilt: number;
}

/** Bends a direction toward the horizontal: the frame is wider than tall. */
function flatten(theta: number): number {
  return Math.atan2(0.55 * Math.sin(theta), Math.cos(theta));
}

const AIMS = [-0.6, 0, 0.6] as const;
const SPREAD_CHANCE = 0.2;

export function rollPath(seed: number): PathRoll {
  const rng = createRng(seed);
  const theta = rng() * Math.PI * 2;
  const jitter = () => (rng() * 2 - 1) * 0.12;
  const side = () => (rng() < 0.5 ? -1 : 1);
  const sCurve = rng() < 0.4;
  const lead: Course = { theta: flatten(theta), bendSign: side(), centre: [jitter(), jitter()] };
  const partner: Course = { theta: flatten(theta + Math.PI + (rng() * 2 - 1) * 0.6), bendSign: side(), centre: [jitter(), jitter()] };
  const palSign = side();
  const tilt = (rng() * 2 - 1) * 0.25;
  const aim = AIMS[Math.min(AIMS.length - 1, Math.floor(rng() * AIMS.length))]!;
  const spread = rng() < SPREAD_CHANCE ? 1 : 0;
  const small: Course = { theta: flatten(rng() * Math.PI * 2), bendSign: side(), centre: [side() * (0.7 + 0.5 * rng()), side() * (0.3 + 0.35 * rng())] };
  return { lead, partner, small, sCurve, aim, spread, palSign, tilt };
}

/** The seed of the giant's own roll, so it never runs along the lead. */
export function giantSeed(seed: number): number {
  return seed + 104729;
}

export interface StackGeom {
  /** Cubic Bézier control points, tail end first. */
  p: readonly [Vec2, Vec2, Vec2, Vec2];
  /** The shape's own turn at the tail end, radians. */
  angle0: number;
  palOffset: number;
}

function isPair(k: Knobs): boolean {
  return Math.round(k.sweeps) === 2;
}

/** How far beside its path the partner lies when it is not one of a pair,
 *  so the lead doesn't bury it. */
const PARTNER_ASIDE = 0.55;

/** The knobs as body `j` has them. */
export function bodyKnobs(k: Knobs, j: number): Knobs {
  const b = BODIES[j]!;
  // Two bodies alone are a matched pair, as on the reel.
  const alone = j === PARTNER && isPair(k);
  const size = j === 0 ? k.leadSize : k.size * (alone ? 1 : b.size);
  return {
    ...k,
    size: j === GIANT ? Math.min(GIANT_SIZE_MAX, size) : size,
    travel: k.travel * b.travel,
    copies: k.copies * (alone ? 1 : b.copies),
  };
}

const UPRIGHT_SHAPES: ReadonlySet<number> = new Set([SHAPES.indexOf("Box"), SHAPES.indexOf("Cube")]);

/** Body `j`'s path; `k` is its own knobs (bodyKnobs). */
export function stackGeometry(roll: PathRoll, k: Knobs, j: number): StackGeom {
  const { theta, bendSign: sign, centre: c } = j === PARTNER ? roll.partner : j === SMALL ? roll.small : roll.lead;
  const d: Vec2 = [Math.cos(theta), Math.sin(theta)];
  const n: Vec2 = [-d[1], d[0]];
  const side = j === PARTNER && !isPair(k) ? PARTNER_ASIDE * roll.palSign : 0;
  const L = Math.max(0, k.travel);
  const aim = j === 0 || j === PARTNER ? roll.aim : 0;
  const startAlong = -L * (1 - aim) * 0.5;
  const p0: Vec2 = [c[0] + d[0] * startAlong + n[0] * side, c[1] + d[1] * startAlong + n[1] * side];
  const off1 = k.bend * L * 0.75 * sign;
  const off2 = roll.sCurve ? -off1 : off1;
  const at = (f: number, off: number): Vec2 => [p0[0] + d[0] * L * f + n[0] * off, p0[1] + d[1] * L * f + n[1] * off];
  const angle0 = UPRIGHT_SHAPES.has(Math.round(k.shape)) ? roll.tilt : theta - Math.PI / 2;
  return {
    p: [p0, at(1 / 3, off1), at(2 / 3, off2), at(1, 0)],
    angle0,
    palOffset: BODIES[j]!.pal * roll.palSign,
  };
}

export function bezier(p: StackGeom["p"], s: number): [number, number] {
  const u = 1 - s;
  const a = u * u * u;
  const b = 3 * u * u * s;
  const c = 3 * u * s * s;
  const d = s * s * s;
  return [a * p[0][0] + b * p[1][0] + c * p[2][0] + d * p[3][0], a * p[0][1] + b * p[1][1] + c * p[2][1] + d * p[3][1]];
}

/** The path parameter a stack starts from: both ends of its span begin
 *  here, and Shape drift counts from here. */
function spanOrigin(spread: number): number {
  return 0.5 * Math.min(1, Math.max(0, spread));
}

/** Path parameters the copies span, [tail, head], for head progress h. */
export function span(h: number, spread: number): [number, number] {
  const v0 = spanOrigin(spread);
  const hh = Math.min(1, Math.max(0, h));
  return [v0 * (1 - hh), v0 + (1 - v0) * hh];
}

/** A typed Size can be 0, which has no ratio of its two ends. */
const SIZE_FLOOR = 0.01;

/** Scales at the tail and head ends: Size is their geometric middle, Taper
 *  the log2 of half their ratio (−1: the head is a quarter of the tail). */
export function endScales(size: number, taper: number): [number, number] {
  const s = Math.max(SIZE_FLOOR, size);
  return [s * Math.pow(2, -taper), s * Math.pow(2, taper)];
}

/** Shape drift as SHAPES steps per unit of the path parameter. */
function driftRate(shapeDrift: number): number {
  return shapeDrift * SHAPES.length;
}

// ---------------------------------------------------------------- motion

/** How fast the eased head approaches the end of its path per unit of
 *  progress. */
const HEAD_EASE = 1.6;

/** Where a fresh path's head starts — the reel's pieces open with the
 *  shape already there, not a bare ground. */
export const HEAD_START = 0.5;

export function headOf(progress: number): number {
  return 1 - Math.exp(-HEAD_EASE * Math.max(0, progress));
}

export function progressFor(head: number): number {
  return -Math.log(1 - Math.min(0.999, Math.max(0, head))) / HEAD_EASE;
}

/** Grid ticks per new path for a New path amount: 0 keeps one path, then
 *  every quarter of the slider doubles the pace, up to one tick. Only 0 is
 *  off: a typed amount below the first quarter counts as that quarter. */
export function newPathDivisor(amount: number): number {
  if (amount <= 0) return 0;
  return 2 ** (4 - Math.max(1, Math.round(Math.min(1, amount) * 4)));
}

// ---------------------------------------------------------------- ground

export const GROUNDS = ["Paper", "Ink", "Song"] as const;

/** Section readings where the Song ground moves up a part, and how far back
 *  a reading must fall to move down again. */
const PART_LINES = [0.35, 0.7] as const;
const PART_BACK = 0.08;
/** What a held beat reads as: the middling part. anim.sectionIntensity sinks
 *  to 0 within a minute of any steady music (sectionIntensity.ts), however
 *  loud, so on its own it can't tell that from a quiet part. */
const BEAT_READING = 0.5;

export function songReading(sectionIntensity: number, tempoLock: number): number {
  return Math.max(sectionIntensity, BEAT_READING * tempoLock);
}

/** The song's part (0 quiet, 1 middling, 2 loud) for a songReading. */
export function songPart(reading: number, was: number): number {
  let part = Math.round(was);
  while (part < PART_LINES.length && reading > PART_LINES[part]!) part++;
  while (part > 0 && reading < PART_LINES[part - 1]! - PART_BACK) part--;
  return part;
}

type Rgb = readonly [number, number, number];

const luma = (c: Rgb): number => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** The flat ground: Paper, Ink, or the Song colours at `part` (0..2, in
 *  between while it glides). */
export function groundColour(palette: number, ground: number, part: number): Rgb {
  const pal = paletteAt(palette);
  const kind = GROUNDS[Math.round(ground)];
  if (kind === "Paper") return hexToRgb(pal.ground);
  if (kind === "Ink") return hexToRgb(pal.ink);
  const [i, t] = betweenParts(part);
  return mix(hexToRgb(pal.grounds[i]!), hexToRgb(pal.grounds[i + 1]!), t);
}

/** The Song ground `part` is leaving, and how far it is to the next. */
function betweenParts(part: number): [number, number] {
  const i = Math.min(1, Math.max(0, Math.floor(part)));
  return [i, Math.min(1, Math.max(0, part - i))];
}

/** The light half of the Bevel line, and what a stop too close to the ground is
 *  lightened toward. */
export const LIGHT: Rgb = [0.97, 0.96, 0.98];

/** The least difference in luma between a stop and a deep ground: below it, and
 *  above it, where a lightened stop of the ground's own hue needs more. */
export const CLEAR_BELOW = 0.06;
export const CLEAR_ABOVE = 0.12;

/** A stop about as bright as the ground would sink into it, so it moves away:
 *  deeper if it is the darker one and the ink leaves room, else lighter. */
function clearOf(ground: Rgb, stop: Rgb, ink: Rgb): Rgb {
  const g = luma(ground);
  const s = luma(stop);
  const deeper = s < g && luma(ink) < g - CLEAR_BELOW;
  const goal = deeper ? g - CLEAR_BELOW : g + CLEAR_ABOVE;
  if (deeper ? s <= goal : s >= goal) return stop;
  const toward = deeper ? ink : LIGHT;
  return mix(stop, toward, (goal - s) / (luma(toward) - s));
}

/** The five stops as they show on the ground (groundColour's arguments).
 *  While Song glides, a stop goes from its place on one ground to its place on
 *  the next: worked out on the colour in between, it would jump as the ground
 *  passes its brightness. */
export function stopsOn(palette: number, ground: number, part: number): Rgb[] {
  const pal = paletteAt(palette);
  const ink = hexToRgb(pal.ink);
  const kind = GROUNDS[Math.round(ground)];
  return pal.stops.map((hex) => {
    const stop = hexToRgb(hex);
    if (kind === "Paper") {
      // The reel's own near-white stops lie on this ground: whiter, never greyer.
      const near = 1 - smoothstep(0.08, 0.16, Math.abs(luma(stop) - luma(hexToRgb(pal.ground))));
      return mix(stop, LIGHT, 0.3 * near);
    }
    if (kind === "Ink") return clearOf(ink, stop, ink);
    const [i, t] = betweenParts(part);
    return mix(clearOf(hexToRgb(pal.grounds[i]!), stop, ink), clearOf(hexToRgb(pal.grounds[i + 1]!), stop, ink), t);
  });
}

/** Which ground glsl.ts's roomGround draws, on one scale: Paper, Ink, then the
 *  Song parts from 0 up. */
export const ROOM_PAPER = -2;
export const ROOM_INK = -1;

function roomGround(ground: number, part: number): number {
  const kind = GROUNDS[Math.round(ground)];
  return kind === "Paper" ? ROOM_PAPER : kind === "Ink" ? ROOM_INK : part;
}

function paletteAt(index: number): PaletteDef {
  return PALETTES[Math.min(PALETTES.length - 1, Math.max(0, Math.round(index)))]!;
}

// ---------------------------------------------------------------- packing

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** vec4 slots of the shader's `uSw` array. glsl.ts generates its #defines
 *  from this table, so the two cannot drift apart. */
export const SW = {
  GROUND: 0, // rgb, stack count
  PAL: 1, // five slots: rgb; w of the first MAX_STACKS: that body's drift origin (path parameter)
  HEAD: 6, // accent rgb, palette phase
  INK: 7, // rgb, outline style
  LOOK: 8, // outline width, blur, fade, bands
  LOOK2: 9, // head blur, stretch, room palette (0/1), the room palette's ground (roomGround)
  SHAPE: 10, // shape (picked + Morph phase, in [0, SHAPES.length)), the giant's, drift rate (shapes per unit of path), -
  STACK0: 11, // per stack, four slots: p0 p1 | p2 p3 | tailScale log2(head/tail) angle0 copies | uTail uHead palOffset boundarySpeed
  BOX0: 27, // per stack: minX minY maxX maxY
  LEN: 31,
} as const;

export interface FrameState {
  roll: PathRoll;
  /** The giant's own roll and head progress: it outlives the others'. */
  giantRoll: PathRoll;
  /** Eased head progress, 0..1. */
  head: number;
  giantHead: number;
  /** Palette phase from Colour flow, cycles. */
  phase: number;
  /** Morph's phase, in shapes, and the giant's own. */
  morph: number;
  giantMorph: number;
  /** The Ground setting, and the song part it shows (groundColour). */
  ground: number;
  part: number;
}

function copiesFor(copies: number): number {
  return Math.max(2, Math.min(MAX_COPIES, Math.round(copies)));
}

/** Box (minX, minY, maxX, maxY) holding every copy of a stack on [s0, s1]. */
function stackBounds(g: StackGeom, s0: number, s1: number, k: Knobs): [number, number, number, number] {
  const [tailScale, headScale] = endScales(k.size, k.taper);
  const reach = SHAPE_REACH * Math.max(1, k.stretch);
  const pad = 2 * softTail(k.soft).blur + k.outline * 1.6;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const steps = 32;
  for (let i = 0; i <= steps; i++) {
    const s = s0 + ((s1 - s0) * i) / steps;
    const [x, y] = bezier(g.p, s);
    const r = tailScale * Math.pow(headScale / tailScale, s) * reach + pad;
    x0 = Math.min(x0, x - r);
    y0 = Math.min(y0, y - r);
    x1 = Math.max(x1, x + r);
    y1 = Math.max(y1, y + r);
  }
  // Sampling can step over a bulge between two samples.
  const m = 0.04;
  return [x0 - m, y0 - m, x1 + m, y1 + m];
}

/** How far any point of a copy's boundary can move per unit of the path
 *  parameter, at most, over [s0, s1] — the centre's own speed, the reach
 *  growing or shrinking with the scale, and a drifting shape blending into the next (inside a copy's reach two
 *  shapes' distance fields differ by less than the reach). The shader divides it by the copy count to get the most one copy
 *  can differ from the next, and skips copies that cannot reach a pixel yet
 *  (glsl.ts's copy loop). */
export function boundarySpeed(g: StackGeom, s0: number, s1: number, k: Knobs): number {
  const [tailScale, headScale] = endScales(k.size, k.taper);
  const reach = SHAPE_REACH * Math.max(1, k.stretch);
  const lnRatio = Math.log(headScale / tailScale);
  const morph = SHAPE_BLEND_SLOPE * Math.abs(driftRate(k.shapeDrift));
  const steps = 32;
  const ds = (s1 - s0) / steps;
  let best = 0;
  for (let i = 0; i < steps; i++) {
    const a = s0 + ds * i;
    const b = a + ds;
    const [xa, ya] = bezier(g.p, a);
    const [xb, yb] = bezier(g.p, b);
    const scale = Math.max(tailScale * Math.pow(headScale / tailScale, a), tailScale * Math.pow(headScale / tailScale, b));
    const move = ds === 0 ? 0 : Math.hypot(xb - xa, yb - ya) / Math.abs(ds);
    best = Math.max(best, move + scale * reach * (Math.abs(lnRatio) + morph));
  }
  // Sampling can miss the fastest point between two samples.
  return best * 1.1 + 1e-4;
}

export function packFrame(state: FrameState, k: Knobs, out: Float32Array = new Float32Array(SW.LEN * 4)): Float32Array {
  out.fill(0);
  const set = (slot: number, x: number, y: number, z: number, w: number) => {
    out[slot * 4] = x;
    out[slot * 4 + 1] = y;
    out[slot * 4 + 2] = z;
    out[slot * 4 + 3] = w;
  };
  const room = Math.round(k.palette) >= ROOM_PALETTE;
  const pal = paletteAt(k.palette);
  const nStacks = Math.max(1, Math.min(MAX_STACKS, Math.round(k.sweeps)));
  const g = groundColour(k.palette, state.ground, state.part);
  set(SW.GROUND, g[0], g[1], g[2], nStacks);
  const ink = hexToRgb(pal.ink);
  stopsOn(k.palette, state.ground, state.part).forEach((c, i) => {
    set(SW.PAL + i, c[0], c[1], c[2], 0);
  });
  const a = hexToRgb(pal.accent);
  set(SW.HEAD, a[0], a[1], a[2], state.phase);
  set(SW.INK, ink[0], ink[1], ink[2], Math.round(k.outlineStyle));
  const { blur, fade, headBlur } = softTail(k.soft);
  set(SW.LOOK, k.outline, blur, fade, k.bands);
  set(SW.LOOK2, headBlur, k.stretch, room ? 1 : 0, roomGround(state.ground, state.part));
  const n = SHAPES.length;
  const shapeAt = (phase: number) => (((Math.round(k.shape) + phase) % n) + n) % n;
  set(SW.SHAPE, shapeAt(state.morph), shapeAt(state.giantMorph), driftRate(k.shapeDrift), 0);
  for (let j = 0; j < nStacks; j++) {
    const roll = j === GIANT ? state.giantRoll : state.roll;
    const bk = bodyKnobs(k, j);
    const [uTail, uHead] = span(j === GIANT ? state.giantHead : state.head, roll.spread);
    const [tailScale, headScale] = endScales(bk.size, bk.taper);
    const geom = stackGeometry(roll, bk, j);
    const base = SW.STACK0 + j * 4;
    out[(SW.PAL + j) * 4 + 3] = spanOrigin(roll.spread);
    set(base, geom.p[0][0], geom.p[0][1], geom.p[1][0], geom.p[1][1]);
    set(base + 1, geom.p[2][0], geom.p[2][1], geom.p[3][0], geom.p[3][1]);
    set(base + 2, tailScale, Math.log2(headScale / tailScale), geom.angle0, copiesFor(bk.copies));
    set(base + 3, uTail, uHead, geom.palOffset, boundarySpeed(geom, uTail, uHead, bk));
    const box = stackBounds(geom, uTail, uHead, bk);
    set(SW.BOX0 + j, box[0], box[1], box[2], box[3]);
  }
  return out;
}
