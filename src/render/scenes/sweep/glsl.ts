// Sweep's fragment shader body (index.ts splices it into
// createFullscreenScene). Per pixel and per body, every copy is composited
// front to back — the head first, then older copies behind it — until the
// pixel is covered (transmittance under COVERED) or the copies run out. A
// copy is the shape (shapeSdf) placed at its path point, scaled and turned
// there; its edge softness and fade grow with its age down the stack, its
// fill colour comes off the palette (pal5, or the room's inks) by its age
// and, on lined copies behind the head, its depth inside the shape (RIM), and
// its outline is
// drawn on top in one of stack.ts's OUTLINE_STYLES. Pixels outside a body's
// bounding box (stack.ts's stackBounds, sent per frame) skip it. A copy's
// shape is a place on the cyclic SHAPES list (stack.ts's Shape drift and
// Morph): between two shapes, their distance fields are blended by a
// smoothstep, so each shape holds a moment before the next takes over.
//
// Outlines thin with the stripe they sit in. Copies bunch up at the tail and
// where a body's side runs along its path; a line of fixed width covers the
// fill there and aliases into moiré. So on an edge the copy in front is
// measured too, and the line takes at most LINE_SHARE of the gap between the
// two, and goes out before the gap is a few pixels.
//
// Bodies are layers (stack.ts's BODIES): small, lead, partner, giant,
// ground, front to back, each painted over the next. Only two alone, a pair,
// print like ink where they cross: the reel's overlaps measure as multiply,
// darker than either colour (docs/scenes/sweep.md, Measurements).
//
// Everything about the frame comes in one packed vec4 array, `uSw`, whose
// slots are stack.ts's `SW` table; the #defines below are generated from it
// so the two cannot drift apart.
import { NOISE_HASH_GLSL, NOISE_MASK } from "../../noiseHash.ts";
import { GIANT, LIGHT, MAX_COPIES, OUTLINE_STYLES, ROOM_INK, ROOM_PAPER, SHAPE_REACH, SHAPES, SW } from "./stack.ts";

const COVERED = 0.004;

/** Most of a stripe its line may take. */
const LINE_SHARE = 0.3;

/** How far the colour runs on from a lined copy's edge to its middle. */
const RIM = 0.45;

const SW_DEFINES = Object.entries(SW)
  .map(([k, v]) => `#define SW_${k} ${v}`)
  .join("\n");

const shape = (name: (typeof SHAPES)[number]) => SHAPES.indexOf(name);
const style = (name: (typeof OUTLINE_STYLES)[number]) => OUTLINE_STYLES.indexOf(name);

export const SWEEP_UNIFORMS_GLSL = `uniform vec4 uSw[${SW.LEN}];`;

