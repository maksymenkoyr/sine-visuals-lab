import type { FilterShader } from "../filterStage.ts";

/**
 * LED wall: the picture on a video wall seen from close up. Each lamp shows the
 * light that falls on its cell, a brighter one is also a little larger, and a
 * lamp that is off stays faintly visible, so a dark scene still reads as a
 * wall. A hit runs out from the middle as a ring of swollen lamps.
 */
export const led: FilterShader = {
  body: `
vec3 filtered(vec2 uv) {
  float rows = floor(58.0 / uSize + 0.5);
  vec2 grid = vec2(rows * ASPECT, rows);
  vec2 g = (uv - 0.5) * grid;
  vec2 id = floor(g);
  vec2 at = (id + 0.5) / grid;
  vec3 c = area(at + 0.5, 0.8 / rows);
  float b = peak(c);
  vec3 tint = c / max(b, 1e-3);
  float wave = ring(at * vec2(ASPECT, 1.0), 5.0);
  float r = length(g - id - 0.5);
  float soft = max(rows / uRes.y, 0.05);
  float size = min(mix(0.16, 0.44, sqrt(b)) * (1.0 + 0.30 * wave), 0.52);
  float lit = smoothstep(0.015, 0.09, b);
  vec3 k = vec3(0.020, 0.020, 0.024) * smoothstep(0.30, 0.20, r);
  // Hot in the middle, its own colour at the rim.
  vec3 lamp = mix(tint, vec3(1.0), 0.45 * smoothstep(size, 0.0, r) * b * b) * min(0.22 + 1.05 * b, 1.0);
  k = mix(k, lamp, lit * smoothstep(size + soft, size - soft, r));
  k += c * (0.34 + 0.45 * wave) * exp(-6.0 * r * r) + 0.18 * area(uv, 0.07);
  // The wall is built from cabinets of 12 by 12.
  vec2 seam = abs(fract(g / 12.0 + 0.5) - 0.5) * 12.0;
  return k * (1.0 - 0.55 * smoothstep(0.10, 0.04, min(seam.x, seam.y)));
}`,
};
