// What tools/scene-check.mjs measures and how it decides, with no browser in
// it: tests/sceneCheck.test.ts feeds it made-up pictures. The page
// (tools/scene-check/shell.mjs) runs the measuring half on what the GPU drew,
// the command runs the deciding half on the numbers that come back.
//
// A picture arrives as one sample: the frame cut into GRID cells, eight bytes
// a cell, written by the page's reduce shader in this order:
//   0 lightness, 1 and 2 colour (OKLab a and b), 3 fine detail,
//   4 lightest pixel, 5 darkest pixel, 6 share of blown-out pixels,
//   7 share of black pixels.
// OKLab because equal steps in it look equally large, so one threshold for
// "you can see this" holds from black to white and across hues.
//
// Two ways to say how different two runs are, because scenes come in two
// kinds. `compareRuns` lays the runs over each other and counts the cells that
// visibly differ: right for a scene that draws the same frame every time. A
// simulation (Physarum, Oil Drops) lands somewhere else after the slightest
// nudge, so there every control would look like a big change. `lookOf` turns a
// run into a list of properties that don't care where things are (lightness,
// hues, detail, scale, movement, reaction, whether a colour runs in lines or
// sits in dots), each in units of "just noticeable", and `lookDistance` compares
// those against how far apart two seeds of the same settings already are.
// `effectOf` picks by the scene's own nudge test.
//
// The verdicts name faults only. A scene that passes everything here can
// still be ugly: that is the deep check's job (docs/scene-factory.md).

export const GRID = { w: 160, h: 90 };
export const CELL_BYTES = 8;
/** OKLab a and b are stored as 0.5 + v * AB_SCALE. */
export const AB_SCALE = 1.25;
const CELLS = GRID.w * GRID.h;

/** A colour step this large in OKLab shows without a side-by-side: about three
 *  times the smallest step a careful viewer finds on a flat patch. */
const SEEN = 0.05;
/** The same for the fine-detail channel, where 1 is a hard edge in every pixel. */
const SEEN_DETAIL = 0.07;
/** A lightest-pixel step this large shows even when the cell's mean barely
 *  moves: sparks, stars, thin lines. */
const SEEN_PEAK = 0.14;

export const median = (a) => quantile(a, 0.5);

function quantile(a, p) {
  if (a.length === 0) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))];
}

const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

/** Share of cells that visibly differ, and the mean colour step. */
function sampleDiff(p, q) {
  let seen = 0;
  let sum = 0;
  for (let i = 0; i < p.length; i += CELL_BYTES) {
    const dl = (p[i] - q[i]) / 255;
    const da = (p[i + 1] - q[i + 1]) / 255 / AB_SCALE;
    const db = (p[i + 2] - q[i + 2]) / 255 / AB_SCALE;
    const d = Math.sqrt(dl * dl + da * da + db * db);
    sum += d;
    if (d > SEEN || Math.abs(p[i + 3] - q[i + 3]) / 255 > SEEN_DETAIL || Math.abs(p[i + 4] - q[i + 4]) / 255 > SEEN_PEAK) seen++;
  }
  const n = p.length / CELL_BYTES;
  return { share: seen / n, step: sum / n };
}

/** Two runs of the same moments, laid over each other. `peak` is the share of
 *  the picture that differs at the strongest moments, so a reaction that lasts
 *  a tenth of a second after each kick still counts. */
export function compareRuns(a, b) {
  const n = Math.min(a.length, b.length);
  const share = [];
  const step = [];
  for (let i = 0; i < n; i++) {
    const d = sampleDiff(a[i], b[i]);
    share.push(d.share);
    step.push(d.step);
  }
  return { share: mean(share), peak: quantile(share, 0.92), step: mean(step), stepPeak: quantile(step, 0.92) };
}

const BG_BINS = 12;

/** Which cells hold something: anything that leaves the commonest colour, or
 *  carries detail or a bright point. The frame is judged in 16 x 9 blocks, one
 *  block counting as used when any cell in it does. */
export function usedShare(px) {
  const bins = new Map();
  const keyOf = (i) =>
    (Math.floor((px[i] * BG_BINS) / 256) << 10) | (Math.floor((px[i + 1] * 24) / 256) << 5) | Math.floor((px[i + 2] * 24) / 256);
  for (let i = 0; i < px.length; i += CELL_BYTES) {
    const k = keyOf(i);
    bins.set(k, (bins.get(k) ?? 0) + 1);
  }
  let top = 0;
  let topN = -1;
  for (const [k, n] of bins) if (n > topN) [top, topN] = [k, n];
  let l = 0;
  let a = 0;
  let b = 0;
  let n = 0;
  for (let i = 0; i < px.length; i += CELL_BYTES) {
    if (keyOf(i) !== top) continue;
    l += px[i];
    a += px[i + 1];
    b += px[i + 2];
    n++;
  }
  l /= n;
  a /= n;
  b /= n;
  const used = new Uint8Array(16 * 9);
  for (let y = 0; y < GRID.h; y++) {
    for (let x = 0; x < GRID.w; x++) {
      const i = (y * GRID.w + x) * CELL_BYTES;
      const dl = (px[i] - l) / 255;
      const da = (px[i + 1] - a) / 255 / AB_SCALE;
      const db = (px[i + 2] - b) / 255 / AB_SCALE;
      if (dl * dl + da * da + db * db > 0.09 * 0.09 || px[i + 3] > 38 || px[i + 4] - l > 90) {
        used[Math.floor((y * 9) / GRID.h) * 16 + Math.floor((x * 16) / GRID.w)] = 1;
      }
    }
  }
  let sum = 0;
  for (const u of used) sum += u;
  return sum / used.length;
}

