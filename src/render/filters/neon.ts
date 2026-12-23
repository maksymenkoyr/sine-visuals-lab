/**
 * Neon edges: only the outlines are left, bent from glass tube and glowing on
 * a dark wall. A thin line becomes a tube itself, a shape gets one round its
 * edge. The tubes keep the picture's colours; where it has none they run
 * through a sign maker's cyan, pink and orange. A hit runs through the tubes
 * as a surge that widens their glow.
 */
export const neon = `
vec2 slope(vec2 p, float e, float tall) {
  vec2 x = vec2(e / ASPECT, 0.0), y = vec2(0.0, e);
  vec3 dx = area(p + x, tall) - area(p - x, tall);
  vec3 dy = area(p + y, tall) - area(p - y, tall);
  vec3 a = abs(dx) + abs(dy);
  // The channel that changes most: a red shape on blue has an edge too.
  return a.r > a.g && a.r > a.b ? vec2(dx.r, dy.r) : a.g > a.b ? vec2(dx.g, dy.g) : vec2(dx.b, dy.b);
}
vec3 filtered(vec2 uv) {
  float s = sqrt(uSize);
  vec2 near = slope(uv, 0.0022 * uSize, 0.0030 * uSize);
  vec2 mid = slope(uv, 0.0090 * uSize, 0.0120 * uSize);
  vec2 far = slope(uv, 0.0320 * uSize, 0.0450 * uSize);
  float here = peak(area(uv, 0.0030 * uSize)), around = peak(area(uv, 0.0200 * uSize));
  float line = smoothstep(0.06, 0.24, here - around);
  float core = max(smoothstep(0.13, 0.42, length(near)), line);
  vec3 c = area(uv, 0.024 * uSize);
  float top = peak(c), low = min(c.r, min(c.g, c.b));
  float sat = smoothstep(0.10, 0.45, (top - low) / max(top, 0.02));
  float turn = 0.5 + 0.5 * sin(atan(mid.y, mid.x) + uTime * 0.35 + uv.x * 2.4 + uv.y);
  vec3 sign = turn < 0.5 ? mix(vec3(0.05, 0.78, 1.0), vec3(1.0, 0.10, 0.56), turn * 2.0) : mix(vec3(1.0, 0.10, 0.56), vec3(1.0, 0.60, 0.15), turn * 2.0 - 1.0);
  vec3 own = (c - low * 0.85) / max(top - low * 0.85, 0.02);
  vec3 hue = mix(sign, own, sat);
  float surge = ring((uv - 0.5) * vec2(ASPECT, 1.0), 3.2);
  float glow = length(mid) * (0.95 + 1.0 * surge) + length(far) * (0.55 + 1.1 * surge);
  vec3 wall = c * 0.05 + vec3(0.010, 0.009, 0.014);
  return wall + hue * glow + (hue * 0.75 + 0.42) * core * (0.92 + 0.35 * surge);
}`;
