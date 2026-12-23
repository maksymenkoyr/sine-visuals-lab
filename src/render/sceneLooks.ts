import { deflateSync, inflateSync, strFromU8, strToU8 } from "fflate";
import type { SceneSetting } from "./sceneSettings.ts";
import { getSceneSetting, setSceneSetting, settingDefault, variantFirst } from "./sceneSettings.ts";
import { isOnAuto, seedAuto, setAutoEnabled } from "./autoTune.ts";
import { fitCustom, getCustomValue, resetCustomValue, setCustomValue, stretchSlider } from "./customValues.ts";
import { defaultDriveSetting, sameDriveSetting, type DriveSetting } from "./drives.ts";
import { encodeDriveSetting, getDriveSetting, resetDriveSetting, sanitizeDriveSetting, setDriveSetting, type StoredDriveSetting } from "./driveStore.ts";
import { LEGACY_NODE_ID_RE, legacyNodeFrom, type LegacyNode } from "./wireMod.ts";

/**
 * Named, shareable snapshots of one scene's own settings — the sliders in the
 * device menu's Scene card. Not "Preset": that word already means the
 * rendering quality tier (quality.ts's QualityPreset, qualityPref.ts). Not
 * Sensitivity/Expansion/Smoothing, band gains, auto-gain, quality, or power
 * mode either — those are device/room-specific and stay untouched by a Look.
 *
 * autoTune.ts's own store lists only the settings a user has switched TO
 * auto (opt-in, off by default), and the renderer reads resolveSceneSetting
 * (the music-driven value when auto, the raw stored number otherwise), not
 * the raw stored number directly. So a Look that carried every slider's
 * number, auto or not, would silently do nothing on any auto key — the
 * number would sit in sceneSettings.ts's store, shadowed by whatever the
 * music resolves to. A Look therefore stores exactly the settings that
 * aren't auto: the ones a plain apply wouldn't already reproduce. Since
 * Auto is off by default, a captured Look will usually list most or all of
 * a scene's non-variant settings in `manual` (longer codes than when Auto
 * shipped on, same format).
 *
 * applyLook is authoritative, not additive: every spec in the scene is set,
 * not just the keys the Look lists. A key absent from the Look is put back
 * to its default AND back to auto — so applying Look A then Look B can't
 * leave one of A's pins bleeding through B, and a link's sender/receiver
 * converge on identical state.
 *
 * Share-code format is version-tagged JSON (`{v:1,n,s,m,d}`), base64url of
 * its UTF-8 bytes — or, when that is shorter, the same bytes deflated and
 * marked with a leading `Z` (a JSON code starts `ey`, so the two never
 * collide). encodeLook picks the shorter; decodeLook reads both, so every
 * link ever made still opens, while an app from before `Z` codes reads a
 * short one as a code that didn't parse. `d` is optional — added for SceneSetting.drive
 * (src/render/drives.ts) without bumping `v`: an old code simply lacks it,
 * and an old app decoding a new code just ignores the unknown key, same as
 * any other schema-outlives-the-link case this format tolerates. decodeLook
 * never throws — a malformed or future-versioned code (a link outlives this
 * schema) comes back null, and the caller decides what "didn't parse" means.
 *
 * `p` is the palette that was showing when the look was saved (palette.ts —
 * one room-wide choice, so it isn't a scene setting), added the same way as
 * `d`: optional, no `v` bump, an unknown id is ignored on apply. A look
 * saved before it existed leaves the palette alone.
 *
 * A non-integer slider value is written to `CODE_DIGITS` significant digits:
 * the sliders are continuous, so a dragged one holds a long float that
 * deflate can't shrink, and those digits were most of a code's length. The
 * difference is far below what a slider can show. Integers (enum indexes,
 * counts) are written exactly.
 *
 * Each `d` entry is one setting's captured `DriveSetting` (drives.ts), wire-
 * encoded as whichever of two shapes is smaller: a one-source, weight-1,
 * Graded, unconditioned, unmuted `add` patch — the identity shape a plain
 * `DriveChoice` used to be, before this store had patches — encodes as that
 * bare `DriveChoice` (a string id, or `{source:"beat"|"line", …}`), so a
 * link built by an app from before patches existed still decodes here, and a
 * link built by this app for a setting nobody has multi-sourced still
 * decodes on that older app. Anything else (more than one source, a non-
 * `add` mix, a non-1 weight, a non-Graded height, a marked condition, or a
 * muted source, a wire modifier) encodes as the compact patch `{m: DriveMix,
 * s: [{c: DriveChoice, w?: number, h?: HitHeight, g?: 1, o?: 1, x?: …}, …]}`
 * — a source's own `g`/`o` are `DriveSource.when`/`.off`, `x` its modifier
 * (wireMod.ts), and an old app ignores an `x` it does not know, reading
 * that wire plain (drives.ts's own header covers
 * what each does) — an old app ignores a `d` entry it can't parse as a plain
 * choice the same way it ignores `d` itself (ignore the unknown shape, fall
 * back to the setting's own default). This is the exact same
 * `StoredDriveSetting` shape `DriveEntry.patch` persists to localStorage as —
 * one canonical wire shape for a DriveSetting crossing either boundary, the
 * same way a bare `DriveChoice` already served both before patches
 * existed — so `encodeDriveSetting`/`sanitizeDriveSetting` (driveStore.ts)
 * are reused here rather than re-derived.
 *
 * The `h` field is read, never written: while modifiers were cards of their
 * own, a code's wires named them (`{source:"shaped", id}` in `d`) and `h`
 * carried each one's definition by that id. Decoding turns each such wire
 * into the plain wire carrying that modifier (driveStore.ts's
 * sanitizeDriveSetting), and a saved Look of that age is converted the same
 * way when the store loads (migrateLegacyLook).
 *
 * A saved Look's `drives` go through sanitizeDriveSetting too, when the store
 * loads and when a Look is applied, so a signal retired from the catalogue
 * (signals.ts's RETIRED_SIGNALS) lands on its successor in a Look saved before
 * it. An entry that fails is dropped from that Look alone.
 */