function sums(px) {
  let l = 0;
  let c = 0;
  let d = 0;
  let clip = 0;
  let dark = 0;
  for (let i = 0; i < px.length; i += CELL_BYTES) {
    l += px[i];
    const a = (px[i + 1] / 255 - 0.5) / AB_SCALE;
    const b = (px[i + 2] / 255 - 0.5) / AB_SCALE;
    c += Math.sqrt(a * a + b * b);
    d += px[i + 3];
    clip += px[i + 6];
    dark += px[i + 7];
  }
  const n = px.length / CELL_BYTES;
  return { light: l / n / 255, chroma: c / n, detail: d / n / 255, clip: clip / n / 255, dark: dark / n / 255 };
}

/** Movement is the mean colour step over this long. */
const MOTION_LAG_SEC = 0.1;
/** The moment of a kick and the lull after it, in seconds from the engine's
 *  own kick, which comes a little after the sound. A kick is compared with its
 *  own lull, not with all the time between kicks: snares and hats land there,
 *  and a scene that answers those too would look as if it ignored the kick. */
const KICK_NOW = [-0.02, 0.12];
const KICK_LULL = [0.2, 0.42];

/** One run's numbers. `hz` is the sampling rate, `kicks` the seconds (on the
 *  run's own clock) a kick was heard at, `level` the loudness at each sample. */
export function measureRun(samples, { hz, kicks = [], level = [] }) {
  const per = samples.map(sums);
  const used = samples.filter((_, i) => i % Math.max(1, Math.round(hz / 4)) === 0).map(usedShare);
  const lag = Math.max(1, Math.round(MOTION_LAG_SEC * hz));
  const motion = [];
  for (let i = lag; i < samples.length; i++) motion.push(sampleDiff(samples[i], samples[i - lag]).step * 100);
  const light = per.map((p) => p.light);
  const around = (series, offset, [a, b]) => {
    const vals = [];
    for (const k of kicks) for (let i = Math.ceil((k + a) * hz); i <= (k + b) * hz; i++) if (series[i - offset] !== undefined) vals.push(series[i - offset]);
    return vals;
  };
  const punch = around(motion, lag, KICK_NOW);
  const lull = around(motion, lag, KICK_LULL);
  const gap = Math.round(hz * 4);
  const far = [];
  for (let i = 0; i + gap < samples.length; i += Math.max(1, Math.round(hz / 2))) far.push(sampleDiff(samples[i], samples[i + gap]).step * 100);
  return {
    used: mean(used),
    usedLow: quantile(used, 0.1),
    light: mean(light),
    lightLow: quantile(light, 0.05),
    lightHigh: quantile(light, 0.95),
    chroma: mean(per.map((p) => p.chroma)),
    detail: mean(per.map((p) => p.detail)),
    clip: quantile(per.map((p) => p.clip), 0.95),
    clipMean: mean(per.map((p) => p.clip)),
    dark: mean(per.map((p) => p.dark)),
    motion: median(motion),
    motionHigh: quantile(motion, 0.95),
    kick: punch.length >= 4 && lull.length >= 4 ? mean(punch) / Math.max(0.02, mean(lull)) : null,
    kickLift: punch.length >= 4 ? mean(around(light, 0, KICK_NOW)) - mean(around(light, 0, KICK_LULL)) : null,
    follows: level.length ? correlation(smooth(motion, hz * 0.4), smooth(level.slice(lag), hz * 0.4)) : null,
    far: mean(far),
    stillSec: longest(motion, (m) => m < 0.05) / hz,
    blackSec: longest(light, (l) => l < 0.045) / hz,
    whiteSec: longest(per, (p) => p.clip > 0.6) / hz,
    flashesPerSec: flashRate(samples, hz),
  };
}

function smooth(a, n) {
  const w = Math.max(1, Math.round(n));
  const out = [];
  let sum = 0;
  a.forEach((v, i) => {
    sum += v;
    if (i >= w) sum -= a[i - w];
    out.push(sum / Math.min(i + 1, w));
  });
  return out;
}

function correlation(a, b) {
  const n = Math.min(a.length, b.length);
  if (n < 8) return null;
  const ma = mean(a.slice(0, n));
  const mb = mean(b.slice(0, n));
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < n; i++) {
    ab += (a[i] - ma) * (b[i] - mb);
    aa += (a[i] - ma) ** 2;
    bb += (b[i] - mb) ** 2;
  }
  return aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : 0;
}

