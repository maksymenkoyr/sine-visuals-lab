/**
 * Your Photo: a picture of the visitor's own (userPhotos.ts), filling the
 * screen and moving with the music. It never stands still, music or not, since
 * a still picture on a screen looks broken: Drift brings it closer and
 * travels along whatever the screen cuts off.
 *
 * It is drawn as a sheet that bulges where the picture is near (glsl.ts), and
 * everything that moves it moves the eye in front of that sheet: Sway walks
 * past it, a Bump steps up to it.
 *
 * Without a photo there is a picture of its own to look at (postcard.ts), so
 * the gallery, a TV and Autopilot never meet an empty scene.
 */
import { createFullscreenScene } from "../../fullscreenScene.ts";
import type { GLProgram } from "../../gl.ts";
import { createPhotoRoll, type PhotoRoll } from "../../photoRoll.ts";
import { freePhoto, uploadPhoto, type PhotoTexture } from "../../photoTexture.ts";
import type { Scene, SceneContext, Viewport } from "../../scene.ts";
import { card, FIT_FILL, FIT_WHOLE } from "./card.ts";
import { PHOTO_FRAG } from "./glsl.ts";
import { drawPostcard } from "./postcard.ts";

/** Auto shows a photo whole when filling the screen would hide more of it than this. */
const MOST_CUT = 0.3;
/** A photo shown whole leaves the rest of the screen's height, or width, to what is behind it. */
const WHOLE_SHARE = 0.86;
/** How far the eye is from the photo, in screen heights, before anything moves it. */
const REACH = 2.4;
/** The furthest it turns to a side (Sway, then Drift), in radians, and how high the nearest parts stand (Depth). */
const TURN = 0.15;
const DRIFT_TURN = 0.07;
const HEIGHT = 0.4;
/** Sway swings round where its reading has been for this long, in seconds. */
const MIDDLE_SEC = 2;
/** The long side a photo is drawn from, by quality. A gallery tile needs no more than TILE_SIDE. */
const LONG_SIDE = { high: 2560, mid: 2048, low: 1440, floor: 1024 } as const;
const TILE_SIDE = 640;

/** How big a photo is on screen, in screen heights, before anything moves it. One that fills the screen is `spare` times larger than it needs to be. */
export function sheetSize(photoAspect: number, screenAspect: number, fit: number, spare: number): { w: number; h: number; whole: boolean } {
  const cut = 1 - Math.min(photoAspect / screenAspect, screenAspect / photoAspect);
  const whole = fit === FIT_WHOLE || (fit !== FIT_FILL && cut > MOST_CUT);
  const reach = screenAspect / photoAspect;
  const h = whole ? Math.min(1, reach) * WHOLE_SHARE : Math.max(1, reach) * spare;
  return { w: h * photoAspect, h, whole };
}

/** The `spare` that keeps a photo's edges out of sight at the furthest turn: the side turned away is further off, and so are its far parts. */
export function spareFor(turn: number, height: number, screenAspect: number): number {
  const away = Math.cos(turn) - ((screenAspect / 2) * Math.sin(turn)) / REACH;
  return (1 + height / 2 / REACH) / away;
}

const follow = (now: number, to: number, perSec: number, dt: number): number => to + (now - to) * Math.exp(-perSec * dt);
/** Up at once, down at its own pace: a hit lands on time and doesn't flicker. */
const jump = (now: number, to: number, dt: number): number => follow(now, to, to > now ? 45 : 14, dt);

/** A reading as a swing from side to side, -1 to 1. A wave that stops, or nothing plugged in, ends in the middle. */
export function createSwing(): (reading: number, dt: number) => number {
  let middle = 0.5;
  return (reading, dt) => {
    middle = follow(middle, reading, 1 / MIDDLE_SEC, dt);
    return Math.max(-1, Math.min(1, (reading - middle) * 2));
  };
}

const swing = createSwing();
let roll: PhotoRoll | null = null;
let postcard: PhotoTexture | null = null;
/** Nothing at all, for as long as the first photo of a visit takes to arrive. */
let bare: PhotoTexture | null = null;
let lake = false;
let shown: PhotoTexture | null = null;
let from: PhotoTexture | null = null;
let arrived = 1;
let clock = 0;
let sway = 0;
let push = 0;
let light = 0;
let split = 0;
let fit = 0;
let how = 0;
let drift = 0;
let furthestTurn = 0;
let step = false;
let lastDt = 0;
const eye = new Float32Array(4);

