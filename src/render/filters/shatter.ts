import type { FilterShader } from "../filterStage.ts";

/**
 * Shatter: the picture on a pane of glass that has cracked into pieces. Each
 * piece keeps its part of the picture and at rest they sit almost together. A
 * hit runs through the pane as a shock that throws the pieces apart and turns
 * them, with dark gaps between, before they settle again. The cut edges catch
 * the light.
 *
 * The first pass does the searching. Its lowest rows are two blocks with one
 * texel per piece: where its centre was and how far it has been thrown, then
 * how it has turned. Above them lies a map of the picture: for each spot the
 * two topmost pieces that reach there, each with the piece it was cracked off
 * at that side. The picture then only has to try those two, at full sharpness.
 */
const shared = `
const float BLOCK = 48.0;
float rows() { return 7.0 / uSize; }
vec2 mapSize() { return uFirstSize - vec2(0.0, 2.0 * BLOCK); }
// The place in the picture, in pieces from its middle, at the middle of a texel of the map.
vec2 mapPlace(vec2 texel) { return ((texel + 0.5) / mapSize() - 0.5) * vec2(ASPECT, 1.0) * rows(); }
// Where a point of the picture was before its piece moved, seen from the piece's old centre.
vec2 back(vec2 turn, vec2 d) { return vec2(turn.x * d.x + turn.y * d.y, turn.x * d.y - turn.y * d.x); }
// How far a point is inside the crack between two centres, c being its own.
float inside(vec2 at, vec2 c, vec2 other) { return dot(0.5 * (c + other) - at, normalize(other - c)); }
`;

