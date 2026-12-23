/**
 * The visitor's own photos (scenes/photo). They stay in this browser: the
 * pictures in its database (IndexedDB), and which ones there are and which
 * one is up in localStorage. Nothing here sends them anywhere.
 *
 * The list is mirrored to the pop-out window like any other store
 * (net/syncedStores.ts), and that window finds the pictures in the same
 * database. It never joins a room's look (ROOM_EXCLUDED_PREFIXES): another
 * device has no such pictures.
 *
 * `up` is the photo somebody picked. While music steps through the list,
 * photoTexture.ts counts on from there by itself, in each window alike, so no
 * render loop writes here.
 *
 * Where the browser keeps no database (it is full, or blocked) a photo lasts
 * until the page closes, and the pop-out doesn't have it.
 */

import { parseSyncedObject, registerSyncedStore } from "../net/syncedStores.ts";

const KEY = "vibe.photos";
const DB_NAME = "svl-photos";
const TABLE = "photos";

/** More would fill a phone, and nobody finds a photo in a longer row. */
export const MAX_PHOTOS = 40;

export interface UserPhoto {
  id: string;
  /** Its size as kept (photoFile.ts), in pixels. */
  w: number;
  h: number;
}

export interface UserPhotos {
  /** Null only while there are none. */
  up: string | null;
  /** One more every time somebody puts a photo up, so that picking the same one again counts too. */
  picks: number;
  list: readonly UserPhoto[];
}

const NONE: UserPhotos = { up: null, picks: 0, list: [] };

/** Null for text that is no list of this store's. */
function parse(raw: string | null): UserPhotos | null {
  try {
    const stored = parseSyncedObject(raw);
    if (!stored) return NONE;
    if (!Array.isArray(stored.list)) return null;
    const list = (stored.list as unknown[]).flatMap((entry): UserPhoto[] => {
      const { id, w, h } = (entry ?? {}) as Partial<UserPhoto>;
      return typeof id === "string" && Number(w) > 0 && Number(h) > 0 ? [{ id, w: Number(w), h: Number(h) }] : [];
    });
    const up = list.find((p) => p.id === stored.up) ?? list[0];
    return up ? { up: up.id, picks: Number(stored.picks) || 0, list } : NONE;
  } catch {
    return null;
  }
}

function read(): UserPhotos | null {
  try {
    return parse(localStorage.getItem(KEY));
  } catch {
    return NONE;
  }
}

let photos: UserPhotos = read() ?? NONE;

registerSyncedStore(KEY, () => {
  const next = read();
  if (next && JSON.stringify(next) !== JSON.stringify(photos)) set(next);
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
  const kept = next.list.length > 0 ? next : NONE;
  try {
    if (kept === NONE) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(kept));
  } catch {
    // Kept for this session.
  }
  set(kept);
}

/** The list as it is now: another tab of the app may have written it since. */
const latest = (): UserPhotos => read() ?? photos;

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

/** One request on the table; null when it fails, or without a database. */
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

/** Kept as bytes and type: Safari has lost stored Blobs. */
interface Kept {
  type: string;
  bytes: ArrayBuffer;
}

export async function userPhotoFile(id: string): Promise<Blob | null> {
  const held = inHand.get(id);
  if (held) return held;
  const kept = await ask<Kept | undefined>("readonly", (table) => table.get(id) as IDBRequest<Kept | undefined>);
  return kept ? new Blob([kept.bytes], { type: kept.type }) : null;
}

/** Puts a photo at the end of the list, and up on screen unless `up` is false. */
export async function addUserPhoto(photo: { file: Blob; w: number; h: number }, up = true): Promise<void> {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  inHand.set(id, photo.file);
  const kept: Kept = { type: photo.file.type, bytes: await photo.file.arrayBuffer() };
  await ask("readwrite", (table) => table.put(kept, id));
  const now = latest();
  const gone = now.list.slice(0, Math.max(0, now.list.length + 1 - MAX_PHOTOS));
  const list = [...now.list.slice(gone.length), { id, w: photo.w, h: photo.h }];
  if (up || !list.some((p) => p.id === now.up)) save({ up: id, picks: now.picks + 1, list });
  else save({ ...now, list });
  for (const { id: old } of gone) forget(old);
}

export function showUserPhoto(id: string): void {
  const now = latest();
  if (now.list.some((p) => p.id === id)) save({ ...now, up: id, picks: now.picks + 1 });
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
  void ask("readwrite", (table) => table.delete(id));
}