export const SWEEP_FRAG_BODY = `
${SW_DEFINES}

mat2 turn2(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, s, -s, c);
}

float smoothUnion(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

float roundBox(vec2 q, vec2 halfSize, float r) {
  vec2 e = abs(q) - halfSize + r;
  return length(max(e, 0.0)) + min(max(e.x, e.y), 0.0) - r;
}

// Pointy-top hexagon of circumradius 1 as three slabs (edge normals at 0,
// 60 and 120 degrees) — exact inside, slightly rounded past the corners,
// which only softens the outline there.
float hexagon(vec2 q) {
  vec2 n1 = vec2(0.5, 0.8660254);
  vec2 n2 = vec2(-0.5, 0.8660254);
  return max(abs(q.x), max(abs(dot(q, n1)), abs(dot(q, n2)))) - 0.8660254;
}

// q in the shape's own unit space, already divided by Stretch along x.
// Every shape fits inside SHAPE_REACH (${SHAPE_REACH.toFixed(2)}) of its centre.
float shapeSdf(vec2 q, int shape) {
  if (shape == ${shape("Disc")}) return length(q) - 1.0;
  if (shape == ${shape("Box")}) return roundBox(q, vec2(0.6, 1.0), 0.12);
  if (shape == ${shape("Cube")}) return hexagon(q);
  if (shape == ${shape("Drop")}) {
    // A round body with a narrow tip toward +y.
    return smoothUnion(length(q - vec2(0.0, -0.25)) - 0.68, length(q - vec2(0.0, 0.72)) - 0.16, 0.55);
  }
  // Blob: two lobes melted together, the reel's first piece.
  return smoothUnion(length(q - vec2(-0.22, -0.3)) - 0.62, length(q - vec2(0.3, 0.36)) - 0.5, 0.35);
}

// Cube faces for a pointy-top hexagon: the top rhombus above the lines
// y = ±x·tan 30°, the left one below it on the left, the right one the
// rest. Comparisons rather than atan — this runs per copy per pixel.
float cubeFace(vec2 q) {
  if (q.y > 0.57735 * abs(q.x)) return 1.08;
  if (q.x < 0.0) return 0.88;
  return 0.72;
}

vec3 pal5(float t) {
  float x = fract(t) * 5.0;
  int i = int(floor(x));
  float f = smoothstep(0.0, 1.0, x - float(i));
  return mix(uSw[SW_PAL + i].rgb, uSw[SW_PAL + (i + 1) % 5].rgb, f);
}

// The room palette's inks, read the same cyclic way.
vec3 roomPal(float t) {
  float x = fract(t) * 4.0;
  int i = int(floor(x));
  float f = smoothstep(0.0, 1.0, x - float(i));
  return mix(uPalInk[i], uPalInk[(i + 1) % 4], f);
}

// The Ground choices made from the room palette's roles, on stack.ts's
// roomGround scale. Its inks are all readable on black, so the Song grounds
// take only a part of one: the bodies drawn in them have to stay brighter.
vec3 roomGround(float at) {
  if (at < ${((ROOM_PAPER + ROOM_INK) / 2).toFixed(1)}) return mix(palRamp(1.0), vec3(${LIGHT.join(", ")}), 0.7);
  if (at < ${(ROOM_INK / 2).toFixed(1)}) return palRamp(0.06);
  vec3 middling = mix(uPalGround, uPalInk[0], 0.3);
  vec3 loud = mix(uPalGround, uPalInk[2], 0.4);
  return mix(mix(uPalGround, middling, min(at, 1.0)), loud, max(at - 1.0, 0.0));
}

vec2 bezierAt(int j, float s) {
  vec4 a = uSw[SW_STACK0 + j * 4];
  vec4 b = uSw[SW_STACK0 + j * 4 + 1];
  float u = 1.0 - s;
  return u * u * u * a.xy + 3.0 * u * u * s * a.zw + 3.0 * u * s * s * b.xy + s * s * s * b.zw;
}

${NOISE_HASH_GLSL}

// Copy k's own distance field in half-heights, kept true under a Stretch
// squeeze; also its scale, its place in shape space and how much of it is Cube.
struct Copy {
  float d;
  float sc;
  vec2 q;
  float cubeW;
};

Copy copyAt(vec2 p, int j, float s) {
  vec4 xf = uSw[SW_STACK0 + j * 4 + 2];
  vec4 shapeC = uSw[SW_SHAPE];
  float stretch = max(uSw[SW_LOOK2].y, 0.05);
  Copy c;
  c.sc = xf.x * exp2(xf.y * s);
  vec2 q = turn2(-xf.z) * (p - bezierAt(j, s)) / c.sc;
  c.q = vec2(q.x / stretch, q.y);
  float sx = (j == ${GIANT} ? shapeC.y : shapeC.x) + shapeC.z * (s - uSw[SW_PAL + j].w);
  float sfl = floor(sx);
  int sa = int(mod(sfl, ${SHAPES.length.toFixed(1)}) + 0.5) % ${SHAPES.length};
  int sb = (sa + 1) % ${SHAPES.length};
  float sf = smoothstep(0.0, 1.0, sx - sfl);
  c.d = shapeSdf(c.q, sa);
  if (sf > 0.0) c.d = mix(c.d, shapeSdf(c.q, sb), sf);
  c.d *= min(stretch, 1.0) * c.sc;
  c.cubeW = (sa == ${shape("Cube")} ? 1.0 - sf : 0.0) + (sb == ${shape("Cube")} ? sf : 0.0);
  return c;
}

// One body at p: colour (premultiplied) and what is left to see behind it.
vec4 body(int j, vec2 p, float px) {
  vec4 box = uSw[SW_BOX0 + j];
  if (p.x < box.x || p.y < box.y || p.x > box.z || p.y > box.w) return vec4(0.0, 0.0, 0.0, 1.0);
  bool room = uSw[SW_LOOK2].z > 0.5;
  vec3 accent = room ? uPalAccent : uSw[SW_HEAD].rgb;
  vec3 ink = room ? palRamp(0.06) : uSw[SW_INK].rgb;
  int outlineStyle = int(uSw[SW_INK].a + 0.5);
  const vec3 light = vec3(${LIGHT.join(", ")});
  vec4 look = uSw[SW_LOOK];
  float outlineW = look.x;
  float blurMax = look.y;
  float fade = look.z;
  float bands = look.w;
  float headBlur = uSw[SW_LOOK2].x;
  float stretch = max(uSw[SW_LOOK2].y, 0.05);
  // Without lines the fills are flat bands, head included: no turn toward
  // the middle, no accent.
  float lined = smoothstep(0.0, 0.004, outlineW);
  float rim = ${RIM} * lined;
  vec4 xf = uSw[SW_STACK0 + j * 4 + 2];
  vec4 st = uSw[SW_STACK0 + j * 4 + 3];
  // Fewer copies on weaker presets; blur and outlines keep the look.
  int n = int(clamp(floor(xf.w * mix(0.5, 1.0, uDetail) + 0.5), 2.0, ${MAX_COPIES.toFixed(1)}));

  vec3 acc = vec3(0.0);
  float T = 1.0;
  // The most one copy's boundary can differ from the next one's (stack.ts's
  // boundarySpeed over the copy spacing), and the widest any copy reaches
  // past its own edge (blur and outline). A pixel at distance d outside a
  // copy can't be touched by the next (d - margin) / stride copies, so the
  // loop jumps them — most of the frame around a dense stack would otherwise
  // walk every copy.
  float stride = st.w * abs(st.y - st.x) / float(n - 1);
  float margin = blurMax + 1.2 * outlineW + 2.0 * px;
  int k = 0;
  // The last copy measured, usually the one in front of this one.
  int lastK = -2;
  float lastD = 0.0;
  for (int it = 0; it < ${MAX_COPIES}; it++) {
    if (k >= n || T < ${COVERED}) break;
    float age = float(k) / float(n - 1);
    float s = mix(st.y, st.x, age);
    float soft = max(px, blurMax * mix(age * sqrt(age), 1.0, headBlur));
    float r = xf.x * exp2(xf.y * s) * ${SHAPE_REACH.toFixed(2)} * max(stretch, 1.0) + 2.0 * soft + 1.6 * outlineW;
    float outside = length(p - bezierAt(j, s)) - r;
    if (outside > 0.0) {
      k += max(1, int(outside / max(stride, 1e-5)));
      continue;
    }
    Copy c = copyAt(p, j, s);
    float d = c.d;
    int frontK = lastK;
    float frontD = lastD;
    lastK = k;
    lastD = d;
    if (d > margin) {
      k += max(1, int((d - margin) / max(stride, 1e-5)));
      continue;
    }

    float t = st.z + uSw[SW_HEAD].w + age * bands + (k == 0 ? 0.0 : rim * sqrt(clamp(-d / c.sc, 0.0, 1.0)));
    vec3 col = room ? roomPal(t) : pal5(t);
    if (k == 0 && j == 0) col = mix(col, accent, lined);
    if (c.cubeW > 0.0) col *= mix(1.0, cubeFace(c.q), c.cubeW * (1.0 - headBlur));

    float a = (1.0 - smoothstep(-soft, soft, d)) * (1.0 - fade * age);
    vec3 pre = col * a;

    // Lines, on sharp copies only.
    if (outlineW > 0.0 && abs(d) < 1.2 * outlineW + 2.0 * px) {
      float keep = (1.0 - smoothstep(px, 4.0 * px, soft)) * (1.0 - 0.5 * fade * age);
      float lineW = outlineW;
      if (k > 0) {
        if (frontK != k - 1) frontD = copyAt(p, j, mix(st.y, st.x, float(k - 1) / float(n - 1))).d;
        float gap = abs(frontD - d);
        lineW = min(outlineW, ${LINE_SHARE} * gap);
        keep *= smoothstep(2.0 * px, 6.0 * px, gap);
      }
      float hw = 0.5 * lineW;
      if (outlineStyle == ${style("Bevel")}) {
        // A light band just outside the dark edge (Lilac's contour piece:
        // white highlight, then the dark line, then the fill).
        float hl = keep * smoothstep(hw - px, hw, d) * (1.0 - smoothstep(2.2 * hw, 2.2 * hw + px, d));
        pre = pre * (1.0 - hl) + light * hl;
        a = a * (1.0 - hl) + hl;
      }
      float o = keep * (1.0 - smoothstep(hw, hw + px, abs(d)));
      vec3 oc = ink;
      if (outlineStyle == ${style("Alternate")} && (k - (k / 2) * 2) == 1) oc = light;
      else if (outlineStyle == ${style("Palette")}) oc = (room ? roomPal(t + 0.5) : pal5(t + 0.5)) * 0.7;
      pre = pre * (1.0 - o) + oc * o;
      a = a * (1.0 - o) + o;
    }

    acc += T * pre;
    T *= 1.0 - a;
    k++;
  }
  return vec4(acc, T);
}

void main() {
  vec2 uv = roomUv(vUv);
  vec2 p = (uv - 0.5) * 2.0;
  p.x *= uResolution.x / max(uResolution.y, 1.0);
  float px = 2.0 / max(uResolution.y, 1.0);

  vec4 g = uSw[SW_GROUND];
  vec3 ground = uSw[SW_LOOK2].z > 0.5 ? roomGround(uSw[SW_LOOK2].w) : g.rgb;
  int bodies = int(g.w + 0.5);

  vec4 small = bodies > 3 ? body(3, p, px) : vec4(0.0, 0.0, 0.0, 1.0);
  vec3 outc = small.rgb;
  float T = small.a;
  if (T > ${COVERED}) {
    vec4 lead = body(0, p, px);
    vec4 partner = bodies > 1 ? body(1, p, px) : vec4(0.0, 0.0, 0.0, 1.0);
    if (bodies == 2) lead.rgb *= partner.a + partner.rgb;
    outc += T * (lead.rgb + lead.a * partner.rgb);
    T *= lead.a * partner.a;
  }
  if (T > ${COVERED} && bodies > ${GIANT}) {
    vec4 giant = body(${GIANT}, p, px);
    outc += T * giant.rgb;
    T *= giant.a;
  }
  outc += T * ground;
  // Half a code value of dither so long gradients don't band.
  outc += (hashCell(floor(gl_FragCoord.xy), ${NOISE_MASK}, 7u) - 0.5) / 255.0;
  outColor = vec4(clamp(outc, 0.0, 1.0), 1.0);
}
`;
