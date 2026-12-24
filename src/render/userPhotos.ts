/**
 * The visitor's own photos (scenes/photo), and what hangs among them: clips,
 * and this device's cameras. They stay in this browser: the files in its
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
 * A camera is on the list for as long as it is turned on. A page never opens
 * one that was on before it loaded: somebody has to turn it on again.
 */

import { parseSyncedObject, registerSyncedStore } from "../net/syncedStores.ts";
import { indexFirst } from "./clipIndex.ts";

const LIST_KEY = "vibe.photos";
const UP_KEY = "vibe.photoUp";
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
}

const NONE: UserPhotos = { up: null, at: 0, list: [] };

let photos: UserPhotos = NONE;
/** Whether the browser refused the last save: what it has is older than `photos` then. */
let unsaved = false;
/** The photos its database refused. They are this window's alone. */
const unkept = new Set<string>();

/** Null for text that isn't this store's, or none that can be read. */
function read<T>(key: string, from: (stored: Record<string, unknown> | null) => T | null): T | null {
  try {
    return from(parseSyncedObject(localStorage.getItem(key)));
  } catch {
    return null;
  }
}

const readList = (): UserPhoto[] | null =>
  read(LIST_KEY, (stored) => {
    if (!stored) return [];
    if (!Array.isArray(stored.list)) return null;
    return (stored.list as unknown[]).flatMap((entry): UserPhoto[] => {
      const { id, w, h, kind, device } = (entry ?? {}) as Partial<UserPhoto>;
      if (typeof id !== "string" || !(Number(w) > 0) || !(Number(h) > 0)) return [];
      const photo = { id, w: Number(w), h: Number(h) };
      if (kind === "camera") return [{ ...photo, kind, device: typeof device === "string" ? device : "" }];
      return [kind === "clip" ? { ...photo, kind } : photo];
    });
  });

/** The photos as they are now: another tab of the app may have changed them since. */
function latest(): UserPhotos {
  const kept = unsaved ? null : readList();
  const list = kept ? [...kept, ...photos.list.filter((p) => unkept.has(p.id))] : photos.list;
  const pick = unsaved ? null : read(UP_KEY, (stored) => ({ id: stored?.id ?? null, at: Number(stored?.at) || 0 }));
  const { id, at } = pick ?? { id: photos.up, at: photos.at };
  const [first] = list;
  if (!first) return NONE;
  return { up: id === null ? null : (list.find((p) => p.id === id) ?? first).id, at, list };
}

photos = latest();

registerSyncedStore(LIST_KEY, () => {
  const next = latest();
  if (JSON.stringify(next) !== JSON.stringify(photos)) set(next);
});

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
    [LIST_KEY, { list: next.list.filter((p) => !unkept.has(p.id)) }],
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
  set(empty ? NONE : next);
}

/** Bytes this window has added, or could not put into the database. */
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

/** Whether the whole file is in the database. The first part goes last, so an id that is there has all of them. */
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

const newId = (): string => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
/** Later than the pick before it, whatever the clock does. */
const pickedNow = (now: UserPhotos): number => Math.max(Date.now(), now.at + 1);

/** Puts a photo at the end of the list, and up on screen unless `up` is false. Whether the browser kept it. */
export async function addUserPhoto(photo: { file: Blob; w: number; h: number; kind?: "clip" }, up = true): Promise<boolean> {
  const id = newId();
  inHand.set(id, photo.file);
  const kept = await keep(id, photo.kind ? await indexFirst(photo.file) : photo.file);
  if (!kept) {
    drop(id);
    unkept.add(id);
  }
  const { w, h, kind } = photo;
  hang(kind ? { id, w, h, kind } : { id, w, h }, up);
  return kept;
}

/** Puts a camera that is on up on screen, where the one called `instead` hung if there is one. */
export function addUserCamera(camera: { device: string; w: number; h: number }, instead?: string): void {
  const photo: UserPhoto = { id: newId(), kind: "camera", ...camera };
  const now = latest();
  if (!now.list.some((p) => p.id === instead)) hang(photo, true);
  else save({ up: photo.id, at: pickedNow(now), list: now.list.map((p) => (p.id === instead ? photo : p)) });
}

function hang(photo: UserPhoto, up: boolean): void {
  const now = latest();
  const gone = now.list.slice(0, Math.max(0, now.list.length + 1 - MAX_PHOTOS));
  const list = [...now.list.slice(gone.length), photo];
  if (up || !list.some((p) => p.id === now.up)) save({ up: photo.id, at: pickedNow(now), list });
  else save({ ...now, list });
  for (const { id } of gone) forget(id);
}

export function showUserPhoto(id: string): void {
  const now = latest();
  if (now.list.some((p) => p.id === id)) save({ ...now, up: id, at: pickedNow(now) });
}

/** Takes a photo away for good; the one after it comes up in its place. */
export function removeUserPhoto(id: string): void {
  const now = latest();
  const at = now.list.findIndex((p) => p.id === id);
  if (at < 0) return;
  const list = now.list.filter((p) => p.id !== id);
  save({ ...now, up: now.up === id ? (list[at % Math.max(1, list.length)]?.id ?? null) : now.up, list });
  forget(id);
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

// A pop-out's storage is a stand-in with what the main window has just sent (net/outputStorage.ts).
// In the browser's own, a camera is left over from an earlier page.
for (const { id, kind } of photos.list) if (kind === "camera" && localStorage instanceof Storage) removeUserPhoto(id);