export interface SceneLook {
  name: string;
  sceneId: string;
  /** Settings pinned by hand, and the value each was pinned to. A key absent
   *  here goes back to auto at its spec default when the Look is applied —
   *  applyLook (below) is what actually enforces that, not an "absent means
   *  auto" default in autoTune.ts's own store (that store now defaults every
   *  key to manual; a Look's apply is what puts an omitted key into auto). */
  manual: Record<string, number>;
  /** Each drive setting's captured `DriveSetting` (src/render/drives.ts),
   *  only for a setting whose setting isn't already its own `drive.default`
   *  — same "only what a plain apply wouldn't already reproduce" rule as
   *  `manual`. Omitted entirely when every
   *  drive setting was already at its default, and always on a Look
   *  captured before this field existed; applyLook treats a key absent here
   *  the same way it treats one absent from `manual` — back to default,
   *  authoritative. */
  drives?: Record<string, DriveSetting>;
  /** The palette (palette.ts id) showing when the look was saved; absent on
   *  a look saved before looks carried one. */
  paletteId?: string;
  /** Applying it changes the settings it lists and nothing else: a Random roll
   *  (randomLook.ts) and the way back from one. Never saved or shared. */
  partial?: true;
}

const STORAGE_KEY = "vibe.looks";
const CODE_VERSION = 1;
/** Significant digits a non-integer value keeps in a share code. */
const CODE_DIGITS = 4;
/** Longest name decodeLook keeps from a share code. Only the name is clipped
 *  (links in the wild must keep decoding): it becomes the upsert key and is
 *  saved on page load, so an untrusted code shouldn't set its size. */
const MAX_SHARED_NAME = 60;

type Store = Record<string, SceneLook[]>;