function place(photo: PhotoTexture, screen: number): { sheet: [number, number, number, number]; whole: boolean } {
  const spare = spareFor(furthestTurn, eye[3]!, screen);
  const { w, h, whole } = sheetSize(photo.w / photo.h, screen, how, spare);
  // What the screen cuts off comes by in time; a photo shown whole only floats a little.
  const roomX = whole ? 0.02 : (w - screen * spare) / 2;
  const roomY = whole ? 0.01 : (h - spare) / 2;
  // glsl.ts reads a width below 0 as a mirror.
  return { sheet: [photo.mirrored ? -w : w, h, roomX * drift * Math.sin(clock * 0.11), roomY * drift * Math.sin(clock * 0.09 + 0.6)], whole };
}

function hangPostcard(gl: WebGL2RenderingContext): PhotoTexture {
  const { seen, near } = drawPostcard();
  return uploadPhoto(gl, seen, seen.width, seen.height, near);
}

const drawn = createFullscreenScene(card.id, card.name, PHOTO_FRAG, {
  settings: card.settings,
  extraUniforms(_frame, anim, get, drives) {
    const dt = anim.dtSec;
    lastDt = dt;
    clock += dt;
    step = drives.fired("next", anim.dropOnset) && get("next") > 0;
    fit = Math.round(get("fit"));
    drift = get("drift");

    // The bar's wave jumps when the beat is found again; the eye doesn't.
    sway = follow(sway, swing(drives.value("sway", 0.5, 0.5), dt) * get("sway"), 6, dt);
    push = jump(push, drives.value("bump", anim.song.kickPulse) * get("bump"), dt);
    light = jump(light, get("light") * (0.35 + drives.value("light", anim.song.kickPulse)), dt);
    split = jump(split, drives.value("split", anim.song.clapPulse) * get("split"), dt);
    const change = from ? (1 - arrived) ** 2 : 0;

    furthestTurn = TURN * get("sway") + DRIFT_TURN * drift;
    eye[0] = TURN * sway + DRIFT_TURN * drift * Math.sin(clock * 0.13);
    eye[1] = 0.04 * drift * Math.sin(clock * 0.17 + 1);
    eye[2] = REACH / (1 + 0.07 * drift * (1 - Math.cos(clock * 0.12)) + 0.1 * push + 0.12 * change);
    eye[3] = HEIGHT * get("depth") * (1 + 0.5 * push);
    return { uEye: { vec4: eye }, uReach: REACH };
  },
  beforeDraw(ctx: SceneContext, prog: GLProgram, viewport: Viewport) {
    const { gl } = ctx;
    const tile = Math.max(gl.drawingBufferWidth, gl.drawingBufferHeight) <= TILE_SIDE;
    roll ??= createPhotoRoll(gl);
    const now = roll.now(lastDt, step, tile ? TILE_SIDE : LONG_SIDE[ctx.quality.preset]);
    ({ from, arrived } = now);
    // The lake stays until the first photo has arrived.
    lake = !now.any || (lake && !now.shown);
    if (lake) prog.setF("uTint", 1);
    how = now.shown || (lake && fit === FIT_WHOLE) ? fit : FIT_FILL;
    shown = now.shown ?? (lake ? (postcard ??= hangPostcard(gl)) : (bare ??= uploadPhoto(gl, document.createElement("canvas"), 1, 1)));
    const screen = gl.drawingBufferWidth / viewport.w / (gl.drawingBufferHeight / viewport.h);
    const here = place(shown, screen);
    const before = from ? place(from, screen) : here;
    prog.setV4("uSheet", ...here.sheet);
    prog.setV4("uSheetFrom", ...before.sheet);
    prog.setV2("uWholeOf", here.whole ? 1 : 0, before.whole ? 1 : 0);
    prog.setF("uArrived", arrived);
    prog.setV2("uHit", light * 0.5, split * 0.05);
    [shown.picture, shown.relief, (from ?? shown).picture, (from ?? shown).relief].forEach((texture, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      prog.setI(["uPhoto", "uRelief", "uPhotoFrom", "uReliefFrom"][unit]!, unit);
    });
    gl.activeTexture(gl.TEXTURE0);
  },
  onInit() {
    // After a lost graphics context these belong to the old one. There is nothing left to free there, but clips and cameras still run.
    roll?.dispose();
    roll = postcard = bare = shown = from = null;
  },
  onDispose({ gl }) {
    roll?.dispose();
    for (const own of [postcard, bare]) if (own) freePhoto(gl, own);
    roll = postcard = bare = shown = from = null;
  },
});

/** `photo`: the place in the visitor's list of the one on screen, for the panel's ring. */
export const photoScene: Scene = { ...drawn, ...card, probe: () => ({ photo: roll?.place() ?? -1 }) };
