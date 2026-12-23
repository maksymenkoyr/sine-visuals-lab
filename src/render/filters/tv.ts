import type { FilterShader } from "../filterStage.ts";

/**
 * Old TV: the picture on a tube television. Bent glass with a dark rim, scan
 * lines, a red, green and blue mask, colour that is blurrier than the
 * brightness (as in a broadcast signal), and a slow band rolling down. A hit
 * knocks the reception: bands of lines slide sideways and the colours part.
 */
export const tv: FilterShader = {
  body: `
vec3 filtered(vec2 uv) {
  vec2 p = uv * 2.0 - 1.0;
  p *= 1.0 + vec2(0.030, 0.045) * p.yx * p.yx + 0.012;
  vec2 q = p * 0.5 + 0.5;
  vec2 rim = smoothstep(vec2(0.0), vec2(0.012), q) * smoothstep(vec2(0.0), vec2(0.012), 1.0 - q);
  float lines = 170.0 / uSize;
  float row = floor(q.y * lines);
  float turn = floor(uTime * 15.0);
  // One roll of the dice per hit: rolled again while it fades, the lines would flicker.
  vec2 strip = hash2Cell(vec2(floor(row / 7.0), uCount), 255, 3u);
  float slide = smoothstep(0.60, 1.0, strip.x) * uPunch * (strip.y - 0.5) * 0.20;
  slide += 0.0009 * sin(q.y * 170.0 + uTime * 9.0) + 0.0025 * uPunch * sin(q.y * 21.0 - uTime * 30.0);
  q.x += slide / ASPECT;
  float part = (0.0012 + 0.0065 * uPunch) / ASPECT;
  vec3 sharp = vec3(pic(q + vec2(part, 0.0)).r, pic(q).g, pic(q - vec2(part, 0.0)).b);
  vec3 wide = 0.5 * (area(q + vec2(0.006, 0.0), 0.012) + area(q - vec2(0.004, 0.0), 0.012));
  // Colour from the blurred copy, brightness from the sharp one.
  vec3 c = max(wide + (lum(sharp) - lum(wide)), 0.0);
  c = mix(sharp, c, 0.65);
  c = c * 1.18 + 0.32 * area(q, 0.05);
  // Lines and mask fade out where the screen has too few pixels to draw them.
  float px = uRes.y / lines;
  float beam = 0.5 + 0.5 * cos((q.y * lines - 0.5) * 6.28318);
  float l = clamp(lum(c), 0.0, 1.0);
  c *= mix(1.0, mix(mix(0.30, 0.62, l), 1.10, beam), smoothstep(2.0, 3.5, px));
  float triads = floor(330.0 / sqrt(uSize) * ASPECT);
  float dot3 = fract(q.x * triads) * 3.0;
  vec3 mask = 0.72 + 0.56 * clamp(1.2 - abs(mod(dot3 - vec3(0.5, 1.5, 2.5) + 1.5, 3.0) - 1.5), 0.0, 1.0);
  c *= mix(vec3(1.0), mask, smoothstep(2.5, 4.0, uRes.x / triads));
  float roll = fract(q.y * 0.8 + uTime / 6.2831853);
  c *= 1.0 + 0.10 * smoothstep(0.0, 0.10, roll) * smoothstep(0.30, 0.10, roll);
  c += (hashCell(floor(gl_FragCoord.xy / max(1.0, uRes.y / 540.0)) + turn * 7.0, 1023, 5u) - 0.5) * 0.05;
  c *= 1.0 - 0.22 * dot(p, p) * 0.5;
  // Light from the room on the glass.
  c += 0.030 * smoothstep(0.9, 0.0, length((uv - vec2(0.24, 0.86)) * vec2(1.0, 1.7)));
  return c * rim.x * rim.y;
}`,
};