function loadInitial(): Store {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

/** `h`'s entries (this file's header) by id, or null when any is malformed. */
function legacyNodesOf(raw: unknown): Map<string, LegacyNode> | null {
  const out = new Map<string, LegacyNode>();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  for (const [id, value] of Object.entries(raw)) {
    if (!LEGACY_NODE_ID_RE.test(id)) return null;
    const node = legacyNodeFrom(value);
    if (node === null) return null;
    out.set(id, node);
  }
  return out;
}

/** A Look saved while modifiers were cards of their own: its `shapingNodes`
 *  folded into its wires (this file's header). Returns whether it changed. */
function migrateLegacyLook(look: SceneLook & { shapingNodes?: unknown }): boolean {
  if (look.shapingNodes === undefined) return false;
  const nodes = legacyNodesOf(look.shapingNodes) ?? new Map<string, LegacyNode>();
  delete look.shapingNodes;
  if (!look.drives) return true;
  for (const [key, setting] of Object.entries(look.drives)) {
    const raw = setting === "scene" ? "scene" : { m: setting.mix, s: setting.sources.map((src) => ({ ...encodeSource(src), c: src.choice })) };
    const next = sanitizeDriveSetting(raw, nodes);
    if (next === null) delete look.drives[key];
    else look.drives[key] = next;
  }
  return true;
}

/** One stored source's fields besides its choice (driveStore.ts's compact form). */
function encodeSource(src: { weight: number; height?: string; when?: true; off?: true; every?: number }): Record<string, unknown> {
  return {
    w: src.weight,
    ...(src.height !== undefined ? { h: src.height } : {}),
    ...(src.when ? { g: 1 } : {}),
    ...(src.off ? { o: 1 } : {}),
    ...(src.every !== undefined ? { e: src.every } : {}),
  };
}

const NO_NODES: ReadonlyMap<string, LegacyNode> = new Map();

/** One saved drive setting as the current catalogue reads it (a retired
 *  signal id moves to its successor), or null when it is not a setting at all. */
function currentDriveSetting(setting: unknown): DriveSetting | null {
  try {
    return sanitizeDriveSetting(encodeDriveSetting(setting as DriveSetting), NO_NODES);
  } catch {
    return null;
  }
}

/** A saved Look's `drives` entries, each through sanitizeDriveSetting; one
 *  that fails is dropped from this Look and the rest stay. Returns whether
 *  anything changed. */
function cleanLookDrives(look: SceneLook): boolean {
  if (!look.drives || typeof look.drives !== "object") return false;
  let changed = false;
  for (const [key, setting] of Object.entries(look.drives)) {
    const next = currentDriveSetting(setting);
    if (next === null) {
      delete look.drives[key];
      changed = true;
    } else if (!sameDriveSetting(next, setting)) {
      look.drives[key] = next;
      changed = true;
    }
  }
  return changed;
}

const cache: Store = loadInitial();
{
  let changed = false;
  for (const list of Object.values(cache)) {
    if (!Array.isArray(list)) continue;
    for (const look of list) {
      if (!look || typeof look !== "object") continue;
      if (migrateLegacyLook(look)) changed = true;
      if (cleanLookDrives(look)) changed = true;
    }
  }
  if (changed) persist();
}

function persist(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cache));
  } catch {
    // Not fatal — looks just won't persist across reloads.
  }
}

export function listLooks(sceneId: string): SceneLook[] {
  return cache[sceneId] ?? [];
}

/** Upsert by name — saving over an existing name replaces it in place rather
 *  than appending a duplicate. */
export function saveLook(look: SceneLook): void {
  const list = (cache[look.sceneId] ??= []);
  const i = list.findIndex((l) => l.name === look.name);
  if (i >= 0) list[i] = look;
  else list.push(look);
  persist();
}

/** Saves a look that arrived from a share link, without ever replacing one of
 *  the visitor's own: a saved look of the same name with different contents
 *  sends the incoming one to the first free "name (2)", "name (3)", … An
 *  identical look already saved is left as is. Returns the look as stored.
 *  (saveLook alone upserts by name — right for the visitor saving their own
 *  look, wrong for a link that can name itself anything.) */
export function saveSharedLook(look: SceneLook): SceneLook {
  const list = listLooks(look.sceneId);
  const sameName = list.find((l) => l.name === look.name);
  if (sameName && encodeLook({ ...sameName, name: "" }) === encodeLook({ ...look, name: "" })) return sameName;
  let name = look.name;
  for (let n = 2; list.some((l) => l.name === name); n++) name = `${look.name} (${n})`;
  const saved = name === look.name ? look : { ...look, name };
  saveLook(saved);
  return saved;
}

