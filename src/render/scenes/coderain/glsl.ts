/**
 * Code Rain's shaders: the rain columns (RAIN_VERT/RAIN_FRAG, one instanced
 * quad per trail, drawn once per layer) and the figure (FIGURE_VERT/
 * FIGURE_FRAG, one quad). The rain adds light, the figure covers what is behind
 * it, and both share the camera in CAMERA_GLSL and the kick's wave in
 * WAVE_GLSL; index.ts owns the numbers that go in. What the rain does, cell by cell, is in RAIN_FRAG's
 * own comment.
 *
 * Hashing: every per-column, per-row and per-epoch random number goes
 * through NOISE_HASH_GLSL's integer `uhash` on integers only (the instance
 * id, the row index, an epoch count), never on the growing fall clock — see
 * src/render/noiseHash.ts for why a float hash of a growing input breaks up
 * on mobile GPUs. The fall clock itself only ever feeds `floor()`, which
 * fp32 keeps exact up to 2^24 rows.
 */
import { NOISE_HASH_GLSL } from "../../noiseHash.ts";
import { ATLAS_COLS, DIGIT_COUNT, DIGIT_SHARE, GLYPH_COUNT, KANA_SHARE, MIRRORED_COUNT, TILE_PX } from "./glyphs.ts";
import { FIGURE_CAPSULES, JOIN_REACH, TILES } from "./figure.ts";

/** How many hit bursts the shader keeps lit at once (index.ts's ring). */
export const BURST_SLOTS = 4;

/** How long the kick's wave takes from the top of the view to the bottom, and
 *  how fast a spot it has passed dims again. */
const WAVE_SEC = 0.15;
const WAVE_FADE_SEC = 0.09;
/** By then a wave is under 1% everywhere, so its slot can skip the work. */
export const WAVE_LIFE_SEC = 1;
/** Glyph swaps per second per cell, on average. */
const FLICKER = 0.35;

const CAMERA_GLSL = `
uniform vec3 uCamPos;
uniform vec3 uRight;
uniform vec3 uUp;
uniform vec3 uFwd;
// x, y: projection scale; z, w: depth terms (A·vz + B) for clip z.
uniform vec4 uProj;
// This device's slice of the room's frame: centre in room NDC, then 1/size.
uniform vec4 uSlice;

vec4 project(vec3 world, out float vz) {
  vec3 rel = world - uCamPos;
  vz = dot(rel, uFwd);
  vec4 clip = vec4(dot(rel, uRight) * uProj.x, dot(rel, uUp) * uProj.y, vz * uProj.z + uProj.w, vz);
  clip.xy = (clip.xy - uSlice.xy * clip.w) * uSlice.zw;
  return clip;
}

// The six corners of a quad drawn as two triangles, (0..1, 0..1).
vec2 quadCorner(int id) {
  int k = id % 6;
  return vec2(k == 1 || k == 4 || k == 5 ? 1.0 : 0.0, k == 2 || k == 3 || k == 5 ? 1.0 : 0.0);
}
`;

const HASH_GLSL = `
${NOISE_HASH_GLSL}
float h3(uint a, uint b, uint c) {
  return float(uhash(a ^ uhash(b ^ uhash(c))) >> 8u) * (1.0 / 16777216.0);
}
`;

const HASH_HELPERS = `
${HASH_GLSL}
// A cell's random number, drawn afresh at the cell's own rate: swaps is how
// many times an average cell has changed. One hash of the cell gives its rate
// and phase, because this runs for every lit pixel.
float cellDraw(uint col, uint row, float swaps) {
  uint cell = uhash(col ^ uhash(row));
  float rate = 0.3 + 1.4 * float(cell & 0xffffu) * (1.0 / 65536.0);
  float phase = float(cell >> 16u) * (1.0 / 65536.0);
  uint epoch = uint(int(floor(swaps * rate + phase)));
  return float(uhash(cell ^ (epoch + 7u)) >> 8u) * (1.0 / 16777216.0);
}

// A small glyph's strokes average away in the atlas's lower mips and the
// glyph goes dim and grey; the reference's small glyphs stay bright and
// chunky. Lift the ink as the glyph shrinks: by how many atlas texels fall
// in one pixel along the column (TILE_PX texels per row).
float inkBoost(float ink, float rowF) {
  float texels = ${TILE_PX}.0 * fwidth(rowF);
  return min(1.0, ink * mix(1.0, 2.4, smoothstep(2.0, 10.0, texels)));
}

// A glyph index from a uniform draw: mostly kana, some digits, few symbols.
float pickGlyph(float h) {
  const float KANA = ${MIRRORED_COUNT}.0;
  const float DIGITS = ${DIGIT_COUNT}.0;
  const float SYMBOLS = ${GLYPH_COUNT - MIRRORED_COUNT - DIGIT_COUNT}.0;
  const float KS = ${KANA_SHARE.toFixed(4)};
  const float DS = ${DIGIT_SHARE.toFixed(4)};
  if (h < KS) return floor(h / KS * KANA);
  if (h < KS + DS) return KANA + floor((h - KS) / DS * DIGITS);
  return KANA + DIGITS + min(SYMBOLS - 1.0, floor((h - KS - DS) / (1.0 - KS - DS) * SYMBOLS));
}
`;

