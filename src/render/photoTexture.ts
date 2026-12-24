import { photoRelief, RELIEF_SIDE, soften } from "./photoRelief.ts";

/**
 * A picture on the graphics card together with what is near in it, ready for
 * the photo scene's sheet (scenes/photo/glsl.ts).
 */

export interface PhotoTexture {
  /** The picture with its smaller sizes (mipmaps), premultiplied, top row first. */
  picture: WebGLTexture;
  /** What is near in it (photoRelief.ts), one channel, top row first. */
  relief: WebGLTexture;
  w: number;
  h: number;
  /** Shown the other way round, as a mirror would. */
  mirrored?: boolean;
  /** On a clip and a camera (livePicture.ts). */
  live?: {
    /** Call it every frame the picture is on screen. `since` is when somebody put it up (Date.now()), 0 when the music did. */
    run(since: number): void;
    /** It is off the screen for now. */
    rest(): void;
    end(): void;
  };
}

/** Fills the bound texture, smaller sizes included. */
export function paintPicture(gl: WebGL2RenderingContext, source: ImageBitmap | HTMLCanvasElement | HTMLVideoElement): void {
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
  gl.generateMipmap(gl.TEXTURE_2D);
}

/** Puts a picture on the graphics card, with what is near in it: guessed, or as `near` has it in greys. */
export function uploadPhoto(gl: WebGL2RenderingContext, source: ImageBitmap | HTMLCanvasElement | HTMLVideoElement, w: number, h: number, near?: HTMLCanvasElement): PhotoTexture {
  const small = document.createElement("canvas");
  const scale = Math.min(1, RELIEF_SIDE / Math.max(w, h));
  small.width = Math.max(1, Math.round(w * scale));
  small.height = Math.max(1, Math.round(h * scale));
  const ctx = small.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(near ?? source, 0, 0, small.width, small.height);
  const { data } = ctx.getImageData(0, 0, small.width, small.height);
  const relief = near ? greysOf(data, small.width, small.height) : photoRelief(data, small.width, small.height);

  const make = (minFilter: number, fill: () => void): WebGLTexture => {
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, minFilter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    fill();
    return texture;
  };
  const texture = {
    picture: make(gl.LINEAR_MIPMAP_LINEAR, () => paintPicture(gl, source)),
    relief: make(gl.LINEAR, () => {
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, small.width, small.height, 0, gl.RED, gl.UNSIGNED_BYTE, relief);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    }),
    w,
    h,
  };
  gl.bindTexture(gl.TEXTURE_2D, null);
  return texture;
}

function greysOf(rgba: Uint8ClampedArray, w: number, h: number): Uint8Array<ArrayBuffer> {
  const near = Float32Array.from({ length: w * h }, (_, i) => rgba[i * 4]!);
  soften(near, w, h);
  return Uint8Array.from(near);
}

export function freePhoto(gl: WebGL2RenderingContext, texture: PhotoTexture): void {
  texture.live?.end();
  gl.deleteTexture(texture.picture);
  gl.deleteTexture(texture.relief);
}
