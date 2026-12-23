import type { Scene } from "../render/scene.ts";
import { loadScene, sceneReady } from "../render/lazyScene.ts";
import type { QualityPreset, QualitySettings } from "../render/quality.ts";
import type { FeatureFrame } from "../audio/types.ts";
import { createSyntheticFeed } from "../audio/synthetic.ts";
import { createPreviewRenderer, type PreviewRenderer } from "../render/previewRenderer.ts";
import { createAnimClock, type AnimClock } from "../render/animClock.ts";
import { PALETTES, type Palette } from "../render/palette.ts";
import { INSTAGRAM_URL, SOURCE_URL, SUPPORT_EMAIL, SUPPORTED_BROWSERS } from "../brand.ts";
import { BUILD_INFO, channelBadge, versionHint, versionHref, versionLabel } from "../version.ts";
import { sceneVersionOf } from "../render/sceneVersions.ts";
import { bindHint, hideTooltip } from "./tooltip.ts";
import { DISPLAY_SHARE_GUIDE, type AudioSourceChoice, type SourceState } from "../audio/sourcePref.ts";
import type { CaptureSourceKind } from "../audio/types.ts";
import { createBrandMark, BRAND_RED } from "./brandMark.ts";
import { BANDS_AMBER, FONT_LABEL, FONT_MONO, INPUT_GREEN, SCENE_VIOLET, withAlpha } from "./controlsTheme.ts";
import { GATE_TOLERANCE_MS, RENDER_FPS_CAP_FLOOR, createRenderGate, targetFrameIntervalMs } from "../render/framePace.ts";
import { getPowerMode } from "../render/powerMode.ts";
import { selectDueTiles, type ScheduleCandidate } from "../render/previewSchedule.ts";
import type { SceneStage } from "../render/scenes/index.ts";
import { createPreviewBudgetController, type PreviewBudgetController } from "../render/previewBudget.ts";
import { FLASH_WARNING } from "./flashWarning.ts";
import { NEWS_PICTURE_URL, stillUrl } from "./galleryStills.ts";
import { awayFromMiddle, playingTile } from "./galleryPlay.ts";
import { tileByKey } from "./galleryKeys.ts";
import { createGalleryRow, rowStyles, type GalleryRow } from "./galleryRow.ts";
import { homePage, type HomeNews, type HomeRowId } from "./homeRows.ts";
import { RECOMMENDED, RELEASE_NEWS } from "./homePicks.ts";

export interface GallerySceneEntry {
  scene: Scene;
  /** Whether this device's GPU quality preset can run the scene fullscreen. */
  enabled: boolean;
  stage: SceneStage;
  /** The day it was added, YYYY-MM-DD; null for a paid scene. */
  added: string | null;
  paid: boolean;
  /** Shown on a disabled tile, e.g. "Needs a faster device". */
  reason?: string;
}

export interface GalleryDeps {
  scenes: () => GallerySceneEntry[];
  /** They have been here before today's visit, so a release is news to them. */
  returning: boolean;
  quality: () => QualitySettings;
  /** The real (mic-driven) frame, once audio is running — null before then,
   *  which is what makes tiles fall back to their synthetic groove. */
  liveFrame: () => FeatureFrame | null;
  /** Fired synchronously inside the tile's click handler, so the gesture is
   *  still fresh enough to unlock getUserMedia/AudioContext downstream. */
  onPick: (sceneId: string) => void;
  onDisabledPick: (sceneId: string, reason: string) => void;
  /** Whether this device can offer the Screen source at all — see
   *  src/audio/sourcePref.ts's displayCaptureSupported. Where it can't, the
   *  masthead's sound-source picker leaves it out. */
  canCaptureDisplay: () => boolean;
  /** Which source is live, if any — what the picker paints. Only `live` is ever painted as a highlight (see
   *  SourceState's doc comment in sourcePref.ts). Same signal drives the
   *  Input card's Source row (src/ui/deviceMenu.ts's createSourceRow). */
  sourceState: () => SourceState;
  /** "Mic"/"Line in"/"Loopback" for the currently CHOSEN input
   *  (src/audio/inputDevice.ts's inputKind over getInputDevicePref) — names
   *  the Mic button's own name (not its hint line), the same word the Input
   *  card's Source row and the start prompt use for it (src/app.ts's
   *  inputChoiceLabel). */
  micLabel: () => string;
  /** Fired inside the picker's click, so starting — or live-swapping to —
   *  screen capture still has its user gesture: a click here starts listening
   *  at once, it doesn't wait for a tile. Resolves once the choice has settled (a cancelled
   *  share picker leaves the old one in place); the picker then re-reads
   *  sourceState() rather than trusting what was clicked. */
  onSourceChoice: (next: AudioSourceChoice) => Promise<void>;
  /** Opens the file picker, inside the click too. */
  onSongPick: () => void;
}

export interface Gallery {
  show(): void;
  hide(): void;
  /** Call every rAF tick while the gallery is showing; self-throttles to the
   *  device's own render-rate cap (framePace.ts), same policy as the
   *  fullscreen viz, and further self-limits which tiles actually redraw —
   *  see the priority-band comments above createGallery. */
  tick(nowMs: number): void;
  /** Repaints the sound-source picker off a fresh sourceState() — called
   *  whenever liveness changes elsewhere (src/app.ts's attachCapture,
   *  onCaptureEnded) while the gallery may already be showing, e.g. a capture
   *  survives a trip back to the gallery and the user hits Chrome's "Stop
   *  sharing" bar while browsing. A no-op while hidden; show() repaints on
   *  its own via buildTiles(). */
  syncSource(): void;
  setError(msg: string | null): void;
  /** Puts a card under the masthead (ui/homeScreen.ts). */
  announce(card: HTMLElement): void;
  destroy(): void;
}

const STYLE_ID = "gallery-styles";
/** Tiles rotate through the Classic palettes only: most scenes still read
 *  the cosine curve (palette.ts's header), which only the Classic group
 *  carries exactly. */
const GALLERY_PALETTES = PALETTES.filter((p) => p.group === "Classic");
const GROUND = "#05070a";
/** Below this the masthead stacks and the page gutters tighten. */
const NARROW_BELOW_PX = 820;

