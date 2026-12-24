/**
 * The visitor's own photos (scenes/photo). They stay in this browser: the
 * pictures in its database (IndexedDB), and which ones there are and which
 * one is up in localStorage. Nothing here sends them anywhere.
 *
 * The two texts are mirrored to the pop-out window like any other store
 * (net/syncedStores.ts), and that window finds the pictures in the same
 * database. Neither joins a room's look (ROOM_EXCLUDED_PREFIXES): another
 * device has no such pictures. The list is a shelf (SHELF_KEYS), so putting an
 * older look back never loses a photo; which one is up belongs to the look.
 *
 * `up` is the photo somebody picked. While music steps through the list,
 * photoTexture.ts counts on from there by itself, in each window alike, so no
 * render loop writes here.
 *
 * A photo taken away is gone at once, whatever the pop-out was last sent: it
 * passes over what it can't find. Where the browser keeps no database (it is
 * full, or blocked) a photo lasts until the page closes, and the pop-out
 * doesn't have it.
 */

import { parseSyncedObject, registerSyncedStore } from "../net/syncedStores.ts";

const LIST_KEY = "vibe.photos";
const UP_KEY = "vibe.photoUp";
const DB_NAME = "svl-photos";
const TABLE = "photos";

/** More would fill a phone, and nobody finds a photo in a longer row. */
export const MAX_PHOTOS = 40;

interface UserPhoto {
  id: string;
  /** Its size as kept (photoFile.ts), in pixels. */
  w: number;
  h: number;
}

export interface UserPhotos {
  /** Null while there are none, or when an older look is back that had none. */
  up: string | null;
  /** One more every time somebody puts a photo up, so that picking the same one again counts too. */
  picks: number;
  list: readonly UserPhoto[];
}

const NONE: UserPhotos = { up: null, picks: 0, list: [] };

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
      const { id, w, h } = (entry ?? {}) as Partial<UserPhoto>;
      return typeof id === "string" && Number(w) > 0 && Number(h) > 0 ? [{ id, w: Number(w), h: Number(h) }] : [];
    });
  });

/** The photos as they are now: another tab of the app may have changed them since. */
function latest(): UserPhotos {
  const kept = unsaved ? null : readList();
  const list = kept ? [...kept, ...photos.list.filter((p) => unkept.has(p.id))] : photos.list;
  const pick = unsaved ? null : read(UP_KEY, (stored) => ({ id: stored?.id ?? null, picks: Number(stored?.picks) || 0 }));
  const { id, picks } = pick ?? { id: photos.up, picks: photos.picks };
  const [first] = list;
  if (!first) return NONE;
  return { up: id === null ? null : (list.find((p) => p.id === id) ?? first).id, picks, list };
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
    [UP_KEY, { id: next.up, picks: next.picks }],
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
  if ((await ask("readwrite", (table) => table.put(kept, id))) === null) unkept.add(id);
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
  unkept.delete(id);
  void ask("readwrite", (table) => table.delete(id));
}
