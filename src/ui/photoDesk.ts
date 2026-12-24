import { CAMERA_ENDED, hasCameras, openCamera, stopCamera } from "../render/camera.ts";
import { isClipFile, readClipFile, readPhotoFile } from "../render/photoFile.ts";
import { addUserPhoto, cameraOff, cameraOn, getUserPhotos, onUserPhotos, pickAgain, showUserPhoto, type UserPhoto } from "../render/userPhotos.ts";
import { FONT_LABEL, FONT_MONO } from "./controlsTheme.ts";

/**
 * How the visitor's own photos and clips get in: picked here, or handed over by
 * whoever took a drop or a paste (app.ts). How a camera is turned on. And the
 * invitation on the picture while there are none, up only as long as the page's
 * other buttons are.
 *
 * Loaded after the first picture (src/lateModule.ts).
 */

const stylesheet = `
#photoInvite {
  position: fixed; left: 50%; top: 42%; transform: translate(-50%, -50%); z-index: 6;
  display: none; flex-direction: column; align-items: center; gap: 10px;
  box-sizing: border-box; width: max-content; max-width: calc(100vw - 32px); padding: 16px 20px 14px;
  border: 1px solid rgba(255, 255, 255, 0.14); border-radius: 3px; background: rgba(6, 6, 10, 0.88);
  color: #fff; transition: opacity 0.4s;
}
#photoInvite.up { display: flex; }
body.chrome-idle #photoInvite { opacity: 0; pointer-events: none; }
/* A low window has no room for both this and the question where the sound comes from (index.html), which is first. */
@media (max-height: 580px) { body:has(#audioPrompt[style*="flex"]) #photoInvite { display: none; } }
@media (hover: none) { #photoInvite small span { display: none; } }
/* On the desk the scene is the NEXT monitor (desk/deskTheme.ts). */
body.desk #photoInvite { left: calc(16px + var(--desk-mon-w) / 2); top: calc(54px + var(--desk-mon-h) / 2); max-width: calc(var(--desk-mon-w) - 24px); }
#photoInvite div { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
#photoInvite button {
  padding: 11px 20px; border: 1px solid rgba(255, 255, 255, 0.32); border-radius: 3px;
  background: rgba(255, 255, 255, 0.08); color: inherit; font: 500 15px/1.2 ${FONT_LABEL}; cursor: pointer;
}
#photoInvite button:hover, #photoInvite button:focus-visible { background: rgba(255, 255, 255, 0.16); border-color: #fff; outline: none; }
#photoInvite small { font: 400 11px/1.4 ${FONT_MONO}; letter-spacing: 0.04em; text-align: center; color: rgba(255, 255, 255, 0.7); }
`;

/** Takes picture and video files in. The first one goes up, the rest behind it.
 *  `refused` can't be opened here, and for `brief` the browser has no room: they are here until the page closes. */
export async function addPhotos(files: readonly File[]): Promise<{ added: number; refused: string[]; brief: string[] }> {
  let added = 0;
  const refused: string[] = [];
  const brief: string[] = [];
  for (const file of files) {
    const photo = await (isClipFile(file) ? readClipFile(file) : readPhotoFile(file));
    const how = photo ? await addUserPhoto(photo, added === 0) : "unreadable";
    if (how === "unreadable") refused.push(file.name);
    else added++;
    if (how === "brief") brief.push(file.name);
  }
  // A Play pressed while the others were still coming in can be pressed again for them.
  if (added > 1) pickAgain();
  return { added, refused, brief };
}

const cameraHere = (): UserPhoto | undefined => getUserPhotos().list.find((photo) => photo.kind === "camera");
let lastTurn: Promise<void> = Promise.resolve();
let turns = 0;

/** Turns a camera on and puts it up: `device`, or the one the browser picks. One
 *  after the other, since a phone opens no second camera beside a first; of
 *  several asked for meanwhile, only the last. */
export function turnCameraOn(device = ""): Promise<void> {
  const turn = ++turns;
  return (lastTurn = lastTurn.then(() => {
    if (turn !== turns) return;
    const before = cameraHere();
    if (before && (device === "" || device === before.device)) return showUserPhoto(before.id);
    return switchCamera(device, before);
  }));
}

async function switchCamera(device: string, before: UserPhoto | undefined): Promise<void> {
  if (before) stopCamera(before.device ?? "");
  try {
    const camera = await openCamera(device);
    // Turned off while the next one was still coming on.
    if (before && cameraHere()?.id !== before.id) return stopCamera(camera.device);
    const { width = 16, height = 9 } = camera.stream.getVideoTracks()[0]!.getSettings();
    cameraOn({ device: camera.device, w: width, h: height });
    camera.letGo(); // the scene has taken it before it goes off
  } catch (err) {
    cameraOff(String((err as { name?: unknown } | null)?.name));
  }
}

/** Why there is no camera, in words, or "". */
export function cameraTrouble(): string {
  const why = getUserPhotos().cameraTrouble;
  return why === undefined ? "" : (CAMERA_TROUBLE[why] ?? "The camera doesn't start.");
}

const BLOCKED = "The camera is blocked. Allow it for this page in the browser, and for the browser in this device's privacy settings.";
const NO_CAMERA = "The browser finds no camera here.";
const TAKEN = "Another program has the camera.";
const CAMERA_TROUBLE: Record<string, string> = {
  NotAllowedError: BLOCKED,
  SecurityError: BLOCKED,
  NotFoundError: NO_CAMERA,
  OverconstrainedError: NO_CAMERA,
  NotReadableError: TAKEN,
  AbortError: TAKEN,
  [CAMERA_ENDED]: "The camera went off: it was unplugged, or this page may no longer use it.",
};

let picker: HTMLInputElement | null = null;

/** Opens the system's picker, where a phone also offers to take one. Call it inside a click. */
export function pickPhotos(onFiles: (files: File[]) => void): void {
  picker ??= Object.assign(document.createElement("input"), { type: "file", accept: "image/*,video/*", multiple: true });
  const input = picker;
  input.onchange = () => {
    const files = [...(input.files ?? [])];
    input.value = ""; // or picking the same photo again would change nothing
    onFiles(files);
  };
  input.click();
}

let invite: HTMLElement | null = null;
let wanted = false;

function paint(): void {
  invite?.classList.toggle("up", wanted && getUserPhotos().list.length === 0);
}

/** `on`: the photo scene is on this page. */
export function invitePhotos(on: boolean, onFiles: (files: File[]) => void): void {
  wanted = on;
  if (on && !invite) {
    const style = document.createElement("style");
    style.textContent = stylesheet;
    document.head.append(style);
    invite = document.createElement("div");
    invite.id = "photoInvite";
    const button = (textContent: string, onClick: () => void): HTMLButtonElement => {
      const el = Object.assign(document.createElement("button"), { type: "button", textContent });
      el.addEventListener("click", onClick);
      return el;
    };
    const buttons = document.createElement("div");
    const small = document.createElement("small");
    small.append(Object.assign(document.createElement("span"), { textContent: "or drop one here, or paste it. " }), "It stays on this device.");
    buttons.append(button("Pick a photo or clip", () => pickPhotos(onFiles)));
    if (hasCameras()) buttons.append(button("Use the camera", () => void turnCameraOn()));
    invite.append(buttons, small);
    document.body.append(invite);
    onUserPhotos(() => {
      small.textContent = cameraTrouble() || small.textContent;
      paint();
    });
  }
  paint();
}
