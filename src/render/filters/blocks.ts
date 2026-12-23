import type { FilterShader } from "../filterStage.ts";

/**
 * Blocks: the picture as a floor of square columns, seen from above at a
 * slant. A bright spot stands tall, a dark one lies flat. The floor goes on
 * past the frame (the picture, mirrored), so no edge shows. The view sways
 * slowly while music plays, and a hit runs outwards as a wave of rising
 * columns, lit from below so that no dark side comes and goes with it.
 *
 * The first pass holds one column per texel: its height, and that of the
 * tallest one within AHEAD columns, both as a share of MOST. The second saves
 * a ray most of its steps through empty air.
 */
const shared = `
const float TALL = 0.20, MOST = 0.33;
const int AHEAD = 4;
vec3 colour(vec2 id, float n) { return area((id + 0.5) / n / vec2(ASPECT, 1.0) + 0.5, 0.8 / n); }
`;

export const blocks: FilterShader = {
  first: `${shared}
// Big columns rise no further than those of size 1: their sides would come and go with every hit.
float tall(vec2 id, float n) {
  return ((0.10 + 0.90 * pow(bright(colour(id, n)), 0.85) + 0.05 * hashCell(id, 255, 1u)) * TALL + 0.75 / max(n, 38.0) * ring((id + 0.5) / n, 4.0)) / MOST;
}
vec4 first(vec2 at) {
  float n = 38.0 / uSize;
  vec2 id = at - floor(uFirstSize * 0.5);
  // No column further out ever comes into view.
  if (any(greaterThan(abs(id), vec2(0.60 * ASPECT + 0.25, 0.16 * ASPECT + 0.65) * n + 2.0))) return vec4(0.0);
  float most = 0.0;
  for (int y = -AHEAD; y <= AHEAD; y++) for (int x = -AHEAD; x <= AHEAD; x++) most = max(most, tall(id + vec2(x, y), n));
  return vec4(tall(id, n), most, 0.0, 1.0);
}`,
  body: `${shared}
vec2 column(vec2 id) {
  return texelFetch(uFirst, ivec2(clamp(id + floor(uFirstSize * 0.5), vec2(0.0), uFirstSize - 1.0)), 0).rg * MOST;
}
vec3 filtered(vec2 uv) {
  float n = 38.0 / uSize;
  float tilt = 0.62 + 0.05 * sin(uTime * 0.31), yaw = 0.30 * sin(uTime * 0.23);
  vec2 q = (uv - 0.5) * vec2(ASPECT, 1.0);
  vec3 eye = vec3(0.0, -sin(tilt), cos(tilt)) * 1.22;
  eye.xy = rot(yaw) * eye.xy;
  vec3 ahead = normalize(-eye), right = normalize(cross(ahead, vec3(0.0, 0.0, 1.0))), up = cross(right, ahead);
  vec3 ray = normalize(ahead * 1.62 + right * q.x + up * q.y);
  float top = TALL * 1.05 + 1.25 / n;
  vec3 p = eye + ray * ((top - eye.z) / ray.z);
  vec2 g = p.xy * n, dir = ray.xy * n;
  // Down to the tallest column around, or as far as it is known.
  float drop = min((column(floor(g)).y - p.z) / ray.z, float(AHEAD) / max(abs(dir.x), abs(dir.y)));
  p += ray * drop;
  g += dir * drop;
  vec2 id = floor(g), way = sign(dir), step1 = 1.0 / max(abs(dir), vec2(1e-5));
  vec2 next = (way * (id - g) + way * 0.5 + 0.5) * step1;
  float t = 0.0, h = 0.0;
  int face = 0;
  for (int i = 0; i < 48; i++) {
    h = column(id).x;
    float leave = min(next.x, next.y);
    if (p.z + ray.z * t < h) break;                       // into its side
    if (p.z + ray.z * leave < h) { face = 0; t = (h - p.z) / ray.z; break; }   // onto its top
    t = leave;
    if (next.x < next.y) { next.x += step1.x; id.x += way.x; face = 1; } else { next.y += step1.y; id.y += way.y; face = 2; }
  }
  vec2 hit = g + dir * t;
  float z = p.z + ray.z * t;
  bool side = z < h - 1e-4;
  // Darks a little darker, or a face is lost in cells this big.
  vec3 c = pow(colour(id, n), vec3(1.15)) * 1.25;
  vec3 lit = c;
  float wave = ring((id + 0.5) / n, 4.0);
  vec2 light = normalize(vec2(-0.75, 0.65));
  float shade = 1.0;
  for (int i = 1; i <= 3; i++) {
    vec2 to = floor(hit + light * (float(i) * 0.85));
    if (to == id) continue;
    float over = column(to).x - (z + float(i) * 0.85 / n * 0.95);
    shade = min(shade, 1.0 - 0.62 * smoothstep(0.0, 0.03, over));
  }
  shade = mix(shade, 1.0, 0.65 * min(wave, 1.0));
  vec2 f = fract(hit);
  if (side) {
    float facing = face == 1 ? (way.x < 0.0 ? 0.30 : 0.62) : (way.y < 0.0 ? 0.62 : 0.34);
    lit = c * mix(facing * mix(0.45, 1.0, smoothstep(0.0, TALL * 0.6, z)) * mix(0.75, 1.0, shade), 0.80, min(wave, 1.0));
  } else {
    vec2 e = min(f, 1.0 - f);
    float soft = max(1.5 * n / uRes.y, 0.02);
    float bevel = smoothstep(0.0, 0.07 + soft, min(e.x, e.y));
    float edge = (1.0 - bevel) * (step(f.x, 0.5) * step(e.x, e.y) + step(0.5, f.y) * step(e.y, e.x));
    lit = c * mix(0.40, 1.0, shade) * mix(0.72, 1.0, bevel) + (c * 0.55 + 0.035) * edge * shade;
  }
  return lit * (1.0 + 0.24 * wave) + 0.004;
}`,
};
