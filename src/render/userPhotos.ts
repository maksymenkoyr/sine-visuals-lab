/**
 * The visitor's own photos (scenes/photo), and what hangs among them: clips,
 * and one of this device's cameras. They stay in this browser: the files in its
 * database (IndexedDB), and which ones there are and which one is up in
 * localStorage. Nothing here sends them anywhere. Below, "photo" is any of them.
 *
 * The two texts are mirrored to the pop-out window like any other store
 * (net/syncedStores.ts), and that window finds the pictures in the same
 * database. Neither joins a room's look (ROOM_EXCLUDED_PREFIXES): another
 * device has no such pictures. The list is a shelf (SHELF_KEYS), so putting an
 * older look back never loses a photo; which one is up belongs to the look.
 *
 * `up` is the photo somebody picked. While music steps through the list,
 * photoRoll.ts counts on from there by itself, in each window alike, so no
 * render loop writes here.
 *
 * A photo taken away is gone at once, whatever the pop-out was last sent: it
 * passes over what it can't find. Where the browser keeps no database (it is
 * full, or blocked) a photo lasts until the page closes, and the pop-out
 * doesn't have it.
 *
 * The camera is last on the list for as long as it is turned on, and on the
 * page that turned it on alone. It is stored nowhere, so neither another tab nor
 * the next visit opens it by itself. The pop-out gets it like the rest, with the
 * look that shows it, but hears at once that it went off (OFF_CHANNEL): that
 * can't wait for the next Play.
 */

import { parseSyncedObject, registerSyncedStore } from "../net/syncedStores.ts";
import { stopCamera } from "./camera.ts";
import { indexFirst } from "./clipIndex.ts";

const LIST_KEY = "vibe.photos";
const UP_KEY = "vibe.photoUp";
/** Only the pop-out ever finds a text under this one. */
const CAMERA_KEY = "vibe.photoCamera";
const DB_NAME = "svl-photos";
const TABLE = "photos";

/** More would fill a phone, and nobody finds a photo in a longer row. */
export const MAX_PHOTOS = 40;

export interface UserPhoto {
  id: string;
  /** Its size as kept (photoFile.ts), in pixels. */
  w: number;
  h: number;
  /** None on a photo. */
  kind?: "clip" | "camera";
  /** Which of them, on a camera. */
  device?: string;
}

export interface UserPhotos {
  /** Null while there are none, or when an older look is back that had none. */
  up: string | null;
  /** When somebody put it up (Date.now()): another time is another pick, even of the
   *  same photo, and a clip is as far on in every window as the time since says. */
  at: number;
  list: readonly UserPhoto[];
  /** Until the next change, what the camera went off for or didn't come on for: an error's name, or CAMERA_ENDED (camera.ts). */
  cameraTrouble?: string;
}

const NONE: UserPhotos = { up: null, at: 0, list: [] };

let photos: UserPhotos = NONE;
/** Whether the browser refused the last save: what it has is older than `photos` then. */
let unsaved = false;
/** The photos its database refused. They are this window's alone. */
const unkept = new Set<string>();
let camera: UserPhoto | null = null;
/** Cameras that are off for good. On the pop-out the look it was last sent may still name one. */
const off = new Set<string>();

/** The pop-out's storage is a stand-in with what the main window has sent (net/outputStorage.ts). */
function isPopOut(): boolean {
  try {
    return !(localStorage instanceof Storage);
  } catch {
    return false;
  }
}

/** Null for text that isn't this store's, or none that can be read. */
function read<T>(key: string, from: (stored: Record<string, unknown> | null) => T | null): T | null {
  try {
    return from(parseSyncedObject(localStorage.getItem(key)));
  } catch {
    return null;
  }
}

function photoFrom(entry: unknown): UserPhoto | null {
  const { id, w, h, kind, device } = (entry ?? {}) as Partial<UserPhoto>;
  if (typeof id !== "string" || !(Number(w) > 0) || !(Number(h) > 0)) return null;
  const photo: UserPhoto = { id, w: Number(w), h: Number(h) };
  if (kind === "clip" || kind === "camera") photo.kind = kind;
  if (typeof device === "string") photo.device = device;
  return photo;
}
const isCamera = (photo: UserPhoto): boolean => photo.kind === "camera";

const readList = (): UserPhoto[] | null =>
  read(LIST_KEY, (stored) => {
    if (!stored) return [];
    if (!Array.isArray(stored.list)) return null;
    return (stored.list as unknown[]).map(photoFrom).filter((p): p is UserPhoto => p !== null && !isCamera(p));
  });

/** The main window's camera, on the pop-out. */
function readCamera(): UserPhoto | null {
  const sent = read(CAMERA_KEY, photoFrom);
  if (!sent || off.has(sent.id)) return null;
  if (sent.id !== camera?.id) askWhetherOff(sent.id);
  return sent;
}

const withCamera = (own: readonly UserPhoto[]): UserPhoto[] => [...own.filter((p) => !isCamera(p)), ...(camera ? [camera] : [])];

