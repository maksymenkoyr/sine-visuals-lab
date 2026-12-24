import { hasCameras, listCameras } from "../../render/camera.ts";
import { openFilm } from "../../render/film.ts";
import type { PanelSection } from "../../render/scene.ts";
import { MAX_PHOTOS, getUserPhotos, removeUserPhoto, showUserPhoto, userPhotoFile, type UserPhoto } from "../../render/userPhotos.ts";
import { addPhotos, pickPhotos, turnCameraOn } from "../photoDesk.ts";
import { registerWidget, type WidgetCtx } from "./registry.ts";

/**
 * The visitor's photos and clips in the photo scene's card
 * (render/userPhotos.ts): the first tile adds, a press on a photo puts it up,
 * and its × takes it away for good. The ring is round the photo on screen,
 * which music may have moved on to by itself (the scene's `probe()` says
 * which). The second tile turns the camera on; it hangs among the others then,
 * and where there are several their names stand below.
 */

const TILE_PX = 96;
/** Clips often begin black. */
const CLIP_TILE_SEC = 1;
const CAMERA_ICON = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 4h8.3v8H1.5zM10.8 7l3.7-2.2v6.4L10.8 9z"/></svg>`;

/** Drawn once per photo and kept for as long as the page lives. */
const tiles = new Map<string, Promise<string | null>>();

async function drawTile({ id, kind }: UserPhoto): Promise<string | null> {
  const file = await userPhotoFile(id);
  if (!file) return null;
  try {
    if (kind !== "clip") {
      const bitmap = await createImageBitmap(file);
      const url = squareOf(bitmap, bitmap.width, bitmap.height);
      bitmap.close();
      return url;
    }
    const film = await openFilm(file);
    if (!film) return null;
    const { video } = film;
    video.pause();
    await new Promise((there) => {
      video.addEventListener("seeked", there, { once: true });
      setTimeout(there, 2000);
      video.currentTime = Math.min(CLIP_TILE_SEC, video.duration / 2);
    });
    const url = squareOf(video, video.videoWidth, video.videoHeight);
    film.close();
    return url;
  } catch {
    return null;
  }
}

function squareOf(picture: ImageBitmap | HTMLVideoElement, w: number, h: number): string {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = TILE_PX;
  const side = Math.min(w, h);
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(picture, (w - side) / 2, (h - side) / 2, side, side, 0, 0, TILE_PX, TILE_PX);
  return canvas.toDataURL("image/jpeg", 0.8);
}

/** One after the other: forty photos decoded at once would stop the picture. */
let lastTile: Promise<unknown> = Promise.resolve();
function tileOf(photo: UserPhoto): Promise<string | null> {
  let tile = tiles.get(photo.id);
  if (!tile) {
    tile = lastTile.then(() => drawTile(photo));
    lastTile = tile;
    tiles.set(photo.id, tile);
  }
  return tile;
}

function buildPhotos(container: HTMLElement, _section: PanelSection, ctx: WidgetCtx): void {
  const button = (className: string, label: string, onClick: () => void): HTMLButtonElement => {
    const el = document.createElement("button");
    el.type = "button";
    el.className = className;
    el.title = label;
    el.setAttribute("aria-label", label);
    el.addEventListener("click", onClick);
    return el;
  };

  const grid = document.createElement("div");
  grid.className = "vc-photos";
  const names = document.createElement("div");
  names.className = "vc-exp-pills";
  const says = document.createElement("p");
  says.className = "vc-exp-hyp";
  says.setAttribute("role", "status");
  container.append(grid, names, says);

  let trouble = "";
  const takeIn = async (files: File[]): Promise<void> => {
    if (files.length > 0) says.textContent = "Adding…";
    const { refused, brief } = await addPhotos(files);
    trouble = refused.length > 0 ? `This browser can't open ${refused.join(", ")}. ` : "";
    if (brief.length > 0) trouble += `There is no room to keep ${brief.join(", ")}: it goes when this page closes. `;
    paint();
  };
  const add = button("vc-photo vc-photo-add", "Add photos or clips", () => pickPhotos((files) => void takeIn(files)));
  add.textContent = "+";
  const turnOn = async (device?: string, instead?: UserPhoto): Promise<void> => {
    const problem = await turnCameraOn(device, instead);
    trouble = problem && `${problem} `;
    paint();
  };
  const camera = button("vc-photo vc-photo-add", "Use the camera", () => void turnOn());
  camera.innerHTML = CAMERA_ICON;
  /** Which camera, where there are several. */
  async function nameCameras(on: UserPhoto | undefined): Promise<void> {
    const found = on ? await listCameras() : [];
    if (painted !== getUserPhotos()) return; // a newer list has asked for itself
    names.replaceChildren(
      ...(found.length > 1 ? found : []).map(({ device, label }) => {
        const pill = button("vc-exp-pill", label, () => void turnOn(device, on));
        pill.textContent = label;
        pill.setAttribute("aria-pressed", String(device === on!.device));
        return pill;
      }),
    );
  }

  let painted: unknown = null;
  let shown = -1;
  const cells: HTMLElement[] = [];

  function paint(): void {
    painted = getUserPhotos();
    const { list } = getUserPhotos();
    cells.length = 0;
    list.forEach((photo, i) => {
      const cell = document.createElement("div");
      cell.className = "vc-photo-cell";
      const name = photo.kind === "camera" ? "The camera" : `${photo.kind === "clip" ? "Clip" : "Photo"} ${i + 1}`;
      const show = button("vc-photo", name, () => showUserPhoto(photo.id));
      if (photo.kind) show.dataset.kind = photo.kind;
      if (photo.kind === "camera") show.innerHTML = CAMERA_ICON;
      else
        void tileOf(photo).then((url) => {
          if (url) show.style.backgroundImage = `url(${url})`;
          else show.textContent = "?";
        });
      const away = button("vc-photo-away", photo.kind === "camera" ? "Turn the camera off" : `Take ${name.toLowerCase()} away`, () => {
        tiles.delete(photo.id);
        removeUserPhoto(photo.id);
        paint();
      });
      away.textContent = "×";
      cell.append(show, away);
      cells.push(cell);
    });
    const full = list.length >= MAX_PHOTOS;
    add.disabled = camera.disabled = full;
    const on = list.find((photo) => photo.kind === "camera");
    grid.replaceChildren(add, ...(on || !hasCameras() ? [] : [camera]), ...cells);
    void nameCameras(on);
    says.textContent =
      trouble +
      (list.length > 0
        ? "They stay on this device, so a TV in the room shows the lake instead."
        : "Press + to add photos and clips, or drop or paste them anywhere on this page. They stay on this device.");
    shown = -1;
    mark();
  }

  function mark(): void {
    const place = ctx.probe()?.photo ?? -1;
    if (place === shown) return;
    shown = place;
    cells.forEach((cell, i) => cell.firstElementChild!.setAttribute("aria-pressed", String(i === place)));
  }

  paint();
  ctx.onTick(() => (painted === getUserPhotos() ? mark() : paint()));
}

registerWidget("photos", buildPhotos);
