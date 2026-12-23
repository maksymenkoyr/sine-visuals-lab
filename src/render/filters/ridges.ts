import type { FilterShader } from "../filterStage.ts";

/**
 * Ridges: the picture as a mountain range drawn in lines, each line one cut
 * through it from left to right, the nearer hiding what lies behind. Bright is
 * high. A swell moves along the lines while music plays, and a hit runs
 * outwards as a wave that lifts and lights them.
 *
 * The first pass holds one line per row: the colour along it, and how high the
 * land is there as a share of MOST. Its lowest LEAD rows are the lines below
 * the picture whose peaks reach into it.
 */
const shared = `
const float LEAD = 24.0, MOST = 1.15;
`;

export const ridges: FilterShader = {
  first: `${shared}
vec4 first(vec2 at) {
  float n = 46.0 / uSize;
  vec2 p = vec2(vUv.x, (at.y - LEAD + 0.5) / n);
  if (p.y > 1.2) return vec4(0.0);
  float near = bright(areaSoft(p, 0.013 * uSize)), far = bright(area(p, 0.090));
  float swell = noise(p * vec2(9.0 * ASPECT, 14.0) + 5.0 * vec2(cos(uTime * 0.1), sin(uTime * 0.1))) - 0.5;
  float land = pow(near, 0.85) * 0.72 + far * 0.38 + swell * 0.05;
  return vec4(area(p, 0.016 * uSize), land / MOST);
}`,
  body: `${shared}
vec4 cut(float x, float line) { return textureLod(uFirst, vec2(x, (line + LEAD + 0.5) / uFirstSize.y), 0.0); }
vec3 filtered(vec2 uv) {
  float n = 46.0 / uSize;
  float high = 0.150 * sqrt(uSize) * MOST;
  float wave = ring((uv - 0.5) * vec2(ASPECT, 1.0), 3.2);
  // Any thinner, a line's light depends on where it falls between two pixels, and a hit makes it flicker.
  float wide = max(0.0026 * (1.0 + 0.45 * wave) * sqrt(uSize), 1.6 / uRes.y);
  // The nearest line that could reach this height, then backwards from there.
  float y = uv.y * (1.0 + 0.30 * high) - 0.02 - 0.32 / n * wave;
  float line0 = max(floor((y - high) * n), -LEAD);
  vec3 col = vec3(0.010, 0.009, 0.013);
  for (int i = 0; i < 40; i++) {
    float line = line0 + float(i), base = (line + 0.5) / n;
    if (base > y + wide * 2.0) break;
    vec4 here = cut(uv.x, line);
    float h = base + here.a * high;
    if (h < y - wide * 3.0) continue;
    float e = 1.0 / uFirstSize.x;
    float lean = (cut(uv.x + e, line).a - cut(uv.x - e, line).a) * high / (2.0 * e * ASPECT);
    float d = (y - h) / sqrt(1.0 + lean * lean);
    vec3 c = here.rgb;
    float b = peak(c);
    vec3 ink = mix(c / max(b, 0.05), vec3(1.0), 0.12 + 0.20 * wave) * (0.20 + 0.95 * b) * (1.0 + 0.35 * wave);
    float drawn = smoothstep(wide, wide * 0.35, abs(d));
    if (d < 0.0 || drawn > 0.5) {
      // Under the line: the slope in front of whatever is behind it, lit from its crest.
      vec3 slope = vec3(0.010, 0.009, 0.013) + c * (0.30 + 0.25 * wave) * exp((y - h) * 32.0 / uSize);
      col = mix(slope, ink, drawn);
      break;
    }
    col = max(col, ink * drawn);
  }
  return col;
}`,
};