// The home screen: masthead with the mark and the sound-source picker, one big
// card, rows of tiles that scroll sideways (galleryRow.ts), the drafts behind a
// fold, and a one-line footer. homeRows.ts says which scene goes where.
// A stylesheet rather than inline cssText because nearly every rule here
// needs :hover, :focus-visible or a media query. Accents and fonts come from
// controlsTheme.ts so the gallery and the panel can't drift apart.
const stylesheet = `
${rowStyles}
.gal-root {
  position: fixed; inset: 0; z-index: 15; overflow-y: auto; display: none;
  background: ${GROUND}; color: #fff; font-family: ${FONT_LABEL};
  padding: 32px 56px calc(40px + var(--song-row)); box-sizing: border-box;
}
.gal-page { max-width: 1328px; margin: 0 auto; display: flex; flex-direction: column; gap: 18px; }
.gal-rows { display: flex; flex-direction: column; gap: 26px; }
.gal-mono { font: 400 10.5px ${FONT_MONO}; text-transform: uppercase; }

.gal-mast { display: flex; align-items: center; justify-content: space-between; gap: 16px 32px; flex-wrap: wrap; }
.gal-brand { display: flex; align-items: center; gap: 14px; }
.gal-channel {
  letter-spacing: .14em; color: ${BANDS_AMBER}; background: none; cursor: help;
  border: 1px solid ${withAlpha(BANDS_AMBER, 0.5)}; border-radius: 3px; padding: 3px 8px;
}
.gal-channel:hover, .gal-channel:focus-visible { border-color: ${BANDS_AMBER}; outline: none; }
.gal-source { display: flex; flex-direction: column; gap: 5px; }
.gal-source-top { display: flex; align-items: center; gap: 14px; }
/* .gal-source-label and .gal-source-hint share one grid cell (justify-items:
 * end) instead of sitting side by side, so .gal-source-slot's width is fixed
 * to whichever child is wider — almost always the hint — and toggling which
 * one is visible via opacity never nudges .gal-src's fixed right edge
 * (.gal-mast's own space-between). The shimmer gradient below lives on
 * .gal-source-hint-text unconditionally, with only its animation keyed off
 * [data-prompting]: a landing pick then fades the text out from wherever the
 * sweep had already reached (the band scrolled off-screen reads as a flat
 * dim colour) instead of jumping from a moving gradient to solid colour
 * mid-fade. */
.gal-source-slot { display: grid; justify-items: end; }
.gal-source-slot > * { grid-area: 1 / 1; transition: opacity .22s ease; white-space: nowrap; }
.gal-source-label { letter-spacing: .14em; color: rgba(255,255,255,.5); }
.gal-source-hint { letter-spacing: .14em; color: rgba(255,255,255,.55); opacity: 0; }
.gal-source-slot[data-prompting] .gal-source-hint { opacity: 1; }
.gal-source-slot[data-prompting] .gal-source-label { opacity: 0; }
.gal-source-hint-arrow { display: inline-block; margin-left: .6em; }
@media (prefers-reduced-motion: no-preference) {
  .gal-source-hint-text {
    background: linear-gradient(90deg, rgba(255,255,255,.45) 40%, #fff 50%, rgba(255,255,255,.45) 60%) 100% 0 / 250% 100%;
    -webkit-background-clip: text; background-clip: text; color: transparent;
  }
  .gal-source-slot[data-prompting] .gal-source-hint-text { animation: gal-hint-shimmer 2.6s ease-in-out infinite; }
  .gal-source-slot[data-prompting] .gal-source-hint-arrow { animation: gal-hint-nudge 1.3s ease-in-out infinite; }
  @keyframes gal-hint-shimmer { from { background-position: 100% 0; } to { background-position: 0 0; } }
  @keyframes gal-hint-nudge { 0%, 100% { transform: translateX(0); } 50% { transform: translateX(4px); } }
}
.gal-source-row { display: flex; flex-wrap: wrap; gap: 4px; }
.gal-src {
  display: flex; align-items: center; gap: 9px; padding: 10px 14px; text-align: left;
  border: 1px solid rgba(255,255,255,.16); border-radius: 3px; background: none;
  color: #fff; font: inherit; cursor: pointer;
}
.gal-src:hover { border-color: rgba(255,255,255,.4); }
/* Paint keys off data-state, not aria-checked — aria-checked stays purely
 * semantic (radio state for assistive tech). Live is the only state this
 * paints; anything else (idle) is the button's own plain default look. */
.gal-src[data-state="live"] { border-color: ${withAlpha(INPUT_GREEN, 0.7)}; background: ${withAlpha(INPUT_GREEN, 0.12)}; }
.gal-src-dot { width: 5px; height: 5px; border-radius: 50%; border: 1px solid rgba(255,255,255,.45); box-sizing: border-box; flex: none; }
.gal-src[data-state="live"] .gal-src-dot { background: ${INPUT_GREEN}; border-color: ${INPUT_GREEN}; }
.gal-src-name { font: 400 13.5px ${FONT_LABEL}; }
.gal-src-hint { font: 400 9.5px ${FONT_MONO}; letter-spacing: .1em; color: rgba(255,255,255,.55); margin-top: 2px; }

.gal-error {
  display: none; padding: 10px 14px; border-radius: 3px; font-size: 13px;
  background: rgba(232,50,42,.14); border: 1px solid ${withAlpha(BRAND_RED, 0.6)};
}

.gal-section { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.gal-section-head { display: flex; align-items: center; gap: 14px; min-height: 26px; }
.gal-section-name { letter-spacing: .16em; margin: 0; }
.gal-rule { flex: 1; height: 1px; background: rgba(255,255,255,.1); }
.gal-count { letter-spacing: .1em; color: rgba(255,255,255,.4); }
.gal-fold {
  display: flex; align-items: center; gap: 8px; letter-spacing: .1em;
  color: rgba(255,255,255,.55); background: none; cursor: pointer;
  border: 1px solid rgba(255,255,255,.16); border-radius: 3px; padding: 6px 12px;
}
.gal-fold:hover:not(:disabled) { color: #fff; border-color: rgba(255,255,255,.4); }
.gal-fold:disabled { cursor: progress; opacity: .7; }
.gal-fold-arrow { font-size: 8px; }

.gal-grid-small { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 200px), 1fr)); gap: 12px; }

.gal-tile {
  display: flex; flex-direction: column; justify-content: flex-start; align-items: stretch;
  width: 100%; padding: 0; text-align: left; font: inherit; color: #fff;
  border: 1px solid rgba(255,255,255,.13); border-top-color: rgba(255,255,255,.22);
  border-radius: 3px; background: rgba(255,255,255,.025); overflow: hidden; cursor: pointer;
}
.gal-tile:hover, .gal-tile:focus-visible { border-color: ${BRAND_RED}; outline: none; }
.gal-tile[data-row="development"]:hover, .gal-tile[data-row="development"]:focus-visible { border-color: ${withAlpha(SCENE_VIOLET, 0.7)}; }
/* Drafts read quieter than everything above them: grey caption and tag, and
 * a grey, dimmed picture that comes back to colour under the pointer. */
.gal-tile[data-row="draft"] { border-color: rgba(255,255,255,.07); background: rgba(255,255,255,.015); }
.gal-tile[data-row="draft"]:hover, .gal-tile[data-row="draft"]:focus-visible { border-color: rgba(255,255,255,.4); }
.gal-tile[data-row="draft"] .gal-canvas, .gal-tile[data-row="draft"] .gal-still { filter: grayscale(1) brightness(.6); transition: filter .2s ease; }
.gal-tile[data-row="draft"]:hover .gal-canvas, .gal-tile[data-row="draft"]:focus-visible .gal-canvas,
.gal-tile[data-row="draft"]:hover .gal-still, .gal-tile[data-row="draft"]:focus-visible .gal-still { filter: none; }
.gal-tile[data-row="draft"] .gal-cap-name { color: rgba(255,255,255,.55); }
.gal-tile[data-row="draft"] .gal-tag { color: rgba(255,255,255,.45); border-color: rgba(255,255,255,.2); }
.gal-tile[data-disabled] { opacity: .45; }
/* Its tag is a sentence: under the name, which has no room beside it. */
.gal-tile[data-disabled] .gal-cap { flex-wrap: wrap; gap: 4px 10px; }
.gal-tile[data-disabled] .gal-tag { flex: 0 1 auto; }
.gal-shot { position: relative; aspect-ratio: 16 / 9; background: ${GROUND}; }
.gal-canvas, .gal-still { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.gal-canvas, .gal-still { object-fit: cover; }
.gal-shot.is-live .gal-still { visibility: hidden; }
/* As high as leaves the Recommended row on the first screen; the picture is cut to fit. */
.gal-big { flex-direction: row; text-decoration: none; box-sizing: border-box; }
.gal-big .gal-shot { flex: 1; min-width: 0; aspect-ratio: auto; height: clamp(200px, 42vh, 400px); }
.gal-big-text {
  display: flex; flex-direction: column; align-items: flex-start; justify-content: center; gap: 14px;
  flex: 0 0 40%; padding: 20px 44px; box-sizing: border-box;
}
.gal-big-label { letter-spacing: .16em; color: ${BANDS_AMBER}; }
.gal-big-title { font: 500 clamp(26px, 3.1vw, 44px)/1.1 ${FONT_LABEL}; }
.gal-big-line { font: 400 clamp(14px, 1.25vw, 17px)/1.45 ${FONT_LABEL}; color: rgba(255,255,255,.72); max-width: 34ch; }
.gal-big-go { font: 400 14px ${FONT_LABEL}; border: 1px solid rgba(255,255,255,.4); border-radius: 3px; padding: 9px 16px; margin-top: 4px; }
.gal-big:hover .gal-big-go, .gal-big:focus-visible .gal-big-go { border-color: #fff; }

.gal-cap { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 12px; }
.gal-cap-line { font: 400 12px/1.35 ${FONT_LABEL}; color: rgba(255,255,255,.6); padding: 0 12px 11px; margin-top: -4px; }
/* The name ellipsizes first, the scene's version beside it never does. */
.gal-cap-name { font: 400 13px ${FONT_LABEL}; min-width: 0; display: flex; align-items: baseline; gap: 6px; }
.gal-cap-name-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.gal-tag {
  font: 400 9.5px ${FONT_MONO}; letter-spacing: .12em; text-transform: uppercase; flex: none;
  color: ${SCENE_VIOLET}; border: 1px solid ${withAlpha(SCENE_VIOLET, 0.5)}; border-radius: 3px; padding: 2px 6px;
}
/* Not .gal-ver, which is the build's own version in the footer. A "+dev"
 * suffix (uncommitted changes to that scene) reads in BANDS_AMBER. */
.gal-scene-ver { font: 400 11px ${FONT_MONO}; letter-spacing: .06em; color: rgba(255,255,255,.5); flex: none; }
.gal-scene-ver-dev { color: ${BANDS_AMBER}; }

.gal-foot {
  display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap;
  gap: 8px 16px; letter-spacing: .1em;
  padding-top: 16px; border-top: 1px solid rgba(255,255,255,.08); color: rgba(255,255,255,.4);
}
.gal-foot-links { display: flex; flex-wrap: wrap; gap: 8px 16px; }
.gal-foot a { color: inherit; text-decoration: none; border-bottom: 1px solid rgba(255,255,255,.25); }
/* The version reads as typed ("0.1.4 - beta"), not in the footer's capitals. */
.gal-foot a.gal-ver { text-transform: none; }
.gal-foot a:hover { color: #fff; }
.gal-foot-warn { flex-basis: 100%; text-transform: none; letter-spacing: .02em; }

@media (max-width: ${NARROW_BELOW_PX}px) {
  .gal-root { padding: 24px 16px calc(32px + var(--song-row)); --gal-bleed: 16px; }
  .gal-page { gap: 16px; }
  .gal-rows { gap: 20px; }
  .gal-big { flex-direction: column; }
  .gal-big .gal-shot { flex: none; height: auto; aspect-ratio: 2 / 1; }
  /* The button beside the name: below the text it would push the row out of the first screen. */
  .gal-big-text { flex: none; display: grid; grid-template-columns: 1fr auto; gap: 7px 12px; padding: 14px 16px 16px; }
  .gal-big-title { font-size: 24px; }
  .gal-big-line { grid-area: 3 / 1 / auto / -1; max-width: none; }
  .gal-big-go { grid-area: 1 / 2 / span 2; margin: 0; }
  /* No room for the label beside the mark and both options on a phone — the
   * hint takes its place on its own line above the buttons instead. */
  .gal-source-top { flex-direction: column; align-items: flex-start; gap: 6px; }
  .gal-source-slot { justify-items: start; }
  .gal-source-slot .gal-source-label { display: none; }
  /* Otherwise the slot would still reserve its line (both children just
   * fade to opacity 0) once a pick lands — hide it outright instead, at the
   * cost of a one-line shift when that happens. */
  .gal-source-slot:not([data-prompting]) { display: none; }
  .gal-mast { gap: 12px; }
  .gal-src { padding: 9px 8px; gap: 6px; }
  .gal-src-hint { letter-spacing: .06em; }
  .gal-source-hint { letter-spacing: .06em; }
  /* A phone at arm's length: the fold is how the drafts are reached at all. */
  .gal-fold { min-height: 40px; padding: 8px 14px; }
}
`;

