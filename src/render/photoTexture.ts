import { getUserPhotos, userPhotoFile } from "./userPhotos.ts";
import { photoRelief, RELIEF_SIDE, soften } from "./photoRelief.ts";

/**
 * The visitor's photos on the graphics card, for whoever draws them: the one
 * that is up, the one it came from for as long as the change lasts, and the
 * next one, fetched ahead so that a photo can change right on a hit.
 */

export interface PhotoTexture {
  /** The picture with its smaller sizes (mipmaps), premultiplied, top row first. */
  picture: WebGLTexture;
  /** What is near in it (photoRelief.ts), one channel, top row first. */
  relief: WebGLTexture;
  w: number;
  h: number;
}

/** Null for a photo that is gone from the browser's database, or can't be opened. */
async function loadPhotoTexture(gl: WebGL2RenderingContext, id: string, longSide: number): Promise<PhotoTexture | null> {
  const file = await userPhotoFile(id);
  if (!file || gl.isContextLost()) return null;
  try {
    let bitmap = await createImageBitmap(file, { premultiplyAlpha: "premultiply" });
    const scale = longSide / Math.max(bitmap.width, bitmap.height);
    if (scale < 1) {
      const small = await createImageBitmap(bitmap, {
        resizeWidth: Math.max(1, Math.round(bitmap.width * scale)),
        resizeHeight: Math.max(1, Math.round(bitmap.height * scale)),
        resizeQuality: "high",
        premultiplyAlpha: "premultiply",
      });
      bitmap.close();
      bitmap = small;
    }
    const loaded = uploadPhoto(gl, bitmap, bitmap.width, bitmap.height);
    bitmap.close();
    return loaded;
  } catch {
    return null;
  }
}

/** Puts a picture on the graphics card, with what is near in it: guessed, or as `near` has it in greys. */
export function uploadPhoto(gl: WebGL2RenderingContext, source: ImageBitmap | HTMLCanvasElement, w: number, h: number, near?: HTMLCanvasElement): PhotoTexture {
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
    picture: make(gl.LINEAR_MIPMAP_LINEAR, () => {
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.generateMipmap(gl.TEXTURE_2D);
    }),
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
  gl.deleteTexture(texture.picture);
  gl.deleteTexture(texture.relief);
}

export interface PhotoRoll {
  /** Call it every frame. `step` moves on by one photo, as music does.
   *  `longSide` is how large, in pixels, the screen can use one. */
  now(
    dtSec: number,
    step: boolean,
    longSide: number,
  ): {
    /** Null while none has arrived yet. */
    shown: PhotoTexture | null;
    from: PhotoTexture | null;
    /** 0 is `from`, 1 is `shown`. */
    arrived: number;
    /** Whether there is a photo to show, here or on its way. */
    any: boolean;
  };
  /** Place in the visitor's list of the photo on screen, -1 without one. */
  place(): number;
  dispose(): void;
}

/** Seconds a photo takes to give way to the next. */
const CHANGE_SEC = 0.45;

export const createPhotoRoll = (gl: WebGL2RenderingContext): PhotoRoll =>
  rollPhotos(
    (id, longSide) => loadPhotoTexture(gl, id, longSide),
    (texture) => freePhoto(gl, texture),
  );

/** `load` gives null for a photo that can't be had: it is passed over from then on. */
export function rollPhotos(load: (id: string, longSide: number) => Promise<PhotoTexture | null>, free: (texture: PhotoTexture) => void): PhotoRoll {
  /** `side` is the size asked for. `texture` is null, or a smaller one, while that is on its way. */
  const loaded = new Map<string, { side: number; texture: PhotoTexture | null }>();
  const lost = new Set<string>();
  let disposed = false;
  let photos = getUserPhotos();
  let steps = 0;
  let shown: string | null = null;
  let from: string | null = null;
  let arrived = 1;

  const textureOf = (id: string | null): PhotoTexture | null => loaded.get(id ?? "")?.texture ?? null;
  const want = (id: string, side: number): void => {
    const had = loaded.get(id);
    if (had && had.side >= side) return;
    const asked = { side, texture: had?.texture ?? null };
    loaded.set(id, asked);
    void load(id, side).then((texture) => {
      if (disposed || loaded.get(id) !== asked) {
        if (texture) free(texture);
      } else if (texture) {
        if (asked.texture) free(asked.texture);
        asked.texture = texture;
      } else if (!asked.texture) {
        loaded.delete(id);
        lost.add(id);
      }
    });
  };
  /** From the photo that is up, once round the list. None while none is. */
  const inOrder = (): string[] => {
    const ids = photos.up === null ? [] : photos.list.map((p) => p.id);
    const start = Math.max(0, ids.indexOf(photos.up ?? ""));
    return [...ids.slice(start), ...ids.slice(0, start)].filter((id) => !lost.has(id));
  };

  return {
    now(dtSec, step, longSide) {
      const latest = getUserPhotos();
      if (latest !== photos) {
        const picked = latest.picks !== photos.picks;
        photos = latest;
        steps = picked ? 0 : Math.max(0, inOrder().indexOf(shown ?? ""));
      } else if (step) steps++;
      const ids = inOrder();
      const next = ids[steps % ids.length] ?? null;
      const after = ids[(steps + 1) % ids.length] ?? null;
      if (next) want(next, longSide);
      if (after && textureOf(next)) want(after, longSide);
      if (next === null) shown = from = null;
      else if (next !== shown && textureOf(next)) {
        from = textureOf(shown) ? shown : null;
        shown = next;
        arrived = from ? 0 : 1;
      }
      arrived = Math.min(1, arrived + dtSec / CHANGE_SEC);
      if (arrived === 1) from = null;
      for (const [id, { texture }] of loaded) {
        if (!texture || id === next || id === after || id === shown || id === from) continue;
        free(texture);
        loaded.delete(id);
      }
      return { shown: textureOf(shown), from: textureOf(from), arrived, any: ids.length > 0 };
    },
    place: () => photos.list.findIndex((p) => p.id === shown),
    dispose() {
      disposed = true;
      for (const { texture } of loaded.values()) if (texture) free(texture);
      loaded.clear();
    },
  };
}
