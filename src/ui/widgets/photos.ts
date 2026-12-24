import { MAX_PHOTOS, getUserPhotos, removeUserPhoto, showUserPhoto, userPhotoFile } from "../../render/userPhotos.ts";
import type { PanelSection } from "../../render/scene.ts";
import { addPhotos, pickPhotos } from "../photoDesk.ts";
import { registerWidget, type WidgetCtx } from "./registry.ts";

/**
 * The visitor's photos in the photo scene's card (render/userPhotos.ts): the
 * first tile adds, a press on a photo puts it up, and its × takes it away for
 * good. The ring is round the photo on screen, which music may have moved on
 * to by itself (the scene's `probe()` says which).
 */

const TILE_PX = 96;

/** Drawn once per photo and kept for as long as the page lives. */
const tiles = new Map<string, Promise<string | null>>();

async function drawTile(id: string): Promise<string | null> {
  const file = await userPhotoFile(id);
  if (!file) return null;
  try {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = TILE_PX;
    const side = Math.min(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, TILE_PX, TILE_PX);
    bitmap.close();
    return canvas.toDataURL("image/jpeg", 0.8);
  } catch {
    return null;
  }
}

/** One after the other: forty photos decoded at once would stop the picture. */
let lastTile: Promise<unknown> = Promise.resolve();
function tileOf(id: string): Promise<string | null> {
  let tile = tiles.get(id);
  if (!tile) {
    tile = lastTile.then(() => drawTile(id));
    lastTile = tile;
    tiles.set(id, tile);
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
  const says = document.createElement("p");
  says.className = "vc-exp-hyp";
  says.setAttribute("role", "status");
  container.append(grid, says);

  let trouble = "";
  const takeIn = async (files: File[]): Promise<void> => {
    const { refused } = await addPhotos(files);
    trouble = refused.length > 0 ? `This browser can't open ${refused.join(", ")}. ` : "";
    paint();
  };
  const add = button("vc-photo vc-photo-add", "Add photos", () => pickPhotos((files) => void takeIn(files)));
  add.textContent = "+";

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
      const show = button("vc-photo", `Photo ${i + 1}`, () => showUserPhoto(photo.id));
      void tileOf(photo.id).then((url) => {
        if (url) show.style.backgroundImage = `url(${url})`;
        else show.textContent = "?";
      });
      const away = button("vc-photo-away", `Take photo ${i + 1} away`, () => {
        tiles.delete(photo.id);
        removeUserPhoto(photo.id);
        paint();
      });
      away.textContent = "×";
      cell.append(show, away);
      cells.push(cell);
    });
    add.disabled = list.length >= MAX_PHOTOS;
    grid.replaceChildren(add, ...cells);
    says.textContent =
      trouble +
      (list.length > 0
        ? "They stay on this device, so a TV in the room shows the lake instead."
        : "Press + to add photos, or drop or paste them anywhere on this page. They stay on this device.");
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
