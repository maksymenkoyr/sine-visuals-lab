/**
 * A guess at what is near and what is far in a photo, so that a flat picture
 * can move as if it had depth (scenes/photo). It is a guess from the picture
 * alone, good for a few percent of movement and no more.
 *
 * What touches the top or a side of a photo and goes on without an edge is
 * mostly background: sky, a wall, a crowd out of focus. So every pixel gets the
 * smallest change of colour that any path from those borders to it has to
 * cross, a subject keeps a high one, and that is its nearness. The bottom
 * border doesn't count, since people and tables stand on it. The ground
 * comes towards the camera, so the lower part of a picture gets some too.
 *
 * The result is blurred on purpose: the picture is pulled by it, and a sharp
 * step would tear it.
 */

/** The long side of the map. The blur leaves nothing finer. */
export const RELIEF_SIDE = 96;

const GROUND = 0.35;
/** Rounds of the search. Two leave streaks behind a subject with holes in it. */
const SWEEPS = 3;

/** Nearness per pixel, 0 far to 255 near, of an RGBA picture no larger than RELIEF_SIDE. */
export function photoRelief(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): Uint8Array<ArrayBuffer> {
  const barrier = new Float32Array(w * h);
  for (let c = 0; c < 3; c++) {
    const seen = borderBarrier(rgba, w, h, c);
    for (let i = 0; i < barrier.length; i++) barrier[i] = Math.max(barrier[i]!, seen[i]!);
  }
  let top = 1e-3;
  for (const v of barrier) top = Math.max(top, v);
  const near = barrier.map((v, i) => {
    const down = Math.floor(i / w) / Math.max(1, h - 1);
    return (1 - GROUND) * Math.sqrt(v / top) + GROUND * down * down;
  });
  soften(near, w, h);
  let low = Infinity;
  let high = -Infinity;
  for (const v of near) {
    low = Math.min(low, v);
    high = Math.max(high, v);
  }
  // A picture of one colour has no depth, whatever the noise in it says.
  const scale = high - low > 0.02 ? 255 / (high - low) : 0;
  return Uint8Array.from(near, (v) => (scale ? (v - low) * scale : 128));
}

/** Per pixel, the smallest span of values (highest minus lowest) on any path from the top or a side. */
function borderBarrier(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number, channel: number): Float32Array {
  const at = (i: number): number => rgba[i * 4 + channel]!;
  const span = new Float32Array(w * h).fill(Infinity);
  const low = new Float32Array(w * h);
  const high = new Float32Array(w * h);
  for (let i = 0; i < span.length; i++) {
    const x = i % w;
    if (x === 0 || x === w - 1 || i < w) span[i] = 0;
    low[i] = high[i] = at(i);
  }
  const reach = (i: number, from: number): void => {
    const lo = Math.min(low[from]!, at(i));
    const hi = Math.max(high[from]!, at(i));
    if (hi - lo >= span[i]!) return;
    span[i] = hi - lo;
    low[i] = lo;
    high[i] = hi;
  };
  for (let sweep = 0; sweep < SWEEPS; sweep++) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (x > 0) reach(i, i - 1);
        if (y > 0) reach(i, i - w);
      }
    }
    for (let y = h - 1; y >= 0; y--) {
      for (let x = w - 1; x >= 0; x--) {
        const i = y * w + x;
        if (x < w - 1) reach(i, i + 1);
        if (y < h - 1) reach(i, i + w);
      }
    }
  }
  return span;
}

/** Takes the steps out of a map of nearness, in place. */
export function soften(near: Float32Array, w: number, h: number): void {
  const radius = Math.max(1, Math.round(Math.max(w, h) / 32));
  for (let i = 0; i < 2; i++) blur(near, w, h, radius);
}

/** One box blur, in place, the edges held. */
function blur(map: Float32Array, w: number, h: number, radius: number): void {
  const line = new Float32Array(Math.max(w, h));
  const run = (start: number, step: number, count: number): void => {
    for (let k = 0; k < count; k++) line[k] = map[start + k * step]!;
    const held = (k: number): number => line[Math.min(count - 1, Math.max(0, k))]!;
    let sum = 0;
    for (let k = -radius; k <= radius; k++) sum += held(k);
    for (let k = 0; k < count; k++) {
      map[start + k * step] = sum / (2 * radius + 1);
      sum += held(k + radius + 1) - held(k - radius);
    }
  };
  for (let y = 0; y < h; y++) run(y * w, 1, w);
  for (let x = 0; x < w; x++) run(x, w, h);
}
