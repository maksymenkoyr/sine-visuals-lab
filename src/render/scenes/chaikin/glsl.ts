// Chaikin Curves' fragment shader: a Voronoi diagram computed per pixel,
// drawn as dark rounded cells with lit walls, a dot on every seed and faint
// threads joining neighbouring seeds. The seeds come from
// seeds.ts, which lays them out (and says how the lattice works) and is
// uploaded every frame as the float texture uSeeds.
//
// Candidates. A pixel takes CELL_ROWS lattice rows around its own U and, in
// each, the three columns nearest its angle, plus CHILD_ROWS rows of
// children where a kick's band is near (uKidLo..uKidHi), plus the one seed
// at the centre — the centre seed's cell is the one big central cell inside
// launch.ts's front, so a pixel inside the front takes the first rows past
// the front instead of its own. Distances are true screen distances, so the
// cells are an honest Voronoi (power) diagram on screen, not a warped one.
//
// Drawing. Inside the nearest seed's cell, the distance to the boundary is
// the distance to the nearest neighbour's bisector (shifted by the two
// weights), except near the corner it shares with the second nearest, where
// it is the distance to a circle tangent to both, fitted to the walls it
// joins. (A smooth minimum over all the bisectors was tried first: over a
// many-sided cell's nearly parallel edges it eroded the whole outline, not just
// the corners.) A wall is that distance under its half width, which grows
// toward the frame's edge, where cells are nearest the viewer. The same
// distance shades the cell from its wall inward. A thread runs from the cell's
// seed toward a candidate whose bisector really is an edge of the cell (a
// one-dimensional check of the bisector against every other half-plane).
//
// Light. A cell carries two lights from motion.ts, packed beside its seed
// (seeds.ts's packLight): a firefly's, from the seed out, in the palette's
// accent, and a swell crest's, on the walls. A kick's ring (launch.ts's
// kickRing) lights whole cells by their seed's radius. The far middle is lit
// by the light streaming out of the eye.
//
// The middle. Cells a few pixels across fade to the share of ink they average
// to, since the per-pixel picture would only shimmer. Inside launch.ts's front
// is the dark eye with a hot rim, drawn from the front's radius.
//
// Cost. Up to three passes over the candidates, each fetching them afresh
// from the texture: the nearest seed; the edges, dots and line candidates;
// then, only for a pixel near a corner or a line, the checks that need
// every other bisector. Holding the candidates in the shader cost more per
// frame than fetching them: generated in the shader, they had to be kept in
// registers or rebuilt each pass, and either was over twice as slow
// (docs/scenes/chaikin.md's Measurements).
import { CORE_R, RING_SLOTS, RING_WIDTH } from "./launch.ts";
import { MAX_ROWS, PHASE_COL, ROW_LO } from "./seeds.ts";

/** One pixel at 720 lines, in half-heights: the reference's widths are
 *  measured in its 720×720 pixels. */
const PX720 = 1 / 360;

const CELL_ROWS = 4;
const CHILD_ROWS = 3;

export const CHAIKIN_UNIFORMS_GLSL = `
uniform highp sampler2D uSeeds;
uniform float uRows;
uniform float uZFrac;
uniform float uFront;
uniform float uAwake;
uniform float uTrail;
uniform float uFlow;
uniform float uFlare;
uniform vec2 uEye;
uniform float uKidLo;
uniform float uKidHi;
uniform float uRingR[${RING_SLOTS}];
uniform float uRingAmp[${RING_SLOTS}];
`;

/** The candidate loop, written out once per pass: `body` sees `s` (the
 *  seed's texel) and `id` (unique per candidate; the centre seed, handled
 *  outside the loop, is 0). */
const eachCandidate = (body: string): string => `
  for (int r = 0; r < ${CELL_ROWS + CHILD_ROWS}; r++) {
    bool child = r >= ${CELL_ROWS};
    if (child && !gKids) break;
    float iLoc = child ? gKid0 + float(r - ${CELL_ROWS}) : gRow0 + float(r);
    float t = iLoc - ${ROW_LO.toFixed(1)};
    if (t < 0.0 || t >= uRows) continue;
    int ti = int(t) + (child ? ${MAX_ROWS} : 0);
    float c0 = floor(gThCols - texelFetch(uSeeds, ivec2(${PHASE_COL}, ti), 0).x);
    for (int k = -1; k <= 1; k++) {
      vec4 s = texelFetch(uSeeds, ivec2(int(mod(c0 + float(k), gCols)), ti), 0);
      if (s.w <= 0.0) continue;
      float gLight = floor(s.w * 0.5);
      s.w -= 2.0 * gLight;
      int id = 2 + r * 3 + k;
      ${body}
    }
  }`;

