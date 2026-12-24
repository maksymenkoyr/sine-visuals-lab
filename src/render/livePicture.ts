import { CAMERA_ENDED, openCamera } from "./camera.ts";
import { openFilm, type Film } from "./film.ts";
import { RELIEF_SIDE } from "./photoRelief.ts";
import { paintPicture, uploadPhoto, type PhotoTexture } from "./photoTexture.ts";

/**
 * A clip or a camera as a photo texture whose picture moves: every new picture
 * of the video goes onto the graphics card while it is on screen, and it
 * stands still while it isn't.
 */

/** Null when this browser can't play it. */
export async function loadClip(gl: WebGL2RenderingContext, file: Blob): Promise<PhotoTexture | null> {
  const film = await openFilm(file);
  return film && hangFilm(gl, film, film.close);
}

/** Null when there is no such camera, or this window may not use it. `onGone` says why, as the error's name: now, or once it goes off by itself (CAMERA_ENDED). */
export async function loadCamera(gl: WebGL2RenderingContext, device: string, onGone: (why: string) => void): Promise<PhotoTexture | null> {
  try {
    const camera = await openCamera(device);
    const film = await openFilm(camera.stream);
    if (!film) {
      camera.letGo();
      onGone("no picture");
      return null;
    }
    const [track] = camera.stream.getVideoTracks();
    const onEnd = (): void => onGone(CAMERA_ENDED);
    track?.addEventListener("ended", onEnd);
    const texture = hangFilm(gl, film, () => {
      track?.removeEventListener("ended", onEnd);
      film.close();
      camera.letGo();
    });
    if (texture) texture.mirrored = camera.mirrored;
    return texture;
  } catch (err) {
    onGone(String((err as { name?: unknown } | null)?.name));
    return null;
  }
}

/** Seconds before a video the browser wouldn't play is tried again: it may want a press on the page first. */
const TRY_AGAIN_SEC = 1;
/** After a picture that took long to hand over, the page has this many times as long for everything else. */
const REST_AFTER_UPLOAD = 4;
/** A clip this close to where it should be stays there: a jump stops the picture for a moment. */
const NEAR_SEC = 0.3;

function hangFilm(gl: WebGL2RenderingContext, { video }: Film, end: () => void): PhotoTexture | null {
  if (gl.isContextLost() || Math.max(video.videoWidth, video.videoHeight) > (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number)) {
    end();
    return null;
  }
  const texture = uploadPhoto(gl, video, video.videoWidth, video.videoHeight, nearInMovingPictures());
  // Where the browser can't say that there is a new picture, every frame takes one.
  const tells = "requestVideoFrameCallback" in video;
  let fresh = !tells;
  const onPicture = (): void => {
    fresh = true;
    video.requestVideoFrameCallback(onPicture);
  };
  if (tells) video.requestVideoFrameCallback(onPicture);
  video.pause();
  let running = false;
  let begun = 0;
  let triedAt = -Infinity;
  let nextAt = 0;
  texture.live = {
    run(since) {
      // Every window is as far on in a clip as every other, also in one picked again while it runs. A camera has no length.
      if ((!running || (since > 0 && since !== begun)) && Number.isFinite(video.duration)) {
        const place = since > 0 ? ((Date.now() - since) / 1000) % video.duration : 0;
        if (Math.abs(video.currentTime - place) > NEAR_SEC) video.currentTime = place;
        begun = since;
      }
      running = true;
      const now = performance.now();
      if (video.paused && now - triedAt > TRY_AGAIN_SEC * 1000) {
        triedAt = now;
        void video.play().catch(() => {});
      }
      if (!fresh || now < nextAt || video.readyState < video.HAVE_CURRENT_DATA) return;
      fresh = !tells;
      // A phone turned round turns its camera's picture too.
      texture.w = video.videoWidth;
      texture.h = video.videoHeight;
      gl.bindTexture(gl.TEXTURE_2D, texture.picture);
      paintPicture(gl, video);
      gl.bindTexture(gl.TEXTURE_2D, null);
      const done = performance.now();
      nextAt = done + (done - now) * REST_AFTER_UPLOAD;
    },
    rest() {
      if (!running) return;
      running = false;
      triedAt = -Infinity;
      video.pause();
    },
    end,
  };
  return texture;
}

/**
 * What is near in a picture that moves: the middle, and the ground. Guessed
 * from its frames (photoRelief.ts) the depth would jump about with them, and
 * reading each back from the graphics card stops the page for up to 20 ms.
 */
function nearInMovingPictures(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  const side = RELIEF_SIDE;
  canvas.width = canvas.height = side;
  const ctx = canvas.getContext("2d")!;
  const ground = ctx.createLinearGradient(0, side * 0.4, 0, side);
  ground.addColorStop(0, "#000");
  ground.addColorStop(1, "#777");
  ctx.fillStyle = ground;
  ctx.fillRect(0, 0, side, side);
  const middle = ctx.createRadialGradient(side / 2, side * 0.55, 0, side / 2, side * 0.55, side * 0.42);
  middle.addColorStop(0, "#fff");
  middle.addColorStop(1, "#fff0");
  ctx.fillStyle = middle;
  ctx.fillRect(0, 0, side, side);
  return canvas;
}
