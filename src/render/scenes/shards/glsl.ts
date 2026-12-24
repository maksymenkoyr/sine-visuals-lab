// Shards — the GLSL. One instanced primitive (a triangular prism, see
// layout.ts's header) drawn attribute-less: the corner comes from
// gl_VertexID with the same arithmetic as layout.ts's faceOf()/cornerOf(),
// the shard from gl_InstanceID via four vec4 uniform arrays packed by
// packShards(). Plus a star-field ground.
//
// Material: plates lit as solids. A face runs from the deep end of its hue
// (DEEP) at the base to full colour at the tip, so the middle of the cluster,
// where the bases meet, is its dark; one lamp fixed in view space slides over
// the faces as the view turns; the extruded sides are the same hue, darker; and
// what lies behind the cluster's middle fades towards the ground. A thin bright
// rim runs along every edge and flares with a kick. No gloss, texture or
// reflections: the flat poster shapes are the look.
//
// The rim is measured in pixels of a 1080-line picture, so it stays a line at
// any distance (edge distance from barycentrics / quad coordinates through
// fwidth) and as wide on a wall as on a laptop.
//
// Camera: right/up/forward basis plus eye position as uniforms (no shared
// mat4 helper exists — ambience.ts and meshGrid.ts each do this in-shader
// too). FOCAL is a 60° vertical field of view; layout.ts's randomCamera
// distances assume it.

import { MAX_SHARDS, PALETTE } from "./layout.ts";

const FOCAL = 1 / Math.tan((60 * Math.PI) / 180 / 2);
const NEAR = 0.08;
const FAR = 80;
/** Stars per cell of the ground's grid. */
const STAR_SHARE = 0.1;

/** The dark end of each PALETTE colour. Its own hue, not a darker tint: yellow
 *  scaled down goes olive. */
const DEEP: readonly [number, number, number][] = [
  [0.88, 0.4, 0.04],
  [0.5, 0.03, 0.36],
  [0.06, 0.1, 0.6],
  [0.1, 0.3, 0.1],
  [0.72, 0.67, 0.86],
  [0.18, 0.08, 0.54],
  [0.07, 0.01, 0.06],
];

const HASH_GLSL = `
float hash21(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
`;

const vec3Array = (name: string, colours: readonly (readonly number[])[]): string =>
  `const vec3 ${name}[${colours.length}] = vec3[${colours.length}](
${colours.map((c) => `  vec3(${c.map((v) => v.toFixed(3)).join(", ")})`).join(",\n")}
);`;
const PALETTE_GLSL = `${vec3Array("PALETTE", PALETTE)}\n${vec3Array("DEEP", DEEP)}`;

/** Star-field ground: near-black, sparse white points that roll with the
 *  camera (the star arcs in the reference's motion tile). Covers the frame
 *  every tick — previewRenderer.ts says the gallery never clears. */
export function bgFrag(commonUniforms: string, settingsUniforms: string, roomUv: string): string {
  return `#version 300 es
precision highp float;
in vec2 vUv;
${commonUniforms}
${settingsUniforms}
${roomUv}
${HASH_GLSL}
uniform float uRollBg;
uniform float uAspect;
out vec4 outColor;

void main() {
  vec2 r = roomUv(vUv);
  vec2 p = (r - 0.5) * vec2(uAspect, 1.0);
  float c = cos(uRollBg);
  float s = sin(uRollBg);
  p = mat2(c, -s, s, c) * p;
  vec3 col = vec3(0.004, 0.004, 0.012);
  const float CELLS = 24.0;
  vec2 g = p * CELLS;
  vec2 id = floor(g);
  vec2 f = fract(g);
  float h = hash21(id);
  if (h < ${STAR_SHARE.toFixed(3)}) {
    vec2 sp = vec2(hash21(id + 7.1), hash21(id + 3.3));
    // Distance in pixels: p is in room-height units, and this device's
    // uResolution.y pixels cover uViewport.w (the slice's height, GLSL's
    // .w) of the room's height — so one room-height is that many times more.
    float pxPerUnit = uResolution.y / max(uViewport.w, 1e-4);
    float dPx = length(f - sp) / CELLS * pxPerUnit;
    float size = hash21(id + 5.7);
    float radius = mix(0.8, 2.2, size * size * size) * pxPerUnit / 1080.0;
    float b = mix(0.25, 0.9, hash21(id + 9.9));
    col += b * (1.0 - smoothstep(radius, radius + 0.9, dPx));
  }
  outColor = vec4(col, 1.0);
}
`;
}