function longest(a, test) {
  let best = 0;
  let run = 0;
  for (const v of a) {
    run = test(v) ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

/** A flash is a rise and a fall by FLASH_STEP of full luminance, from below
 *  FLASH_BRIGHT, that FLASH_AREA of the frame takes part in at once. WCAG 2.3.1
 *  and the broadcast rules draw it there, and both allow three a second. */
const FLASH_STEP = 0.1;
const FLASH_BRIGHT = 0.8;
const FLASH_AREA = 0.25;

/** Flashes a second, at the densest second: how often the share of the frame
 *  that is lit swings by FLASH_AREA. A cell is lit from a rise to its next fall,
 *  so a flare that fades spot by spot still counts, and moving texture, which
 *  lights here what it darkens there, doesn't. */
function flashRate(samples, hz) {
  if (!samples.length) return 0;
  const cells = samples[0].length / CELL_BYTES;
  // Each cell's extremes since it last turned.
  const low = new Float32Array(cells).fill(2);
  const high = new Float32Array(cells).fill(-1);
  const lit = new Int8Array(cells); // 1 since a rise, -1 since a fall, 0 before either
  const share = samples.map((px) => {
    let sum = 0;
    for (let c = 0; c < cells; c++) {
      const l = (px[c * CELL_BYTES] / 255) ** 3; // OKLab lightness is the cube root of luminance
      if (lit[c] >= 0 && l > high[c]) high[c] = l;
      if (lit[c] <= 0 && l < low[c]) low[c] = l;
      if (lit[c] >= 0 && high[c] - l >= FLASH_STEP && l < FLASH_BRIGHT) {
        lit[c] = -1;
        low[c] = l;
      } else if (lit[c] <= 0 && l - low[c] >= FLASH_STEP && low[c] < FLASH_BRIGHT) {
        lit[c] = 1;
        high[c] = l;
      }
      sum += (lit[c] + 1) / 2;
    }
    return sum / cells;
  });
  const turns = [];
  let bottom = share[0];
  let top = share[0];
  let dir = 0;
  share.forEach((s, i) => {
    if (dir >= 0) top = Math.max(top, s);
    if (dir <= 0) bottom = Math.min(bottom, s);
    if (dir >= 0 && top - s >= FLASH_AREA) {
      dir = -1;
      bottom = s;
    } else if (dir <= 0 && s - bottom >= FLASH_AREA) {
      dir = 1;
      top = s;
    } else return;
    turns.push(i);
  });
  let best = 0;
  for (let i = 0, j = 0; j < turns.length; j++) {
    while (turns[j] - turns[i] >= hz) i++; // a second holds one of its two ends, or an even three would count as 3.5
    best = Math.max(best, j - i + 1);
  }
  return best / 2;
}

const MINI = { w: 40, h: 22, perSec: 2 };

/** A run small enough to send out of the page and compare with every other
 *  run: a coarse picture twice a second, three bytes a cell. */
export function miniOf(samples, hz) {
  const every = Math.max(1, Math.round(hz / MINI.perSec));
  const picked = samples.filter((_, i) => i % every === 0);
  const out = new Uint8Array(picked.length * MINI.w * MINI.h * 3);
  const bw = GRID.w / MINI.w;
  const bh = Math.floor(GRID.h / MINI.h);
  let o = 0;
  for (const px of picked)
    for (let y = 0; y < MINI.h; y++)
      for (let x = 0; x < MINI.w; x++)
        for (let c = 0; c < 3; c++) {
          let sum = 0;
          for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) sum += px[((y * bh + j) * GRID.w + x * bw + i) * CELL_BYTES + c];
          out[o++] = Math.round(sum / (bw * bh));
        }
  return out;
}

/** Mean colour step between two minis. */
function miniStep(a, b) {
  const n = Math.min(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < n; i += 3) {
    const l = (a[i] - b[i]) / 255;
    const u = (a[i + 1] - b[i + 1]) / 255 / AB_SCALE;
    const v = (a[i + 2] - b[i + 2]) / 255 / AB_SCALE;
    sum += Math.sqrt(l * l + u * u + v * v);
  }
  return sum / (n / 3);
}

const HUES = 8;
/** The mean share of a hue that counts as one step more of it. */
const HUE_STEP = 0.006;

/** Cells along a side of the squares addShapes() compares edges in: a line
 *  crosses one straight, a dot turns round inside it. */
const PATCH = 5;
/** A colour step this small can come from rounding to bytes alone. */
const COLOUR_ROUNDING = 2 / 255 / AB_SCALE;

/** Adds one picture's shape per hue to `out`: `amount`, `fine` (how much edge a
 *  given amount has, in doublings) and `lines` (how far its edges run one way:
 *  1 for straight lines, near 0 for dots), and in how many pictures the hue had
 *  one (`seen`): a colour that comes and goes with the beat keeps its shape.
 *  `fields` holds the picture once per hue. Only a colour of its own can tell
 *  these: four nets of lines hide one that turned into dots from anything
 *  measured over the whole picture. */
function addShapes(fields, out) {
  const across = Math.floor(GRID.w / PATCH);
  const down = Math.floor(GRID.h / PATCH);
  const xx = new Float64Array(across * down);
  const yy = new Float64Array(across * down);
  const xy = new Float64Array(across * down);
  for (let k = 0; k < HUES; k++) {
    const f = fields.subarray(k * CELLS, (k + 1) * CELLS);
    let amount = 0;
    for (const v of f) amount += v / CELLS;
    out.amount[k] += amount;
    if (amount < HUE_STEP) continue;
    out.seen[k]++;
    let edge = 0;
    xx.fill(0);
    yy.fill(0);
    xy.fill(0);
    for (let y = 1; y < down * PATCH - 1; y++)
      for (let x = 1; x < across * PATCH - 1; x++) {
        const i = y * GRID.w + x;
        const gx = f[i + 1] - f[i - 1];
        const gy = f[i + GRID.w] - f[i - GRID.w];
        const step = Math.abs(gx) + Math.abs(gy);
        if (step <= COLOUR_ROUNDING) continue;
        edge += step / CELLS;
        const p = Math.floor(y / PATCH) * across + Math.floor(x / PATCH);
        xx[p] += gx * gx;
        yy[p] += gy * gy;
        xy[p] += gx * gy;
      }
    let oneWay = 0;
    let all = 0;
    for (let p = 0; p < xx.length; p++) {
      oneWay += Math.sqrt((xx[p] - yy[p]) ** 2 + 4 * xy[p] ** 2);
      all += xx[p] + yy[p];
    }
    out.fine[k] += Math.log2(edge / amount + 0.05);
    out.lines[k] += all ? oneWay / all : 0;
  }
}

/** What a run looks like, as [name, value] pairs in units where 1 is about the
 *  smallest difference a viewer names without being told. A shape has a third
 *  entry, 0 to 1: how much of its hue there is to have one. */
export function lookOf(samples, { hz, kicks = [] }) {
  const m = measureRun(samples, { hz, kicks });
  const lightBins = new Float64Array(6);
  const hue = new Float64Array(HUES);
  const rows = new Float64Array(3);
  const cols = new Float64Array(3);
  const scale = new Float64Array(4);
  const fields = new Float32Array(HUES * CELLS);
  const perHue = () => new Float64Array(HUES);
  const shapes = { amount: perHue(), seen: perHue(), fine: perHue(), lines: perHue() };
  let ringIn = 0;
  let ringOut = 0;
  let peak = 0;
  let meanA = 0;
  let meanB = 0;
  const every = Math.max(1, Math.round(hz / 5));
  let count = 0;
  for (let s = 0; s < samples.length; s += every) {
    const px = samples[s];
    count++;
    fields.fill(0);
    let inN = 0;
    let outN = 0;
    let inS = 0;
    let outS = 0;
    for (let y = 0; y < GRID.h; y++) {
      for (let x = 0; x < GRID.w; x++) {
        const cell = y * GRID.w + x;
        const i = cell * CELL_BYTES;
        const l = px[i] / 255;
        const a = (px[i + 1] / 255 - 0.5) / AB_SCALE;
        const b = (px[i + 2] / 255 - 0.5) / AB_SCALE;
        const c = Math.sqrt(a * a + b * b);
        lightBins[Math.min(5, Math.floor(l * 6))] += 1 / CELLS;
        const angle = ((Math.atan2(b, a) / (2 * Math.PI) + 1) % 1) * HUES;
        const h = Math.floor(angle);
        hue[h] += c / CELLS;
        // Shared between its two nearest hues, or a colour that lies between
        // them would flicker from one field to the other.
        fields[h * CELLS + cell] = c * (h + 1 - angle);
        fields[((h + 1) % HUES) * CELLS + cell] = c * (angle - h);
        rows[Math.floor((y * 3) / GRID.h)] += l / CELLS;
        cols[Math.floor((x * 3) / GRID.w)] += l / CELLS;
        meanA += a / CELLS;
        meanB += b / CELLS;
        peak += px[i + 4] / 255 / CELLS;
        const rx = (x + 0.5) / GRID.w - 0.5;
        const ry = (y + 0.5) / GRID.h - 0.5;
        if (rx * rx + ry * ry < 0.0625) {
          inS += l;
          inN++;
        } else if (rx * rx + ry * ry > 0.2) {
          outS += l;
          outN++;
        }
      }
    }
    ringIn += inS / inN;
    ringOut += outS / outN;
    addScales(px, scale);
    addShapes(fields, shapes);
  }
  const per = (v) => v / count;
  // In full from one and a half steps on: a colony on a twentieth of the frame.
  const present = [...shapes.amount].map((v) => Math.min(1, Math.max(0, (per(v) / HUE_STEP - 1) * 2)));
  const perSeen = (v, i) => v / Math.max(1, shapes.seen[i]);
  return [
    ["lightness", per(sumOf(lightBins, (v, i) => v * (i + 0.5) / 6)) / 0.02],
    ...[...lightBins].map((v, i) => [`light ${i}`, per(v) / 0.05]),
    ["warm to cool", per(meanA) / 0.012],
    ["yellow to blue", per(meanB) / 0.012],
    ...[...hue].map((v, i) => [`hue ${i}`, per(v) / HUE_STEP]),
    ["colour", m.chroma / 0.012],
    ["detail", m.detail / 0.015],
    ["bright points", per(peak) / 0.03],
    ["blown out", m.clipMean / 0.02],
    ["black", m.dark / 0.06],
    ["area", m.used / 0.07],
    ["top", per(rows[0]) / 0.012],
    ["bottom", per(rows[2]) / 0.012],
    ["left", per(cols[0]) / 0.012],
    ["right", per(cols[2]) / 0.012],
    ["centre", per(ringIn) / 0.03],
    ["edges", per(ringOut) / 0.03],
    ...[...scale].map((v, i) => [`size ${i}`, Math.log2(per(v) + 1e-3) / 0.35]),
    ["movement", Math.log2(m.motion + 0.05) / 0.4],
    ["bursts", Math.log2(m.motionHigh + 0.05) / 0.45],
    ["kick", (m.kick ?? 1) / 0.18],
    ["kick light", (m.kickLift ?? 0) / 0.012],
    ["change over time", Math.log2(m.far + 0.1) / 0.45],
    // Units from Physarum 2 on 23 December 2026: with these, every control that
    // plainly redraws a colony passes the faint line (without shapes only one did),
    // and two seeds of one setting never do.
    ...[...shapes.fine].map((v, i) => [`fine ${i}`, perSeen(v, i) / 0.15, present[i]]),
    ...[...shapes.lines].map((v, i) => [`lines ${i}`, perSeen(v, i) / 0.03, present[i]]),
  ];
}

function sumOf(a, f) {
  let s = 0;
  a.forEach((v, i) => (s += f(v, i)));
  return s;
}

/** Contrast at four sizes, small to large: the mean lightness difference
 *  between neighbouring blocks of 1, 2, 4 and 8 cells. */
function addScales(px, out) {
  let w = GRID.w;
  let h = GRID.h;
  let a = new Float32Array(CELLS);
  for (let i = 0; i < CELLS; i++) a[i] = px[i * CELL_BYTES] / 255;
  for (let s = 0; s < out.length; s++) {
    let d = 0;
    let n = 0;
    for (let y = 0; y < h; y++)
      for (let x = 0; x + 1 < w; x++) {
        d += Math.abs(a[y * w + x] - a[y * w + x + 1]);
        n++;
      }
    out[s] += d / n;
    const w2 = w >> 1;
    const h2 = h >> 1;
    const b = new Float32Array(w2 * h2);
    for (let y = 0; y < h2; y++)
      for (let x = 0; x < w2; x++)
        b[y * w2 + x] = (a[2 * y * w + 2 * x] + a[2 * y * w + 2 * x + 1] + a[(2 * y + 1) * w + 2 * x] + a[(2 * y + 1) * w + 2 * x + 1]) / 4;
    a = b;
    w = w2;
    h = h2;
  }
}

/** How much one property of two looks counts: a shape only as far as both have
 *  its hue, everything else in full. */
const weightOf = ([, , enough = 1], [, , too = 1]) => Math.min(enough, too);

/** How far apart two looks are, in "just noticeable" steps, and the properties
 *  that moved most. `floor` is lookNoise()'s own spread per property. Without one
 *  the scene repeats exactly, laying frames over each other says more than shapes
 *  do, and they are left out. */
export function lookDistance(a, b, floor) {
  const parts = a.map((p, i) => {
    const over = p.length > 2 && !floor ? 0 : Math.max(0, Math.abs(p[1] - b[i][1]) - (floor?.[i] ?? 0));
    return { name: p[0], d: over * weightOf(p, b[i]), sign: Math.sign(b[i][1] - p[1]) };
  });
  const top = [...parts].sort((x, y) => y.d - x.d);
  // The three largest, not the mean of all: a control that only changes hue
  // moves a few of these a lot and most of them not at all.
  const distance = Math.sqrt((top[0].d ** 2 + top[1].d ** 2 + top[2].d ** 2) / 3);
  return { distance, moved: top.filter((p) => p.d >= 1).slice(0, 4).map((p) => `${p.sign > 0 ? "+" : "-"}${p.name}`) };
}

/** The largest difference per property between several seeds of one setting.
 *  Infinite for the shape of a hue the seeds don't share: nobody knows there how
 *  much is chance, so lookDistance() leaves it out. */
export function lookNoise(looks) {
  return looks[0].map((p, i) => {
    let d = p.length > 2 ? Infinity : 0;
    for (let a = 0; a < looks.length; a++)
      for (let b = a + 1; b < looks.length; b++) {
        if (!weightOf(looks[a][i], looks[b][i])) continue;
        const step = Math.abs(looks[a][i][1] - looks[b][i][1]);
        d = d === Infinity ? step : Math.max(d, step);
      }
    return d;
  });
}

/** How different a scene looks from one moment of a song to another: the mean
 *  distance between looks at least `apart` places from each other in the list.
 *  How fast it moves is left out, because that is the song's doing. */
export function changeOver(looks, apart) {
  const still = looks.map((l) => l.filter(([name]) => name !== "movement" && name !== "bursts"));
  const steps = [];
  for (let a = 0; a < still.length; a++) for (let b = a + apart; b < still.length; b++) steps.push(lookDistance(still[a], still[b], still[a].map(() => 0)).distance);
  return mean(steps);
}

// ---- deciding -------------------------------------------------------------

/** What eight finished scenes of commercial VJ software measure, from public
 *  footage on 23 December 2026: the least of them and the middle one. `swing` is
 *  the light at its highest over its lowest, `later` is changeOver() at ten
 *  seconds. Blind marks for the same points of the bar follow both. Less than
 *  the least is a note and no fault: a scene can be calm on purpose. */
const FINISHED = { swing: { least: 1.8, middle: 2.5 }, later: { least: 2.4, middle: 4.1 } };

/** The pass rule for a scene (#866). The values are the plan's of 22 December
 *  2026; docs/scene-factory.md says what each one is for. */
const SCENE_RULES = {
  used: 0.6,
  songOverQuiet: 2,
  kick: 1.2,
  /** For a scene that is calm on purpose: how closely its movement follows the loudness. */
  follows: 0.3,
  /** Longest black, white or frozen stretch, in seconds. */
  stuckSec: 1.5,
  clip: 0.25,
  flashesPerSec: 3,
};

/** The recorded songs stop short of three kicks a second and hard techno doesn't:
 *  the scene also plays with a kick this often, in seconds, for its flashes alone. */
export const FAST_KICK_SEC = 0.3;

/** How calm (0) or intense (1) a scene looks while a song plays: what Autopilot
 *  (#863) picks by. Movement on a scale of ratios, because twice as much looks
 *  like one step wherever it starts, then brightness. The two ends of the
 *  movement scale are the calmest and the busiest scene of 22 December 2026. */
export function energyOf({ motion, light }) {
  const [calmest, busiest] = [0.3, 12];
  const unit = (v) => Math.min(1, Math.max(0, v));
  const movement = unit(Math.log(Math.max(motion, 1e-3) / calmest) / Math.log(busiest / calmest));
  return Math.round((0.7 * movement + 0.3 * unit(light / 0.6)) * 100) / 100;
}

/** `songs`, `quiet` and `fast` (FAST_KICK_SEC) are measureRun() results of the
 *  default settings, `later` is changeOver() of one long run. */
export function sceneVerdict({ songs, quiet, shapes = [], fast = null, calm = false, errors = [], later = null }) {
  const mid = (k) => median(songs.map((m) => m[k]).filter((v) => v !== null && v !== undefined));
  const n = {
    used: mid("used"),
    songOverQuiet: quiet ? Math.min(99, mid("motion") / Math.max(0.05, quiet.motion)) : null,
    kick: mid("kick"),
    kickLift: mid("kickLift"),
    follows: mid("follows"),
    motion: mid("motion"),
    quietMotion: quiet?.motion ?? null,
    light: mid("light"),
    dark: mid("dark"),
    clip: mid("clip"),
    chroma: mid("chroma"),
    detail: mid("detail"),
    far: mid("far"),
    flashesPerSec: Math.max(fast?.flashesPerSec ?? 0, ...songs.map((m) => m.flashesPerSec)),
    swing: median(songs.map((m) => m.lightHigh / Math.max(0.03, m.lightLow))),
    later,
  };
  n.energy = energyOf(n);
  const R = SCENE_RULES;
  const faults = [];
  const pct = (v) => `${Math.round(v * 100)}%`;
  for (const e of errors) faults.push(`error: ${e}`);
  if (n.used < R.used) faults.push(`uses ${pct(n.used)} of the frame, wants ${pct(R.used)}`);
  if (n.songOverQuiet !== null && n.songOverQuiet < R.songOverQuiet) faults.push(`moves ${n.songOverQuiet.toFixed(1)} times as much with a song as in silence, wants ${R.songOverQuiet}`);
  if (calm) {
    if (n.follows < R.follows) faults.push(`calm on purpose, but its movement doesn't follow the loudness (${n.follows.toFixed(2)}, wants ${R.follows})`);
  } else if (n.kick < R.kick) faults.push(`a kick adds ${pct(n.kick - 1)} movement, wants ${pct(R.kick - 1)}`);
  const worst = (k) => Math.max(...[...songs, ...shapes].map((m) => m[k]));
  if (worst("blackSec") > R.stuckSec) faults.push(`black for ${worst("blackSec").toFixed(1)} s`);
  if (worst("whiteSec") > R.stuckSec) faults.push(`white for ${worst("whiteSec").toFixed(1)} s`);
  if (worst("stillSec") > R.stuckSec) faults.push(`frozen for ${worst("stillSec").toFixed(1)} s while music plays`);
  if (n.clip > R.clip) faults.push(`${pct(n.clip)} of the picture is blown out at its brightest`);
  shapes.forEach((m) => {
    if (m.used < n.used * 0.6) faults.push(`uses only ${pct(m.used)} of a ${m.shape} frame`);
  });
  if (n.flashesPerSec > R.flashesPerSec) {
    const when = songs.some((m) => m.flashesPerSec > R.flashesPerSec) ? "" : ` when kicks come every ${FAST_KICK_SEC} s`;
    faults.push(`flashes a quarter of the frame ${n.flashesPerSec} times a second${when}; past ${R.flashesPerSec} can trigger seizures`);
  }
  const notes = [];
  if (n.swing < FINISHED.swing.least) notes.push(`its light swings less than in any finished scene (the middle one ${FINISHED.swing.middle}x)`);
  if (later !== null && later < FINISHED.later.least) notes.push(`looks more alike ten seconds later than any finished scene (the middle one changes by ${FINISHED.later.middle})`);
  return { pass: faults.length === 0, faults, notes, numbers: n };
}

/** Feed ids from the songs' tempos. A tempo that comes twice gets a number, or
 *  the second song would overwrite the first. */
export function songIds(bpms) {
  const seen = new Map();
  return bpms.map((bpm) => {
    const id = `song-${Math.round(bpm)}`;
    seen.set(id, (seen.get(id) ?? 0) + 1);
    return seen.get(id) > 1 ? `${id}-${seen.get(id)}` : id;
  });
}

/** The `sec` seconds of a feed with the most going on: the loudness moves and
 *  there are kicks. `from` 12 s in, when the tempo and the levels have settled. */
export function pickWindow(entry, sec, fps, from = 12) {
  const last = entry.frames / fps - sec;
  let best = { at: Math.min(from, Math.max(0, last)), score: -1 };
  for (let at = from; at <= last; at += 0.5) {
    const loud = entry.loud.slice(at * 2, (at + sec) * 2);
    const m = mean(loud);
    const spread = Math.sqrt(mean(loud.map((v) => (v - m) ** 2)));
    const kicks = entry.kicks.filter((k) => k >= at && k < at + sec).length;
    const score = spread + 0.015 * Math.min(kicks, sec * 1.5);
    if (score > best.score) best = { at, score };
  }
  return best.at;
}

/** Seconds a scene needs before it has stopped growing. `looks` are of
 *  consecutive stretches of `step` seconds from its first frame. Any scene keeps
 *  changing with the music, so a stretch counts as settled when the step to the
 *  next one is no bigger than the steps at the end. */
export function settleOf(looks, step) {
  const jumps = looks.slice(1).map((l, i) => lookDistance(looks[i], l).distance);
  const usual = median(jumps.slice(-3));
  let n = 0;
  while (n < jumps.length - 2 && jumps[n] > usual * 1.5 + 0.8) n++;
  return Math.max(1, n * step);
}

/** Past this share of the picture, a slider moved by half a percent changed
 *  too much for laying frames over each other to mean anything. */
export const CHAOS_SHARE = 0.25;
/** Such a scene draws at least this long before a control is measured. Its first
 *  seconds are mostly chance: in Physarum 2 the shapes of two seeds differ four
 *  times as much after 2 s as after 10. */
export const CHAOS_SETTLE_SEC = 10;

/** A slider moved too little to matter: what still changes is the scene's own
 *  chaos. */
export const nudged = (spec) => {
  const by = (spec.max - spec.min) * 0.005;
  return Number((spec.default + by <= spec.max ? spec.default + by : spec.default - by).toPrecision(8));
};

/** The values a control is tried at: `count` even steps for a slider with its
 *  default among them, every option of a choice, and for a slider two values
 *  past its ends, to see whether the range stops too early. */
export function sweepValues(spec, count = 7) {
  if (spec.type === "boolean") return [0, 1].map((v) => ({ v, kind: v === spec.default ? "default" : "in" }));
  if (spec.type === "enum") return spec.options.map((_, v) => ({ v, kind: v === spec.default ? "default" : "in" }));
  const span = spec.max - spec.min;
  const snap = (v) => {
    const s = spec.min + Math.round((v - spec.min) / spec.step) * spec.step;
    return Number(Math.min(spec.max, Math.max(spec.min, s)).toPrecision(6));
  };
  const values = new Map();
  const steps = Math.min(count - 1, Math.max(1, Math.round(span / spec.step)));
  for (let i = 0; i <= steps; i++) values.set(snap(spec.min + (span * i) / steps), "in");
  // The default replaces its nearest step unless that step is an end.
  const near = [...values.keys()].filter((v) => v !== spec.min && v !== spec.max).sort((a, b) => Math.abs(a - spec.default) - Math.abs(b - spec.default))[0];
  if (!values.has(spec.default) && near !== undefined && Math.abs(near - spec.default) < span / steps / 2) values.delete(near);
  values.set(spec.default, "default");
  const out = [...values].map(([v, kind]) => ({ v, kind }));
  const past = (v) => Number(v.toPrecision(6));
  out.push({ v: past(spec.max + span * 0.5), kind: "past" });
  if (spec.min > 0) out.push({ v: past(spec.min / 2), kind: "past" });
  else if (spec.min < 0) out.push({ v: past(spec.min - span * 0.5), kind: "past" });
  return out.sort((a, b) => a.v - b.v);
}

/** Below DEAD nobody sees a change; below FAINT only side by side. As shares
 *  of the part of the frame the scene uses, and in lookDistance() steps. */
const DEAD = { share: 0.006, look: 0.5 };
const FAINT = { share: 0.05, look: 1.6 };

/** How much a compare() result shows, 0..1 of what the scene draws. In a
 *  chaotic scene laying frames over each other says nothing, so there the look
 *  decides: FAINT.look maps to FAINT.share, and it grows from there. */
export function effectOf(cmp, { used = 1, chaotic = false } = {}) {
  const byLook = FAINT.share * (cmp.distance / FAINT.look) ** 1.5;
  if (chaotic) return Math.min(1, byLook);
  return Math.min(1, cmp.peak / Math.max(0.05, used));
}

/** What is wrong with a picture the default settings draw well, or null. */
function healthFault(m, base) {
  if (!m) return "fails to draw";
  const sec = m.windowSec ?? 5;
  if (m.blackSec > sec * 0.4 && base.blackSec < sec * 0.1) return "goes black";
  if (m.whiteSec > sec * 0.4 && base.whiteSec < sec * 0.1) return "goes white";
  if (m.clip > 0.35 && m.clip > base.clip * 3 + 0.1) return `blows out ${Math.round(m.clip * 100)}% of the picture`;
  if (m.flashesPerSec > SCENE_RULES.flashesPerSec && m.flashesPerSec > base.flashesPerSec * 1.6) return `flashes ${m.flashesPerSec} times a second`;
  if (m.used < 0.25 && m.used < base.used * 0.45) return `empties the frame to ${Math.round(m.used * 100)}%`;
  if (m.stillSec > sec * 0.6 && base.stillSec < sec * 0.2) return "freezes";
  return null;
}

/** What two full-weight wires break in a control at its top, or null; `plain` is
 *  the same with its usual wires. They can hand it four times one hit, which its
 *  shader was hardly ever tried with. Maths that fails there does so only at the
 *  top of a hit, so beside the usual faults the darkest moments count too, where
 *  they lose enough light for a person to see it. */
export function strongWireFault(m, plain) {
  const fault = healthFault(m, plain);
  return fault ?? (m.lightLow < Math.min(plain.lightLow * 0.6, plain.lightLow - 0.05) ? "goes dark on the hits" : null);
}

/** Below this share, a range that runs out while the change is still growing is
 *  worth stretching; a control that already repaints the frame has reach enough. */
const REACH = 0.4;

/** Whether a setting starts with something plugged into it. A default patch
 *  without sources is only a jack: muting it proves nothing. */
export const isPlugged = (spec) => !!spec.drive && spec.drive.default !== "off" && spec.drive.default?.sources?.length !== 0;

/** A wire that moves less than this over a stretch can't show what its control does. */
const WIRE_MOVES = 0.25;

/** Where to try a wired control: null for the stretch every control shares, when
 *  its signal moves there; else the stretch of any song where it moves most; or
 *  "asleep" when it stays still in all of them. A drop comes once a minute, so
 *  the shared five seconds would call a control that waits for one dead.
 *  `heard`: { feed id: [lowest, highest] per half second }; `shared`: { feed, from }. */
export function wireWindow(heard, shared, sec) {
  const n = Math.round(sec * 2);
  const swing = (bins, at) => {
    const part = bins.slice(at, at + n);
    return part.length < n ? 0 : Math.max(...part.map((b) => b[1])) - Math.min(...part.map((b) => b[0]));
  };
  if (Object.values(heard).every((bins) => bins.every((b) => b[0] === 0 && b[1] === 0))) return "unread";
  if (heard[shared.feed] && swing(heard[shared.feed], Math.floor(shared.from * 2)) >= WIRE_MOVES) return null;
  let best = { swing: 0 };
  for (const [feed, bins] of Object.entries(heard)) {
    // From 12 s on, so the tempo and the levels have settled; half a second of
    // the lull before the climb belongs in the stretch.
    for (let at = 24; at + n <= bins.length; at++) {
      const s = swing(bins, at);
      const peak = Math.max(...bins.slice(at + 1, at + Math.ceil(n / 2)).map((b) => b[1]));
      const early = s >= WIRE_MOVES && peak - bins[at][0] >= s * 0.9;
      if (s + (early ? 0.05 : 0) > best.swing) best = { swing: s + (early ? 0.05 : 0), feed, from: at / 2 };
    }
  }
  return best.swing < WIRE_MOVES / 2 ? "asleep" : { feed: best.feed, from: best.from };
}

/** A control that shows nothing gets a second look with this much more drawing
 *  before it: in a simulation (Sky's clouds) a slider changes what grows from
 *  then on, not what is there. */
export const LATE_SEC = 25;

/** Results for the controls the scene has now (`keys`): the new one, or the last
 *  one for a control this run left out. */
export function controlsNow(keys, fresh, last = []) {
  return keys.map((k) => fresh.find((c) => c.key === k) ?? last.find((c) => c.key === k)).filter(Boolean);
}

/** Whether a verdict list says the control doesn't show. */
export const isUnseen = (verdicts) => verdicts.some((v) => v.fault === "dead" || v.fault === "faint");

/** Names what is wrong with one control.
 *
 *  `rows` in value order: { v, kind, metrics, error, fromDefault }, the last a
 *  compare() result. `between(i, j)` is the compare() result of rows i and j.
 *  `ctx` is { base: the default's metrics, chaotic }. Returns the control's
 *  strength and its verdicts as { fault, text, at? }. */
export function controlVerdicts(spec, rows, between, ctx) {
  const opts = { used: ctx.base.used, chaotic: ctx.chaotic };
  const eff = (c) => (c ? effectOf(c, opts) : 0);
  const at = rows.map((r, i) => ({ ...r, i })).filter((r) => r.kind !== "past");
  const strength = Math.max(0, ...at.map((r) => eff(r.fromDefault)));
  const look = Math.max(0, ...at.map((r) => r.fromDefault?.distance ?? 0));
  const verdicts = [];
  const add = (fault, text, more = {}) => verdicts.push({ fault, text, ...more });
  const done = () => ({ strength, look, verdicts });
  const name = (r) => (spec.options ? spec.options[r.v] : String(r.v));
  const unseen = (c) => c && eff(c) < DEAD.share * 2 && c.distance < DEAD.look;

  for (const r of at) {
    const f = r.error ? `fails: ${r.error}` : healthFault(r.metrics, ctx.base);
    if (f && r.kind !== "default") add("breaks", `at ${name(r)} it ${f}`, { at: r.v });
  }
  if (strength < DEAD.share && look < DEAD.look) {
    add("dead", "changes nothing you can see");
    return done();
  }
  if (strength < FAINT.share && look < FAINT.look) add("faint", "barely shows, even at its ends");
  if (spec.type === "boolean") return done();
  if (spec.type === "enum") {
    for (const a of at) for (const b of at) if (a.i < b.i && between(a.i, b.i) && eff(between(a.i, b.i)) < FAINT.share && between(a.i, b.i).distance < FAINT.look) add("twins", `${name(a)} and ${name(b)} look the same`);
    return done();
  }

  const span = spec.max - spec.min;
  const wide = (a, b) => (b.v - a.v) / span;
  // The longest stretch over which no value looks different from its start. Every
  // step has to agree: a clock's two ends look alike with a whole day between.
  let flat = null;
  for (const a of at) {
    for (const b of at.slice(a.i - at[0].i + 1)) {
      if (!unseen(between(a.i, b.i))) break;
      if (wide(a, b) > (flat?.wide ?? 0.27)) flat = { a, b, wide: wide(a, b) };
    }
  }
  if (flat) add("dead stretch", `nothing changes from ${flat.a.v} to ${flat.b.v}, ${Math.round(flat.wide * 100)}% of the slider`);

  // Where most of the change sits. In looks when there is enough of it, since
  // laid-over frames stop counting once they share nothing.
  const size = (c) => (c ? (look > 3 ? c.distance : c.step * 100) : 0);
  const steps = at.slice(1).map((b, n) => ({ a: at[n], b, size: size(between(at[n].i, b.i)) }));
  const total = steps.reduce((sum, x) => sum + x.size, 0);
  const top = [...steps].sort((x, y) => y.size - x.size)[0];
  if (steps.length >= 5 && total > 0 && top.size / total > 0.6 && wide(top.a, top.b) < 0.25) add("steep", `most of the change sits between ${top.a.v} and ${top.b.v}`);

  const beyond = rows[rows.length - 1];
  const end = at[at.length - 1];
  if (beyond.v > spec.max && beyond.metrics && !beyond.error && !healthFault(beyond.metrics, ctx.base)) {
    const now = eff(end.fromDefault);
    const further = eff(beyond.fromDefault);
    if (now === strength && strength < REACH && further > now * 1.35) add("stops early", `changes ${Math.round(now * 100)}% at ${spec.max} and ${Math.round(further * 100)}% at ${beyond.v}, which draws fine`);
  }
  if (spec.default === spec.min || spec.default === spec.max) add("default at the end", `starts at its ${spec.default === spec.min ? "lowest" : "highest"} value`);
  return done();
}

/** Pairs of controls where each can do most of what the other does. For A's
 *  strongest picture, how near does some value of B come, against how far that
 *  picture is from the default? `controls`: [{ key, minis: [mini per in-range
 *  row], strongest: index }], `base` the default's mini. */
export function doubles(controls, base, atLeast = 0.6) {
  const reach = (a, b) => {
    const target = a.minis[a.strongest];
    const own = miniStep(target, base);
    if (own < 0.01) return 0;
    return Math.max(0, 1 - Math.min(...b.minis.map((m) => miniStep(target, m))) / own);
  };
  const out = [];
  controls.forEach((a, i) => {
    for (const b of controls.slice(i + 1)) {
      const both = Math.min(reach(a, b), reach(b, a));
      if (both >= atLeast) out.push({ a: a.key, b: b.key, overlap: both });
    }
  });
  return out.sort((x, y) => y.overlap - x.overlap);
}
