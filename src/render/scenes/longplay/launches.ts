// Long Play's launches: what each hit sends out (glsl.ts's uLaunch* uniforms).
// A launch has two ages. How far it has flown runs with Speed; how its light
// steps back runs in real seconds, so at a low Speed, or at 0, where nothing
// flies off the screen by itself, no launch drops in brightness in one frame or
// stays for good. Pure, so tests/longplay.test.ts can step it.

export const LAUNCH_SLOTS = 8;
/** Shortest gap between two launches — a fast hi-hat run mustn't stack a
 *  square per sixteenth. */
export const LAUNCH_MIN_GAP_SEC = 0.22;
/** What a launch keeps of its light once a newer one has left. */
const STEPPED_BACK = 0.25;
const STEP_BACK_SEC = 0.3;
/** How long the oldest launch takes to go dark before the next hit takes its slot. */
const RETIRE_SEC = 0.2;
/** Real seconds after which a launch still on screen fades. From Speed 0.5 up
 *  every launch has left the frame by then. */
const LIFE_SEC: readonly [number, number] = [4, 8];
const LONG_AGO = 1e3;

export interface Launches {
  /** Speed-scaled seconds since each launch: its flight. */
  readonly age: Float32Array;
  /** Each launch's light, without its share. */
  readonly amp: Float32Array;
  /** 1 for the newest launch, stepping back for the ones before it. */
  readonly share: Float32Array;
  /** A random 0..1 drawn at each launch. */
  readonly seed: Float32Array;
  readonly fired: Float32Array;
  readonly sinceSec: Float32Array;
  next: number;
}

export function createLaunches(): Launches {
  const slots = () => new Float32Array(LAUNCH_SLOTS);
  return { age: slots().fill(LONG_AGO), amp: slots(), share: slots(), seed: slots(), fired: slots(), sinceSec: slots().fill(LONG_AGO), next: 0 };
}

const smoothstep = (lo: number, hi: number, x: number): number => {
  const k = Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
  return k * k * (3 - 2 * k);
};

/** Moves every launch on by a frame, then sends a new one of strength `fire`
 *  (0: none) if the last is LAUNCH_MIN_GAP_SEC old. */
export function stepLaunches(s: Launches, dtSec: number, speed: number, fire: number, seed: () => number): void {
  for (let i = 0; i < LAUNCH_SLOTS; i++) {
    s.age[i] += dtSec * speed;
    s.sinceSec[i] += dtSec;
  }
  const newest = (s.next + LAUNCH_SLOTS - 1) % LAUNCH_SLOTS;
  if (fire > 0 && s.sinceSec[newest] >= LAUNCH_MIN_GAP_SEC) {
    s.age[s.next] = 0;
    s.sinceSec[s.next] = 0;
    s.fired[s.next] = fire;
    s.seed[s.next] = seed();
    s.next = (s.next + 1) % LAUNCH_SLOTS;
  }
  for (let rank = 0; rank < LAUNCH_SLOTS; rank++) {
    const i = (s.next + 2 * LAUNCH_SLOTS - 1 - rank) % LAUNCH_SLOTS;
    const overtakenSec = rank > 0 ? s.sinceSec[(i + 1) % LAUNCH_SLOTS] : 0;
    const retiredSec = rank === LAUNCH_SLOTS - 1 ? s.sinceSec[(i + rank) % LAUNCH_SLOTS] : 0;
    s.share[i] = 1 - (1 - STEPPED_BACK) * smoothstep(0, STEP_BACK_SEC, overtakenSec);
    s.amp[i] = s.fired[i] * (1 - smoothstep(0, RETIRE_SEC, retiredSec)) * (1 - smoothstep(...LIFE_SEC, s.sinceSec[i]));
  }
}
