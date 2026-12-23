// What every Long Play view's fragment shader shares: the per-frame state
// index.ts uploads (launch pool, phrase pulse, flicker mask, strobe), stroke
// and glow helpers sized in screen pixels, and the main() that frames a view
// and lays the shared reactions over it. A view module (in views/) supplies
// only `vec3 viewColor(vec2 p)` plus two consts, FLASH_W and STROBE_W — how
// much of the shared onset flash and strobe that view takes, from what the
// reference measured per view.
//
// Coordinates: `p` is centred, in half-heights (the unit report.md's
// "Picture, measured" uses — r = 1 is the top edge), so a measured radius or
// size goes into a view as is. A measured stroke (1.9 px) or glow e-fold (9 px)
// is written in pixels of a 1080-line frame: `u` is that pixel, a length in
// half-heights, so strokes and glows keep their size on a 4K wall, on the low
// quality tier and in a small tile. `px` is the screen's own pixel, for antialiasing and for
// the least width a line may have.

import { LAUNCH_SLOTS } from "./launches.ts";

export const LONGPLAY_UNIFORMS_GLSL = `
uniform float uT;                       // speed-integrated time, seconds
uniform float uLaunchAge[${LAUNCH_SLOTS}];  // speed-scaled seconds since each launch (large = empty)
uniform float uLaunchAmp[${LAUNCH_SLOTS}];  // that launch's strength 0..1.5
uniform float uLaunchShare[${LAUNCH_SLOTS}]; // its share of the light: only the newest runs at full, or a fast song fills the frame with equals
uniform float uLaunchSeed[${LAUNCH_SLOTS}]; // a random 0..1 drawn at that launch
uniform float uPhrase;                  // decaying pulse at each phrase start (16-beat count)
uniform float uPhraseN;                 // phrase starts so far
uniform float uPhraseAge;               // speed-scaled seconds since the last phrase start
uniform float uPhraseSec;               // the same in real seconds: a glide must end before the next phrase at any Speed
uniform float uFlickMask;               // 4-bit mask of layers blinked off this hold
uniform float uStrobe;                  // 0..1 strobe flash, already scaled by Flicker
`;

const LONGPLAY_COMMON_GLSL = `
#define PI 3.14159265
#define LAUNCH_SLOTS ${LAUNCH_SLOTS}
float px; // one screen pixel in half-heights, set in main()
float u;  // one pixel of a 1080-line frame, in half-heights

float hash11(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float hash21(vec2 q) { return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 q) {
  vec2 i = floor(q), f = fract(q);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), u.x),
             mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), u.x), u.y);
}

// How far a launch has flown by its age: thrown out, then coasting. The throw
// is what the eye takes for the hit; a steady flight reads as one more thing
// that moves.
float flight(float age, float thrown, float coast) {
  return thrown * (1.0 - exp(-age / 0.09)) + coast * age;
}

// A random 0..1 for this phrase, gliding there from the last one's.
float phrasePick(float salt) {
  return mix(hash11((uPhraseN - 1.0) * 1.37 + salt), hash11(uPhraseN * 1.37 + salt),
             smoothstep(0.0, 1.3, uPhraseSec));
}

// A place across the frame, \`most\` at the furthest, drawn in on a narrow frame
// so that something \`size\` in radius stays inside it.
float inFrame(float x, float most, float size) {
  return x * min(1.0, (uResolution.x / uResolution.y - size) / most);
}

// Flash's reading times Flash. Two strong sources on one wire read up to 4: past
// 1 it levels off, so a hit neither throws the shapes off the frame nor bleaches it.
float flashHit() {
  float d = flashDrive(uBeatPulse);
  return uFlash * (d > 1.0 ? 1.0 + 0.3 * (1.0 - exp((1.0 - d) / 0.3)) : d);
}

float fbm(vec2 q) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * vnoise(q);
    q = q * 2.03 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return s;
}

// A stroke of \`widthPx\` 1080-line pixels along the zero set of a distance d,
// a screen pixel wide at the least.
float stroke(float d, float widthPx) {
  float hw = 0.5 * max(widthPx * u, min(widthPx, 1.0) * px);
  return 1.0 - smoothstep(hw - px, hw + px, abs(d));
}
// An exponential glow whose e-fold is \`efoldPx\` 1080-line pixels.
float glow(float d, float efoldPx) {
  return exp(-abs(d) / (efoldPx * u));
}
// The neon halo Glow sets: a tight falloff on the stroke, and a wide one that
// lights the space around it.
float halo(float d, float nearPx) {
  return (0.55 * glow(d, nearPx) + 0.20 * glow(d, 45.0)) * uGlow;
}
// Distance to an axis-aligned square outline of half-size h (Chebyshev).
float sqDist(vec2 p, float h) { return max(abs(p.x), abs(p.y)) - h; }

// Layer k (0..3) dips to a quarter this hold when its bit is set; Flicker has
// already decided how many bits are set (index.ts). Not to nothing: the picture
// has to survive every layer dipping at once.
float layerOn(int k) {
  return mod(floor(uFlickMask / pow(2.0, float(k))), 2.0) > 0.5 ? 0.25 : 1.0;
}
`;

/** A whole fragment body for one view: common helpers, the view, main(). */
export function viewFragBody(viewGlsl: string): string {
  return `${LONGPLAY_COMMON_GLSL}
${viewGlsl}
void main() {
  vec2 uv = roomUv(vUv) - 0.5;
  uv.x *= uResolution.x / uResolution.y;
  vec2 p = uv * 2.0;
  px = 2.0 / uResolution.y;
  u = 2.0 / 1080.0;
  vec3 c = viewColor(p);
  float flash = flashHit() * FLASH_W;
  c *= 1.0 + 3.0 * flash;
  c += c * uStrobe * STROBE_W * 2.0;
  c = 1.0 - exp(-c * 1.15);
  // half a step of noise hides the 8-bit steps in the dark gradients; black stays black
  outColor = vec4(c + (hash21(gl_FragCoord.xy * 0.37) - 0.5) / 255.0, 1.0);
}
`;
}
