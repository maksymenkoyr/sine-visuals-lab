/**
 * Paper cut: the picture as sheets of coloured paper laid over each other,
 * brighter ones on top, each with a cut edge and a shadow on the sheet below.
 * The sheets stand at different heights, so they slide against each other as
 * the view sways, and a hit runs outwards as a wave that lifts the stack.
 */
export const paper = `
const int SHEETS = 7;
float level(vec2 p) {
  float tall = 0.014 * uSize;
  float b = bright(areaSoft(p, tall * 0.6)), wide = bright(area(p, 0.060 * uSize));
  return pow(b * 0.8 + wide * 0.2, 0.72) * 1.05 + 0.035 * (noise(p * vec2(ASPECT, 1.0) * 9.0 / uSize) - 0.5);
}
vec3 filtered(vec2 uv) {
  float wave = ring((uv - 0.5) * vec2(ASPECT, 1.0), 2.4);
  float lift = 0.0065 * (1.0 + 0.8 * wave) * sqrt(uSize);
  vec2 lean = vec2(sin(uTime * 0.37), 0.7 * cos(uTime * 0.29)) * 0.6;
  vec2 light = normalize(vec2(-0.62, 0.78)) / vec2(ASPECT, 1.0);
  float shadow = 0.0, seen = 0.0, cut = 0.0;
  vec2 at = uv;
  for (int i = SHEETS - 1; i >= 0; i--) {
    float k = float(i), need = k / float(SHEETS) + 0.04;
    vec2 mid = uv - 0.5;
    vec2 q = 0.5 + mid * (1.0 - k * lift) - lean * k * lift * 0.55 / vec2(ASPECT, 1.0);
    float here = i == 0 ? 1.0 : level(q);
    if (here > need || i == 0) { seen = k; at = q; cut = i == 0 ? 0.0 : smoothstep(0.050, 0.0, here - need); break; }
  }
  // How far the sheets above reach over this spot, towards the light.
  for (int s = 1; s <= 6; s++) {
    float far = float(s) / 6.0;
    vec2 q = at + light * far * (0.020 + 0.016 * wave) * sqrt(uSize);
    float over = floor((level(q) - 0.04) * float(SHEETS)) - seen;
    shadow = max(shadow, clamp(over, 0.0, 2.0) * 0.5 * (1.0 - far * 0.85));
  }
  float v = seen / float(SHEETS - 1);
  vec3 c = areaSoft(at, 0.05);
  float top = peak(c), low = min(c.r, min(c.g, c.b));
  vec3 dye = mix(vec3(1.0), (c - low * 0.6) / max(top - low * 0.6, 0.03), smoothstep(0.02, 0.12, top));
  // Deep sheets in the full dye, high ones towards white.
  vec3 sheet = mix(dye * dye * 0.13 * smoothstep(0.0, 0.12, top) + 0.012, mix(dye, vec3(1.0, 0.975, 0.93), v * v * 0.45), pow(v, 0.9) * 0.96);
  float grain = noise(uv * vec2(ASPECT, 1.0) * 300.0) * 0.6 + noise(uv * vec2(ASPECT, 1.0) * 95.0) * 0.4 - 0.5;
  sheet *= 1.0 + 0.11 * grain;
  sheet *= (1.0 - 0.66 * shadow) * (1.0 + 0.16 * wave);
  return sheet + (0.05 + 0.22 * sheet) * cut * (1.0 - shadow);
}`;
