/**
 * What hangs here until the visitor brings a photo of their own: an evening at
 * a lake, drawn once in greys and coloured by the scene in the palette
 * (glsl.ts's uTint). Beside it, how near each of its parts is, which for a
 * photo has to be guessed (photoRelief.ts).
 */

const W = 1600;
const H = 1000;
/** Where the far shore meets the lake. */
const SHORE = 0.6 * H;
const SUN = { x: 0.6 * W, y: 0.27 * H, r: 0.068 * H };

/** Repeatable, so the picture is the same one on every screen. */
function dice(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Heights 0..1 of a mountain line, every line rougher the higher `rough` is. */
function ridge(roll: () => number, rough: number): number[] {
  let line = [roll(), roll(), roll(), roll()];
  for (let reach = 0.5; line.length < 400; reach *= rough) {
    line = line.flatMap((h, i) => (i + 1 < line.length ? [h, (h + line[i + 1]!) / 2 + (roll() - 0.5) * reach] : [h]));
  }
  const low = Math.min(...line);
  const span = Math.max(...line) - low;
  return line.map((h) => (h - low) / span);
}

/** `seen` in greys, `near` lighter the nearer. */
export function drawPostcard(): { seen: HTMLCanvasElement; near: HTMLCanvasElement } {
  const layer = (): CanvasRenderingContext2D => {
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    return canvas.getContext("2d")!;
  };
  const seen = layer();
  const near = layer();
  const grey = (v: number, a = 1): string => `rgb(${Math.round(v * 255)} ${Math.round(v * 255)} ${Math.round(v * 255)} / ${a})`;
  const down = (from: number, to: number, stops: [number, string][]): CanvasGradient => {
    const g = seen.createLinearGradient(0, from, 0, to);
    for (const [at, colour] of stops) g.addColorStop(at, colour);
    return g;
  };
  const around = (x: number, y: number, r: number, stops: [number, string][]): CanvasGradient => {
    const g = seen.createRadialGradient(x, y, 0, x, y, r);
    for (const [at, colour] of stops) g.addColorStop(at, colour);
    return g;
  };
  const roll = dice(7);

  seen.fillStyle = down(0, SHORE, [[0, grey(0.1)], [0.55, grey(0.34)], [1, grey(0.7)]]);
  seen.fillRect(0, 0, W, SHORE);
  seen.fillStyle = around(SUN.x, SUN.y, 0.62 * H, [[0, grey(1, 0.75)], [0.25, grey(0.9, 0.35)], [1, grey(0.8, 0)]]);
  seen.fillRect(0, 0, W, H);
  // Long thin clouds, lit from below.
  for (let i = 0; i < 26; i++) {
    const y = (0.06 + 0.4 * roll()) * H;
    const x = roll() * W;
    const long = (0.12 + 0.3 * roll()) * W;
    seen.save();
    seen.translate(x, y);
    seen.scale(long, 6 + 16 * roll());
    seen.fillStyle = around(0, 0, 1, [[0, grey(0.95, 0.24)], [1, grey(0.95, 0)]]);
    seen.fillRect(-1, -1, 2, 2);
    seen.restore();
  }
  seen.fillStyle = grey(1);
  seen.beginPath();
  seen.arc(SUN.x, SUN.y, SUN.r, 0, 7);
  seen.fill();

  near.fillStyle = grey(0);
  near.fillRect(0, 0, W, H);

  // Mountains, each range nearer, darker and lower than the one behind it, with mist at its foot.
  for (const { top, tall, tone, far, rough } of [
    { top: 0.33, tall: 0.2, tone: 0.42, far: 0.1, rough: 0.5 },
    { top: 0.42, tall: 0.13, tone: 0.28, far: 0.18, rough: 0.52 },
    { top: 0.49, tall: 0.1, tone: 0.15, far: 0.28, rough: 0.55 },
  ]) {
    const line = ridge(roll, rough);
    const shape = new Path2D();
    shape.moveTo(0, SHORE);
    line.forEach((h, i) => shape.lineTo((i / (line.length - 1)) * W, (top + (1 - h) * tall) * H));
    shape.lineTo(W, SHORE);
    seen.fillStyle = down(top * H, SHORE, [[0, grey(tone)], [0.5, grey(tone + 0.06)], [1, grey(tone + 0.3)]]);
    seen.fill(shape);
    near.fillStyle = grey(far);
    near.fill(shape);
  }

  // The lake: the same evening upside down, darker towards us, broken up by waves that grow on the way.
  for (let y = 0; y < H - SHORE; y++) {
    const k = y / (H - SHORE);
    const wave = Math.sin(y * 0.9 + 9 * Math.sqrt(y)) * (1 + 13 * k);
    seen.drawImage(seen.canvas, 0, SHORE - 2 - y * 1.15, W, 1, wave, SHORE + y, W, 1);
  }
  seen.fillStyle = down(SHORE, H, [[0, grey(0, 0.12)], [1, grey(0, 0.62)]]);
  seen.fillRect(0, SHORE, W, H - SHORE);
  for (let i = 0; i < 420; i++) {
    const k = roll() ** 1.6;
    const y = SHORE + 4 + k * (H - SHORE);
    const x = SUN.x + (roll() + roll() - 1) * (0.045 + 0.13 * k) * W;
    seen.fillStyle = grey(1, 0.2 + 0.6 * roll());
    seen.fillRect(x, y, (8 + 46 * k) * (0.4 + roll()), 1 + 3 * k);
  }
  const g = near.createLinearGradient(0, SHORE, 0, H);
  g.addColorStop(0, grey(0.3));
  g.addColorStop(1, grey(0.75));
  near.fillStyle = g;
  near.fillRect(0, SHORE, W, H - SHORE);

  // Pines on the near shore, left and right, tallest at the edges.
  const pine = (x: number, foot: number, tall: number): void => {
    seen.fillStyle = grey(0.015);
    seen.fillRect(x - tall * 0.012, foot - tall * 0.3, tall * 0.024, tall * 0.3);
    for (const side of [-1, 1]) {
      const tree = new Path2D();
      tree.moveTo(x, foot - tall);
      for (let i = 0; i <= 15; i++) {
        const k = i / 15;
        const y = foot - tall * (1 - 0.93 * k);
        const out = side * tall * (0.012 + 0.17 * k ** 0.85) * (0.75 + 0.45 * roll());
        tree.lineTo(x + out, y + tall * 0.035);
        tree.lineTo(x + out * 0.42, y + tall * 0.012);
      }
      tree.lineTo(x, foot);
      seen.fill(tree);
    }
  };
  const bank = new Path2D(`M0 ${0.86 * H} Q ${0.2 * W} ${0.87 * H} ${0.42 * W} ${H} L 0 ${H} Z M${W} ${0.88 * H} Q ${0.88 * W} ${0.89 * H} ${0.76 * W} ${H} L ${W} ${H} Z`);
  seen.fillStyle = grey(0.02);
  seen.fill(bank);
  // The trees stand on a slope towards us, not each on its own: seen from the
  // side, a thin near thing tears along its edge.
  for (const [x, wide] of [[0, 0.4], [W, 0.26]] as const) {
    const slope = near.createLinearGradient(x, 0, Math.abs(x - wide * W), 0);
    slope.addColorStop(0, grey(1));
    slope.addColorStop(1, grey(1, 0));
    near.fillStyle = slope;
    near.fillRect(0, 0, W, H);
  }
  for (const [x, foot, tall] of [
    [0.29, 0.965, 0.2], [0.235, 0.94, 0.34], [0.175, 0.93, 0.5], [0.12, 0.91, 0.62], [0.065, 0.9, 0.78], [0.012, 0.89, 0.7],
    [0.855, 0.95, 0.24], [0.905, 0.93, 0.42], [0.955, 0.92, 0.6], [0.995, 0.91, 0.52],
  ] as const) pine(x * W, foot * H, tall * H);

  // Eight bits of grey make steps in the sky once the palette stretches them; grain hides them.
  const picture = seen.getImageData(0, 0, W, H);
  for (let i = 0; i < picture.data.length; i += 4) {
    const v = picture.data[i]! + (roll() - 0.5) * 7;
    picture.data[i] = picture.data[i + 1] = picture.data[i + 2] = v;
  }
  seen.putImageData(picture, 0, 0);
  return { seen: seen.canvas, near: near.canvas };
}