export const CHAIKIN_FRAG = `
const float TAU = 6.28318530718;
const float CORE_R = ${CORE_R.toFixed(4)};
const vec4 CENTRE = vec4(0.0, 0.0, 0.0, 1.0);

const float EDGE_HALF = ${(0.75 * PX720).toFixed(6)};
const float DOT_R = ${(2 * PX720).toFixed(6)};
// A dot takes at most this share of its cell, or the far middle turns to snow.
const float DOT_SHARE = 0.07;
const float LINE_HALF = ${(0.6 * PX720).toFixed(6)};
// Threads come in between these cell sizes (half-heights). In smaller cells
// they only fog the middle, and each one costs the whole of pass 3.
const float THREAD_FROM = 0.05;
const float THREAD_FULL = 0.1;
const float LINE_LUM = 0.42;
const float LINE_FLOOR = 0.6;
const float LINE_GAIN = 0.8;
// Corner radius at Round 1, as a share of the cell size.
const float ROUND_K = 0.22;
// The longest stretch of wall a corner may take, in its own radii.
const float ROUND_TOUCH = 0.75;
// How deep into a cell its corners are rounded, in cells: a floor, and a depth
// per unit of Round. Rounding deeper costs pass 3 on more pixels; stopping
// inside the solid of a corner tears it. From CORNER_EASE of the depth the arc's
// distance eases into the straight wall's, since the wall's light is still
// strong there and would show a crease.
const float CORNER_DEEP = 0.16;
const float CORNER_DEEP_ROUND = 0.1;
const float CORNER_EASE = 0.6;
// The per-pixel picture fades to its average between these cell sizes (px).
const float CORE_PX0 = 2.0;
const float CORE_PX1 = 4.0;
// The eye, as a share of the front's radius (about where the central cell's
// wall stands), and how far the light round it reaches, in eye radii.
const float EYE = 0.62;
const float HALO = 0.35;
const float HALO_FLARE = 1.6;
const float TRAIL_LIGHT = 0.9;
const float TRAIL_WIDTH = 0.9;
// Light streaming out of the eye onto the cells, by how fast they fly, and how
// far it reaches (half-heights).
const float STREAM_LIGHT = 1.6;
const float STREAM_REACH = 0.7;
// Line width in the far middle and at the frame's edge, against Edges.
const float EDGE_FAR = 0.6;
const float EDGE_NEAR = 2.2;
// How far a wall's light reaches into its cell, in cells, and each light's
// strength at the wall.
const float SHADE_REACH = 0.22;
const float RIM_LIGHT = 0.42;
const float CREST_LIGHT = 0.5;
const float RING_LIGHT = 1.15;
const float FLY_LIGHT = 1.3;
// Brightness left in silence.
const float ASLEEP = 0.62;

float gCols, gDelta, gThCols, gRow0, gKid0, gPx, gDotR, gReach;
bool gKids;
vec2 gP;

float kickRing(float r) {
  float ring = 0.0;
  for (int i = 0; i < ${RING_SLOTS}; i++) {
    if (uRingAmp[i] <= 0.0) break;
    float x = (r - uRingR[i]) / ${RING_WIDTH.toFixed(3)};
    ring = max(ring, uRingAmp[i] * exp(-x * x));
  }
  return ring;
}

// The bisector of s0 and s as dot(x, n) = h, shifted by their weights.
float bisector(vec4 s0, vec4 s, out vec2 n) {
  vec2 D = s.xy - s0.xy;
  float iL = inversesqrt(max(dot(D, D), 1e-18));
  n = D * iL;
  return dot(0.5 * (s0.xy + s.xy), n) + (s0.z - s.z) * 0.5 * iL;
}

// ---- pass state ----
int n0;
vec4 s0;
float light0;
float best;
float ea, eb, ha, hb;
int ia, ib;
vec2 na, nb;
float dotD, trailM;
float cov1, lh1, la1, lDD;
int l1;
vec2 ln1;
bool corner, want1;
vec2 vtx, q1, t1;
float lo1, hi1;
float loA, hiA, loB, hiB;

// A seed's dot, and the trail it leaves toward the eye, fading along its length.
void dotAt(vec4 s) {
  float r = length(s.xy);
  vec2 dir = s.xy / max(r, 1e-6);
  vec2 v = gP - s.xy;
  float R = min(gDotR, DOT_SHARE * r * gDelta) * s.w;
  dotD = min(dotD, length(v) - R);
  float back = -dot(v, dir) / max(uTrail * r, 1e-6);
  if (back <= 0.0 || back >= 1.0) return;
  float side = abs(v.x * dir.y - v.y * dir.x);
  float left = 1.0 - back;
  float across = side / max(TRAIL_WIDTH * R * (0.3 + 0.7 * left), 1e-6);
  trailM = max(trailM, exp(-across * across) * left * left * min(R / gPx, 1.0));
}

void nearest(vec4 s, int id, float light) {
  vec2 dv = gP - s.xy;
  float pw = dot(dv, dv) - s.z;
  if (pw < best) {
    best = pw;
    n0 = id;
    s0 = s;
    light0 = light;
  }
}

// Pass 2: the two nearest bisectors, the dots, and the shortest thread from s0
// that crosses the pixel.
void survey(vec4 s, int id) {
  if (id == n0) return;
  vec2 D = s.xy - s0.xy;
  float DD = max(dot(D, D), 1e-18);
  float iL = inversesqrt(DD);
  vec2 n = D * iL;
  float h = dot(0.5 * (s0.xy + s.xy), n) + (s0.z - s.z) * 0.5 * iL;
  float ei = h - dot(gP, n);
  if (ei < ea) {
    eb = ea; ib = ia; nb = na; hb = ha;
    ea = ei; ia = id; na = n; ha = h;
  } else if (ei < eb) {
    eb = ei; ib = id; nb = n; hb = h;
  }
  // A trail reaches no further than uTrail of its seed's radius, a cell or so
  // out from the pixel's.
  vec2 dv = gP - s.xy;
  if (dot(dv, dv) < gReach * gReach) dotAt(s);
  // No line to the centre seed: they would fan out across the eye.
  if (n0 == 0 || id == 0) return;
  if (DD >= lDD) return;
  vec2 q = gP - s0.xy;
  float along = dot(q, D);
  float off = abs(q.x * n.y - q.y * n.x);
  // Of the threads that cross this pixel, the shortest: a seed behind another
  // on nearly the same line is seldom a neighbour.
  if (along <= 0.0 || along > DD || off >= LINE_HALF + gPx) return;
  lDD = DD; l1 = id; ln1 = n; lh1 = h; la1 = s.w;
  cov1 = clamp((LINE_HALF - off) / gPx + 0.5, 0.0, 1.0);
}

// Narrows [lo, hi], the stretch of the bisector q + t·dir that is still a
// candidate edge, by the half-plane dot(x, nj) <= hj.
void clipEdge(vec2 q, vec2 dir, vec2 nj, float hj, inout float lo, inout float hi) {
  float den = dot(dir, nj);
  float num = hj - dot(q, nj);
  if (abs(den) < 1e-9) {
    if (num < 0.0) hi = lo - 1.0;
    return;
  }
  float tt = num / den;
  if (den > 0.0) hi = min(hi, tt);
  else lo = max(lo, tt);
}

// Pass 3: the corner is real only if every other half-plane holds where the
// two bisectors meet (else a third edge cuts between them); a line is drawn
// only if its bisector is an edge.
void verify(vec4 s, int id) {
  if (id == n0) return;
  vec2 n;
  float h = bisector(s0, s, n);
  if (corner) {
    if (id != ia && id != ib && h - dot(vtx, n) < -1e-6) corner = false;
    if (id != ia) clipEdge(na * ha, vec2(-na.y, na.x), n, h, loA, hiA);
    if (id != ib) clipEdge(nb * hb, vec2(-nb.y, nb.x), n, h, loB, hiB);
  }
  if (want1 && id != l1) clipEdge(q1, t1, n, h, lo1, hi1);
}

// Distance to a circle of radius rho tangent to the two nearest walls, or 1e30
// where the pixel is outside the corner that circle rounds.
float roundAt(float rho) {
  float det = na.x * nb.y - na.y * nb.x;
  if (abs(det) < 1e-6 || rho <= 0.0) return 1e30;
  vec2 c = vec2((ha - rho) * nb.y - (hb - rho) * na.y, na.x * (hb - rho) - nb.x * (ha - rho)) / det;
  vec2 v = gP - c;
  if ((v.x * nb.y - nb.x * v.y) / det <= 0.0 || (na.x * v.y - v.x * na.y) / det <= 0.0) return 1e30;
  return rho - length(v);
}

void main() {
  float aspect = (uResolution.x / max(uViewport.z, 1e-4)) / (uResolution.y / max(uViewport.w, 1e-4));
  vec2 p = (roomUv(vUv) - 0.5) * 2.0;
  p.x *= aspect;
  p -= uEye;
  gP = p;
  gPx = 2.0 * uViewport.w / uResolution.y;

  // The eye is black, and cells there need no search.
  float eye = EYE * CORE_R * sinh(max(uFront, 0.0));
  float pr = length(p);
  if (pr < 0.86 * eye) {
    outColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  gCols = floor(uCells + 0.5);
  gDelta = TAU / gCols;
  gDotR = 2.0 * uLines * DOT_R;

  float up = asinh(pr / CORE_R);
  gReach = gDotR + 2.0 * gPx + 1.25 * uTrail * pr;
  gThCols = atan(p.y, p.x) / gDelta;
  float a = up / gDelta - uZFrac;
  float iF = floor(uFront / gDelta - uZFrac);
  gRow0 = max(floor(a - 0.5) - 1.0, iF);
  gKid0 = max(floor(a - 0.5) - 1.0, iF - 1.0);
  gKids = up > uKidLo && up < uKidHi;

  n0 = 0;
  s0 = CENTRE;
  light0 = 0.0;
  best = dot(p, p);
${eachCandidate("nearest(s, id, gLight);")}

  ea = 1e30; eb = 1e30; ha = 0.0; hb = 0.0; ia = -1; ib = -1; na = vec2(0.0); nb = vec2(0.0);
  dotD = 1e30;
  trailM = 0.0;
  dotAt(s0);
  cov1 = 0.0; l1 = -1; ln1 = vec2(0.0); lh1 = 0.0; la1 = 0.0; lDD = 1e30;
  survey(CENTRE, 0);
${eachCandidate("survey(s, id);")}

  // The lattice's cell size here, by its narrower spacing (the angular one);
  // for the central cell, about its ring's.
  float rFront = CORE_R * sinh(max(uFront, 0.0));
  float cellSize = (n0 == 0 ? 2.0 * rFront : length(s0.xy)) * gDelta;
  float rho = uRound * ROUND_K * cellSize;

  // The rounded corner between the two nearest bisectors: a circle of
  // radius rho tangent to both; inside the cone of the two normals from its
  // centre the arc is the nearest boundary.
  corner = false;
  float dCorner = ea;
  // ROUND_TOUCH keeps the circle out of the depth of a sharp corner, which it
  // would fill solid.
  float sh = sqrt(max(0.5 * (1.0 + dot(na, nb)), 0.0));
  float slope = sh / sqrt(max(1.0 - sh * sh, 1e-6));
  rho = min(rho, ROUND_TOUCH * rho * slope);
  float deep = max(CORNER_DEEP, CORNER_DEEP_ROUND * uRound) * cellSize;
  if (n0 != 0 && ib >= 0 && ea < deep && roundAt(rho) < 1e20) {
    float det = na.x * nb.y - na.y * nb.x;
    corner = true;
    vtx = vec2(ha * nb.y - hb * na.y, na.x * hb - nb.x * ha) / det;
  }
  float threads = uLines > 0.0 ? smoothstep(THREAD_FROM, THREAD_FULL, cellSize) : 0.0;
  want1 = cov1 * threads > 0.0;
  loA = -1e30; hiA = 1e30; loB = -1e30; hiB = 1e30;
  lo1 = -1e30; hi1 = 1e30;
  if (corner || want1) {
    q1 = ln1 * lh1;
    t1 = vec2(-ln1.y, ln1.x);
    verify(CENTRE, 0);
${eachCandidate("verify(s, id);")}
  }
  if (corner) {
    // The circle may take half of either wall at most: past the middle it would
    // meet the next corner's, and the two leave a barbed junction.
    dCorner = roundAt(min(rho, 0.5 * max(min(hiA - loA, hiB - loB), 0.0) * slope));
    corner = dCorner < 1e20;
  }
  want1 = want1 && lo1 < hi1;
  float d = corner ? mix(dCorner, ea, smoothstep(CORNER_EASE * deep, deep, ea)) : ea;
  float lineM = want1 ? cov1 * min(s0.w, la1) : 0.0;
  lineM *= threads;

  // 0 in the far middle, 1 at the frame's edge, nearest the viewer.
  float far = smoothstep(0.1, 1.4, pr);
  float ringP = kickRing(pr);
  float seedR = n0 == 0 ? 0.0 : length(s0.xy);
  float ringC = n0 == 0 ? 0.0 : kickRing(seedR);

  float hw = uEdges * EDGE_HALF * mix(EDGE_FAR, EDGE_NEAR, far) * (1.0 + 1.2 * ringP);
  // A line of no width still covers half a pixel, so near 0 the walls fade.
  float wall = clamp(uEdges * 4.0, 0.0, 1.0);
  float edge = wall * clamp((hw - d) / gPx + 0.5, 0.0, 1.0);
  if (gDotR <= 0.0) trailM = 0.0;
  float dotM = gDotR > 0.0 && n0 != 0 ? clamp(0.5 - dotD / gPx, 0.0, 1.0) : 0.0;
  float lineLum = clamp(LINE_LUM * uLines * (LINE_FLOOR + LINE_GAIN * linesDrive(uHigh)), 0.0, 1.0);

  float wake = mix(ASLEEP, 1.0, uAwake);
  vec3 hue = mix(vec3(1.0), palRamp(mix(0.8, 0.42, far)), uColours);
  vec3 accent = mix(vec3(1.0), uPalAccent, uColours);
  vec3 dotC = mix(vec3(1.0), palRamp(0.84), uColours);
  vec3 hot = mix(vec3(1.0), palRamp(0.78), uColours) * min(wake + 0.4 * ringP + uFlare, 1.0);
  vec3 inkC = hue * min(mix(0.8, 0.66, far) * wake + 0.6 * ringP, 1.0);

  // The surface: light that falls off from a cell's wall to its middle.
  float shade = exp(-max(d, 0.0) / (SHADE_REACH * max(cellSize, 1e-6)));
  float lit = mod(light0, 256.0) / 255.0;
  float crest = floor(light0 / 256.0) / 255.0;
  vec3 fill = vec3(0.0);
  if (n0 != 0) {
    fill += hue * shade * (wall * RIM_LIGHT * wake * wake * mix(0.35, 1.0, far) + CREST_LIGHT * crest);
    fill += mix(hue, hot, 0.3) * (0.3 + 0.7 * shade) * RING_LIGHT * ringC;
    fill += hue * (0.12 + 0.88 * shade) * STREAM_LIGHT * (1.0 - exp(-0.2 * uFlow)) * exp(-pr / STREAM_REACH);
    // A firefly glows from its seed, where the wall light is weakest.
    vec2 q = (p - s0.xy) / (0.42 * cellSize);
    fill += accent * exp(-dot(q, q)) * FLY_LIGHT * lit;
  }

  vec3 col = fill;
  col = mix(col, hue, lineM * lineLum);
  // A wall is brighter along its middle, so it reads as round.
  float ridge = clamp(1.0 - d / max(hw, 1e-6), 0.0, 1.0);
  col = mix(col, dotC, TRAIL_LIGHT * wake * trailM);
  col = mix(col, inkC * mix(0.72, 1.3, ridge), edge);
  col = mix(col, dotC, 0.9 * wake * dotM);

  // Cells only a few pixels across: the share of ink they average to.
  float black = max(1.0 - 2.0 * hw / max(cellSize, 1e-9), 0.0);
  float cover = 1.0 - black * black;
  col = mix(col, mix(fill, inkC, cover), 1.0 - smoothstep(CORE_PX0, CORE_PX1, cellSize / gPx));

  // The eye and its hot rim. Drawn from the front, not from the cells: the
  // newborn ones along it are splinters.
  float halo = exp(-max(pr - eye, 0.0) / (HALO * (1.0 + HALO_FLARE * uFlare) * eye));
  col = mix(col, hot, 0.9 * halo);
  col *= smoothstep(0.86 * eye, eye, pr);

  outColor = vec4(col, 1.0);
}
`;
