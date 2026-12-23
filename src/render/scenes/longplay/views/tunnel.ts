// Tunnel — the set's opening look: a square corridor flown down, ribbed with
// red-and-gold neon squares. The ribs always stand there, small and red far
// off, thick and gold up close, and light the panelled walls between them; a
// hit launches a hot square from the far end that races out past the viewer
// and lights the walls it passes. Each phrase start moves the far end, so the
// corridor leans another way.
// From the alt-tunnel bundle (docs/scenes/longplay.md, Measurements): red 0°
// on a black ground, the brightest squares gold; strokes 6.7 px; glow e-fold
// 6–9 px. The reference is black between flashes; ours rests on a floor of
// light instead (the record's 2026-12-23 decision). Its strobe runs one flash
// per beat (STROBE_W).
// Everything is a function of `h`, the half-size of the corridor's square
// cross-section at a pixel, and `l`, its log: equal steps in `l` are equal
// steps of depth to the eye, so one sum repeats the ribs and panels for ever.
// Layers: 0 ribs and the walls they light, 1 squares in flight and their
// light, 2 corner rails, 3 wall lamps.

export const TUNNEL_GLSL = `
const float FLASH_W = 0.35;     // the walls answer a hit where the square is; more flash flattens that
const float STROBE_W = 0.35;
const vec3 T_RED = vec3(1.0, 0.05, 0.02);
const vec3 T_ROSE = vec3(0.85, 0.02, 0.34);
const vec3 T_GOLD = vec3(1.0, 0.62, 0.16);
const vec3 T_HOT = vec3(1.0, 0.93, 0.82);
const float T_ZOOM = 1.7;       // a launched square's growth, log-scale per second
const float T_DRIFT = 0.17;     // the ribs' own
const float T_RIB = 0.325;      // log-depth between ribs
const float T_FAR = 0.05;       // half-size of the far end
const float T_NEAR = 2.6;       // half-size where the corridor is centred on the screen again

vec3 viewColor(vec2 p) {
  // The far end's place on the screen: a new one each phrase, and a slow
  // sway of its own.
  vec2 s = (vec2(phrasePick(3.1), phrasePick(8.7)) - 0.5) * vec2(0.95, 0.40);
  s += vec2(0.07 * sin(uT * 0.23), 0.04 * sin(uT * 0.31 + 1.0));

  // The four walls of a square corridor whose far end sits at s, solved for
  // the half-size of the square through p.
  vec2 k = s / T_NEAR;
  vec2 q = p - s;
  vec2 e = max(q / (1.0 - k), -q / (1.0 + k));
  float h = max(max(e.x, e.y), 1e-4);
  float onSide = step(e.y, e.x);
  vec2 rel = (p - s * (1.0 - h / T_NEAR)) / h;
  float v = mix(rel.x, rel.y, onSide);           // -1..1 across this wall
  float l = log(h / T_FAR);
  // The walls travel, and a hit shoves them a little toward the viewer.
  float drift = T_DRIFT * uT + 0.12 * uFlash * flashDrive(uBeatPulse);
  float z = l - drift;                           // depth that travels with the walls

  // How deep in the haze: 0 far, 1 at the screen's edge.
  float near = smoothstep(0.0, 3.4, l);
  float open = smoothstep(0.0, 0.5, l);          // nothing resolves at the very end

  // The wall itself: panels in rows, seams between, brushed along the depth.
  // The detail fades out before it is finer than the pixels.
  float bay = z / T_RIB;
  float row = floor((v * 0.5 + 0.5) * 5.0);
  vec2 cell = vec2(fract(bay * 2.0), fract((v * 0.5 + 0.5) * 5.0));
  vec2 cellPx = vec2(T_RIB * 0.5, 0.4) * h / px;    // a panel's size in pixels
  float fine = smoothstep(6.0, 26.0, min(cellPx.x, cellPx.y));
  float panel = hash21(vec2(floor(bay * 2.0), row + 7.0 * onSide + 13.0 * step(0.0, mix(q.y, q.x, onSide))));
  vec2 edge = min(cell, 1.0 - cell) * cellPx;
  float seam = smoothstep(0.5, 3.0, min(edge.x, edge.y));
  float lip = smoothstep(5.0, 1.0, min(edge.x, edge.y)) * seam;
  float brushed = vnoise(vec2(v * 90.0, z * 5.0));
  float wall = mix(0.62, (0.25 + 0.75 * panel * panel) * (0.7 + 0.6 * brushed) * seam + 0.35 * lip, fine);
  wall *= mix(0.55, 1.0, onSide);                // floor and ceiling catch less than the sides

  // floor and ceiling lean to rose, further on some phrases than others
  vec3 paint = mix(T_RED, T_ROSE, (1.0 - onSide) * 0.9 * phrasePick(5.3) + 0.25 * phrasePick(1.9));

  // 0: the ribs, and the light each throws on the walls beside it
  vec3 ribs = vec3(0.0);
  float lit = 0.0;
  float breath = 0.9 + 0.1 * sin(uT * 0.8);
  float first = floor(bay);
  for (int i = 0; i < 2; i++) {
    float id = first + float(i);
    float dl = l - (id * T_RIB + drift);
    float hr = h * exp(-dl);
    float kr = clamp((l - dl) / 3.6, 0.0, 1.0);
    float main4 = step(mod(id, 4.0), 0.5);       // every fourth is a heavy one
    float amp = (0.16 + 0.55 * kr) * mix(0.55, 1.35, main4) * smoothstep(0.0, 0.5, l - dl);
    float d = h - hr;
    float w = mix(1.3, 8.0, kr * kr) * mix(0.6, 1.5, main4);
    vec3 hue = mix(T_RED, T_GOLD, kr * mix(0.25, 0.75, main4));
    ribs += (hue * stroke(d, w) + T_HOT * stroke(d, w * 0.3) * 0.25 * main4 + T_RED * halo(d, 7.5) * 0.8) * amp;
    lit += amp * exp(-abs(dl) / 0.085);
  }
  vec3 walls = paint * wall * (0.022 + 0.62 * lit) * breath;
  // haze: the far end glows through it, and it hangs in front of the walls
  vec3 haze = T_RED * (0.13 * exp(-h / 0.24) + 0.012) + mix(T_RED, T_GOLD, 0.45) * 0.45 * exp(-h / 0.055);
  vec3 c = ribs * breath * layerOn(0) + walls * open * layerOn(0) + haze * breath;

  // 1: the squares in flight — a hot square and the light it carries along
  // the walls; it cools from white to red on its way out
  vec2 newest = newestLaunches();
  vec3 flown = vec3(0.0);
  for (int i = 0; i < LAUNCH_SLOTS; i++) {
    float age = uLaunchAge[i];
    float lh = 0.35 + flight(age, 0.75, T_ZOOM);
    float hh = T_FAR * exp(lh);
    if (hh > 4.0 || abs(l - lh) > 1.4) continue;   // past the screen, or its light is under one step here
    float amp = uLaunchAmp[i] * launchShare(age, newest) * exp(-age * 0.7) * smoothstep(4.0, 2.2, hh);
    float heat = exp(-age / 0.6);
    float d = h - hh;
    float w = mix(3.0, 15.0, smoothstep(0.05, 1.3, hh));
    vec3 hue = mix(T_RED, T_GOLD, 0.10 + 0.90 * heat * launchShare(age, newest));
    flown += (hue * 2.4 * stroke(d, w) + T_HOT * 2.6 * stroke(d, w * 0.4) * heat + T_RED * halo(d, 9.0) * 1.8 * smoothstep(0.0, 0.6, hh)) * amp;
    // the light trails behind the square, further than it reaches ahead
    float dl = l - lh;
    float reach = dl > 0.0 ? exp(-dl / 0.10) : exp(dl / 0.26);
    flown += mix(paint, hue, 0.4) * wall * open * reach * amp * 1.5 * mix(0.35, 1.0, smoothstep(0.1, 0.8, hh));
  }
  c += flown * layerOn(1);

  // 2: the rails in the four corners
  float rail = (1.0 - abs(v)) * h;
  c += paint * (0.55 * stroke(rail, mix(1.2, 5.0, near)) + 0.12 * halo(rail, 14.0)) * open * (0.35 + 0.65 * near) * layerOn(2);

  // 3: lamps on the side walls, one per bay, brighter through a phrase start
  vec2 lamp = vec2((fract(bay) - 0.5) * T_RIB * h, max(abs(v) - 0.24, 0.0) * h);
  float dLamp = length(lamp) - 0.012 * h;
  vec3 lamps = mix(T_RED, T_GOLD * 1.6, uPhrase) * (1.0 - smoothstep(-px, px, dLamp)) + T_RED * 0.5 * exp(-max(dLamp, 0.0) / (0.05 * h)) * uGlow;
  c += lamps * onSide * fine * near * step(0.5, fract(first * 0.5)) * (0.35 + 0.9 * uPhrase) * layerOn(3);
  return c;
}
`;
