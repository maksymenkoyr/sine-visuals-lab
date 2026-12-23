/**
 * Ridges: the picture as a mountain range drawn in lines, each line one cut
 * through it from left to right, the nearer hiding what lies behind. Bright is
 * high. A swell moves along the lines while music plays, and a hit runs
 * outwards as a wave that lifts and lights them.
 */
export const ridges = `
float land(vec2 at) {
  float near = bright(areaSoft(at, 0.013 * uSize)), far = bright(area(at, 0.090));
  float swell = noise(at * vec2(9.0 * ASPECT, 14.0) + 5.0 * vec2(cos(uTime * 0.1), sin(uTime * 0.1))) - 0.5;
  return pow(near, 0.85) * 0.72 + far * 0.38 + swell * 0.05;
}
vec3 filtered(vec2 uv) {
  float n = 46.0 / uSize;
  float high = 0.150 * sqrt(uSize);
  float wave = ring((uv - 0.5) * vec2(ASPECT, 1.0), 3.2);
  float wide = max(0.0026 * (1.0 + 0.45 * wave) * sqrt(uSize), 1.0 / uRes.y);
  // The nearest line that could reach this height, then backwards from there.
  float y = uv.y * (1.0 + 0.30 * high) - 0.02 - 0.32 / n * wave;
  float first = floor((y - high * 1.25) * n);
  vec3 col = vec3(0.010, 0.009, 0.013);
  for (int i = 0; i < 40; i++) {
    float base = (first + float(i) + 0.5) / n;
    if (base > y + wide * 2.0) break;
    float h = base + land(vec2(uv.x, base)) * high;
    if (h < y - wide * 3.0) continue;
    float e = 1.5 / uRes.y;
    vec2 beside = vec2(e / ASPECT, 0.0);
    float lean = (land(vec2(uv.x, base) + beside) - land(vec2(uv.x, base) - beside)) * high / (2.0 * e);
    float d = (y - h) / sqrt(1.0 + lean * lean);
    vec3 c = area(vec2(uv.x, base), 0.016 * uSize);
    float b = peak(c);
    vec3 ink = mix(c / max(b, 0.05), vec3(1.0), 0.12 + 0.20 * wave) * (0.20 + 0.95 * b) * (1.0 + 0.35 * wave);
    float line = smoothstep(wide, wide * 0.35, abs(d));
    if (d < 0.0 || line > 0.5) {
      // Under the line: the slope in front of whatever is behind it, lit from its crest.
      vec3 body = vec3(0.010, 0.009, 0.013) + c * (0.30 + 0.25 * wave) * exp((y - h) * 32.0 / uSize);
      col = mix(body, ink, line);
      break;
    }
    col = max(col, ink * line);
  }
  return col;
}`;
