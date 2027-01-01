import type { GLProgram } from "./gl.ts";
import { NOISE_MASK, NOISE_PERIOD } from "./noiseHash.ts";

// hashCell's values (noiseHash.ts) worked out once and kept in a texture, for a
// scene whose value noise is most of its frame. A texel holds a cell's four
// corners, so a noise() call is one texelFetch where it was four hashes.
//
// The picture is the same to the last bit: hashCell returns 24 bits, a 32-bit
// float holds them exactly, texelFetch never blends two texels, and the
// lattice repeats every NOISE_PERIOD cells, so the table is the whole of it.
//
// Only for seed 0 and the shared period. A scene that hashes with other seeds,
// or a finer lattice, stays with hashCell.

export const NOISE_CELLS_GLSL = `
precision highp int;
uniform highp sampler2D uNoiseCells;

// hashCell at the cell, the one to its right, the one above, and the one above
// that to the right.
vec4 cellCorners(vec2 cell) {
  return texelFetch(uNoiseCells, ivec2(cell) & ivec2(${NOISE_MASK}), 0);
}
`;

/** hashCell(vec2(x, y), NOISE_MASK, 0u), worked out in JS. */
export function hashCellAt(x: number, y: number): number {
  let h = (x & NOISE_MASK) ^ ((y & NOISE_MASK) << 16);
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 8) / 16777216;
}

export function buildNoiseCells(): Float32Array {
  const texels = new Float32Array(NOISE_PERIOD * NOISE_PERIOD * 4);
  let at = 0;
  for (let y = 0; y < NOISE_PERIOD; y++) {
    for (let x = 0; x < NOISE_PERIOD; x++) {
      texels[at++] = hashCellAt(x, y);
      texels[at++] = hashCellAt(x + 1, y);
      texels[at++] = hashCellAt(x, y + 1);
      texels[at++] = hashCellAt(x + 1, y + 1);
    }
  }
  return texels;
}

export interface NoiseCells {
  /** Puts the table on a texture unit for the program in use, making it on the
   *  first call in a GL context. */
  bind(gl: WebGL2RenderingContext, prog: GLProgram, unit: number): void;
  dispose(gl: WebGL2RenderingContext): void;
}

export function createNoiseCells(): NoiseCells {
  let tex: WebGLTexture | null = null;
  let owner: WebGL2RenderingContext | null = null;
  return {
    bind(gl, prog, unit) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      if (!tex || owner !== gl) {
        tex = gl.createTexture();
        owner = gl;
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, NOISE_PERIOD, NOISE_PERIOD);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, NOISE_PERIOD, NOISE_PERIOD, gl.RGBA, gl.FLOAT, buildNoiseCells());
        // A 32-bit float texture can't be filtered without an extension, and the
        // default filter would leave it unreadable.
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      } else {
        gl.bindTexture(gl.TEXTURE_2D, tex);
      }
      prog.setI("uNoiseCells", unit);
      gl.activeTexture(gl.TEXTURE0);
    },
    dispose(gl) {
      if (tex && owner === gl) gl.deleteTexture(tex);
      tex = null;
      owner = null;
    },
  };
}