// The kick's wave: a bright front that runs from the top of the view to the
// bottom and fades behind itself. Read at a height of the whole room's frame,
// so a room's screens show one wave.
const WAVE_GLSL = `
uniform vec4 uBurst[${BURST_SLOTS}]; // fall clock at start, share, id, age in seconds
uniform float uWave[${BURST_SLOTS}]; // strength, 0 for none

float wave(float ndcY, float lateSec) {
  float w = 0.0;
  for (int k = 0; k < ${BURST_SLOTS}; k++) {
    if (uWave[k] <= 0.0) continue;
    float s = uBurst[k].w - ${WAVE_SEC.toFixed(3)} * (0.5 - 0.5 * ndcY) - lateSec;
    w = max(w, uWave[k] * smoothstep(0.0, 0.03, s) * exp(-max(s, 0.0) / ${WAVE_FADE_SEC.toFixed(3)}));
  }
  return w;
}
`;

export const RAIN_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aCol; // base x, base z, depth-of-field share, speed factor
${CAMERA_GLSL}
${HASH_GLSL}
uniform float uField;     // the grid's wrap period, world units
uniform int uTrails;       // quads per column: its trails in view, then the bursts
uniform float uGlyphW;    // glyph cell width, world units
uniform float uCellH;     // glyph cell height (row pitch), world units
uniform float uFall;      // fall clock, rows at speed factor 1
uniform float uTrail;     // mean trail length, rows
uniform float uGap;       // mean gap between trails, rows
uniform vec4 uBurst[${BURST_SLOTS}];
uniform float uDensity;   // share of the columns drawn
uniform vec2 uSlopes;     // tan(elevation) of the view's top edge and of its bottom
uniform vec4 uFade;       // near fade from x to y, far fade from z to w, world units
uniform vec2 uOffset;     // this layer's shift of the grid, world units
uniform int uSalt;        // this layer's first column id, so no two layers match
uniform float uSpeed;     // this layer's share of the fall clock
uniform vec3 uPart;       // the figure: sideways, ahead (world units), how far the rain parts
out vec2 vUv;             // x across the column 0..1, y in rows (down = +)
// Everything that is one number for a whole trail is worked out here: a trail
// is a few corners and very many pixels.
flat out vec4 vTrail;     // length, head row, gain, how late the wave reaches it (s)
flat out uint vId;
out vec2 vRoom;           // height in the room's frame times depth, depth

// The gap the rain leaves for the figure, world units to either side of it.
const float PART_FROM = 1.2;
const float PART_TO = 2.8;
const float BURST_GAIN = 1.25;