/** The photos as they are now: another tab of the app may have changed them since. */
function latest(): UserPhotos {
  const kept = unsaved ? null : readList();
  const list = withCamera(kept ? [...kept, ...photos.list.filter((p) => unkept.has(p.id))] : photos.list);
  const pick = unsaved ? null : read(UP_KEY, (stored) => ({ id: stored?.id ?? null, at: Number(stored?.at) || 0 }));
  const { id, at } = pick ?? { id: photos.up, at: photos.at };
  const [first] = list;
  if (!first) return NONE;
  return { up: id === null ? null : (list.find((p) => p.id === id) ?? first).id, at, list };
}

/** What the pop-out was last sent, once it has that. */
function readAgain(): void {
  if (isPopOut()) camera = readCamera();
  const next = latest();
  if (JSON.stringify({ ...next, cameraTrouble: photos.cameraTrouble }) !== JSON.stringify(photos)) set(next);
}
registerSyncedStore(CAMERA_KEY, readAgain, () => camera && JSON.stringify(camera));

const listeners = new Set<() => void>();

/** `fn` runs after every change, whoever made it. */
export function onUserPhotos(fn: () => void): void {
  listeners.add(fn);
}

function set(next: UserPhotos): void {
  photos = next;
  for (const fn of listeners) fn();
}

/** The same object until something changes. */
export const getUserPhotos = (): UserPhotos => photos;

function save(next: UserPhotos): void {
  const texts = [
    [LIST_KEY, { list: next.list.filter((p) => !unkept.has(p.id) && !isCamera(p)) }],
    [UP_KEY, { id: next.up, at: next.at }],
  ] as const;
  const empty = next.list.length === 0;
  try {
    for (const [key, value] of texts) {
      if (empty) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(value));
    }
    unsaved = false;
  } catch {
    unsaved = true;
  }
  set(empty ? { ...NONE, cameraTrouble: next.cameraTrouble } : next);
}

/** Photos this window has added, and clips it could not put into the database. */
const inHand = new Map<string, Blob>();

let database: Promise<IDBDatabase | null> | null = null;
function openDatabase(): Promise<IDBDatabase | null> {
  return (database ??= new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(TABLE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  }));
}

