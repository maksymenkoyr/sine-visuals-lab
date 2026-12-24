import { loadCamera, loadClip } from "./livePicture.ts";
import { freePhoto, uploadPhoto, type PhotoTexture } from "./photoTexture.ts";
import { getUserPhotos, removeUserPhoto, userPhotoFile, type UserPhoto } from "./userPhotos.ts";

/**
 * The visitor's photos on the graphics card, for whoever draws them: the one
 * that is up, the one it came from for as long as the change lasts, and the
 * next one, fetched ahead so that a photo can change right on a hit.
 */

/** Null for a photo that is gone from the browser's database, or can't be opened, and for a camera this window may not use. */
async function loadPhotoTexture(gl: WebGL2RenderingContext, photo: UserPhoto, longSide: number): Promise<PhotoTexture | null> {
  if (photo.kind === "camera") return loadCamera(gl, photo.device ?? "", (why) => removeUserPhoto(photo.id, why));
  const file = await userPhotoFile(photo.id);
  if (!file || gl.isContextLost()) return null;
  if (photo.kind === "clip") return loadClip(gl, file);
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
    (photo, longSide) => loadPhotoTexture(gl, photo, longSide),
    (texture) => freePhoto(gl, texture),
  );

/** `load` gives null for a photo that can't be had: it is passed over from then on. */
export function rollPhotos(load: (photo: UserPhoto, longSide: number) => Promise<PhotoTexture | null>, free: (texture: PhotoTexture) => void): PhotoRoll {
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
    // What moves comes in its own size, whatever is asked for.
    if (had && (had.side >= side || had.texture?.live)) return;
    const asked = { side, texture: had?.texture ?? null };
    loaded.set(id, asked);
    void load(photos.list.find((p) => p.id === id)!, side).then((texture) => {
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
        const picked = latest.at !== photos.at;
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
      for (const [id, { texture }] of loaded) {
        if (id === shown || id === from) texture?.live?.run(id === photos.up && steps === 0 ? photos.at : 0);
        else texture?.live?.rest();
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