void main() {
  vec2 c = quadCorner(gl_VertexID);
  // One quad per trail, not one per column: most of a column is gap, and
  // throwing those pixels away one by one was most of the scene's cost.
  int nth = gl_InstanceID % uTrails;
  vId = uint(gl_InstanceID / uTrails + uSalt);
  gl_Position = vec4(0.0, 0.0, 2.0, 1.0); // dropped unless set below: outside the clip volume
  vUv = vec2(0.0);
  vTrail = vec4(1.0);
  vRoom = vec2(0.0, 1.0);
  // Wrap the grid around the camera so the field never ends.
  vec2 rel = mod(aCol.xy + uOffset - uCamPos.xz + 0.5 * uField, uField) - 0.5 * uField;
  float dist = length(rel);
  float fade = smoothstep(uFade.x, uFade.y, dist) * smoothstep(uFade.w, uFade.z, dist);
  // Columns dim in and out as the share moves with the music.
  fade *= 1.0 - smoothstep(uDensity, uDensity + 0.06, aCol.z);
  vec3 rightH = normalize(vec3(uRight.x, 0.0, uRight.z));
  vec3 fwdH = normalize(vec3(uFwd.x, 0.0, uFwd.z));
  float ahead = max(dot(rel, fwdH.xz), 0.0);
  float beside = abs(dot(rel, rightH.xz) * uPart.y / max(ahead, 0.1) - uPart.x);
  fade *= 1.0 - uPart.z * (1.0 - smoothstep(PART_FROM, PART_TO, beside));
  if (fade < 0.004) return;

  float topRow = -(uCamPos.y + ahead * uSlopes.x) / uCellH - 2.0;
  float endRow = -(uCamPos.y + ahead * uSlopes.y) / uCellH + 2.0;
  float spd = aCol.w * uSpeed;
  float own = 0.6 + 0.8 * h3(vId, 11u, 0u);
  float L = uTrail * own;
  float gain = fade;
  float head;
  int burst = nth - (uTrails - ${BURST_SLOTS});
  if (burst < 0) {
    float P = floor(L + uGap * own * (0.4 + 1.2 * h3(vId, 13u, 0u)));
    float first = floor(uFall * spd + 4096.0 * h3(vId, 17u, 0u));
    head = first + P * (ceil((topRow - first) / P) + float(nth));
  } else {
    vec4 bu = uBurst[burst];
    if (h3(vId, uint(bu.z), 29u) >= bu.y) return;
    // Each column's head enters from its own height above the top edge, so
    // a hit's burst doesn't arrive as one straight front.
    head = floor(topRow - 30.0 * h3(vId, uint(bu.z), 31u) + (uFall - bu.x) * spd);
    gain *= BURST_GAIN;
  }
  if (head < topRow || head - L > endRow) return;

  vec3 base = vec3(uCamPos.x + rel.x, 0.0, uCamPos.z + rel.y);
  float rowF = head + 1.0 - c.y * ceil(L);
  vec3 world = base + rightH * (c.x - 0.5) * uGlyphW + vec3(0.0, -rowF * uCellH, 0.0);
  float vz;
  gl_Position = project(world, vz);
  vUv = vec2(c.x, rowF);
  vRoom = vec2(dot(world - uCamPos, uUp) * uProj.y, vz);
  vTrail = vec4(L, head, gain, 0.05 * h3(vId, 37u, 0u));
}
`;

export const RAIN_FRAG = `#version 300 es
precision highp float;
${HASH_HELPERS}
${WAVE_GLSL}
// The rain, cell by cell. Every column is a fixed string of glyphs; nothing
// slides down it. What falls is the *head*: a bright cell that steps down
// one row at a time, lighting the glyphs it passes, which then fade behind
// it into a trail (measured on the reference: the glyph texture inside a
// trail doesn't move while the head moves down it). Heads repeat down the
// column every P rows, so a column is lit in trails of L rows with gaps
// between. A hit adds bursts: a share of the columns starts a fresh head at
// the top of the view, brighter, falling at the column's own speed, and its
// wave lights the glyphs that are already showing, never the gaps.
in vec2 vUv;
flat in vec4 vTrail;
flat in uint vId;
in vec2 vRoom;
uniform sampler2D uAtlas;
uniform float uTime;
uniform float uSoft;      // blur, as a multiple of the texture's own footprint
uniform float uGain;
uniform vec3 uHeadCol;
uniform vec3 uTrailCol;
uniform vec3 uTailCol;
out vec4 outColor;

const float COLS = ${ATLAS_COLS}.0;

// Trail brightness d rows behind a head (0 = the head itself): from the
// head's side down to 0.3 of it at the far end, then out (the measured
// tail-to-head brightness ratio was ~0.34).
float trail(float d, float L) {
  if (d < 0.0 || d >= L) return 0.0;
  return mix(1.0, 0.3, d / L) * smoothstep(L, 0.82 * L, d);
}