/** One request on the table; null when it fails, or without a database. A write that worked gives its key. */
async function ask<T>(mode: IDBTransactionMode, request: (table: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  const db = await openDatabase();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const change = db.transaction(TABLE, mode);
      const asked = request(change.objectStore(TABLE));
      // A write counts once it is on the disk: the browser may still refuse it for want of room.
      change.oncomplete = () => resolve(asked.result);
      change.onabort = () => resolve(null);
      change.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Kept as bytes and type: Safari has lost stored Blobs. In parts, or a long clip
 * would need its whole size in memory at once: the first under the photo's id,
 * the others under partKey().
 */
interface Kept {
  type: string;
  bytes: ArrayBuffer;
  parts?: number;
}
const PART_BYTES = 16e6;
/** Half an hour of a phone's video. More would push the visitor's other sites out of what a browser keeps. */
const KEEP_BYTES = 1e9;
const partKey = (id: string, part: number): string => `${id}:${part}`;

export async function userPhotoFile(id: string): Promise<Blob | null> {
  const held = inHand.get(id);
  if (held) return held;
  const kept = await ask<Kept | undefined>("readonly", (table) => table.get(id) as IDBRequest<Kept | undefined>);
  if (!kept) return null;
  const parts = [new Blob([kept.bytes])];
  for (let i = 1; i < (kept.parts ?? 1); i++) {
    const bytes = await ask<ArrayBuffer | undefined>("readonly", (table) => table.get(partKey(id, i)) as IDBRequest<ArrayBuffer | undefined>);
    if (!bytes) return null;
    parts.push(new Blob([bytes]));
  }
  return new Blob(parts, { type: kept.type });
}

/** Whether the whole file is in the database. The first part goes last, so an id that is there has all of them. Throws when the file can't be read. */
async function keep(id: string, file: Blob): Promise<boolean> {
  if (file.size > KEEP_BYTES) return false;
  const parts = Math.max(1, Math.ceil(file.size / PART_BYTES));
  for (let i = parts - 1; i >= 0; i--) {
    const bytes = await file.slice(i * PART_BYTES, (i + 1) * PART_BYTES).arrayBuffer();
    const first: Kept = { type: file.type, bytes, parts };
    if ((await ask("readwrite", (table) => (i > 0 ? table.put(bytes, partKey(id, i)) : table.put(first, id)))) === null) return false;
  }
  return true;
}

/** An id begins with when it was made, as eight digits (until 2059). */
const newId = (): string => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const madeAt = (id: string): number => parseInt(id.slice(0, 8), 36);

/** A clip that takes longer than this to save won't be saved. */
const SAVING_MS = 3600e3;
/** Frees what a page left behind that was closed while it saved a clip: parts of it, on no list. A young one may be another tab's, still being saved. */
async function sweep(): Promise<void> {
  const keys = await ask("readonly", (table) => table.getAllKeys());
  const listed = readList();
  if (!keys || !listed) return;
  const lost = new Set(keys.map((key) => String(key).split(":")[0]!));
  for (const { id } of listed) lost.delete(id);
  for (const id of lost) if (Date.now() - madeAt(id) > SAVING_MS) drop(id);
}

/** Later than the pick before it, whatever the clock does. */
const pickedNow = (now: UserPhotos): number => Math.max(Date.now(), now.at + 1);

/** Puts a photo at the end of the list, and up on screen unless `up` is false.
 *  Tells whether the browser kept it, has it only until the page closes, or can't read it to its end. */
export async function addUserPhoto(photo: { file: Blob; w: number; h: number; kind?: "clip" }, up = true): Promise<"kept" | "brief" | "unreadable"> {
  const id = newId();
  const { w, h, kind } = photo;
  let kept: boolean;
  try {
    kept = await keep(id, kind ? await indexFirst(photo.file) : photo.file);
  } catch {
    drop(id);
    return "unreadable";
  }
  if (!kept) {
    drop(id);
    unkept.add(id);
  }
  // A clip is the visitor's own file, whose disk may be unplugged: once there is a copy, that is played.
  if (!kept || !kind) inHand.set(id, photo.file);
  hang(kind ? { id, w, h, kind } : { id, w, h }, up);
  return kept ? "kept" : "brief";
}

/** Puts a camera that has just been turned on up on screen, in the place of the one before it. */
export function cameraOn(on: { device: string; w: number; h: number }): void {
  const now = latest();
  camera = { id: newId(), kind: "camera", ...on };
  turnedOn.push(camera.id);
  hear();
  save({ up: camera.id, at: pickedNow(now), list: withCamera(now.list) });
}

/** Turns the camera off, on the pop-out too. `why`: nobody asked for it (`cameraTrouble`). */
export function cameraOff(why?: string): void {
  const now = latest();
  const gone = camera;
  camera = null;
  if (gone) stopCamera(gone.device ?? "");
  if (gone && !isPopOut()) {
    for (const id of turnedOn) off.add(id);
    hear().postMessage([...off]);
  }
  save({ ...(gone ? without(now, gone.id) : now), cameraTrouble: why });
}

const OFF_CHANNEL = "svl-camera-off";
/** Every camera this page has turned on. The pop-out may still show one from before the last. */
const turnedOn: string[] = [];
let channel: BroadcastChannel | null = null;
/** The main window says which cameras are off, and says it again to a pop-out that asks about one of them: it may not have been listening yet. */
function hear(): BroadcastChannel {
  if (channel) return channel;
  channel = new BroadcastChannel(OFF_CHANNEL);
  channel.onmessage = ({ data }: MessageEvent<string[] | { on: string }>) => {
    if (!isPopOut()) {
      if (!Array.isArray(data) && off.has(data.on)) channel!.postMessage([...off]);
    } else if (Array.isArray(data)) {
      for (const id of data) off.add(id);
      if (camera && off.has(camera.id)) cameraOff();
    }
  };
  return channel;
}
function askWhetherOff(id: string): void {
  hear().postMessage({ on: id });
}

function hang(photo: UserPhoto, up: boolean): void {
  const now = latest();
  const own = now.list.filter((p) => !isCamera(p));
  const gone = own.slice(0, Math.max(0, own.length + 1 - MAX_PHOTOS));
  const list = withCamera([...own.slice(gone.length), photo]);
  if (up || !list.some((p) => p.id === now.up)) save({ up: photo.id, at: pickedNow(now), list });
  else save({ ...now, list });
  for (const { id } of gone) forget(id);
}

export function showUserPhoto(id: string): void {
  const now = latest();
  if (now.list.some((p) => p.id === id)) save({ ...now, up: id, at: pickedNow(now) });
}

/** The same pick once more. Only a pick makes the pop-out differ from this window, so
 *  Play can then send it photos that came in behind the one that is up. */
export function pickAgain(): void {
  const now = latest();
  if (now.up !== null) save({ ...now, at: now.at + 1 });
}

/** Takes a photo away for good, or turns the camera off (`why`: cameraOff). */
export function removeUserPhoto(id: string, why?: string): void {
  if (id === camera?.id) return cameraOff(why);
  const now = latest();
  if (!now.list.some((p) => p.id === id)) return;
  save(without(now, id));
  forget(id);
}

/** The photo after it comes up in its place. */
function without(now: UserPhotos, id: string): UserPhotos {
  const at = now.list.findIndex((p) => p.id === id);
  const list = now.list.filter((p) => p.id !== id);
  return { ...now, up: now.up === id ? (list[at % Math.max(1, list.length)]?.id ?? null) : now.up, list };
}

function forget(id: string): void {
  inHand.delete(id);
  unkept.delete(id);
  drop(id);
}

function drop(id: string): void {
  void ask("readwrite", (table) => table.delete(id));
  void ask("readwrite", (table) => table.delete(IDBKeyRange.bound(partKey(id, 1), partKey(id, 9999))));
}

readAgain();
if (!isPopOut()) void sweep();
