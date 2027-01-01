/**
 * The warm air around Ember's fire: the dye, turned into light, blurred twice
 * in a small target of its own. The first blur is the glow close to the fire,
 * the second one starts from it and reaches across the empty air; glsl.ts
 * mixes the two by the Glow setting. Small because nothing in it is sharp:
 * all five passes together touch fewer pixels than a tenth of the screen's.
 */

import { createProgram, createTargetList, drawFullscreenQuad, type ColorTarget, type GLProgram } from "../../gl.ts";
import { simIoGlsl, type SimFormat } from "../fluidSim.ts";

const ROWS = 96;
/** Tap spacing of the two blurs, in texels. The wide one may skip texels
 *  because what it reads is already smooth. */
const NEAR_STEP = 1.8;
const WIDE_STEP = 5;

const downFrag = (format: SimFormat): string => `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uSrc;
uniform vec2 uTexel;
${simIoGlsl(format)}
void main() {
  float sum = 0.0;
  for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) {
    vec2 d = max(decodeDye(texture(uSrc, vUv + (vec2(x, y) - 1.5) * 0.25 * uTexel)), 0.0);
    // Fresh fuel shines hardest, old smoke hardly at all.
    sum += 1.0 - exp(-(0.18 * d.x + 0.35 * d.y));
  }
  outColor = vec4(sum / 16.0, 0.0, 0.0, 1.0);
}
`;

const BLUR_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uSrc;
uniform vec2 uStep;
void main() {
  float sum = 0.0;
  float total = 0.0;
  for (int i = -6; i <= 6; i++) {
    float w = exp(-float(i * i) / 11.0);
    sum += w * texture(uSrc, vUv + float(i) * uStep).r;
    total += w;
  }
  outColor = vec4(sum / total, 0.0, 0.0, 1.0);
}
`;

export interface Haze {
  /** Blurs `dye` for this frame. Leaves the default framebuffer bound and
   *  texture unit 0 empty; the caller sets its own viewport. */
  update(gl: WebGL2RenderingContext, quadVao: WebGLVertexArrayObject, dye: WebGLTexture | null, aspect: number): void;
  near(): WebGLTexture | null;
  wide(): WebGLTexture | null;
  dispose(gl: WebGL2RenderingContext): void;
}

export function createHaze(gl: WebGL2RenderingContext, format: SimFormat): Haze {
  const down = createProgram(gl, downFrag(format));
  const blur = createProgram(gl, BLUR_FRAG);
  const list = createTargetList();
  let near: ColorTarget | null = null;
  let wide: ColorTarget | null = null;
  let scratch: ColorTarget | null = null;

  const pass = (g: WebGL2RenderingContext, vao: WebGLVertexArrayObject, prog: GLProgram, src: WebGLTexture | null, dst: ColorTarget) => {
    g.bindFramebuffer(g.FRAMEBUFFER, dst.fbo);
    g.viewport(0, 0, dst.w, dst.h);
    g.bindTexture(g.TEXTURE_2D, src);
    prog.setI("uSrc", 0);
    drawFullscreenQuad(g, vao);
  };

  return {
    update(g, vao, dye, aspect) {
      const w = Math.max(8, Math.round(ROWS * aspect));
      if (!near || !wide || !scratch || near.w !== w) {
        list.freeAll(g);
        near = list.add(g, w, ROWS, { label: "ember haze" });
        wide = list.add(g, w, ROWS, { label: "ember haze" });
        scratch = list.add(g, w, ROWS, { label: "ember haze" });
      }
      g.disable(g.BLEND);
      g.activeTexture(g.TEXTURE0);
      down.use();
      down.setV2("uTexel", 1 / w, 1 / ROWS);
      pass(g, vao, down, dye, wide);
      blur.use();
      blur.setV2("uStep", NEAR_STEP / w, 0);
      pass(g, vao, blur, wide.tex, scratch);
      blur.setV2("uStep", 0, NEAR_STEP / ROWS);
      pass(g, vao, blur, scratch.tex, near);
      blur.setV2("uStep", WIDE_STEP / w, 0);
      pass(g, vao, blur, near.tex, scratch);
      blur.setV2("uStep", 0, WIDE_STEP / ROWS);
      pass(g, vao, blur, scratch.tex, wide);
      g.bindTexture(g.TEXTURE_2D, null);
      g.bindFramebuffer(g.FRAMEBUFFER, null);
    },
    near: () => near?.tex ?? null,
    wide: () => wide?.tex ?? null,
    dispose(g) {
      list.freeAll(g);
      near = wide = scratch = null;
      down.dispose();
      blur.dispose();
    },
  };
}