void main() {
  float rowF = vUv.y;
  float row = floor(rowF);
  uint urow = uint(int(row));
  float d = vTrail.y - row;
  float b = trail(d, vTrail.x);
  if (b <= 0.0) discard;
  float isHead = d < 0.5 ? 1.0 : 0.0;

  // Which glyph: fixed per cell, re-rolled at the cell's own flicker rate;
  // the head flickers faster, as in the film.
  float g = pickGlyph(cellDraw(vId, urow, uTime * ${FLICKER} * (1.0 + 7.0 * isHead)));
  vec2 tile = vec2(mod(g, COLS), floor(g / COLS));
  vec2 inCell = vec2(vUv.x, fract(rowF));
  vec2 uvA = (tile + inCell) / COLS;
  // Gradients from the continuous coordinate, so the mip level doesn't jump
  // at a cell boundary where the tile changes.
  vec2 gx = dFdx(vec2(vUv.x, rowF)) / COLS;
  vec2 gy = dFdy(vec2(vUv.x, rowF)) / COLS;
  float ink = inkBoost(textureGrad(uAtlas, uvA, gx * uSoft, gy * uSoft).r, rowF);

  vec3 col = mix(uTailCol, uTrailCol, b) * b;
  // A short hot neck behind the head, cooling over three rows.
  float hot = isHead > 0.5 ? 1.0 : d < 1.5 ? 0.5 : d < 2.5 ? 0.3 : d < 3.5 ? 0.15 : 0.0;
  col = mix(col, uHeadCol, hot);
  float w = wave(vRoom.x / max(vRoom.y, 0.01), vTrail.w);
  col = mix(col, uHeadCol, min(0.6, w)) * (1.0 + 5.0 * w);
  outColor = vec4(col * ink * vTrail.z * uGain, 1.0);
}
`;

export const FIGURE_VERT = `#version 300 es
precision highp float;
${CAMERA_GLSL}
uniform vec3 uFigOrigin;  // world position of the figure's feet, centred
uniform float uFigScale;  // world units per rig metre
uniform vec4 uFigBox;     // the pose's own bounds, rig metres (left, bottom, right, top)
uniform float uNear[${TILES[0] * TILES[1]}]; // which capsules come near each tile (figure.ts)
flat out int vNear;
out vec2 vFig;            // rig metres: x centred, y up from the floor
out vec2 vRoom;           // height in the room's frame times depth, depth

void main() {
  vec2 c = quadCorner(gl_VertexID);
  vNear = int(uNear[gl_InstanceID]);
  if (vNear == 0) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0); // dropped: outside the clip volume
    vFig = vec2(0.0);
    vRoom = vec2(0.0, 1.0);
    return;
  }
  vFig = mix(uFigBox.xy, uFigBox.zw, (c + vec2(gl_InstanceID % ${TILES[0]}, gl_InstanceID / ${TILES[0]})) / vec2(${TILES[0]}, ${TILES[1]}));
  vec3 rightH = normalize(vec3(uRight.x, 0.0, uRight.z));
  vec3 world = uFigOrigin + (rightH * vFig.x + vec3(0.0, vFig.y, 0.0)) * uFigScale;
  float vz;
  gl_Position = project(world, vz);
  vRoom = vec2(dot(world - uCamPos, uUp) * uProj.y, vz);
}
`;

export const FIGURE_FRAG = `#version 300 es
precision highp float;
${HASH_HELPERS}
${WAVE_GLSL}
// The figure: the dancer's silhouette (capsules unioned smoothly) filled
// with a sheet of tiny glyph columns that rain like the field's. Every capsule
// is rounded in depth and the nearest one wins, so the body takes light from
// one side: a lit side, a dark side, and an arm that reads in front of the
// chest. It covers the rain behind it, dark side included, which is what cuts
// it out of a bright field.
in vec2 vFig;
in vec2 vRoom;
flat in int vNear;
uniform sampler2D uAtlas;
uniform vec4 uCaps[${FIGURE_CAPSULES}];
uniform vec4 uSolids[${FIGURE_CAPSULES}]; // depth at each end, radius at each end
uniform float uDeep[${FIGURE_CAPSULES}];  // depth as a share of the width
uniform vec4 uSkull;      // centre, depth, radius
uniform float uFigCell;   // glyph cell width, rig metres
uniform float uFall;
uniform float uTime;
uniform float uFigGain;
uniform float uFigCover;  // how much of the rain behind it hides
uniform vec3 uFigCol;
uniform vec3 uTrailCol;
uniform vec3 uTailCol;
out vec4 outColor;

const float COLS = ${ATLAS_COLS}.0;
const float JOIN_REACH = ${JOIN_REACH};
const vec3 KEY = normalize(vec3(-0.75, 0.4, 0.55));
const vec3 BACK = normalize(vec3(0.6, -0.65, 0.45));

