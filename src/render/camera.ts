/**
 * This device's cameras. All pictures of one camera on this page share its
 * stream, and the camera goes off LINGER_MS after the last of them let go of
 * it, so a scene change doesn't make its light blink.
 */

const LINGER_MS = 2000;
/** No screen here shows more of a camera, and most have no more. */
const IDEAL = { width: { ideal: 1920 }, height: { ideal: 1080 } };

export interface Camera {
  stream: MediaStream;
  /** Its name for `openCamera`. */
  device: string;
  /** Whether whoever stands before it expects to see themselves as in a mirror. */
  mirrored: boolean;
  letGo(): void;
}

interface Shared {
  stream: Promise<MediaStream>;
  users: number;
}

/** By the name it was asked for and by its own. */
const open = new Map<string, Shared>();
const forget = (shared: Shared): void => {
  for (const [name, value] of open) if (value === shared) open.delete(name);
};

/** Why a camera is gone that nobody here turned off: it was unplugged, or is no longer allowed. The other reasons are getUserMedia's errors, by name. */
export const CAMERA_ENDED = "ended";

export const hasCameras = (): boolean => typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia;

/** `device` "" is the one the browser picks. Asks for permission where there is none yet, and throws what getUserMedia throws. */
export async function openCamera(device: string): Promise<Camera> {
  const shared = open.get(device) ?? {
    stream: navigator.mediaDevices.getUserMedia({ video: device ? { deviceId: { exact: device }, ...IDEAL } : { facingMode: "user", ...IDEAL } }),
    users: 0,
  };
  open.set(device, shared);
  shared.users++;
  let stream: MediaStream;
  try {
    stream = await shared.stream;
  } catch (err) {
    forget(shared);
    throw err;
  }
  const track = stream.getVideoTracks()[0]!;
  const own = track.getSettings().deviceId ?? device;
  if (open.get(device) === shared) open.set(own, shared);
  track.addEventListener("ended", () => forget(shared)); // unplugged, or no longer allowed
  let holding = true;
  return {
    stream,
    device: own,
    mirrored: facesViewer(track),
    letGo() {
      if (!holding) return;
      holding = false;
      setTimeout(() => {
        if (--shared.users > 0) return;
        forget(shared);
        stop(stream);
      }, LINGER_MS);
    },
  };
}

/** Off at once, whoever still shows it: a phone opens no second camera beside a first. */
export function stopCamera(device: string): void {
  const shared = open.get(device);
  if (!shared) return;
  forget(shared);
  void shared.stream.then(stop);
}

function stop(stream: MediaStream): void {
  for (const track of stream.getTracks()) track.stop();
}

/** The cameras here. A browser says their names only once one of them is on, and then all of them. */
export async function listCameras(): Promise<{ device: string; label: string }[]> {
  const found = await navigator.mediaDevices.enumerateDevices().catch(() => []);
  return found.filter((d) => d.kind === "videoinput" && d.label !== "").map((d) => ({ device: d.deviceId, label: d.label }));
}

/** What plugs in as a camera but brings somebody else's picture, which has words in it. */
const NOT_A_MIRROR = /capture|hdmi|cam link|usb video|elgato|avermedia|live gamer|blackmagic|decklink|ultrastudio|magewell|virtual|\bobs\b|\bndi\b|desk view|back camera|rear/i;

/** Phones say which way a camera faces; elsewhere only its name can tell. */
export function facesViewer(track: Pick<MediaStreamTrack, "getSettings" | "label">): boolean {
  const { facingMode } = track.getSettings();
  return facingMode ? facingMode === "user" : !NOT_A_MIRROR.test(track.label);
}
