import type { FilterShader } from "../filterStage.ts";

/**
 * Print dots: the picture printed in four inks on cheap paper, each ink a
 * screen of dots at its own angle. Dark parts are solid black ink, so a dark
 * scene stays dark. A hit runs outwards as a ring in which the dots swell and
 * the plates slip against each other.
 *
 * The first pass holds the four plates: how much of the paper cyan, magenta,
 * yellow and black cover.
 */
const shared = `
const vec3 CYAN = vec3(0.00, 0.60, 0.92), MAGENTA = vec3(0.96, 0.07, 0.52), YELLOW = vec3(1.00, 0.88, 0.04), BLACK = vec3(0.060, 0.055, 0.080);
`;

export const print: FilterShader = {
  first: `${shared}
vec4 first(vec2 at) {
  vec3 c = clamp(pow(area(vUv, 0.75 * uSize / 72.0), vec3(0.75)) * 1.10, 0.0, 1.0);
  float black = smoothstep(0.10, 0.95, 1.0 - peak(c));
  c = min(c / max(1.0 - black, 0.02), 1.0);
  // No ink is pure: cyan takes some green too, magenta some blue. What one has
  // taken the next leaves alone, or pink comes out as salmon.
  float cyan = 1.0 - c.r;
  float magenta = (1.0 - c.g / mix(1.0, CYAN.g, cyan)) / (1.0 - MAGENTA.g);
  // And cyan with all its magenta is nearly black, so a blue goes without some.
  magenta = clamp(magenta, 0.0, 1.0) * (1.0 - 0.35 * cyan * c.b);
  float yellow = (1.0 - c.b / (mix(1.0, CYAN.b, cyan) * mix(1.0, MAGENTA.b, magenta))) / (1.0 - YELLOW.b);
  return vec4(cyan, magenta, clamp(yellow, 0.0, 1.0), black);
}`,
  body: `${shared}
float dots(vec2 p, float angle, int ink, float n, float swell) {
  mat2 m = rot(angle);
  vec2 g = m * (p * n);
  vec2 at = (floor(g) + 0.5) * m / n;
  float v = textureLod(uFirst, fold(at / vec2(ASPECT, 1.0) + 0.5), 0.0)[ink];
  // The radius whose dot covers that share of its cell; past 0.5 the dots run into each other.
  float r = (v < 0.785 ? sqrt(v / 3.1416) : mix(0.5, 0.74, (v - 0.785) / 0.215)) * (1.0 + swell);
  float px = max(n / uRes.y, 0.04);
  return smoothstep(r + px, r - px, length(fract(g) - 0.5)) * smoothstep(0.004, 0.02, v);
}
vec3 filtered(vec2 uv) {
  float n = 72.0 / uSize;
  vec2 p = (uv - 0.5) * vec2(ASPECT, 1.0);
  float wave = ring(p, 3.6), swell = 0.24 * wave;
  vec2 off = rot(uCount * 2.4) * vec2(0.42 * wave / n, 0.0) + vec2(0.0007, 0.0005);
  float grain = noise(gl_FragCoord.xy / uRes.y * 420.0) - 0.5;
  vec3 c = vec3(0.970, 0.950, 0.905) * (1.0 + 0.035 * grain);
  c *= mix(vec3(1.0), YELLOW, dots(p, 0.00, 2, n, swell));
  c *= mix(vec3(1.0), MAGENTA, dots(p + off, 1.31, 1, n, swell));
  c *= mix(vec3(1.0), CYAN, dots(p - off, 0.26, 0, n, swell));
  c *= mix(vec3(1.0), BLACK * (1.0 + 0.5 * grain), dots(p, 0.785, 3, n, swell));
  return c;
}`,
};
