/**
 * How a photo is drawn (index.ts has what moves it). It hangs in front of the
 * eye as a sheet that bulges where the picture is near (photoRelief.ts), and
 * each point on screen looks along its own ray for the place it meets that
 * sheet. So a turn, a step to the side and a push towards it all move the near
 * parts further than the far ones, with no case of its own for any of them.
 *
 * Lengths are in screen heights, with the middle of the screen at 0.
 */
export const PHOTO_FRAG = `
uniform sampler2D uPhoto;
uniform sampler2D uRelief;
uniform sampler2D uPhotoFrom;
uniform sampler2D uReliefFrom;
uniform vec4 uSheet;      // the photo's width and height on screen, its shift. A width below 0 shows it as a mirror would
uniform vec4 uSheetFrom;
uniform vec2 uWholeOf;    // 1 where the photo is shown whole: now, before
uniform float uArrived;   // 0 the photo before, 1 this one
uniform vec4 uEye;        // turn, tilt, distance, height of the bulge
uniform float uReach;     // the distance at which a sheet has its own size
uniform vec2 uHit;        // light, colour split

const float SPREAD = 2.39996;

float brightness(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

// A photo that fills the screen goes on as its mirror image past its edges.
vec2 mirrored(vec2 uv) { return 1.0 - abs(1.0 - mod(uv, 2.0)); }

// How far the sheet stands out at a place. A photo shown whole lies flat along
// its edges, or its frame would come out wavy.
float bulge(vec2 uv, float whole, sampler2D relief) {
  if (whole < 0.5) return texture(relief, mirrored(uv)).r - 0.5;
  vec2 in01 = smoothstep(0.0, 0.16, uv) * smoothstep(0.0, 0.16, 1.0 - uv);
  return texture(relief, uv).r * in01.x * in01.y;
}

vec2 meet(vec2 p, vec4 sheet, float whole, sampler2D relief) {
  float cy = cos(uEye.x), sy = sin(uEye.x), cx = cos(uEye.y), sx = sin(uEye.y);
  // The eye and its ray, seen from the sheet.
  mat3 toSheet = mat3(cy, sy * sx, sy * cx, 0.0, cx, -sx, -sy, cy * sx, cy * cx);
  vec3 eye = toSheet * vec3(0.0, 0.0, uEye.z);
  vec3 ray = toSheet * vec3(p, -uReach);
  float height = 0.0;
  vec2 uv = vec2(0.5);
  for (int i = 0; i < 5; i++) {
    float t = (height - eye.z) / ray.z;
    uv = (eye.xy + ray.xy * t - sheet.zw) / sheet.xy + 0.5;
    height = bulge(uv, whole, relief) * uEye.w;
  }
  return uv;
}

// The photo out of focus. The smaller sizes it is taken from show their
// pixels when stretched this far, so a few looks around each point blend them.
vec3 soft(sampler2D photo, vec2 uv, vec2 sheet, float size) {
  float level = log2(float(textureSize(photo, 0).y) * size / sheet.y);
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 7; i++) {
    float r = sqrt(float(i) / 7.0) * size * 1.4;
    vec2 at = uv + r * vec2(cos(float(i) * SPREAD), sin(float(i) * SPREAD)) / sheet;
    sum += textureLod(photo, mirrored(at), level).rgb;
  }
  return sum / 7.0;
}

vec3 photoAt(vec2 p, sampler2D photo, sampler2D relief, vec4 sheet, float whole, float aspect) {
  vec2 uv = meet(p, sheet, whole, relief);
  vec2 at = whole > 0.5 ? uv : mirrored(uv);

  // Reds go out, blues go in, more so further from the middle.
  vec2 apart = (at - 0.5) * uHit.y * (0.4 + dot(p, p));
  vec4 col = texture(photo, at);
  if (uHit.y > 0.0005) {
    col.r = texture(photo, whole > 0.5 ? at - apart : mirrored(at - apart)).r;
    col.b = texture(photo, whole > 0.5 ? at + apart : mirrored(at + apart)).b;
  }

  // The bulge catches light from the upper left, softly, so it reads as a shape.
  vec2 e = vec2(0.03);
  float rise = bulge(at - e, whole, relief) - bulge(at + e, whole, relief);
  col.rgb *= 1.0 + clamp(rise * uEye.w * 4.0, -0.3, 0.3);

  // Bright places flare: a wide glow round them, and themselves.
  vec3 glow = soft(photo, at, sheet.xy, 0.05);
  float bright = smoothstep(0.35, 0.95, brightness(glow));
  vec3 flare = (glow * 0.75 + palRamp(0.85) * 0.25) * bright * uHit.x;
  col.rgb = 1.0 - (1.0 - col.rgb) * (1.0 - clamp(flare, 0.0, 0.9));

  // Through a picture with holes, a logo say, one sees the palette's ground.
  if (whole < 0.5) return col.rgb + uPalGround * (1.0 - col.a);

  // Shown whole: the sheet in front of its own soft copy, which fills the screen.
  vec2 size = abs(sheet.xy);
  vec2 past = (abs(uv - 0.5) - 0.5) * size;
  float outside = length(max(past, 0.0)) + min(max(past.x, past.y), 0.0);
  float edge = 1.5 / uResolution.y;
  float cover = 1.0 - smoothstep(-edge, edge, outside);
  float shape = size.x / size.y;
  vec2 behind = aspect > shape ? vec2(1.0, shape / aspect) : vec2(aspect / shape, 1.0);
  vec2 back = (vec2(p.x / aspect, p.y) * behind * 0.86 - vec2(uEye.x, -uEye.y) * 0.1) * sign(sheet.xy) + 0.5;
  vec3 far = soft(photo, back, vec2(max(aspect, shape)), 0.16);
  far = mix(vec3(brightness(far)), far, 1.4) * (0.62 + 0.3 * uHit.x);
  far *= 1.0 - 0.55 * exp(-max(outside, 0.0) * 9.0);
  return max(far, 0.0) * (1.0 - cover * col.a) + col.rgb * cover;
}

void main() {
  vec2 room = roomUv(vUv);
  vec2 whole = uResolution / uViewport.zw;
  float aspect = whole.x / whole.y;
  // The top row of a photo is the first one of its texture.
  vec2 p = (vec2(room.x, 1.0 - room.y) - 0.5) * vec2(aspect, 1.0);

  vec3 col = photoAt(p, uPhoto, uRelief, uSheet, uWholeOf.x, aspect);
  if (uArrived < 1.0) col = mix(photoAt(p, uPhotoFrom, uReliefFrom, uSheetFrom, uWholeOf.y, aspect), col, smoothstep(0.0, 1.0, uArrived));
  col = mix(col, palRamp(brightness(col)), uTint);
  outColor = vec4(col, 1.0);
}
`;
