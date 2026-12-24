/**
 * The "Play will change" list on the desk (issue #620): every difference
 * between NEXT (the main window's look, the preview) and LIVE (what the pop-out
 * output shows, the held program). Each difference is one row, and a row can
 * be sent on its own (`takeRow`: LIVE with just that row taken from NEXT) or
 * dropped (`dropRowText`: NEXT's storage with LIVE's value put back). Pure
 * over the OutputState values outputSync.ts already carries; no DOM.
 *
 * A row is a difference on screen, not in the stored text. Only the scene on
 * screen counts: tuning another scene, or opening its pad, changes nothing
 * here until that scene is picked. And applying a look writes every setting
 * out, defaults included, so the caller's `EntryReading` says which entries
 * draw what an untouched setting draws. `pictureKey` reads a look the same way,
 * for the pop-out's "does the output match the preview" (outputSync.ts): the
 * two agree, there are rows exactly when the keys differ.
 *
 * A store kept per scene (SCENE_STORE_KEYS) gives one row per (scope, key), so
 * one slider is one row; every other storage key gives one row for its whole
 * text. A scene change is a single row on its own: the scene's whole look
 * travels with it, so there is nothing smaller to send.
 */
import type { OutputState } from "./outputSync.ts";
import { isScopeOf, ONE_SCENE_KEYS, SCENE_STORE_KEYS, SHELF_KEYS, VOLATILE_PREFIXES } from "./syncedStores.ts";

/** What a stored entry draws, undefined when an untouched setting draws the
 *  same (render/drawnEntry.ts, the one that knows the scenes' settings). */
export type EntryReading = (storageKey: string, scope: string, key: string, value: unknown) => unknown;

const asStored: EntryReading = (_storageKey, _scope, _key, value) => value;

export type LookRow =
  | { id: "scene"; kind: "scene"; from: string; to: string }
  | { id: "palette"; kind: "palette"; from: string; to: string }
  | { id: string; kind: "key"; storageKey: string; from: string | null; to: string | null }
  | { id: string; kind: "entry"; storageKey: string; scope: string; key: string; from: unknown; to: unknown };

/** NEXT against LIVE. A different scene gives that one row only. Otherwise:
 *  palette, then every differing entry of the scene stores, then every other
 *  differing key, each group sorted by id. */
export function diffLooks(next: OutputState, live: OutputState, reading: EntryReading = asStored): LookRow[] {
  if (next.scene !== live.scene) return [{ id: "scene", kind: "scene", from: live.scene, to: next.scene }];
  const rows: LookRow[] = [];
  if (next.palette !== live.palette) rows.push({ id: "palette", kind: "palette", from: live.palette, to: next.palette });
  rows.push(...entryRows(drawnEntries(live, reading), drawnEntries(next, reading)).sort(byId));
  const from = otherTexts(live);
  const to = otherTexts(next);
  const keys: LookRow[] = [];
  for (const key of new Set([...from.keys(), ...to.keys()])) {
    if (from.get(key) !== to.get(key)) keys.push({ id: `k:${key}`, kind: "key", storageKey: key, from: from.get(key) ?? null, to: to.get(key) ?? null });
  }
  rows.push(...keys.sort(byId));
  return rows;
}

/** One text per picture: the same for two looks exactly when diffLooks has no rows for them. */
export function pictureKey(s: OutputState, reading: EntryReading = asStored): string {
  const entries = [...drawnEntries(s, reading)].map(([id, e]) => [id, JSON.stringify(e.value)]);
  return JSON.stringify([s.scene, s.palette, entries.sort(), [...otherTexts(s)].sort()]);
}

/** LIVE with only `row` taken from NEXT (a scene row gives NEXT itself). The
 *  shelves are NEXT's too: they make no row, and this one may point into one. */
export function takeRow(live: OutputState, next: OutputState, row: LookRow): OutputState {
  if (row.kind === "scene") return next;
  const storage = { ...live.storage };
  for (const key of SHELF_KEYS) {
    const text = rawOf(next.storage, key);
    if (text === null) delete storage[key];
    else setOwn(storage, key, text);
  }
  if (row.kind === "palette") return { ...live, storage, palette: next.palette };
  if (row.kind === "key") {
    const text = rawOf(next.storage, row.storageKey);
    if (text === null) delete storage[row.storageKey];
    else setOwn(storage, row.storageKey, text);
  } else {
    // Parsed afresh from NEXT, so the object written into LIVE is a copy.
    const obj = readNested(rawOf(live.storage, row.storageKey));
    putEntry(obj, row.scope, row.key, entryOf(readNested(rawOf(next.storage, row.storageKey)), row.scope, row.key));
    if (Object.keys(obj).length > 0) setOwn(storage, row.storageKey, JSON.stringify(obj));
    else delete storage[row.storageKey];
  }
  return { ...live, storage };
}

/** NEXT once a scene row is dropped: LIVE's look, but with every other scene as
 *  NEXT has it stored. Tuning a scene that isn't on screen makes no row, so
 *  going back to LIVE must not take it away unseen. */