/** Renames a saved look in place (it keeps its spot in the list). Returns
 *  false, changing nothing, when `to` is blank or already names another look
 *  of this scene — renaming must never silently replace one. */
export function renameLook(sceneId: string, from: string, to: string): boolean {
  const list = cache[sceneId];
  const look = list?.find((l) => l.name === from);
  if (!list || !look || !to || list.some((l) => l !== look && l.name === to)) return false;
  look.name = to;
  persist();
  return true;
}

export function deleteLook(sceneId: string, name: string): void {
  const list = cache[sceneId];
  if (!list) return;
  const next = list.filter((l) => l.name !== name);
  if (next.length === 0) delete cache[sceneId];
  else cache[sceneId] = next;
  persist();
}

export function captureLook(name: string, sceneId: string, specs: readonly SceneSetting[]): SceneLook {
  const manual: Record<string, number> = {};
  let drives: Record<string, DriveSetting> | undefined;
  for (const spec of specs) {
    // The variant (SceneSetting.variant) is always carried, auto or not:
    // every other key is stored per variant option, so a Look that left it
    // out would apply its keys into whatever option the receiver was on.
    // A custom value (customValues.ts) is the number on screen, so it is the
    // one carried; an app that predates custom values clamps it on apply.
    if (spec.variant || !isOnAuto(sceneId, spec)) {
      manual[spec.key] = getCustomValue(sceneId, spec.key) ?? getSceneSetting(sceneId, spec);
    }
    if (spec.drive) {
      const setting = getDriveSetting(sceneId, spec);
      if (sameDriveSetting(setting, defaultDriveSetting(spec))) continue;
      (drives ??= {})[spec.key] = setting;
    }
  }
  return { name, sceneId, manual, drives };
}

/** Sets every spec in the scene — pins the keys the Look lists, and returns
 *  every other key to auto at its default. See the module header for why
 *  this has to be authoritative rather than additive. Same rule for a
 *  `SceneSetting.drive` spec's setting: listed in `look.drives` -> set to
 *  that setting, absent -> back to `spec.drive.default`. A `partial` look is
 *  the exception: it leaves alone what it doesn't list, every wire included. */
export function applyLook(look: SceneLook, specs: readonly SceneSetting[]): void {
  // The variant goes first (sceneSettings.ts's variantFirst): every other
  // key is stored per variant option, so it has to be switched before they
  // are written or the Look would land in the profile being left.
  for (const spec of variantFirst(specs)) {
    const value = look.manual[spec.key];
    if (value !== undefined) {
      setAutoEnabled(look.sceneId, spec.key, false);
      // The store takes the slider's nearest end; a value past it goes back
      // on top as a custom value, its slider stretched to it, bounded like a
      // typed one since a share link can carry any number. Without one, the
      // setting's custom value and stretch go (authoritative, as above).
      setSceneSetting(look.sceneId, spec, value);
      const custom = fitCustom(spec, value);
      if (custom !== null) {
        setCustomValue(look.sceneId, spec.key, custom);
        stretchSlider(look.sceneId, spec.key, custom);
      } else resetCustomValue(look.sceneId, spec.key);
    } else if (!look.partial) {
      const base = settingDefault(look.sceneId, spec);
      setSceneSetting(look.sceneId, spec, base);
      resetCustomValue(look.sceneId, spec.key);
      seedAuto(look.sceneId, spec.key, base);
      setAutoEnabled(look.sceneId, spec.key, true);
    }
    if (spec.drive && !look.partial) {
      const raw = look.drives?.[spec.key];
      const setting = raw === undefined ? null : currentDriveSetting(raw);
      if (setting !== null) setDriveSetting(look.sceneId, spec, setting);
      else resetDriveSetting(look.sceneId, spec);
    }
  }
}