function sceneCount(n: number): string {
  return `${n} ${n === 1 ? "scene" : "scenes"}`;
}

function ensureGalleryStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = stylesheet;
  document.head.appendChild(style);
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** A tile caption's small version badge for `sceneId` — null if it has none
 *  (unregistered/private, or a build vite-scene-versions-plugin.ts never ran
 *  for; src/render/sceneVersions.ts's header). A `+dev` suffix splits into
 *  its own amber span, same rule as the scene view's own corner (src/app.ts's
 *  updateSceneVersionLabel). */
function sceneVersionBadge(sceneId: string): HTMLElement | null {
  const version = sceneVersionOf(sceneId);
  if (!version) return null;
  const isDev = version.endsWith("+dev");
  const badge = el("span", "gal-scene-ver", isDev ? version.slice(0, -"+dev".length) : version);
  if (isDev) badge.appendChild(el("span", "gal-scene-ver-dev", "+dev"));
  return badge;
}

// tools/gallery-stills.mjs shoots the stills at this size (its STILL_W and
// STILL_H), so a tile swaps from still to live without a jump.
const PREVIEW_W = 480;
const PREVIEW_H = 270;

// A tile with a still (galleryStills.ts) rests on it and plays live only
// under the pointer or keyboard focus, or, with no hover on the device, as the
// one tile nearest the middle of the screen (galleryPlay.ts). The still stays
// up until that tile's first live frame has drawn, so a shader compile never
// shows a black tile.

// A thumbnail doesn't need fullscreen-viz quality — same per-pixel raymarch
// cost as the real thing otherwise, across every scene, every tick.
const PREVIEW_QUALITY_SCALE = 0.4;

// A tile with no still (a paid scene, a scene added since the last
// gallery-stills run, or a still that failed to load) plays whenever it is
// visible, so those tiles share the per-tick draw budget — and they don't all
// need to redraw at the same rate: rather than spreading one
// shared frame rate thin across every visible tile (what used to happen —
// see the round-robin this replaced), each tile gets its own target
// interval by priority band, and previewSchedule.ts's overdue-first
// selection spends the per-tick draw budget on whichever tiles actually hit
// their target. A tile that's skipped costs nothing to leave alone — the
// last blit it made stays on screen — so concentrating the budget on the
// tile the user is actually looking at, at full rate, beats making every
// visible tile equally choppy.
//
// Expressed as multiples of the base interval (itself the device's own
// render-rate cap, see tickIntervalMs()) so they scale automatically with
// Energy saving On and with a floor-preset device's slower cap, rather than
// hardcoding separate fps numbers that could drift out of step with it.
const NEAR_INTERVAL_MULT = 3;
const FAR_INTERVAL_MULT = 10;

