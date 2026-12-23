import type { FilterShader } from "../filterStage.ts";

/**
 * Paper cut: the picture as sheets of coloured paper laid over each other,
 * brighter ones on top, each with a cut edge and a shadow on the sheet below.
 * The sheets stand at different heights, so they slide against each other as
 * the view sways, and a hit runs outwards as a wave that lifts the stack.
 *
 * The first pass holds what the sheets are cut from: the colour of the paper,
 * and how far up the stack reaches there as a share of MOST.
 */
const shared = `
const float MOST = 1.10;
`;

export const paper: FilterShader = {
  first: `${shared}
vec4 first(vec2 at) {
  float b = bright(areaSoft(vUv, 0.0084 * uSize)), wide = bright(area(vUv, 0.060 * uSize));
  float level = pow(b * 0.8 + wide * 0.2, 0.72) * 1.05 + 0.035 * (noise(vUv * vec2(ASPECT, 1.0) * 9.0 / uSize) - 0.5);
  return vec4(areaSoft(vUv, 0.05), level / MOST);
}`,
  body: `${shared}
const int SHEETS = 7;
vec4 stack(vec2 p) { return textureLod(uFirst, fold(p), 0.0); }
vec3 filtered(vec2 uv) {
  float wave = ring((uv - 0.5) * vec2(ASPECT, 1.0), 2.4);
  float lift = 0.0065 * (1.0 + 0.8 * wave) * sqrt(uSize);
  vec2 lean = vec2(sin(uTime * 0.37), 0.7 * cos(uTime * 0.29)) * 0.6 * 0.55 / vec2(ASPECT, 1.0);
  vec2 light = normalize(vec2(-0.62, 0.78)) / vec2(ASPECT, 1.0) * (0.020 + 0.016 * wave) * sqrt(uSize);
  float shadow = 0.0, seen = 0.0, cut = 0.0;
  vec2 at = uv, mid = uv - 0.5;
  vec3 c = vec3(0.0);
  for (int i = SHEETS - 1; i >= 0; i--) {
    float k = float(i), need = k / float(SHEETS) + 0.04;
    vec2 q = 0.5 + mid * (1.0 - k * lift) - lean * k * lift;
    vec4 here = stack(q);
    float over = here.a * MOST - need;
    if (over > 0.0 || i == 0) { seen = k; at = q; c = here.rgb; cut = i == 0 ? 0.0 : smoothstep(0.050, 0.0, over); break; }
  }
  // How far the sheets above reach over this spot, towards the light.
  for (int s = 1; s <= 6; s++) {
    float far = float(s) / 6.0;
    float over = floor((stack(at + light * far).a * MOST - 0.04) * float(SHEETS)) - seen;
    shadow = max(shadow, clamp(over, 0.0, 2.0) * 0.5 * (1.0 - far * 0.85));
  }
  float v = seen / float(SHEETS - 1);
  float top = peak(c), low = min(c.r, min(c.g, c.b));
  vec3 dye = mix(vec3(1.0), (c - low * 0.6) / max(top - low * 0.6, 0.03), smoothstep(0.02, 0.12, top));
  // Deep sheets in the full dye, high ones towards white.
  vec3 sheet = mix(dye * dye * 0.13 * smoothstep(0.0, 0.12, top) + 0.012, mix(dye, vec3(1.0, 0.975, 0.93), v * v * 0.45), pow(v, 0.9) * 0.96);
  sheet *= 1.0 + 0.09 * (noise(uv * vec2(ASPECT, 1.0) * 260.0) - 0.5);
  sheet *= (1.0 - 0.66 * shadow) * (1.0 + 0.16 * wave);
  return sheet + (0.05 + 0.22 * sheet) * cut * (1.0 - shadow);
}`,
};