export const shatter: FilterShader = {
  first: `${shared}
// One hash gives a piece all its luck: hashing is what this pass spends its time on.
vec2 centre(vec2 id) { return id + 0.14 + 0.72 * unpackUnorm2x16(cellBits(id, 255, 1u)); }
vec4 bytes(uint h) { return vec4(uvec4(h, h >> 8u, h >> 16u, h >> 24u) & 255u) / 255.0; }
vec4 lot(vec2 id) { return bytes(cellBits(id, 255, 2u)); }
// How a piece lies: how far from its place, and how turned.
void lie(vec2 id, vec2 c, vec4 lot, out vec2 away, out vec2 turn) {
  vec2 h = lot.xy - 0.5, k = bytes(cellBits(id, 255, 20u + uint(uCount))).xy - 0.5, off = c - uStruck * rows();
  // Thrown any further, a piece would sweep across its neighbour's place and back, and a big one flashes.
  float burst = min(ring(c / rows(), 2.4), 0.9) * min(1.0, 1.0 / uSize), angle = h.y * 0.075 + k.y * 0.34 * burst;
  away = h * 0.075 + (k * 0.18 + off / max(length(off), 0.6) * 0.30 * (0.9 + k.x)) * burst;
  turn = vec2(cos(angle), sin(angle)) * (1.0 + 0.10 * burst * k.x);
}
// A piece as a number, by where it is around home.
float number(vec2 id, vec2 home) { vec2 d = id - home + 2.0; return (d.x + 5.0 * d.y + 1.0) / 25.0; }
vec4 first(vec2 at) {
  vec2 away, turn;
  if (at.y < 2.0 * BLOCK) {
    bool second = at.y >= BLOCK;
    vec2 id = at - vec2(floor(uFirstSize.x * 0.5), second ? BLOCK * 1.5 : BLOCK * 0.5);
    if (abs(id.x) > 0.5 * ASPECT * rows() + 4.0) return vec4(0.0);
    vec2 c = centre(id);
    lie(id, c, lot(id), away, turn);
    return second ? vec4(0.5 + 0.4 * turn, 0.0, 1.0) : vec4(c - id, 0.5 + 0.5 * away);
  }
  vec2 p = mapPlace(at - vec2(0.0, 2.0 * BLOCK)), home = floor(p);
  // Whatever comes within a texel and a half of here may lie on part of it.
  float near = -1.5 * rows() / mapSize().y;
  vec2 rank = vec2(-1.0);
  vec4 found = vec4(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 id = home + vec2(x, y), c = centre(id);
    vec4 r = lot(id);
    float top = r.z + r.w / 256.0;
    if (top < rank.y) continue;
    lie(id, c, r, away, turn);
    vec2 d = p - c - away;
    // No piece reaches further from its centre.
    if (dot(d, d) > 1.15) continue;
    vec2 was = c + back(turn, d), across = id;
    float gap = 9.0;
    for (int j = -1; j <= 1 && gap > near; j++) for (int i = -1; i <= 1; i++) {
      if (i == 0 && j == 0) continue;
      vec2 other = id + vec2(i, j);
      float g = inside(was, c, centre(other));
      if (g < gap) { gap = g; across = other; }
    }
    if (gap <= near) continue;
    vec2 pair = vec2(number(id, home), number(across, home));
    if (top > rank.x) { rank = vec2(top, rank.x); found = vec4(pair, found.xy); } else { rank.y = top; found.zw = pair; }
  }
  return found;
}`,
  body: `${shared}
vec2 named(float number, vec2 home) { float n = floor(number * 25.0 + 0.5) - 1.0; return home + vec2(mod(n, 5.0), floor(n / 5.0)) - 2.0; }
vec4 block(vec2 id, float row) { return texelFetch(uFirst, ivec2(id) + ivec2(int(uFirstSize.x) / 2, int(row)), 0); }
// How far p is inside a piece as the map names it, and what the piece shows there.
float within(vec2 pair, vec2 home, vec2 p, out vec2 piece, out vec2 local) {
  piece = named(pair.x, home);
  vec2 across = named(pair.y, home);
  vec4 a = block(piece, BLOCK * 0.5);
  vec2 c = piece + a.xy;
  local = c + back((block(piece, BLOCK * 1.5).xy - 0.5) * 2.5, p - c - (a.zw * 2.0 - 1.0));
  return inside(local, c, across + block(across, BLOCK * 0.5).xy);
}
vec3 filtered(vec2 uv) {
  float n = rows(), px = n / uRes.y;
  vec2 p = (uv - 0.5) * vec2(ASPECT, 1.0) * n;
  vec2 texel = min(floor(uv * mapSize()), mapSize() - 1.0), home = floor(mapPlace(texel));
  vec4 found = texelFetch(uFirst, ivec2(texel) + ivec2(0, int(2.0 * BLOCK)), 0);
  vec2 piece = home, local = p, piece2, local2;
  float best = found.x > 0.0 ? within(found.xy, home, p, piece, local) : -1.0;
  bool covers = false;
  if (best < 2.0 * px && found.z > 0.0) {
    float below = within(found.zw, home, p, piece2, local2);
    if (best > 0.0) covers = below > 0.0;
    else { best = below; piece = piece2; local = local2; }
  }
  if (best <= 0.0) return 0.05 * area(uv, 0.10);
  vec2 h = hash2Cell(piece, 255, 4u) - 0.5;
  float luck = hashCell(piece, 255, 5u);
  vec2 at = local / n / vec2(ASPECT, 1.0) + 0.5;
  float rim = smoothstep(0.075, 0.0, best);
  // The bevel bends the picture, and red more than blue.
  vec2 bend = h * 0.020 + normalize(h + 1e-4) * rim * 0.018;
  vec3 c = vec3(pic(at + bend * 1.25).r, pic(at + bend).g, pic(at + bend * 0.75).b);
  float tone = 0.84 + 0.28 * luck;
  float glint = smoothstep(0.90, 1.0, sin(dot(local - piece, normalize(h + 1e-4)) * 2.2 + uTime * 0.5 + 6.28 * fract(luck * 7.0)));
  vec3 around = area(at, 0.08);
  c = c * tone + (0.05 + 0.20 * around) * glint;
  c += (0.10 + 0.75 * around) * smoothstep(0.030 + px, 0.010, best) * (0.5 + 0.5 * step(0.0, h.x + h.y));
  // Against the dark behind it an edge fades out. Over another piece it gets a line one pixel wide, whose
  // ink adds up the same wherever it falls between two pixels; fading there would leave dashes.
  return c * (covers ? 1.0 - 0.85 * max(1.0 - abs(best / px - 1.0), 0.0) : smoothstep(0.0, 1.5 * px, best));
}`,
};