/** The prism vertex shader. */
export function prismVert(commonUniforms: string, settingsUniforms: string): string {
  return `#version 300 es
precision highp float;
${commonUniforms}
${settingsUniforms}
${PALETTE_GLSL}
uniform vec4 uShardA[${MAX_SHARDS}]; // centre xyz, length (extended)
uniform vec4 uShardB[${MAX_SHARDS}]; // axis xyz, width
uniform vec4 uShardC[${MAX_SHARDS}]; // normal xyz, thickness
uniform vec4 uShardD[${MAX_SHARDS}]; // colour index, taper, grow, kind
uniform vec3 uCamPos;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform vec3 uCamFwd;
uniform float uAspect;
uniform float uCamDist;
out vec3 vBary;          // cap: barycentric; side: (along edge, across thickness, 0)
out float vAlong;        // 0 at the base of the triangle, 1 at the tip
out float vBehind;       // how far behind the cluster's middle
flat out vec3 vColour;
flat out vec3 vDeep;
flat out float vFace;    // 0 cap, 1 side
flat out float vShade;
flat out float vKind;

#define FOCAL ${FOCAL.toFixed(6)}
#define NEAR ${NEAR.toFixed(3)}
#define FAR ${FAR.toFixed(1)}

vec2 cornerUv(int corner, float L, float W, float taper) {
  if (corner == 0) return vec2(-0.5 * L, -0.5 * W);
  if (corner == 1) return vec2(-0.5 * L, 0.5 * W);
  return vec2(0.5 * L, taper * 0.5 * W);
}

void main() {
  int vid = gl_VertexID;
  int inst = gl_InstanceID;
  vec4 A = uShardA[inst];
  vec4 B = uShardB[inst];
  vec4 C = uShardC[inst];
  vec4 D = uShardD[inst];
  vec3 centre = A.xyz;
  float L = A.w;
  vec3 axis = B.xyz;
  float W = B.w;
  vec3 nrm = C.xyz;
  float T = C.w * uEdge;
  float taper = D.y;
  vec3 across = cross(nrm, axis);

  // Same arithmetic as layout.ts faceOf()/cornerOf().
  int face;
  int corner;
  float side;
  int cA = 0;
  int cB = 1;
  if (vid < 3) {
    face = 0;
    corner = vid;
    side = 1.0;
  } else if (vid < 6) {
    face = 1;
    corner = 2 - (vid - 3);
    side = -1.0;
  } else {
    int k = (vid - 6) / 6;
    int s = (vid - 6) - k * 6;
    face = 2 + k;
    cA = k;
    cB = (k + 1) - ((k + 1) / 3) * 3;
    corner = (s == 0 || s == 3 || s == 5) ? cA : cB;
    side = (s == 0 || s == 1 || s == 3) ? 1.0 : -1.0;
  }
  vec2 uv = cornerUv(corner, L, W, taper);
  vec3 world = centre + axis * uv.x + across * uv.y + nrm * (side * 0.5 * T);

  vec3 fn;
  if (face < 2) {
    fn = nrm * side;
    vBary = corner == 0 ? vec3(1.0, 0.0, 0.0) : (corner == 1 ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0));
  } else {
    vec2 ea = cornerUv(cA, L, W, taper);
    vec2 eb = cornerUv(cB, L, W, taper);
    vec2 e = eb - ea;
    vec2 out2 = vec2(e.y, -e.x);
    vec2 centroid2 = (cornerUv(0, L, W, taper) + cornerUv(1, L, W, taper) + cornerUv(2, L, W, taper)) / 3.0;
    if (dot(out2, (ea + eb) * 0.5 - centroid2) < 0.0) out2 = -out2;
    fn = normalize(axis * out2.x + across * out2.y);
    vBary = vec3(corner == cA ? 0.0 : 1.0, side > 0.0 ? 0.0 : 1.0, 0.0);
  }
  vFace = face < 2 ? 0.0 : 1.0;
  vAlong = clamp((uv.x + 0.5 * L) / max(L, 1e-4), 0.0, 1.0);

  vec3 rel = world - uCamPos;
  vec3 view = vec3(dot(rel, uCamRight), dot(rel, uCamUp), dot(rel, uCamFwd));
  vec3 fnView = vec3(dot(fn, uCamRight), dot(fn, uCamUp), dot(fn, uCamFwd));
  // One lamp above-left of the camera, on its side of the scene.
  vec3 lightDir = normalize(vec3(-0.45, 0.65, -0.62));
  float lam = max(0.0, dot(fnView, lightDir));
  vShade = lam;
  vBehind = view.z - uCamDist;
  vColour = PALETTE[int(D.x + 0.5)];
  vDeep = DEEP[int(D.x + 0.5)];
  vKind = D.w;

  float zc = (view.z * (FAR + NEAR) - 2.0 * FAR * NEAR) / (FAR - NEAR);
  vec4 clip = vec4(view.x * FOCAL / uAspect, view.y * FOCAL, zc, view.z);
  // uAspect is the whole room's, so this projects the room; crop it to this
  // device's slice (meshGrid.ts's remap). The identity at the full viewport.
  vec2 uv01 = (clip.xy / clip.w) * 0.5 + 0.5;
  uv01 = (uv01 - uViewport.xy) / uViewport.zw;
  clip.xy = (uv01 * 2.0 - 1.0) * clip.w;
  gl_Position = clip;
}
`;
}

