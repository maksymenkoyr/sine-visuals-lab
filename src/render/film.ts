/**
 * A clip or a camera as a <video> of its own that is never put into the page:
 * silent, going round, and ready with its first picture. The photo scene draws
 * from it (livePicture.ts), and a clip's tile and size are read off one.
 *
 * Browser-only.
 */

export interface Film {
  video: HTMLVideoElement;
  close(): void;
}

/** A clip that hasn't shown a picture by now won't. */
const READY_MS = 10_000;

/** Null when this browser can't play it, or there is only sound in it. */
export async function openFilm(source: Blob | MediaStream): Promise<Film | null> {
  const video = document.createElement("video");
  video.muted = video.loop = video.playsInline = true;
  const url = source instanceof Blob ? URL.createObjectURL(source) : "";
  const close = (): void => {
    video.pause();
    video.srcObject = null;
    video.removeAttribute("src");
    video.load(); // or the browser holds on to the file and its decoder
    if (url) URL.revokeObjectURL(url);
  };
  const ready = await new Promise<boolean>((resolve) => {
    video.addEventListener("loadeddata", () => resolve(true), { once: true });
    video.addEventListener("error", () => resolve(false), { once: true });
    setTimeout(resolve, READY_MS, false);
    if (url) video.src = url;
    else video.srcObject = source as MediaStream;
    // A phone reads nothing of a video before it plays.
    void video.play().catch(() => {});
  });
  if (ready && video.videoWidth > 0) return { video, close };
  close();
  return null;
}
