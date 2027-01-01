/**
 * What a soap film's thickness looks like, as plain numbers: no GL here, so
 * tests/soapfilm.test.ts can hold the physics.
 *
 * Colour. Light reflected off the front and the back of a film interferes, and
 * a film far thinner than the light cancels it completely (the front
 * reflection flips its phase, the back one doesn't), so a film of thickness 0
 * is black. `filmColor` sums that over the visible wavelengths; `buildRamp`
 * bakes it into a strip the shader looks up by thickness in nanometres.
 *
 * Thickness. The simulation (sim.ts) doesn't carry nanometres. It carries
 * where a parcel of film belongs, `place`: 0 at the top of the film, 1 at the
 * bottom. `thicknessOf` turns a place into nanometres for a given `drain`
 * (0 fresh, 1 drained): nothing down to the black film's edge, a jump to the
 * silver there, then thicker and thicker. So the whole film drains by one
 * number moving, without the flow having to carry it, and an edge stays as
 * sharp as the screen however soft the simulation's grid is. THICKNESS_GLSL
 * is the same function for the shader, written from the same constants.
 */

/** The thickest film ever drawn. Past it the orders overlap and the colours
 *  wash out to pastel. */
export const MAX_NM = 700;
const REFRACTIVE_INDEX = 1.33;

/** Where the black film ends, as a place, on a fresh and on a drained film. */
const EDGE_FRESH = 0.27;
const EDGE_DRAINED = 0.5;
/** How far Rise and fall may carry it. Higher and the black leaves the frame;
 *  lower and little of the film is left in it. */
const EDGE_TOP = 0.2;
const EDGE_LOW = 0.58;
/** Thickness right below that edge: the silver. */
const SILVER_NM = 110;
/** Thickness at the bottom of the film at Colour bands 1. */
const BOTTOM_FRESH_NM = 310;
const BOTTOM_DRAINED_NM = 262;
/** Above 1, the bands are wide near the black and narrow lower down. */
const BAND_CURVE = 1.1;
/** How wide the black film's edge is, in places. */
const EDGE_SOFT = 0.02;
/** How much thicker Lead makes the film at the top of the slider's drive. */
export const SLIDE_MAX = 0.5;
/** The most Lead may multiply the thickness by. Colour slide gets there
 *  at its top; a strong wire would go on until the bottom of the film lies at
 *  MAX_NM, in one flat colour. */
export const SLIDE_TOP = 1.75;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export interface FilmLook {
  /** 0 fresh, 1 drained. */
  drain: number;
  /** The Colour bands setting. */
  bands: number;
  /** What Lead multiplies the thickness by, 1 at rest. */
  slide: number;
  /** How far down Rise and fall carries the black film's edge here, in places. */
  shift?: number;
}

/** Where the black film ends, as a place. The bands are measured from it, so
 *  they go where it goes. */
export const edgeOf = (drain: number, shift = 0): number => Math.min(EDGE_LOW, Math.max(EDGE_TOP, EDGE_FRESH + (EDGE_DRAINED - EDGE_FRESH) * drain + shift));

/** Nanometres at a place in the film; `marble` (-1..1) is the fine unevenness
 *  the flow draws out into threads. */
export function thicknessOf(place: number, marble: number, look: FilmLook): number {
  const edge = edgeOf(look.drain, look.shift);
  const bottom = (BOTTOM_FRESH_NM + (BOTTOM_DRAINED_NM - BOTTOM_FRESH_NM) * look.drain) * look.bands;
  const u = clamp01((place - edge) / (1 - edge));
  const nm = (SILVER_NM + (bottom - SILVER_NM) * u ** BAND_CURVE) * (1 + marble) * look.slide;
  return Math.min(MAX_NM, Math.max(0, nm)) * smooth(edge, edge + EDGE_SOFT, place);
}

const f = (x: number) => (Number.isInteger(x) ? x.toFixed(1) : String(x));

/** `thicknessOf` for the shader. */
export const THICKNESS_GLSL = `
float thicknessOf(float place, float marble, float drain, float bands, float slide, float shift) {
  float edge = clamp(mix(${f(EDGE_FRESH)}, ${f(EDGE_DRAINED)}, drain) + shift, ${f(EDGE_TOP)}, ${f(EDGE_LOW)});
  float bottom = mix(${f(BOTTOM_FRESH_NM)}, ${f(BOTTOM_DRAINED_NM)}, drain) * bands;
  float u = clamp((place - edge) / (1.0 - edge), 0.0, 1.0);
  float nm = (${f(SILVER_NM)} + (bottom - ${f(SILVER_NM)}) * pow(u, ${f(BAND_CURVE)})) * (1.0 + marble) * slide;
  return clamp(nm, 0.0, ${f(MAX_NM)}) * smoothstep(edge, edge + ${f(EDGE_SOFT)}, place);
}
`;

type Rgb = [number, number, number];

/** Reflected light at one wavelength, 0..1. */
const reflect = (nm: number, lambda: number) => Math.sin((2 * Math.PI * REFRACTIVE_INDEX * nm) / lambda) ** 2;
const bell = (x: number, mid: number, width: number) => Math.exp(-(((x - mid) / width) ** 2));

const LAMBDA_FROM = 400;
const LAMBDA_STEP = 10;
const LAMBDA_COUNT = 31;
/** How much light of each wavelength red, green and blue take. Narrower than an
 *  eye's, which is what keeps the colours deep. */
const SENSORS: readonly ((l: number) => number)[] = [
  (l) => bell(l, 615, 42),
  (l) => bell(l, 540, 36),
  (l) => bell(l, 455, 30),
];
const SENSOR_SUMS = SENSORS.map((s) => {
  let sum = 0;
  for (let i = 0; i < LAMBDA_COUNT; i++) sum += s(LAMBDA_FROM + i * LAMBDA_STEP);
  return sum;
});
/** Deepens the colours; 1 is the plain sum. */
const DEEPEN = 1.35;

/** The film's own colour in linear light: under a white lamp, or with three
 *  given colours standing in for red, green and blue. */
export function filmColor(nm: number, primaries?: readonly [Rgb, Rgb, Rgb]): Rgb {
  const raw = SENSORS.map((s, k) => {
    let sum = 0;
    for (let i = 0; i < LAMBDA_COUNT; i++) {
      const l = LAMBDA_FROM + i * LAMBDA_STEP;
      sum += s(l) * reflect(nm, l);
    }
    return (sum / SENSOR_SUMS[k]) ** DEEPEN;
  });
  // The first silver is the brightest thing a film has, all three at once;
  // held back, or it would outshine every colour. In the gold below it that
  // white is grey, and turns it beige.
  const white = Math.min(raw[0], raw[1], raw[2]);
  const held = raw.map((v) => v - (0.45 + 0.45 * smooth(92, 114, nm)) * white);
  if (!primaries) return [held[0], held[1], held[2]];
  return [0, 1, 2].map((c) => held[0] * primaries[0][c] + held[1] * primaries[1][c] + held[2] * primaries[2][c]) as Rgb;
}

export const RAMP_SIZE = 512;

/** RGBA floats for a RAMP_SIZE x 1 texture: texel centres from 0 to MAX_NM. */
export function buildRamp(primaries?: readonly [Rgb, Rgb, Rgb]): Float32Array {
  const out = new Float32Array(RAMP_SIZE * 4);
  for (let i = 0; i < RAMP_SIZE; i++) {
    const [r, g, b] = filmColor((i / (RAMP_SIZE - 1)) * MAX_NM, primaries);
    out.set([r, g, b, 1], i * 4);
  }
  return out;
}