export function dropSceneRow(next: OutputState, live: OutputState): OutputState {
  const storage = { ...live.storage };
  for (const key of SCENE_STORE_KEYS) {
    const stores = [readNested(rawOf(next.storage, key)), readNested(rawOf(live.storage, key))];
    const obj: Record<string, unknown> = {};
    stores.forEach((store, isLive) => {
      for (const scope of Object.keys(store)) if (isScopeOf(scope, live.scene) === Boolean(isLive)) setOwn(obj, scope, store[scope]);
    });
    if (Object.keys(obj).length > 0) setOwn(storage, key, JSON.stringify(obj));
    else delete storage[key];
  }
  for (const [key, scene] of ONE_SCENE_KEYS) {
    if (scene === live.scene) continue;
    const text = rawOf(next.storage, key);
    if (text === null) delete storage[key];
    else setOwn(storage, key, text);
  }
  return { ...live, storage };
}

/** The text NEXT's storage should hold for `row.storageKey` once the row is
 *  dropped (LIVE's value put back), null to remove the key. Undefined for a
 *  scene or palette row, which the caller drops another way. */
export function dropRowText(next: OutputState, live: OutputState, row: LookRow): string | null | undefined {
  if (row.kind === "scene" || row.kind === "palette") return undefined;
  if (row.kind === "key") return rawOf(live.storage, row.storageKey);
  const obj = readNested(rawOf(next.storage, row.storageKey));
  putEntry(obj, row.scope, row.key, entryOf(readNested(rawOf(live.storage, row.storageKey)), row.scope, row.key));
  return Object.keys(obj).length > 0 ? JSON.stringify(obj) : null;
}

const byId = (a: LookRow, b: LookRow): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Whether a storage key is part of the look (what stateKey compares). Shelves
 *  and keys the main window rewrites itself are not: applying a look must
 *  leave those alone. */
export function isLookKey(key: string): boolean {
  return !SHELF_KEYS.has(key) && !VOLATILE_PREFIXES.some((p) => key.startsWith(p));
}

/** The look's keys that are one text each, less the empty stores: one that
 *  writes "{}" on first touch draws what an absent key draws. */
function otherTexts(s: OutputState): Map<string, string> {
  const drawn = (key: string): boolean => isLookKey(key) && !SCENE_STORE_KEYS.has(key) && (ONE_SCENE_KEYS.get(key) ?? s.scene) === s.scene;
  return new Map(Object.entries(s.storage).filter(([key, text]) => drawn(key) && text !== "{}"));
}

interface DrawnEntry {
  storageKey: string;
  scope: string;
  key: string;
  value: unknown;
}

/** What the scene on screen has stored that draws, by row id. */
function drawnEntries(s: OutputState, reading: EntryReading): Map<string, DrawnEntry> {
  const out = new Map<string, DrawnEntry>();
  for (const storageKey of SCENE_STORE_KEYS) {
    const store = readNested(rawOf(s.storage, storageKey));
    for (const scope of Object.keys(store)) {
      if (!isScopeOf(scope, s.scene)) continue;
      const entries = scopeOf(store, scope) ?? {};
      for (const key of Object.keys(entries)) {
        const value = reading(storageKey, scope, key, entries[key]);
        if (value !== undefined) out.set(`e:${storageKey}|${scope}|${key}`, { storageKey, scope, key, value });
      }
    }
  }
  return out;
}

function entryRows(live: Map<string, DrawnEntry>, next: Map<string, DrawnEntry>): LookRow[] {
  const rows: LookRow[] = [];
  for (const [id, { storageKey, scope, key }] of new Map([...live, ...next])) {
    const from = live.get(id)?.value;
    const to = next.get(id)?.value;
    if (JSON.stringify(from) !== JSON.stringify(to)) rows.push({ id, kind: "entry", storageKey, scope, key, from, to });
  }
  return rows;
}

/** A nested store's object. Unreadable text, or anything but a plain object,
 *  reads as empty; both sides of a diff are read the same way. */
function readNested(raw: string | null): Record<string, unknown> {
  if (raw === null) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function entryOf(obj: Record<string, unknown>, scope: string, key: string): unknown {
  return own(scopeOf(obj, scope) ?? {}, key);
}

/** Sets or removes one entry in a nested object, then removes the scope when
 *  it is left empty so no empty scope object lingers in storage. */
function putEntry(obj: Record<string, unknown>, scope: string, key: string, entry: unknown): void {
  const inner = scopeOf(obj, scope) ?? {};
  if (entry === undefined) delete inner[key];
  else setOwn(inner, key, entry);
  if (Object.keys(inner).length > 0) setOwn(obj, scope, inner);
  else delete obj[scope];
}

function scopeOf(obj: Record<string, unknown>, scope: string): Record<string, unknown> | undefined {
  const v = own(obj, scope);
  return isRecord(v) ? v : undefined;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function rawOf(storage: Record<string, string>, key: string): string | null {
  return own(storage, key) ?? null;
}

/** Own keys only: a stored name such as "constructor" must not read as a prototype member. */
function own<T>(obj: Record<string, T>, key: string): T | undefined {
  // biome-ignore lint/suspicious/noPrototypeBuiltins: the method is called from Object.prototype, so a parsed object with its own "hasOwnProperty" key cannot shadow it (Object.hasOwn is past the es2017 target)
  return Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined;
}

/** Own-property write: a stored key named "__proto__" must stay data, not reach the prototype. */
function setOwn<T>(obj: Record<string, T>, key: string, value: T): void {
  Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true });
}
