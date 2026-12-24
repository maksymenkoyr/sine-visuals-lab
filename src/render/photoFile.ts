import { openFilm } from "./film.ts";

/**
 * Reads a picture file the way it is meant to be seen (upright, whatever way
 * the phone was held) and makes it small enough to keep and to draw. A photo of
 * 48 megapixels would not fit a phone's graphics memory, and no screen here
 * shows more than KEEP_SIDE of it. A clip stays as it is: nothing here could
 * make it smaller without playing it through.
 *
 * Browser-only (Image, canvas).
 */

/** The long side a photo is kept at. */
const KEEP_SIDE = 2560;
const QUALITY = 0.9;

/** Null for a file this browser can't open as a picture. */
export async function readPhotoFile(file: Blob): Promise<{ file: Blob; w: number; h: number } | null> {
  const image = await decode(file);
  if (!image) return null;
  // A drawing may give no size of its own.
  const [ownW, ownH] = [image.naturalWidth || KEEP_SIDE, image.naturalHeight || KEEP_SIDE];
  const scale = Math.min(1, KEEP_SIDE / Math.max(ownW, ownH));
  const w = Math.max(1, Math.round(ownW * scale));
  const h = Math.max(1, Math.round(ownH * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, w, h);
  const kept = await encode(canvas, /png|webp|gif|avif|svg/.test(file.type) && hasHoles(ctx, w, h));
  return kept && { file: kept, w, h };
}

/** Whether a file is a clip, by what the system calls it or how its name ends. */
export const isClipFile = ({ name, type }: Pick<File, "name" | "type">): boolean => type.startsWith("video/") || /\.(mp4|m4v|mov|webm|mkv|avi|ogv)$/i.test(name);

/** Null for a clip this browser can't play, or that has only sound in it. */
export async function readClipFile(file: Blob): Promise<{ file: Blob; w: number; h: number; kind: "clip" } | null> {
  const film = await openFilm(file);
  if (!film) return null;
  const { videoWidth: w, videoHeight: h } = film.video;
  film.close();
  return { file, w, h, kind: "clip" };
}

/** An <img> and not createImageBitmap: every browser turns it upright, and it takes SVG. */
async function decode(file: Blob): Promise<HTMLImageElement | null> {
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
    return image;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Whether anything shows through the picture, looked for at a small size. */
function hasHoles(from: CanvasRenderingContext2D, w: number, h: number): boolean {
  const side = 64;
  const small = document.createElement("canvas");
  small.width = small.height = side;
  const ctx = small.getContext("2d");
  if (!ctx) return false;
  ctx.drawImage(from.canvas, 0, 0, w, h, 0, 0, side, side);
  const { data } = ctx.getImageData(0, 0, side, side);
  for (let i = 3; i < data.length; i += 4) if (data[i]! < 250) return true;
  return false;
}

function encode(canvas: HTMLCanvasElement, holes: boolean): Promise<Blob | null> {
  // JPEG has no transparency, and Safari writes a PNG when asked for WebP.
  return new Promise((resolve) => canvas.toBlob(resolve, holes ? "image/webp" : "image/jpeg", QUALITY));
}
