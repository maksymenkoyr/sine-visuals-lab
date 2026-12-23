/**
 * Blocks: the picture as a floor of square columns, seen from above at a
 * slant. A bright spot stands tall, a dark one lies flat. The floor goes on
 * past the frame (the picture, mirrored), so no edge shows. The view sways
 * slowly while music plays, and a hit runs outwards as a wave of rising
 * columns, lit from below so that no dark side comes and goes with it.
 */
export const blocks = `
const float TALL = 0.20;
vec3 cellColour(vec2 id, float n) { return area((id + 0.5) / n / vec2(ASPECT, 1.0) + 0.5, 0.8 / n); }
float cellHeight(vec2 id, float n, vec3 c) {
  return (0.10 + 0.90 * pow(bright(c), 0.85) + 0.05 * hashCell(id, 255, 1u)) * TALL + 0.75 / n * ring((id + 0.5) / n, 4.0);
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
  vec2 id = floor(g), way = sign(dir), step1 = 1.0 / max(abs(dir), vec2(1e-5));
  vec2 next = (way * (id - g) + way * 0.5 + 0.5) * step1;
  float t = 0.0;
  int face = 0;
  vec3 c = vec3(0.0);
  float h = 0.0, z = p.z;
  for (int i = 0; i < 48; i++) {
    c = cellColour(id, n);
    h = cellHeight(id, n, c);
    float leave = min(next.x, next.y);
    if (p.z + ray.z * t < h) break;                       // into its side
    if (p.z + ray.z * leave < h) { face = 0; t = (h - p.z) / ray.z; break; }   // onto its top
    t = leave;
    if (next.x < next.y) { next.x += step1.x; id.x += way.x; face = 1; } else { next.y += step1.y; id.y += way.y; face = 2; }
  }
  vec2 hit = g + dir * t;
  z = p.z + ray.z * t;
  bool side = z < h - 1e-4;
  // Darks a little darker, or a face is lost in cells this big.
  c = pow(c, vec3(1.15)) * 1.25;
  vec3 lit = c;
  float wave = ring((id + 0.5) / n, 4.0);
  vec2 light = normalize(vec2(-0.75, 0.65));
  float shade = 1.0;
  for (int i = 1; i <= 3; i++) {
    vec2 to = floor(hit + light * (float(i) * 0.85));
    if (to == id) continue;
    float over = cellHeight(to, n, cellColour(to, n)) - (z + float(i) * 0.85 / n * 0.95);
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
}`;