const COMPRESSED_PREFIX = "Z";

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(code: string): Uint8Array {
  const padded = code.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

/** Most a deflated code may unpack to. A link can carry anything, so inflating
 *  into a fixed buffer cuts a decompression bomb off: the output ends short,
 *  no longer parses as JSON, and decodeLook returns null. Far above any look. */
const MAX_UNPACKED_BYTES = 1 << 16;

function fromBase64Url(code: string): string {
  if (code.startsWith(COMPRESSED_PREFIX)) {
    const packed = base64UrlToBytes(code.slice(1));
    return strFromU8(inflateSync(packed, { out: new Uint8Array(MAX_UNPACKED_BYTES) }));
  }
  return strFromU8(base64UrlToBytes(code));
}

export function encodeLook(look: SceneLook): string {
  const payload: {
    v: number;
    n: string;
    s: string;
    m: Record<string, number>;
    d?: Record<string, StoredDriveSetting>;
    p?: string;
  } = {
    v: CODE_VERSION,
    n: look.name,
    s: look.sceneId,
    m: {},
  };
  for (const [key, value] of Object.entries(look.manual)) {
    payload.m[key] = Number.isInteger(value) ? value : Number(value.toPrecision(CODE_DIGITS));
  }
  if (look.drives && Object.keys(look.drives).length > 0) {
    payload.d = {};
    for (const [key, setting] of Object.entries(look.drives)) payload.d[key] = encodeDriveSetting(setting);
  }
  if (look.paletteId) payload.p = look.paletteId;
  const bytes = strToU8(JSON.stringify(payload));
  const plain = bytesToBase64Url(bytes);
  const packed = COMPRESSED_PREFIX + bytesToBase64Url(deflateSync(bytes, { level: 9 }));
  return packed.length < plain.length ? packed : plain;
}

export function decodeLook(code: string): SceneLook | null {
  try {
    const parsed = JSON.parse(fromBase64Url(code));
    if (!parsed || typeof parsed !== "object" || parsed.v !== CODE_VERSION) return null;
    if (typeof parsed.n !== "string" || typeof parsed.s !== "string") return null;
    if (!parsed.m || typeof parsed.m !== "object") return null;
    const manual: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed.m)) {
      if (typeof value !== "number" || !Number.isFinite(value)) return null;
      manual[key] = value;
    }
    // `h`: the modifiers a code from before wire modifiers named (header).
    const nodes = parsed.h === undefined ? new Map<string, LegacyNode>() : legacyNodesOf(parsed.h);
    if (nodes === null) return null;
    let drives: Record<string, DriveSetting> | undefined;
    if (parsed.d !== undefined) {
      if (!parsed.d || typeof parsed.d !== "object") return null;
      drives = {};
      for (const [key, value] of Object.entries(parsed.d)) {
        const setting = sanitizeDriveSetting(value, nodes);
        if (setting === null) return null;
        drives[key] = setting;
      }
    }
    const paletteId = typeof parsed.p === "string" && parsed.p ? parsed.p : undefined;
    return { name: parsed.n.trim().slice(0, MAX_SHARED_NAME) || "Shared look", sceneId: parsed.s, manual, drives, paletteId };
  } catch {
    return null;
  }
}

// In memory only, per scene: what to go back to after a look (also one from a
// share link on page load) or a Random roll that turned out worse.
const undo: Record<string, SceneLook[]> = {};
const UNDO_STEPS = 10;

/** `paletteId` is the palette showing now, so Undo can put it back too. `next`
 *  is the look about to be applied: before a partial one, only what it changes
 *  is kept (and the variant, whose profile that belongs to), so that Undo
 *  leaves the rest alone as well. */
export function primeUndo(sceneId: string, specs: readonly SceneSetting[], paletteId?: string, next?: SceneLook): void {
  const kept = next?.partial ? specs.filter((s) => s.variant || s.key in next.manual) : specs;
  const before: SceneLook = { ...captureLook("", sceneId, kept), paletteId, partial: next?.partial };
  undo[sceneId] = [...(undo[sceneId] ?? []), before].slice(-UNDO_STEPS);
}

export function takeUndo(sceneId: string): SceneLook | null {
  return undo[sceneId]?.pop() ?? null;
}

export function hasUndo(sceneId: string): boolean {
  return (undo[sceneId]?.length ?? 0) > 0;
}
