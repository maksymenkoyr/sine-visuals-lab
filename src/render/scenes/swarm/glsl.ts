// Swarm's two draw programs: the edge quads (one instance per near pair, read
// from the edge buffer swarmSim.ts's collectEdges fills) and the node sprites
// (one instance per particle). Both place a world point on screen the same way
// -- WORLD_TO_PX_GLSL -- and both shade through the same phase ramp, so a
// node always matches the lines meeting at it.
//
// There is no float render target in this repo (chladni.ts's header says why),
// so the tone curve is done in the blend instead: each fragment outputs
// s = 1 - exp(-TONE * c) and the blend is "screen" (ONE, ONE_MINUS_SRC_COLOR),
// and since 1 - prod(1 - s_k) = 1 - exp(-TONE * sum c_k), a pile of overlapping
// lines reaches exactly the soft curve an accumulation buffer would give: the
// dense core goes white, a lone line stays a line.

const TONE = 1.6;

/** The crowd ramp: o = 0 (packed, in the core) white, then magenta, rose,
 *  orange-red and yellow-green at o = 1 (nearly alone, the rim's loosest
 *  tips). Measured on the reference: lit area 83-94 % rose/magenta (300-330
 *  deg), the rim's inner row the bluer magenta, its outer row orange-red.
 *  `uColours` fades it toward white. (Named phaseRamp for the shaders that
 *  call it; colour stopped following phase once it followed crowding.) */
const RAMP_GLSL = `
uniform float uColours;
vec3 phaseRamp(float o) {
  vec3 white = vec3(1.0);
  vec3 magenta = vec3(0.878, 0.251, 0.816);
  vec3 rose = vec3(0.941, 0.251, 0.541);
  vec3 ember = vec3(1.0, 0.353, 0.125);
  vec3 lime = vec3(0.722, 0.878, 0.251);
  float t = clamp(o, 0.0, 1.0);
  vec3 c = mix(white, magenta, smoothstep(0.0, 0.25, t));
  c = mix(c, rose, smoothstep(0.25, 0.42, t));
  c = mix(c, ember, smoothstep(0.42, 0.6, t));
  c = mix(c, lime, smoothstep(0.72, 0.92, t));
  return mix(white, c, uColours);
}`;

/** How many steps of the hit's pulse the shaders look back over. */
export const PULSE_STEPS = 32;

// World (the sim's pixel-like units, origin at the swarm's centroid once
// uCentre is subtracted) to device pixels. uRoomPx is the whole room's pixel
// size and uVpOrigin the device viewport's corner in it, so a Panorama slice
// draws its own part of one swarm; at the full viewport they are the canvas
// size and (0, 0).
const WORLD_TO_PX_GLSL = `
uniform vec2 uRes;
uniform vec2 uRoomPx;
uniform vec2 uVpOrigin;
uniform vec2 uCentre;
uniform float uScale;
vec2 worldToPx(vec2 w) {
  return uRoomPx * 0.5 + (w - uCentre) * uScale - uVpOrigin;
}
// The hit's pulse leaves the centre and runs out through the net. Part of it
// lands everywhere at once, or the hit reads as late.
uniform float uPulse[${PULSE_STEPS}];
uniform float uWaveStep;
float waveAt(vec2 w) {
  float back = min(length(w - uCentre) / uWaveStep, ${(PULSE_STEPS - 1.001).toFixed(3)});
  int i = int(back);
  return max(0.7 * uPulse[0], mix(uPulse[i], uPulse[i + 1], back - float(i)));
}
vec4 pxToClip(vec2 px) {
  return vec4(px / uRes * 2.0 - 1.0, 0.0, 1.0);
}`;

// Depth 0 (far) to 1 (near): how thick a line or dot is, and how bright.
const DEPTH_GLSL = `
float depthSize(float d) { return mix(0.7, 4.2, d); }
float depthLight(float d) { return mix(0.5, 2.0, d); }`;

export const EDGE_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aSeg;
layout(location = 1) in vec4 aCol;
uniform float uHalfW;
${DEPTH_GLSL}
${WORLD_TO_PX_GLSL}
out float vAcross;
out float vAlong;
out float vHalfW;
out vec3 vCol;
const vec2 CORNER[6] = vec2[6](
  vec2(0.0, -1.0), vec2(1.0, -1.0), vec2(0.0, 1.0),
  vec2(0.0, 1.0), vec2(1.0, -1.0), vec2(1.0, 1.0));
void main() {
  vec2 c = CORNER[gl_VertexID];
  vec2 p0 = worldToPx(aSeg.xy);
  vec2 p1 = worldToPx(aSeg.zw);
  vec2 d = p1 - p0;
  float len = max(length(d), 1e-4);
  d /= len;
  vec2 n = vec2(-d.y, d.x);
  vHalfW = max(0.5, uHalfW * depthSize(aCol.w));
  float reach = vHalfW + 1.0;
  vec2 px = mix(p0, p1, c.x) + n * c.y * reach;
  vAcross = c.y * reach;
  vAlong = c.x;
  vCol = vec3(aCol.xy, aCol.z * depthLight(aCol.w) * (1.0 + waveAt(mix(aSeg.xy, aSeg.zw, c.x))));
  gl_Position = pxToClip(px);
}`;

export const EDGE_FRAG = `#version 300 es
precision highp float;
uniform float uGain;
${RAMP_GLSL}
in float vAcross;
in float vAlong;
in float vHalfW;
in vec3 vCol;
out vec4 outColor;
void main() {
  // One pixel of feather: the context has no MSAA.
  float cov = clamp(vHalfW + 0.5 - abs(vAcross), 0.0, 1.0);
  vec3 c = phaseRamp(mix(vCol.x, vCol.y, vAlong)) * (vCol.z * uGain * cov);
  outColor = vec4(1.0 - exp(-${TONE.toFixed(2)} * c), 1.0);
}`;

export const NODE_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aNode;
uniform float uRadius;
${DEPTH_GLSL}
${WORLD_TO_PX_GLSL}
out vec2 vLocal;
out float vO;
out float vRadius;
out float vLight;
const vec2 CORNER[6] = vec2[6](
  vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(-1.0, 1.0),
  vec2(-1.0, 1.0), vec2(1.0, -1.0), vec2(1.0, 1.0));
void main() {
  vec2 c = CORNER[gl_VertexID];
  vRadius = max(1.0, uRadius * depthSize(aNode.w));
  vLight = depthLight(aNode.w) * (1.0 + waveAt(aNode.xy));
  float reach = vRadius + 1.0;
  vec2 px = worldToPx(aNode.xy) + c * reach;
  vLocal = c * reach;
  vO = aNode.z;
  gl_Position = pxToClip(px);
}`;

export const NODE_FRAG = `#version 300 es
precision highp float;
uniform float uNodeGain;
${RAMP_GLSL}
in vec2 vLocal;
in float vO;
in float vRadius;
in float vLight;
out vec4 outColor;
void main() {
  float d = length(vLocal);
  float a = 1.0 - smoothstep(0.0, vRadius + 1.0, d);
  vec3 c = phaseRamp(vO) * (uNodeGain * vLight * a * a);
  outColor = vec4(1.0 - exp(-${TONE.toFixed(2)} * c), 1.0);
}`;
