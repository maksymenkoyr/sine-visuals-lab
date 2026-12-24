import { readPhotoFile } from "../render/photoFile.ts";
import { addUserPhoto, getUserPhotos, onUserPhotos, showUserPhoto } from "../render/userPhotos.ts";
import { FONT_LABEL, FONT_MONO } from "./controlsTheme.ts";

/**
 * How the visitor's own photos get in: picked here, or handed over by whoever
 * took a drop or a paste (app.ts). And the invitation on the picture while
 * there are none, up only as long as the page's other buttons are.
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
#photoInvite button {
  padding: 11px 20px; border: 1px solid rgba(255, 255, 255, 0.32); border-radius: 3px;
  background: rgba(255, 255, 255, 0.08); color: inherit; font: 500 15px/1.2 ${FONT_LABEL}; cursor: pointer;
}
#photoInvite button:hover, #photoInvite button:focus-visible { background: rgba(255, 255, 255, 0.16); border-color: #fff; outline: none; }
#photoInvite small { font: 400 11px/1.4 ${FONT_MONO}; letter-spacing: 0.04em; text-align: center; color: rgba(255, 255, 255, 0.7); }
`;

/** Takes picture files in. The first one goes up, the rest behind it. */
export async function addPhotos(files: readonly File[]): Promise<{ added: number; refused: string[] }> {
  let added = 0;
  const refused: string[] = [];
  for (const file of files) {
    const photo = await readPhotoFile(file);
    if (photo) await addUserPhoto(photo, added++ === 0);
    else refused.push(file.name);
  }
  // Only which photo is up makes the pop-out differ, so a Play pressed while
  // the others were still coming in can be pressed again for them.
  const { up } = getUserPhotos();
  if (added > 1 && up) showUserPhoto(up);
  return { added, refused };
}

let picker: HTMLInputElement | null = null;

/** Opens the system's picker, where a phone also offers its camera. Call it inside a click. */
export function pickPhotos(onFiles: (files: File[]) => void): void {
  picker ??= Object.assign(document.createElement("input"), { type: "file", accept: "image/*", multiple: true });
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
    const button = Object.assign(document.createElement("button"), { type: "button", textContent: "Pick a photo" });
    button.addEventListener("click", () => pickPhotos(onFiles));
    const small = document.createElement("small");
    small.append(Object.assign(document.createElement("span"), { textContent: "or drop one here, or paste it. " }), "It stays on this device.");
    invite.append(button, small);
    document.body.append(invite);
    onUserPhotos(paint);
  }
  paint();
}
