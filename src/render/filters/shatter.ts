/**
 * Shatter: the picture on a pane of glass that has cracked into pieces. Each
 * piece keeps its part of the picture and at rest they sit almost together. A
 * hit runs through the pane as a shock that throws the pieces apart and turns
 * them, with dark gaps between, before they settle again. The cut edges catch
 * the light.
 */
export const shatter = `
vec2 centre(vec2 id) { return id + 0.14 + 0.72 * hash2Cell(id, 255, 1u); }
vec3 filtered(vec2 uv) {
  float n = 7.0 / uSize;
  vec2 p = (uv - 0.5) * vec2(ASPECT, 1.0) * n;
  vec2 home = floor(p);
  float best = -1.0, rank = -1.0;
  vec2 piece = vec2(0.0), local = vec2(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 id = home + vec2(x, y);
    // How the piece lies at rest, and which way this hit throws it.
    vec2 c = centre(id), h = hash2Cell(id, 255, 2u) - 0.5, k = hash2Cell(id, 255, 20u + uint(uCount)) - 0.5;
    vec2 out1 = c - uStruck * n;
    // Thrown any further, a piece would sweep across its neighbour's place and back.
    float burst = min(ring(c / n, 2.4), 1.05);
    vec2 away = h * 0.075 + (k * 0.18 + out1 / max(length(out1), 0.6) * 0.30 * (0.9 + k.x)) * burst;
    // Where this point was before the piece moved.
    vec2 was = c + rot(h.y * 0.075 + k.y * 0.34 * burst) * (p - c - away) * (1.0 + 0.10 * burst * k.x);
    float mine = dot(was - c, was - c), gap = 9.0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      if (i == 0 && j == 0) continue;
      vec2 o = centre(id + vec2(i, j));
      // Distance to the border shared with that neighbour.
      gap = min(gap, dot(0.5 * (c + o) - was, normalize(o - c)));
    }
    float r = hashCell(id, 255, 3u);
    if (gap > 0.0 && r > rank) { rank = r; best = gap; piece = id; local = was; }
  }
  if (best < 0.0) return 0.05 * area(uv, 0.10);
  vec2 h = hash2Cell(piece, 255, 4u) - 0.5;
  vec2 at = local / n / vec2(ASPECT, 1.0) + 0.5;
  float px = n / uRes.y;
  float rim = smoothstep(0.075, 0.0, best);
  // The bevel bends the picture, and red more than blue.
  vec2 bend = h * 0.020 + normalize(h + 1e-4) * rim * 0.018;
  vec3 c = vec3(pic(at + bend * 1.25).r, pic(at + bend).g, pic(at + bend * 0.75).b);
  float tone = 0.84 + 0.28 * hashCell(piece, 255, 5u);
  float glint = smoothstep(0.90, 1.0, sin(dot(local - piece, normalize(h + 1e-4)) * 2.2 + uTime * 0.5 + 6.28 * hashCell(piece, 255, 6u)));
  c = c * tone + (0.05 + 0.20 * area(at, 0.10)) * glint;
  c += (0.10 + 0.75 * area(at, 0.06)) * smoothstep(0.030 + px, 0.010, best) * (0.5 + 0.5 * step(0.0, h.x + h.y));
  return c * smoothstep(0.0, 1.5 * px, best);
}`;
