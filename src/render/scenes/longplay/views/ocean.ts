// Ocean — the calmest view: a night sea seen low over the water, drawn the
// way an edge filter would: thin blue-white foam strands in bright patches,
// dark water between, a glow on the horizon and its path on the swell. A hit
// sends a band of light in from the horizon toward the viewer, over the
// strands; phrase starts surge the drift and turn the hue.
// From the alt-ocean bundle (docs/scenes/longplay.md, Measurements): blue
// 240° (71–81%) with violet and azure, near-black ground; strokes 1.9 px;
// nearly every lit object a horizontal bar; not drawn mirrored; slow drift.
// No hard cuts and no flash on onsets (STROBE_W 0, FLASH_W small). The
// horizon, the swell's body and the bands of light are ours.
// The water is a plane in (across, log-depth): a point that travels in
// log-depth moves out along its own ray from the vanishing point, so the
// surface flows in perspective while its strands stay strands up to the
// horizon. Layers: 0 water and foam, 1 crests, 2 sky and its path.

export const OCEAN_GLSL = `
const float FLASH_W = 0.25;
const float STROBE_W = 0.0;
const vec3 O_BLUE = vec3(0.10, 0.16, 1.0);
const vec3 O_VIOLET = vec3(0.42, 0.16, 1.0);
const vec3 O_AZURE = vec3(0.16, 0.55, 1.0);
const vec3 O_FOAM = vec3(0.80, 0.86, 1.0);
const float O_HORIZON = 0.52;
const float O_BAND_START = 2.6;   // log-depth where a hit's band of light starts
const float O_BAND_RATE = 1.7;    // log-depth it covers per second

// 2: the sky — a glow low on the horizon under thin streaks of cloud — and
// the moon.
vec3 skyAt(vec2 p, float below, vec3 tint, vec3 lamp, float moonX, float glowX, float breath) {
  float up = max(-below, 0.0);
  float cloud = fbm(vec2(p.x * 1.3 + uT * 0.02, up * 9.0 + 4.0));
  vec3 sky = tint * (0.10 + 0.30 * glowX) * exp(-up / 0.16);
  sky += lamp * glowX * exp(-up / 0.07) * 0.55;
  sky *= mix(1.0, 0.25 + 1.3 * cloud, smoothstep(0.0, 0.08, up));
  // the moon: low, large, half in the haze, cut by the same cloud
  vec2 mq = vec2(p.x - moonX, p.y - O_HORIZON - 0.10 - 0.12 * phrasePick(9.3));
  float mr = length(mq);
  float disc = smoothstep(px, -px, mr - 0.17);
  if (disc > 0.0) {
    float maria = 0.62 + 0.50 * smoothstep(0.30, 0.68, fbm(mat2(0.8, 0.6, -0.6, 0.8) * mq * 9.0 + 0.9 * vnoise(mq * 14.0) + 3.0));
    float limb = sqrt(max(1.0 - mr * mr / (0.17 * 0.17), 0.0));
    float veil = 0.78 + 0.22 * smoothstep(0.62, 0.38, cloud);
    sky = mix(sky, mix(lamp, O_FOAM, 0.15 + 0.55 * limb) * maria * (0.45 + 0.75 * limb) * (0.45 + 0.75 * smoothstep(-0.17, 0.10, mq.y)) * veil * 2.0, disc);
  }
  sky += lamp * exp(-max(mr - 0.17, 0.0) / 0.10) * 0.40 * (1.0 - disc) * uGlow;
  sky *= breath;
  return sky;
}

// 0 and 1: the water, its foam and crests.
vec3 seaAt(vec2 p, float below, vec3 tint, vec3 lamp, float moonX, float glowX, float breath) {
  // the water plane
  float depth = 1.0 / max(below, 2.0 * px);
  float lz = log(depth);                         // -0.42 at the screen's foot, grows to the horizon
  float across = (p.x - moonX * 0.3) * depth;
  float travel = uT * 0.10 + uPhrase * 0.16;     // measured drift ~0.07 half-heights/s
  vec2 w = vec2(across, lz + travel);
  float far = smoothstep(0.6, 2.8, lz);

  // the swell: long low waves whose slope shades the water
  float sw = vnoise(vec2(w.x * 0.55 + uT * 0.05, w.y * 5.0));
  float swUp = vnoise(vec2(w.x * 0.55 + uT * 0.05, w.y * 5.0 + 0.35));
  float slope = (sw - swUp) * 2.4;               // bright on the faces turned to the light
  float face = smoothstep(-0.25, 0.75, slope);

  // bright patches and dark holes, a few per frame
  float patchN = fbm(vec2(w.x * 0.45, w.y * 2.6) + vec2(uT * 0.03, 0.0));
  float m = smoothstep(0.34, 0.56, patchN);

  // foam strokes: contours of a field stretched along x — the reference's lit
  // objects are nearly all horizontal bars — with a light warp so strands bend
  // but don't close
  vec2 s = vec2(w.x * 2.1, w.y * 34.0 + 1.6 * sw);
  float n = fbm(s + vec2(0.35 * vnoise(s * 0.45 + uT * 0.10), 0.0));
  float f = n * 5.0;
  float fw = max(fwidth(f), 1e-4);
  float fine = u / px;                           // screen pixels in a 1080-line one
  float refW = fw * min(fine, 1.0);              // fw as a 1080-line frame has it
  float lw = abs(fract(f) - 0.5) / fw;           // screen pixels to the strand's middle
  float wide = mix(1.7, 0.45, smoothstep(-0.5, 1.4, lz));   // near strands thick, far ones thin
  float hw = (wide + 0.5) * fine, soft = 0.5 * max(fine, 1.0);
  float line = 1.0 - smoothstep(hw - soft, hw + soft, lw);
  // strands a coarser frame can't hold apart keep the light they have at 1080 lines
  line = mix(line, min((2.0 * wide + 1.0) * refW, 1.0), smoothstep(0.20, 0.45, fw - refW));
  // too dense to draw near the horizon: melt into their average
  line = mix(line, 0.30, smoothstep(0.22, 0.55, refW));
  float crest = smoothstep(0.45, 0.7, n) * smoothstep(0.42, 0.62, patchN);

  // the light's path on the water
  float path = exp(-abs(p.x - moonX) / (0.10 + 0.34 * max(below, 0.0))) * (0.35 + 0.65 * face);

  // bands of light launched by hits, running in from the horizon
  float band = 0.0;
  for (int i = 0; i < LAUNCH_SLOTS; i++) {
    float age = uLaunchAge[i];
    float at = O_BAND_START - flight(age, 0.9, O_BAND_RATE);
    if (at < -1.6) continue;
    float d = lz - at + 0.25 * (sw - 0.5);       // the swell bends the front
    band += uLaunchAmp[i] * uLaunchShare[i] * (d < 0.0 ? exp(d / 0.05) : exp(-d / 0.30));
  }

  float bright = 0.75 + 1.5 * path + 3.8 * band;
  vec3 water = tint * (0.035 + 0.16 * face * (0.35 + 0.65 * m) + 0.16 * m * smoothstep(0.35, 0.7, n) * uGlow) * bright;
  vec3 foam = mix(tint, lamp, 0.45 * path + 0.3 * band) * line * m * (0.35 + 0.8 * face) * (1.3 + 0.5 * uPhrase) * bright;
  vec3 crests = O_FOAM * line * crest * (0.45 + 1.5 * path + 3.2 * band) * (0.4 + 0.8 * face);
  // strands in the dark water show only where a band passes
  foam += tint * line * (1.0 - m) * (0.05 + 0.55 * band);
  vec3 sea = (water + foam) * mix(0.6, 1.0, layerOn(0)) + crests * layerOn(1);
  sea *= mix(1.0, 0.55, far) * breath;
  sea += lamp * exp(-max(below, 0.0) / 0.03) * (0.12 + 0.5 * glowX);   // the haze line
  return sea;
}

vec3 viewColor(vec2 p) {
  vec3 tint = mix(O_BLUE, O_VIOLET, 0.55 * phrasePick(2.3));
  vec3 lamp = mix(O_AZURE, vec3(0.75, 0.45, 1.0), 0.8 * phrasePick(2.3));
  // where the light stands on the horizon; each phrase moves it
  float moonX = inFrame((phrasePick(6.1) - 0.5) * 1.5 + 0.05 * sin(uT * 0.1), 0.80, 0.17);
  float below = O_HORIZON - p.y;
  float glowX = exp(-abs(p.x - moonX) / 0.55);
  float breath = 0.9 + 0.1 * sin(uT * 0.5);
  // Each half is drawn only where it shows: together they cost twice as much.
  // They overlap by a few pixels, so the strands' fwidth has its neighbours.
  vec3 sky = below < 4.0 * px ? skyAt(p, below, tint, lamp, moonX, glowX, breath) : vec3(0.0);
  vec3 sea = below > -4.0 * px ? seaAt(p, below, tint, lamp, moonX, glowX, breath) : vec3(0.0);
  return mix(sea, sky, smoothstep(px, -px, below)) + lamp * glowX * exp(-abs(below) / 0.05) * 0.25 * uGlow;
}
`;
