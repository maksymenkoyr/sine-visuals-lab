// Reactor — the set's long closing look: a notched eight-sided gear of dark
// brushed metal hung in an eight-sided shaft, a glowing core in its middle.
// A hit kicks the gear outward and sends a ring of light out from it that
// shines on the metal and then on the shaft's walls as it passes; about one
// hit in three is a burst: a spread of rings, the lit channel and the side
// arrows. Between hits only the ember breathes and the dials turn.
// Numbers from the alt-hud bundle (docs/scenes/longplay.md, Measurements):
// red 0° / rose 330° on black; 8-fold symmetry (0.70–0.80), mirrored; gear at
// about 0.8 half-heights, rings at r ≈ 0.24 and 0.42 with launched rings out
// past 0.95; strokes 1.9 px, 2.8 px on the outer rings; brightness flashes on
// onsets within a frame. Metal, shaft and dials are ours. Layers: 0 gear and
// shaft, 1 rings, 2 tabs + arrows, 3 core.

export const REACTOR_GLSL = `
const float FLASH_W = 0.7;     // the ring lights what it passes; more flash flattens that
const float STROBE_W = 0.3;
const vec3 R_ROSE = vec3(1.0, 0.42, 0.55);
const vec3 R_RED = vec3(1.0, 0.06, 0.04);
const vec3 R_SALMON = vec3(1.0, 0.55, 0.45);
const vec3 R_HOT = vec3(1.0, 0.90, 0.82);
const float R_GEAR = 0.80;
const float R_HUB = 0.30;       // the well the core sits in
const float R_BAY = 0.24;       // log-depth between the shaft's ribs

// Polar fold into one 45° wedge, mirrored about its centre line.
vec2 wedge8(vec2 p) {
  float r = length(p);
  float a = atan(p.y, p.x);
  a = abs(mod(a + PI / 8.0, PI / 4.0) - PI / 8.0);
  return r * vec2(cos(a), sin(a));
}
float box(vec2 q, vec2 b) {
  vec2 d = abs(q) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

// Arrow pointing toward the centre, sitting at x = 1.35.
float arrow(vec2 p) {
  vec2 q = p - vec2(1.35, 0.0);
  float shaft = box(q - vec2(0.12, 0.0), vec2(0.10, 0.045));
  vec2 t = vec2(q.x + 0.02, abs(q.y));
  float head = max(-t.x, t.x * 0.75 + t.y - 0.10);
  return min(shaft, head);
}

vec3 viewColor(vec2 p) {
  // Each phrase looks from nearer or further.
  float view = mix(0.80, 1.22, phrasePick(4.4));
  p /= view;
  px /= view;
  u /= view;
  p.x = abs(p.x);
  float r = length(p);
  float a = atan(p.y, p.x);
  float hit = flashDrive(uBeatPulse) * uFlash;
  float kick = 1.0 + 0.18 * hit;
  vec2 q = wedge8(p / kick);
  float rq = r / kick;
  vec2 dir = p / max(r, 1e-4);
  vec3 c = vec3(0.0);

  // The light in flight: ring strokes to draw, and what they throw on metal.
  // Most hits send one ring; about one in three is a burst — a spread of
  // rings, the salmon band and the side arrows — so the view swings between
  // sparse and full the way the reference does.
  vec3 rings = vec3(0.0);
  float thrown = 0.0;
  float burstNow = 0.0;
  vec2 newest = newestLaunches();
  for (int i = 0; i < LAUNCH_SLOTS; i++) {
    float age = uLaunchAge[i];
    float fade = uLaunchAmp[i] * exp(-age * 1.5) * smoothstep(3.0, 1.6, 0.16 * exp(age * 2.1));
    if (fade < 0.01) continue;
    bool burst = uLaunchSeed[i] > 0.67;
    if (burst) burstNow = max(burstNow, uLaunchAmp[i] * exp(-age * 2.6));
    fade *= launchShare(age, newest);
    float lead = 0.16 * exp(age * 2.1);
    float dl = r - lead;
    if (dl > 0.55) continue;                     // nothing of it reaches this far ahead
    thrown += fade * (dl > 0.0 ? exp(-dl / 0.07) : exp(dl / 0.20));
    float w = 2.8 + 11.0 * smoothstep(0.2, 1.7, lead);
    rings += (mix(R_RED, R_HOT, 0.08 + 0.85 * exp(-age / 0.55)) * 2.0 * stroke(dl, w) + R_RED * halo(dl, 8.0) * 0.9) * fade;
    if (burst) {
      for (int k = 1; k < 6; k++) {
        float dk = dl + float(k) * 0.085 * lead;
        rings += mix(R_SALMON, R_ROSE, float(k) / 5.0) * stroke(dk, 1.9) * fade * (0.8 - 0.1 * float(k)) * smoothstep(0.18, 0.5, lead);
      }
    }
  }

  // 0: the shaft behind — an eight-sided well whose ribs drift outward, its
  // walls lit by the ring in flight
  vec2 corner = vec2(R_GEAR, R_GEAR * 0.4142);
  float gear = max(q.x - R_GEAR, -box(q - corner, vec2(0.10)));
  float outside = smoothstep(-px, px, gear);
  if (outside > 0.0) {
    vec2 qs = wedge8(p);
    float along = qs.y / (qs.x * 0.4142);          // 0 mid-wall .. 1 corner
    float zs = log(max(qs.x, 1e-3)) - 0.045 * uT - 0.14 * hit;
    float bay = zs / R_BAY;
    float dRib = abs(fract(bay + 0.5) - 0.5) * R_BAY * qs.x;
    float facet = floor((a + PI / 8.0) / (PI / 4.0));
    float panel = hash21(vec2(floor(bay), facet + 3.0));
    float brushed = vnoise(vec2(along * 26.0, zs * 7.0));
    float seam = smoothstep(0.5 * px, 3.0 * px, (1.0 - abs(along)) * qs.x * 0.4142);
    float wall = (0.25 + 0.75 * panel) * (0.65 + 0.7 * brushed) * seam;
    wall *= 0.72 + 0.28 * dir.y;
    float falloff = exp(-max(qs.x - R_GEAR, 0.0) / 0.55);
    vec3 shaft = R_RED * wall * (0.035 + 0.15 * falloff + 0.75 * thrown);
    shaft += R_RED * (0.30 * falloff + 0.9 * thrown + 0.05) * stroke(dRib, 2.4);
    shaft += R_ROSE * 0.25 * exp(-dRib / (0.02 * qs.x)) * thrown;
    // the gear hangs in front, so it shades the wall just behind its edge
    shaft *= smoothstep(-0.02, 0.10, gear);
    c += shaft * outside * layerOn(0);
  }

  // 0: the gear's plate — brushed metal: a turning sheen, grooves, a bevel at
  // the rim and a plate edge at the hub, lit from the core and by the ring
  if (outside < 1.0 && q.x > R_HUB - px) {
    float plate = (1.0 - outside) * smoothstep(-px, px, q.x - R_HUB);
    float sheen = pow(0.5 + 0.5 * cos(2.0 * a - 0.5 * sin(uT * 0.21) * PI), 5.0)
                + 0.6 * pow(0.5 + 0.5 * cos(4.0 * a + uT * 0.35), 9.0);
    float groove = 0.75 + 0.5 * vnoise(vec2(rq * 150.0, 3.0));
    groove = mix(groove, 1.0, smoothstep(0.25, 0.6, 150.0 * px));
    float cut = smoothstep(0.5 * px, 2.5 * px, abs(q.y)) * smoothstep(0.5 * px, 2.5 * px, abs(q.x - 0.50));
    float bevel = exp(gear / 0.028) + 0.7 * exp(-(q.x - R_HUB) / 0.018);
    float ember = 0.75 + 0.25 * sin(uT * 0.9);
    float light = 0.055 + (0.26 * ember + 0.55 * hit) * exp(-(rq - R_HUB) / 0.20) + 0.17 * sheen;
    vec3 metal = mix(R_RED, R_ROSE, 0.25 + 0.35 * sheen) * groove * cut;
    c += (metal * light + mix(R_RED, R_SALMON, 0.22) * groove * cut * thrown * (0.35 + 0.35 * sheen)
          + R_ROSE * bevel * (0.16 + 0.12 * dir.y + 0.35 * thrown)) * plate * layerOn(0);
  }

  // the outline: the reference's double line, ~5 px apart
  vec3 line = R_ROSE * (1.1 * stroke(gear, 2.4) + 0.6 * stroke(gear + 6.0 * u, 1.5) + 0.8 * stroke(q.x - R_HUB, 2.2));
  line += R_ROSE * halo(gear, 6.0) * 0.75;
  c += line * layerOn(0);

  // 1: the channel cut in the plate: dark, with a dial of dashes turning in
  // it that a burst or a phrase start floods with light
  float inBand = smoothstep(-px, px, rq - 0.585) * smoothstep(-px, px, 0.665 - rq);
  c *= 1.0 - 0.85 * inBand;
  float turn = a / (2.0 * PI) * 48.0;
  float dashAA = 48.0 / (2.0 * PI * 0.62) * px;
  float dash = fract(turn + uT * 0.5);
  float dashes = smoothstep(0.0, 2.0 * dashAA, dash) * smoothstep(0.55 + 2.0 * dashAA, 0.55, dash);
  float gap = step(0.35, hash11(mod(floor(turn + uT * 0.5), 48.0) + 2.0));
  float slot = smoothstep(-px, px, rq - 0.605) * smoothstep(-px, px, 0.645 - rq);
  float flood = min(burstNow * 1.1 + 0.5 * uPhrase, 1.3);
  rings += R_RED * slot * dashes * gap * (0.35 + 0.6 * thrown);
  // red first and hot only in the middle, or a half-lit channel reads as beige
  float tube = smoothstep(0.04, 0.0, abs(rq - 0.625)) * flood;
  rings += (R_RED * 0.8 * flood + mix(R_RED, R_HOT, 0.55 * tube) * tube * 1.6) * inBand;

  // the hub's fixed rings, and a scale of ticks turning the other way
  rings += R_ROSE * (0.8 * stroke(rq - 0.42, 2.2) + 0.5 * stroke(rq - 0.24, 1.9));
  float tk = a / (2.0 * PI) * 72.0 - uT * 0.35;
  float major = step(mod(floor(tk + 0.5), 6.0), 0.5);
  float dTick = abs(fract(tk + 0.5) - 0.5) / 72.0 * 2.0 * PI * rq;
  float tickBand = smoothstep(-px, px, rq - 0.435) * smoothstep(-px, px, mix(0.455, 0.475, major) - rq);
  rings += R_ROSE * stroke(dTick, 1.9) * tickBand * mix(0.45, 0.9, major);
  c += rings * layerOn(1);

  // 2: red tabs in the gear's notches, lit from the middle outward, and side
  // arrows that slam in on bursts
  float tab = box(q - corner * 0.90, vec2(0.03, 0.045));
  vec3 tabs = mix(R_RED, R_SALMON, 0.35 * smoothstep(0.03, -0.03, tab)) * (1.0 - smoothstep(-px, px, tab)) * (0.7 + 0.8 * thrown);
  tabs += R_RED * halo(max(tab, 0.0), 6.0) * 0.35;
  float throwIn = 1.0 - smoothstep(0.1, 0.6, burstNow);
  vec2 pa = p - vec2(0.45 * throwIn, 0.0);
  float ar = arrow(pa);
  tabs += mix(R_RED, R_SALMON, smoothstep(1.62, 1.30, pa.x)) * 1.2 * (1.0 - smoothstep(-px, px, ar)) * (1.0 - throwIn);
  tabs += R_RED * halo(max(ar, 0.0), 8.0) * 0.5 * (1.0 - throwIn);
  c += tabs * layerOn(2);

  // 3: the core — an ember with a hot heart that breathes at rest and flares
  // on hits, and its glow in the well
  float heat = 0.25 + 0.08 * sin(uT * 0.9) + 0.75 * hit + 0.5 * burstNow;
  float ball = smoothstep(0.12, 0.0, r);
  vec3 core = R_RED * (0.35 + ball) * step(r, 0.12) * heat * 1.6 + R_HOT * ball * ball * ball * heat * 1.5;
  core += mix(R_ROSE, vec3(1.0), 0.3) * stroke(r - 0.12, 3.0) * 0.7;
  core += R_RED * halo(r - 0.12, 10.0) * 0.9;
  core += R_RED * exp(-r / 0.16) * step(0.12, r) * heat * 0.9;
  c += core * layerOn(3);

  // haze in front of it all, thickest round the machine
  c += R_RED * exp(-r / 0.75) * 0.035;
  return c;
}
`;