// Eligibility cutoff (a tile below this intersection ratio is skipped
// entirely, same threshold the old visible/not-visible flag used) and the
// near/far split within what remains — "near" is substantially on screen,
// "far" is a sliver scrolled into view but not what anyone's looking at.
const MIN_VISIBLE_RATIO = 0.01;
const NEAR_VISIBLE_RATIO = 0.6;

// Per-tick draw-budget ceiling by detected device quality (quality.ts) —
// the most tiles previewBudgetController is ever allowed to ask for, even
// once its own EWMA says the device has room. floor/low keep roughly what
// the old fixed round-robin constant gave every device; mid/high can afford
// far more since a preview tile costs a small fraction of one fullscreen
// viz frame at PREVIEW_QUALITY_SCALE.
const BUDGET_CEILING_BY_PRESET: Record<QualityPreset, number> = {
  high: 12,
  mid: 6,
  low: 3,
  floor: 2,
};

/** Derives a permanently-reduced quality for gallery previews from the
 *  device's detected/chosen quality — a snapshot, not a live reference, so it
 *  stays fixed regardless of what the main viz's quality governor
 *  (governor.ts) later does to the fullscreen settings object. Never scales
 *  *up*: Math.min keeps a floor-preset device's own (already low) ceiling as
 *  the limit. */
function reducedPreviewQuality(q: QualitySettings): QualitySettings {
  return {
    preset: q.preset,
    renderScale: Math.min(q.renderScale, 0.5),
    maxParticles: Math.round(q.maxParticles * PREVIEW_QUALITY_SCALE),
    raymarchSteps: Math.max(8, Math.round(q.raymarchSteps * PREVIEW_QUALITY_SCALE)),
    bloomPasses: 0,
    detail: Math.min(q.detail, PREVIEW_QUALITY_SCALE),
  };
}

/** The gallery's base tick interval — same cap policy as the fullscreen viz
 *  (see app.ts's renderIntervalMs, which this mirrors): a floor-preset
 *  device gets RENDER_FPS_CAP_FLOOR, everyone else framePace.ts's normal
 *  cap, and a deliberate Energy saving On always drops to the floor rate
 *  regardless of preset. The gallery previously ignored power mode
 *  entirely — this is what makes "On" actually reach preview tiles. */
function tickIntervalMs(preset: QualityPreset): number {
  return getPowerMode() === "on" ? 1000 / RENDER_FPS_CAP_FLOOR : targetFrameIntervalMs(preset);
}

/** How often one tile wants to be redrawn, as a multiple of the shared base
 *  interval — see the NEAR_INTERVAL_MULT/FAR_INTERVAL_MULT comment above.
 *  Disabled tiles are pinned to the slow band regardless of hover/scroll:
 *  they can't be picked, so there's nothing to lose by starving them for
 *  budget the pickable tiles can use instead.
 *
 *  `noContention` is what keeps the common case — a handful of tiles with no
 *  still, comfortably inside the budget — identical to
 *  "draw everyone every tick": banding only exists to ration a budget that's
 *  actually scarce, and with room to spare there's nothing to ration. Without
 *  it, a 3-tile gallery with nothing hovered would throttle two of its three
 *  tiles to the near/far rate for no reason — the exact regression this
 *  guards against. */
function targetIntervalMsFor(t: Tile, isFocused: boolean, baseIntervalMs: number, noContention: boolean): number {
  if (!t.enabled) return baseIntervalMs * FAR_INTERVAL_MULT;
  if (isFocused || noContention) return baseIntervalMs;
  return t.visibleRatio >= NEAR_VISIBLE_RATIO
    ? baseIntervalMs * NEAR_INTERVAL_MULT
    : baseIntervalMs * FAR_INTERVAL_MULT;
}

/** How a tile is drawn: the big card, in a row, or among the drafts. */
type TilePlace = "big" | HomeRowId | "draft";

const ROW_HEADS: Record<HomeRowId, { title: string; colour: string }> = {
  recommended: { title: "Recommended", colour: BANDS_AMBER },
  new: { title: "New", colour: "rgba(255,255,255,.8)" },
  more: { title: "More scenes", colour: "rgba(255,255,255,.8)" },
  development: { title: "In development", colour: SCENE_VIOLET },
};

interface Tile {
  scene: Scene;
  btn: HTMLElement;
  canvas: HTMLCanvasElement;
  /** Where this tile's frames go; set to null if its scene fails to mount,
   *  which takes the tile out of the draw rotation. */
  sink: ReturnType<PreviewRenderer["attach"]>;
  feed: ReturnType<typeof createSyntheticFeed>;
  palette: Palette;
  anim: AnimClock;
  /** Wall-clock ms this tile last actually drew — distinct from the shared
   *  tick cadence now that tiles draw at their own priority-band rate, so
   *  each tile's anim clock (pulse decay, flow phase, etc.) advances by its
   *  own true elapsed time, not the global tick interval (which would
   *  under-decay/under-advance a tile drawn less often than every tick).
   *  0 = never drawn yet. */
  lastDrawMs: number;
  /** The tile's still picture, or null when it has none (or it failed to load):
   *  such a tile plays whenever it's visible, under the budget below. */
  still: HTMLImageElement | null;
  /** The `.gal-shot` holding the canvas and the still. */
  shot: HTMLElement;
  /** Whether a live frame has been drawn since this tile last started
   *  playing — the still is hidden only from then on. */
  live: boolean;
  /** Whether this device's GPU quality preset can run the scene fullscreen —
   *  mirrors GallerySceneEntry.enabled. A disabled tile always lands in the
   *  slow "far" priority band regardless of hover/scroll position, freeing
   *  budget for tiles the user can actually pick. */
  enabled: boolean;
  /** This tile's last IntersectionObserver ratio (0..1) — drives both the
   *  eligibility cutoff and the near/far priority split. The big card starts at
   *  1, every other tile at 0: it may stand past the end of its row, or below
   *  the fold, and the observer says so only a moment later. */
  visibleRatio: number;
}