/** The prism fragment shader: graded faces, darker sides, pixel-measured rim. */
export function prismFrag(commonUniforms: string, settingsUniforms: string): string {
  return `#version 300 es
precision highp float;
${commonUniforms}
${settingsUniforms}
in vec3 vBary;
in float vAlong;
in float vBehind;
flat in vec3 vColour;
flat in vec3 vDeep;
flat in float vFace;
flat in float vShade;
flat in float vKind;
uniform float uPush;
uniform float uWarmth;
out vec4 outColor;

void main() {
  vec3 fw = fwidth(vBary) + 1e-5;
  float dPx;
  if (vFace < 0.5) {
    vec3 d = vBary / fw;
    dPx = min(d.x, min(d.y, d.z));
  } else {
    dPx = min(min(vBary.x / fw.x, (1.0 - vBary.x) / fw.x), min(vBary.y / fw.y, (1.0 - vBary.y) / fw.y));
  }
  float rimPx = uRim * uResolution.y / max(uViewport.w, 1e-4) / 1080.0;
  float rim = step(0.01, uRim) * (1.0 - smoothstep(0.0, max(rimPx, 0.6), dPx));
  bool blade = vKind > 0.5 && vKind < 1.5;
  bool backdrop = vKind > 2.5;
  vec3 col;
  if (vFace < 0.5) {
    col = mix(vDeep, vColour * 1.08, smoothstep(0.0, 0.85, vAlong)) * (0.68 + 0.42 * vShade);
  } else {
    // Thin spikes are lit all round: a dark side on one reads as a pole.
    vec3 side = blade ? mix(vDeep, vColour, 0.3 + 0.5 * vAlong) : mix(vDeep, vColour, 0.35);
    col = side * (blade ? 0.6 + 0.4 * vShade : 0.45 + 0.6 * vShade);
  }
  // In its own deep hue, not a darker tint: a dimmed yellow is olive.
  vec3 ember = vDeep * (0.24 + 0.4 * vAlong) * (vFace < 0.5 ? 1.0 : 0.6);
  float lit = smoothstep(0.0, 0.5, uWarmth);
  if (!backdrop) col = mix(ember, col, lit);
  if (!backdrop) col = mix(col, vec3(0.03, 0.02, 0.08), 0.45 * smoothstep(0.0, 1.8, vBehind));
  float rimGain = (vFace < 0.5 ? 0.9 : 0.35) * (0.75 + 0.6 * uPush);
  if (backdrop) rimGain *= 0.3;
  col += rim * rimGain * mix(vec3(1.0), vColour, mix(0.75, 0.35, lit));
  col = min(col, 1.0);
  outColor = vec4(col, 1.0);
}
`;
}