// Metres over which one part's surface runs into the next.
const float BLEND = 0.1;

float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

// Adds one rounded part: q is the offset from its axis in radii. The nearest
// surface wins, blended over a few centimetres so joints don't crease.
void part(vec2 q, float r, float depth, float deep, inout float sd, inout float front, inout vec3 n) {
  float len = length(q);
  sd = smin(sd, (len - 1.0) * r, 0.07);
  float up = sqrt(max(0.0, 1.0 - len * len));
  float z = depth + deep * up - 4.0 * max(0.0, len - 1.0) * r;
  float h = clamp(0.5 + 0.5 * (z - front) / BLEND, 0.0, 1.0);
  front = mix(front, z, h) + BLEND * h * (1.0 - h);
  n = mix(n, vec3(q / max(len, 1.0), up), h);
}

void main() {
  float sd = 1e3;
  float front = -1e3;
  vec3 n = vec3(0.0, 0.0, 1.0);
  if ((vNear >> ${FIGURE_CAPSULES}) > 0) part((vFig - uSkull.xy) / (uSkull.w * vec2(0.88, 1.12)), uSkull.w, uSkull.z, uSkull.w, sd, front, n);
  for (int i = 0; i < ${FIGURE_CAPSULES}; i++) {
    if (((vNear >> i) & 1) == 0) continue;
    vec2 a = uCaps[i].xy, ba = uCaps[i].zw - a;
    float h = clamp(dot(vFig - a, ba) / max(dot(ba, ba), 1e-8), 0.0, 1.0);
    vec4 s = uSolids[i];
    float r = mix(s.z, s.w, h);
    vec2 off = vFig - a - ba * h;
    // Too far to touch the outline, even through the soft joins.
    if (dot(off, off) > (r + JOIN_REACH) * (r + JOIN_REACH)) continue;
    part(off / r, r, mix(s.x, s.y, h), r * uDeep[i], sd, front, n);
  }
  if (sd > 0.01 || vRoom.y < 0.05) discard;
  n = normalize(n + vec3(0.0, 0.0, 1e-3));

  float colF = floor(vFig.x / uFigCell);
  uint ucol = uint(int(colF) + 4096);
  float rowF = -vFig.y / (uFigCell * 1.1);
  float row = floor(rowF);
  uint urow = uint(int(row) + 4096);
  float L = 10.0 + 14.0 * h3(ucol, 11u, 1u);
  float P = L * (1.6 + 1.6 * h3(ucol, 13u, 1u));
  float spd = 0.7 + 0.6 * h3(ucol, 19u, 1u);
  float head = floor(uFall * spd + 4096.0 * h3(ucol, 17u, 1u));
  float d = mod(head - row, floor(P));
  float rain = d < L ? mix(1.0, 0.25, d / L) : 0.0;

  float g = pickGlyph(cellDraw(ucol, urow, uTime * ${FLICKER}));
  vec2 tile = vec2(mod(g, COLS), floor(g / COLS));
  vec2 inCell = vec2(fract(vFig.x / uFigCell), fract(rowF));
  vec2 coord = vec2(vFig.x / uFigCell, rowF);
  float ink = inkBoost(textureGrad(uAtlas, (tile + inCell) / COLS, dFdx(coord) / COLS, dFdy(coord) / COLS).r, rowF);

  float edge = smoothstep(0.01, -0.01, sd);
  float w = wave(vRoom.x / vRoom.y, 0.0);
  float lit = max(0.0, dot(n, KEY));
  float rim = smoothstep(0.7, 1.0, lit);
  float light = 0.12 + 0.95 * lit + 0.8 * rim * (1.0 + 1.5 * w) + 0.6 * w * lit;
  vec3 hue = mix(mix(uTailCol, uTrailCol, smoothstep(0.0, 0.45, light)), uFigCol, smoothstep(0.45, 1.2, light));
  // Skin between the glyphs, so the body is a solid and not a cloud of dots.
  float sheet = ink * (0.55 + 0.45 * rain) + 0.3 * lit;
  // A little cool light from below on the far side, so the dark half keeps its form.
  vec3 back = uTailCol * 0.75 * max(0.0, dot(n, BACK)) * (0.35 + ink);
  outColor = vec4((hue * light * sheet + back) * edge * uFigGain, edge * uFigCover);
}
`;