export function createGallery(deps: GalleryDeps): Gallery {
  ensureGalleryStyles();
  const root = el("div", "gal-root");
  const page = el("div", "gal-page");

  // Masthead: the mark alone carries the name — no title, no blurb — and it
  // lives here and nowhere else on the page.
  const mast = el("div", "gal-mast");

  // Sound source: which one is live, and the way to start one.
  const source = el("div", "gal-source");
  const sourceTop = el("div", "gal-source-top");
  const sourceSlot = el("div", "gal-source-slot");
  const sourceLabel = el("div", "gal-mono gal-source-label", "Sound source");
  const sourceRow = el("div", "gal-source-row");
  sourceRow.setAttribute("role", "radiogroup");
  sourceRow.setAttribute("aria-label", "Sound source");
  const sourceButtons = new Map<CaptureSourceKind, { btn: HTMLButtonElement; nameEl: HTMLElement; hintEl: HTMLElement; descriptor: string; title: string }>();
  const sourceHint = el("div", "gal-mono gal-source-hint");
  sourceHint.append(
    el("span", "gal-source-hint-text", "PICK A SOURCE TO START"),
    el("span", "gal-source-hint-arrow", "›"),
  );
  const refreshSource = (): void => {
    const state = deps.sourceState();
    for (const [choice, entry] of sourceButtons) {
      // Live is the only state a button ever paints — a stored preference or
      // a granted mic permission never highlights a button on its own, since
      // a user reads any highlight as "this is running" (see SourceState's
      // doc comment in sourcePref.ts).
      const uiState: "live" | "idle" = choice === state.choice && state.live ? "live" : "idle";
      entry.btn.dataset.state = uiState;
      entry.btn.setAttribute("aria-checked", String(uiState === "live"));
      const onAir = choice === "file" ? "PLAYING" : "LISTENING";
      entry.hintEl.textContent = uiState === "live" ? onAir : entry.descriptor;
      // Tapping the live one disconnects it (src/app.ts's onSourceChoice), but a song's bar has its own stop.
      const liveTitle = choice === "file" ? "Playing — tap to pick another song" : "Listening — tap to disconnect";
      entry.btn.title = uiState === "live" ? liveTitle : entry.title;
      // The Mic button's own name is the CHOSEN input's kind ("Mic"/"Line
      // in"/"Loopback" — src/audio/inputDevice.ts), not a fixed "Microphone":
      // a picked USB interface or loopback driver should read as what it is
      // here too, the same word the Input card's Source row and the start
      // prompt use (see deps.micLabel's own doc comment).
      if (choice === "mic") entry.nameEl.textContent = deps.micLabel();
    }
    // Both children live in .gal-source-slot's one grid cell — see that
    // rule's own comment for why this toggle can't shift .gal-src's fixed
    // position.
    sourceSlot.toggleAttribute("data-prompting", !state.live);
    sourceHint.setAttribute("aria-hidden", String(state.live));
    sourceLabel.setAttribute("aria-hidden", String(!state.live));
  };
  const addSource = (choice: CaptureSourceKind, name: string, descriptor: string, title: string, onClick: () => void): void => {
    const btn = el("button", "gal-src");
    btn.type = "button";
    btn.title = title;
    const hintEl = el("div", "gal-src-hint", descriptor);
    const text = el("div", "");
    const nameEl = el("div", "gal-src-name", name);
    text.append(nameEl, hintEl);
    btn.append(el("div", "gal-src-dot"), text);
    btn.setAttribute("role", "radio");
    btn.addEventListener("click", onClick);
    sourceButtons.set(choice, { btn, nameEl, hintEl, descriptor, title });
    sourceRow.appendChild(btn);
  };
  const choose = (next: AudioSourceChoice) => (): void => void deps.onSourceChoice(next).then(refreshSource, refreshSource);
  // "Microphone" is only the initial paint — refreshSource() below repaints
  // it as the chosen input's own kind on every call, deps.micLabel() first.
  addSource("mic", "Microphone", "ROOM AUDIO", "", choose("mic"));
  if (deps.canCaptureDisplay()) addSource("display", "Share a tab", "CLEANER SIGNAL", DISPLAY_SHARE_GUIDE, choose("display"));
  addSource("file", "Song file", "MP3 WAV FLAC", "Play a song from this device, or drop it anywhere on the page", deps.onSongPick);
  sourceSlot.append(sourceLabel, sourceHint);
  sourceTop.append(sourceSlot, sourceRow);
  source.appendChild(sourceTop);
  // The channel badge beside the mark — only off stable (channelBadge() in
  // src/version.ts decides which channels get one and owns its text).
  const brand = el("div", "gal-brand");
  brand.append(createBrandMark(56));
  const badge = channelBadge(BUILD_INFO);
  if (badge) {
    const tag = el("button", "gal-mono gal-channel", badge.label);
    tag.type = "button";
    tag.setAttribute("aria-label", `${badge.label}. ${badge.hint.join(" ")}`);
    bindHint(tag, BANDS_AMBER, badge.hint);
    brand.appendChild(tag);
  }
  mast.append(brand, source);

  const errorBanner = el("div", "gal-error");
  errorBanner.setAttribute("role", "alert");

  const bigSlot = el("div", "");
  const rowsEl = el("div", "gal-rows");
  const rows = new Map<HomeRowId, GalleryRow>();
  /** How far each row was scrolled when a scene was opened: Back finds it there. */
  const leftAt = new Map<HomeRowId, number>();

  // Collapsed by default — see expandDrafts/collapseDrafts below. Built lazily
  // so a first-time visitor never pays for compiling the draft shaders.
  const draftSection = el("div", "gal-section");
  const draftHead = el("div", "gal-section-head");
  const draftName = el("div", "gal-mono gal-section-name", "Draft");
  draftName.style.color = "rgba(255,255,255,.45)";
  const draftToggle = el("button", "gal-mono gal-fold");
  draftToggle.type = "button";
  const draftArrow = el("span", "gal-fold-arrow");
  const draftLabel = el("span", "");
  draftToggle.append(draftArrow, draftLabel);
  draftHead.append(draftName, el("div", "gal-rule"), draftToggle);
  const draftGrid = el("div", "gal-grid-small");
  draftGrid.style.display = "none";
  draftSection.append(draftHead, draftGrid);

  // The Source link is the AGPL §13 network-source offer (see src/brand.ts),
  // and PRIVACY.md points readers at it — it has to stay on this page.
  // Licenses/Privacy point at the plain-text copies vite-legal-notices-plugin.ts
  // ships alongside the build (dist/*.txt), since MIT and the SIL Open Font
  // License both require their notices to travel with copies of the site.
  const foot = el("div", "gal-mono gal-foot");
  // What build is live, on the left (src/version.ts owns the label, link and
  // hint text — the hint says what each part of the label means) — stable
  // stays the same dim colour as the rest of the footer, any other channel is
  // flagged in BANDS_AMBER so it's obvious at a glance this tab isn't on
  // stable.
  const versionLink = el("a", "gal-ver", versionLabel(BUILD_INFO));
  versionLink.href = versionHref(BUILD_INFO);
  versionLink.target = "_blank";
  versionLink.rel = "noopener";
  const offStable = BUILD_INFO.channel !== "stable";
  if (offStable) versionLink.style.color = BANDS_AMBER;
  const hint = versionHint(BUILD_INFO);
  versionLink.setAttribute("aria-label", hint.join(". "));
  bindHint(versionLink, offStable ? BANDS_AMBER : "rgba(255,255,255,.4)", hint);
  const sourceLink = el("a", "", "Source · AGPL-3.0");
  sourceLink.href = SOURCE_URL;
  sourceLink.target = "_blank";
  sourceLink.rel = "noopener";
  const licensesLink = el("a", "", "Licenses");
  licensesLink.href = "/THIRD-PARTY-NOTICES.txt";
  licensesLink.target = "_blank";
  licensesLink.rel = "noopener";
  const privacyLink = el("a", "", "Privacy");
  privacyLink.href = "/PRIVACY.txt";
  privacyLink.target = "_blank";
  privacyLink.rel = "noopener";
  const instagramLink = el("a", "", "Instagram");
  instagramLink.href = INSTAGRAM_URL;
  instagramLink.target = "_blank";
  instagramLink.rel = "noopener";
  const supportLink = el("a", "", "Support");
  supportLink.href = `mailto:${SUPPORT_EMAIL}`;
  supportLink.title = SUPPORT_EMAIL;
  const footLinks = el("div", "gal-foot-links");
  footLinks.append(sourceLink, instagramLink, supportLink, licensesLink, privacyLink);
  // A full row under the version and links: see ui/flashWarning.ts.
  const flashWarn = el("div", "gal-foot-warn", FLASH_WARNING);
  const browsers = el("div", "gal-foot-warn", `Runs in ${SUPPORTED_BROWSERS}.`);
  foot.append(versionLink, footLinks, browsers, flashWarn);

  page.append(mast, errorBanner, bigSlot, rowsEl, draftSection, foot);
  root.appendChild(page);
  document.body.appendChild(root);

  let preview: PreviewRenderer | null = null;
  let tiles: Tile[] = [];
  const drawGate = createRenderGate();
  let visible = false;
  // True from show() until the next tick has run: that tick draws only scenes
  // already mounted — see tick()'s lazy-mount comment.
  let justShown = false;
  // The device preset last captured in show() — drives both the tick
  // interval (tickIntervalMs()) and the budget controller's ceiling
  // (BUDGET_CEILING_BY_PRESET). Not read from deps.quality() live inside
  // tick(): reducedPreviewQuality() already treats the device quality as a
  // one-time snapshot for the same reason (see its own comment), and a mid-
  // session preset change would otherwise resize the tick cadence a running
  // animation is being timed against.
  let preset: QualityPreset = "mid";
  // Rebuilt fresh each show() alongside everything else tiles-related — see
  // the comment on `preset` above for why it isn't just read live.
  let budgetController: PreviewBudgetController | null = null;
  // The tile currently under the pointer, if any — see the delegated
  // pointerover/pointerleave listeners below.
  let hoveredTile: Tile | null = null;
  // The tile holding keyboard focus; it counts as hovered for playing.
  let focusedTile: Tile | null = null;
  // Read once per show(): whether the device has a pointer that can hover.
  let canHover = true;

  // Draft-section state. Rebuilt (along with everything else) on every show(),
  // so these describe the *current* build cycle, not something persisted
  // across it — draftsExpanded is the one flag that survives a rebuild.
  let pendingDrafts: GallerySceneEntry[] = [];
  let pendingDraftStartIndex = 0;
  let draftsBuilt = false;
  let draftsExpanded = false;
  // Bumped by every buildTiles() so an in-flight progressive draft build
  // (see expandDrafts) from a previous cycle notices and stops.
  let draftBuildGen = 0;
  /** How many draft tiles the in-flight build has built so far — drives the
   *  toggle's loading label; -1 = no build in flight. */
  let draftsBuiltCount = -1;

  // Reverse lookup from DOM element back to Tile, for the IntersectionObserver
  // callback and the delegated pointer listeners below — avoids an O(tiles)
  // Array.find on every callback/event. WeakMaps need no explicit teardown on
  // rebuild: entries for discarded elements just become unreachable.
  const tileByCanvas = new WeakMap<Element, Tile>();
  const tileByButton = new WeakMap<Element, Tile>();
  // Tiles whose scene code the gallery has asked for, so a pending load is
  // awaited once rather than once per tick.
  const loadsAsked = new WeakSet<Tile>();

  const observer = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const tile = tileByCanvas.get(e.target);
        if (tile) tile.visibleRatio = e.intersectionRatio;
      }
    },
    // A handful of steps, not just one crossing point: tick() needs a
    // continuous-enough signal to tell "a sliver scrolled into view" (far
    // band) from "substantially on screen" (near band), not just in/out.
    { threshold: [0, MIN_VISIBLE_RATIO, 0.25, NEAR_VISIBLE_RATIO, 0.75, 1] },
  );

  // Delegated rather than per-tile: one pair of listeners on the root covers
  // every tile, present and future (drafts built lazily on expand included).
  root.addEventListener("pointerover", (e) => {
    const btn = (e.target as Element | null)?.closest("button") ?? null;
    hoveredTile = btn ? (tileByButton.get(btn) ?? null) : null;
  });
  // pointerleave (not pointerout) doesn't bubble, so it only fires here when
  // the pointer actually leaves the gallery's root — exactly the "moved
  // somewhere pointerover can't tell us about" case pointerover's own
  // bubbling already covers for every in-root move.
  root.addEventListener("pointerleave", () => {
    hoveredTile = null;
  });
  // :focus-visible keeps a mouse click's focus from holding a tile playing
  // after the pointer has left it.
  root.addEventListener("focusin", (e) => {
    const target = e.target as Element | null;
    const btn = target?.closest("button") ?? null;
    focusedTile = btn && target?.matches(":focus-visible") ? (tileByButton.get(btn) ?? null) : null;
  });
  root.addEventListener("focusout", () => {
    focusedTile = null;
  });
  root.addEventListener("keydown", (e) => {
    if (!e.key.startsWith("Arrow") || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const from = (e.target as Element | null)?.closest<HTMLElement>(".gal-tile");
    if (!from) return;
    const placed = [...page.querySelectorAll<HTMLElement>(".gal-tile")]
      .filter((tile) => tile.offsetParent !== null) // a folded draft has no place
      .map((tile) => {
        const r = tile.getBoundingClientRect();
        return { tile, top: r.top, centerX: r.left + r.width / 2 };
      });
    const to = tileByKey(placed, from, e.key);
    if (!to) return; // the page scrolls, as it would without tiles
    e.preventDefault();
    to.focus();
  });

  /** The one tile with no still that gets drawn every tick regardless of the
   *  shared budget — whichever the pointer is over, or, with no pointer
   *  involved (touch, or the pointer is elsewhere on the page), whichever
   *  eligible+enabled tile sits nearest the viewport's vertical center. Tiles
   *  with a still never reach it: playingTile() picks theirs. Reads layout
   *  (getBoundingClientRect) only for the already-small eligible set, and
   *  only once per tick. */
  function pickFocusedTile(eligible: Tile[]): Tile | null {
    if (hoveredTile !== null && eligible.includes(hoveredTile)) return hoveredTile;

    const centerY = window.innerHeight / 2;
    let best: Tile | null = null;
    let bestDist = Infinity;
    for (const t of eligible) {
      if (!t.enabled) continue;
      const rect = t.canvas.getBoundingClientRect();
      const dist = Math.abs(rect.top + rect.height / 2 - centerY);
      if (dist < bestDist) {
        bestDist = dist;
        best = t;
      }
    }
    return best;
  }

  /** The big card's words, beside its picture. */
  function bigText(label: string, title: string, line: string | undefined, go: string): HTMLElement {
    const text = el("div", "gal-big-text");
    text.append(el("div", "gal-mono gal-big-label", label), el("div", "gal-big-title", title));
    if (line) text.append(el("div", "gal-big-line", line));
    text.append(el("div", "gal-big-go", go));
    return text;
  }

  function buildNews(news: HomeNews): HTMLElement {
    const card = el("a", "gal-tile gal-big");
    card.href = news.href;
    card.target = "_blank";
    card.rel = "noopener";
    const shot = el("div", "gal-shot");
    if (NEWS_PICTURE_URL) {
      const picture = el("img", "gal-still");
      picture.alt = "";
      picture.addEventListener("error", () => picture.remove());
      picture.src = NEWS_PICTURE_URL;
      shot.append(picture);
    }
    card.append(shot, bigText(news.label, news.title, news.line, "What changed"));
    return card;
  }

  function buildTile(entry: GallerySceneEntry, i: number, into: HTMLElement, place: TilePlace): void {
    const btn = el("button", "gal-tile");
    btn.type = "button";
    btn.dataset.row = place;
    if (!entry.enabled) btn.dataset.disabled = "";

    const shot = el("div", "gal-shot");
    const canvas = el("canvas", "gal-canvas");
    canvas.width = PREVIEW_W;
    canvas.height = PREVIEW_H;
    // Not marked not-visible here: a small tile's initial visibleRatio (0,
    // set on the Tile object below) already covers the gap before the
    // IntersectionObserver's first callback — see the Tile field's comment.
    shot.appendChild(canvas);
    const stillSrc = stillUrl(entry.scene.id);
    let still: HTMLImageElement | null = null;
    if (stillSrc) {
      // Above the canvas, under the shade and the name. A still that fails to
      // load (gone after a deploy) leaves the tile to play like one without.
      still = el("img", "gal-still");
      still.alt = "";
      still.decoding = "async";
      still.loading = "lazy";
      still.src = stillSrc;
      shot.appendChild(still);
    }

    if (place === "big") {
      btn.classList.add("gal-big");
      btn.append(shot, bigText("Newest scene", entry.scene.name, entry.scene.line, "Open"));
    } else {
      const cap = el("div", "gal-cap");
      const capName = el("div", "gal-cap-name");
      capName.append(el("div", "gal-cap-name-text", entry.scene.name));
      // Recommended is for people new here, to whom "0.0.7" reads as unfinished.
      const verBadge = place === "recommended" ? null : sceneVersionBadge(entry.scene.id);
      if (verBadge) capName.append(verBadge);
      cap.append(capName);
      const tag = entry.enabled ? (place === "draft" ? "Draft" : null) : (entry.reason ?? "Unavailable");
      if (tag) cap.append(el("div", "gal-tag", tag));
      btn.append(shot, cap);
      if (place === "recommended" && entry.scene.line) btn.append(el("div", "gal-cap-line", entry.scene.line));
    }

    btn.addEventListener("click", () => {
      if (entry.enabled) deps.onPick(entry.scene.id);
      else deps.onDisabledPick(entry.scene.id, entry.reason ?? "unavailable");
    });
    into.appendChild(btn);
    observer.observe(canvas);
    // No mount here: init() compiles the scene's shaders and seeds its
    // buffers synchronously, and doing several scenes in the task that
    // builds the gallery blocked first paint. tick() mounts them lazily, one
    // per tick, the first time each tile is due to play — a tile with a still
    // not until it is hovered, focused or nearest the middle (drawTo mounts
    // too, as a no-op once that has happened).

    const tile: Tile = {
      scene: entry.scene,
      btn,
      canvas,
      sink: preview?.attach(canvas) ?? null,
      feed: createSyntheticFeed({ bpm: 116 + i * 4, phaseOffsetSec: i * 0.17 }),
      palette: GALLERY_PALETTES[i % GALLERY_PALETTES.length],
      anim: createAnimClock(),
      lastDrawMs: 0,
      still,
      shot,
      live: false,
      enabled: entry.enabled,
      visibleRatio: place === "big" ? 1 : 0,
    };
    still?.addEventListener("error", () => {
      still.remove();
      tile.still = null;
    });
    tiles.push(tile);
    tileByCanvas.set(canvas, tile);
    tileByButton.set(btn, tile);
  }

  function updateToggleLabel(): void {
    const loading = draftsBuiltCount >= 0;
    const n = pendingDrafts.length;
    draftToggle.disabled = loading;
    draftToggle.setAttribute("aria-busy", loading ? "true" : "false");
    draftToggle.setAttribute("aria-expanded", String(draftsExpanded));
    draftArrow.textContent = draftsExpanded ? "▼" : "▶";
    draftLabel.textContent = loading
      ? `Loading drafts ${draftsBuiltCount} / ${n}`
      : `${draftsExpanded ? "Hide" : "Show"} ${n} ${n === 1 ? "draft" : "drafts"}`;
  }

  // Draft tiles are built one per animation frame rather than all at once.
  // buildTile() only builds DOM now (tick() mounts each scene lazily, one per
  // tick), so this staging survives mainly for the loading label: it lets the
  // toggle repaint to say it is working, then the grid fills in tile by tile.
  // The extra leading frame is deliberate: rAF callbacks run *before* that
  // frame's paint, so without it the first tile would still land ahead of the
  // label's first repaint.
  function buildDraftsProgressively(): void {
    const gen = draftBuildGen;
    draftsBuiltCount = 0;
    updateToggleLabel();

    const step = (): void => {
      if (gen !== draftBuildGen) return; // a rebuild superseded this build
      if (draftsBuiltCount >= pendingDrafts.length) {
        draftsBuilt = true;
        draftsBuiltCount = -1;
        updateToggleLabel();
        return;
      }
      const j = draftsBuiltCount;
      buildTile(pendingDrafts[j], pendingDraftStartIndex + j, draftGrid, "draft");
      draftsBuiltCount = j + 1;
      updateToggleLabel();
      requestAnimationFrame(step);
    };
    requestAnimationFrame(() => requestAnimationFrame(step));
  }

  function expandDrafts(): void {
    draftGrid.style.display = "grid";
    draftsExpanded = true;
    if (!draftsBuilt && draftsBuiltCount < 0) buildDraftsProgressively();
    else updateToggleLabel();
  }

  function collapseDrafts(): void {
    draftGrid.style.display = "none";
    draftsExpanded = false;
    updateToggleLabel();
  }

  draftToggle.addEventListener("click", () => {
    if (draftsBuiltCount >= 0) return; // still loading — the button is disabled, but belt and braces
    if (draftsExpanded) collapseDrafts();
    else expandDrafts();
  });

  function buildTiles(): void {
    for (const t of tiles) observer.unobserve(t.canvas);
    for (const row of rows.values()) row.destroy();
    rows.clear();
    bigSlot.innerHTML = "";
    rowsEl.innerHTML = "";
    draftGrid.innerHTML = "";
    tiles = [];
    draftsBuilt = false;
    draftBuildGen++;
    draftsBuiltCount = -1;
    // Avoid holding a reference to a Tile object this rebuild is about to
    // discard — pickFocusedTile() would just filter it back out via its own
    // eligible-tiles check, but there's no reason to carry it across.
    hoveredTile = null;

    const entries = deps.scenes();
    preview?.setSize(PREVIEW_W, PREVIEW_H);

    const byId = new Map(entries.map((e) => [e.scene.id, e]));
    const home = homePage(
      entries.map((e) => ({ id: e.scene.id, stage: e.stage, added: e.added, enabled: e.enabled, paid: e.paid })),
      RECOMMENDED,
      { news: RELEASE_NEWS, returning: deps.returning, now: Date.now() },
    );
    if (home.big && "news" in home.big) bigSlot.append(buildNews(home.big.news));
    else if (home.big) buildTile(byId.get(home.big.scene)!, 0, bigSlot, "big");
    for (const { id, scenes } of home.rows) {
      const { title, colour } = ROW_HEADS[id];
      const row = createGalleryRow(title, colour, id === "recommended" ? "" : sceneCount(scenes.length));
      rows.set(id, row);
      rowsEl.append(row.el);
      for (const scene of scenes) buildTile(byId.get(scene)!, tiles.length, row.strip, id);
    }
    pendingDrafts = home.drafts.map((id) => byId.get(id)!);
    pendingDraftStartIndex = tiles.length;
    bigSlot.style.display = home.big ? "" : "none";
    draftSection.style.display = pendingDrafts.length > 0 ? "" : "none";
    refreshSource();
    updateToggleLabel();

    // Re-expand across a rebuild (e.g. returning from a viz) so browsing the
    // draft section doesn't silently re-collapse it out from under the user.
    if (draftsExpanded) expandDrafts();
    else draftGrid.style.display = "none";
  }

  return {
    show(): void {
      preset = deps.quality().preset;
      canHover = window.matchMedia("(hover: hover)").matches;
      preview ??= createPreviewRenderer(reducedPreviewQuality(deps.quality()));
      if (!preview) {
        errorBanner.textContent = "WebGL2 preview unavailable on this device.";
        errorBanner.style.display = "block";
      }
      // Start at half the device's ceiling rather than the ceiling itself —
      // an optimistic-but-not-maximal guess that a few ticks of
      // recordTick() will correct in either direction (see
      // STEP_DOWN_TICKS/STEP_UP_TICKS in previewBudget.ts), rather than
      // risking a brief overload right as the gallery opens.
      budgetController = createPreviewBudgetController(
        Math.max(1, Math.round(BUDGET_CEILING_BY_PRESET[preset] / 2)),
      );
      buildTiles();
      root.style.display = "block";
      for (const [id, row] of rows) row.strip.scrollLeft = leftAt.get(id) ?? 0;
      visible = true;
      justShown = true;
      drawGate.reset();
    },

    hide(): void {
      hideTooltip(); // a badge hint left open by a tap mustn't linger over the scene
      // Deliberately does NOT unmount the preview scenes: SceneHost.mount()
      // already steals ownership from whichever host currently holds a
      // scene (see sceneHost.ts), so when the fullscreen viz mounts the one
      // scene it needs, that single scene silently migrates off the preview
      // context — the other two stay mounted here and don't need their
      // shader recompiled the next time the gallery is shown.
      if (visible) for (const [id, row] of rows) leftAt.set(id, row.strip.scrollLeft);
      visible = false;
      root.style.display = "none";
      // Cancel a draft build still in flight: its steps would keep building
      // DOM (one tile per frame) under the fullscreen scene's frames, into
      // tiles the next show() discards anyway — buildTiles() rebuilds
      // everything and re-expands the section (draftsExpanded survives).
      draftBuildGen++;
      draftsBuiltCount = -1;
    },

    syncSource(): void {
      if (visible) refreshSource();
    },

    tick(nowMs: number): void {
      if (!visible || !preview || !budgetController) return;
      if (document.visibilityState !== "visible") return;
      // A lost shared context can neither compile nor draw: a lazy mount now
      // would throw and permanently drop the tile (t.sink = null) even though
      // the restore is coming. drawTo's own guard covers already-mounted ones.
      if (preview.isLost()) return;
      const intervalMs = tickIntervalMs(preset);
      // framePace.ts's gate, not a raw `<` comparison — see that file for why
      // the naive comparison quantizes against vsync and silently loses a
      // third of the intended rate, why the gate keeps nextRenderAnchor()'s
      // grid rather than simply `nowMs`, and why it skips catch-up frames.
      if (!drawGate.pass(nowMs, intervalMs)) return;

      const timeSec = nowMs / 1000;
      const live = deps.liveFrame();

      const visibleTiles = tiles.filter((t) => t.sink && t.visibleRatio > MIN_VISIBLE_RATIO);

      // Of the tiles with a still, at most one plays (galleryPlay.ts); the
      // rest are dropped from the draw rotation and fall back to their still.
      const playing = playingTile({
        canHover,
        hovered: hoveredTile,
        focused: focusedTile,
        candidates: visibleTiles
          .filter((t) => t.still && t.enabled)
          .map((t) => {
            if (canHover) return { tile: t, centerDist: 0 };
            return { tile: t, centerDist: awayFromMiddle(t.btn.getBoundingClientRect(), window.innerWidth, window.innerHeight) };
          }),
      });
      for (const t of tiles) {
        if (t.live && t !== playing) {
          t.live = false;
          t.lastDrawMs = 0;
          t.shot.classList.remove("is-live");
        }
      }
      const eligible = visibleTiles.filter((t) => !t.still || t === playing);
      if (eligible.length === 0) return;

      const ceiling = Math.min(BUDGET_CEILING_BY_PRESET[preset], eligible.length);
      const budget = budgetController.budgetFor(ceiling);
      // The common case — a handful of tiles well inside the
      // budget — skips banding (and the getBoundingClientRect reads in
      // pickFocusedTile) entirely: see targetIntervalMsFor's comment.
      const noContention = budget >= eligible.length;
      const focused = playing ?? (noContention ? null : pickFocusedTile(eligible));
      const candidates: ScheduleCandidate[] = eligible.map((t) => ({
        lastDrawMs: t.lastDrawMs,
        targetIntervalMs: targetIntervalMsFor(t, t === focused, intervalMs, noContention),
      }));

      const dueIndices = selectDueTiles(candidates, nowMs, budget, GATE_TOLERANCE_MS);

      // At most one not-yet-mounted tile per tick (and none on the first tick
      // after show(), so the gallery paints before any compile): a mount is
      // a synchronous shader compile, and a skipped tile just stays overdue
      // for the next tick. Done before the timed loop because a compile is
      // not a draw cost — the budget controller would read it as an overload
      // and step the budget down. A scene that migrated to the fullscreen
      // viz's host while the gallery was hidden comes back the same way.
      let mountedThisTick = justShown;
      justShown = false;
      const toDraw: number[] = [];
      for (const idx of dueIndices) {
        const t = eligible[idx];
        if (!preview.host.isMounted(t.scene)) {
          if (!sceneReady(t.scene)) {
            // Drawn once its code is here: a body landing never compiles
            // outside the one-mount-per-tick pacing below.
            if (!loadsAsked.has(t)) {
              loadsAsked.add(t);
              loadScene(t.scene).catch((err) => {
                console.error(`Gallery preview of "${t.scene.name}" can't load:`, err);
                t.sink = null;
              });
            }
            continue;
          }
          if (mountedThisTick) continue;
          mountedThisTick = true;
          try {
            preview.host.mount(t.scene);
          } catch (err) {
            // A scene whose init() throws here (a shader this GPU won't
            // compile) just never draws: no sink drops it from `eligible`,
            // and the other tiles carry on. Picking it still reaches
            // app.ts's own mount, which says so.
            console.error(`Gallery preview of "${t.scene.name}" can't run on this device:`, err);
            t.sink = null;
            continue;
          }
        }
        toDraw.push(idx);
      }

      const drawStartMs = performance.now();
      for (const idx of toDraw) {
        const t = eligible[idx];

        // Each tile's own elapsed-time-since-last-draw, not the shared tick
        // interval — a tile drawn less often than every tick still
        // decays/advances its anim clock by the real time that's passed.
        const tileDt = t.lastDrawMs === 0 ? intervalMs / 1000 : (nowMs - t.lastDrawMs) / 1000;
        t.lastDrawMs = nowMs;

        const frame = live ?? t.feed.frame(timeSec);
        const anim = t.anim.advance(tileDt, frame);
        preview.drawTo(t.sink!, t.scene, frame, t.palette, anim);
        if (t === playing && !t.live) {
          t.live = true;
          t.shot.classList.add("is-live");
        }
      }
      budgetController.recordTick(performance.now() - drawStartMs, toDraw.length);
    },

    setError(msg: string | null): void {
      errorBanner.textContent = msg ?? "";
      errorBanner.style.display = msg ? "block" : "none";
    },

    announce(card): void {
      mast.after(card);
    },

    destroy(): void {
      observer.disconnect();
      for (const row of rows.values()) row.destroy();
      preview?.dispose();
      root.remove();
    },
  };
}
