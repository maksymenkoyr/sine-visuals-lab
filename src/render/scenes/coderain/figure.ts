/**
 * Code Rain's figure: a dancer drawn as a dense sheet of tiny raining glyphs
 * (the scene's stand-in for the reference's "ghosts", which were film stills
 * drawn in glyphs). The dance is the Dancers scene's own choreographer and
 * rig (src/render/scenes/dancers/), reused as is: this module solves the pose
 * every frame and flattens it into 2D capsules on the figure's own plane,
 * which glsl.ts's FIGURE_FRAG unions into a silhouette. Each capsule keeps its
 * depth too, so the shader can round it, light it, and put an arm that
 * crosses the chest in front of the chest.
 *
 * Coordinates: the rig's world x/y (metres, +Y up, floor at 0, facing the
 * camera, so +Z is toward the viewer), an orthographic front view, which is
 * what a billboard can show. The body is PARTS: the rig's limbs as tapered
 * capsules, plus shoulders and hips, which the rig leaves as gaps.
 *
 * With no beat to dance to, the Dancers' free sway would leave the arms
 * hanging; this figure opens them and lifts its face to the rain (`open`). That
 * follows the choreographer's own beat gate, so it stays off a captured move.
 *
 * Pure and GL-free: the clip library arrives through setLibrary(), and
 * until then (or under node) the dancer sways.
 */
import { B, CH_LIFT, boneTail, createPose, createRigWorld, forwardKinematics, groundToFloor, mulBoneEuler, quatRotate, type BoneName } from "../dancers/rig.ts";
import { SKULL_OFFSET } from "../dancers/fastRenderers.ts";
import { createChoreographer } from "../dancers/choreo.ts";
import type { MoveClocks } from "../dancers/moves.ts";
import type { ClipLibrary } from "../dancers/clipFormat.ts";
import type { AnimFrame } from "../../animClock.ts";

/** One capsule: from a bone's head to its tail, or to another bone's head;
 *  radius at each end, metres; and how deep it is for its width (a torso as
 *  deep as it is wide would swallow an arm held in front of it). */
interface Part {
  from: BoneName;
  to?: BoneName;
  r: readonly [number, number];
  deep: number;
}
const limbs = (side: "L" | "R"): Part[] => [
  { from: `${side}_upperArm`, r: [0.066, 0.052], deep: 1 },
  { from: `${side}_forearm`, r: [0.052, 0.04], deep: 1 },
  { from: `${side}_hand`, r: [0.045, 0.03], deep: 1 },
  { from: `${side}_thigh`, r: [0.1, 0.07], deep: 1 },
  { from: `${side}_shin`, r: [0.07, 0.044], deep: 1 },
  { from: `${side}_foot`, r: [0.05, 0.036], deep: 1 },
];
const PARTS: readonly Part[] = [
  { from: "pelvis", r: [0.145, 0.13], deep: 0.7 },
  { from: "spine", r: [0.128, 0.142], deep: 0.7 },
  { from: "chest", r: [0.145, 0.125], deep: 0.7 },
  { from: "neck", r: [0.05, 0.05], deep: 1 },
  { from: "L_upperArm", to: "R_upperArm", r: [0.075, 0.075], deep: 0.8 },
  { from: "L_thigh", to: "R_thigh", r: [0.092, 0.092], deep: 0.9 },
  ...limbs("L"),
  ...limbs("R"),
];
const HEAD_RADIUS = 0.118;
/** The shader's soft joins swell the outline a little past the capsules. */
const BOX_MARGIN = 0.04;
/** How far a capsule reaches past its radius through a soft join, metres. */
export const JOIN_REACH = 0.08;
/** The box is drawn as tiles, across and up, each knowing which capsules come
 *  near it: an empty one is dropped and the rest walk three or four capsules
 *  instead of all of them. The picture is the same. */
export const TILES = [8, 14] as const;
export const FIGURE_CAPSULES = PARTS.length;

/** The figure's nominal height, rig metres: what it is centred on. */
export const FIGURE_HEIGHT = 2.1;

/** How far the arms open with no beat, radians, and the beat gate they start
 *  to open under: a song's shaky stretches hold it at about 0.4 and up, and
 *  only a stretch with no beat at all takes it lower. */
const ARMS_OPEN = 0.75;
const OPEN_BELOW = 0.35;

interface FigureFrame {
  /** FIGURE_CAPSULES vec4s: (ax, ay, bx, by) per capsule. */
  caps: Float32Array;
  /** FIGURE_CAPSULES vec4s: (depth at a, depth at b, radius at a, radius at b). */
  solids: Float32Array;
  /** FIGURE_CAPSULES depths as a share of the width. */
  deep: Float32Array;
  /** What the pose covers: (left, bottom, right, top). */
  box: Float32Array;
  /** Per tile, a bit for every capsule near it and one more for the skull. A
   *  float holds them exactly up to 24. */
  near: Float32Array;
  /** The skull: (cx, cy, depth, r). */
  skull: Float32Array;
}

export interface Figure {
  advance(anim: AnimFrame, bpm: number, dtSec: number, motion: number): FigureFrame;
  setLibrary(library: ClipLibrary | null): void;
}

function segmentDistance(x: number, y: number, caps: Float32Array, o: number): number {
  const bx = caps[o + 2] - caps[o];
  const by = caps[o + 3] - caps[o + 1];
  const px = x - caps[o];
  const py = y - caps[o + 1];
  const h = Math.min(1, Math.max(0, (px * bx + py * by) / Math.max(bx * bx + by * by, 1e-8)));
  return Math.hypot(px - bx * h, py - by * h);
}

export function createFigure(): Figure {
  const choreographer = createChoreographer();
  const world = createRigWorld();
  const tail = new Float32Array(3);
  const out: FigureFrame = {
    caps: new Float32Array(FIGURE_CAPSULES * 4),
    solids: new Float32Array(FIGURE_CAPSULES * 4),
    deep: Float32Array.from(PARTS, (p) => p.deep),
    skull: new Float32Array(4),
    box: new Float32Array(4),
    near: new Float32Array(TILES[0] * TILES[1]),
  };
  PARTS.forEach((p, i) => {
    out.solids[i * 4 + 2] = p.r[0];
    out.solids[i * 4 + 3] = p.r[1];
  });
  const pose = createPose();
  const clocks: MoveClocks = {
    beatPhase: 0, barPhase: 0, tempoLock: 0, beatPulse: 0, kickPulse: 0,
    sectionIntensity: 0, dropPulse: 0, flowPhase: 0, timeSec: 0, bpm: 0, pulse: 0.5,
  };

  return {
    setLibrary(library) {
      choreographer.setLibrary(library);
    },
    advance(anim, bpm, dtSec, motion) {
      clocks.beatPhase = anim.beatPhase;
      clocks.barPhase = anim.barPhase;
      clocks.tempoLock = anim.tempoLock;
      clocks.beatPulse = anim.beatPulse;
      clocks.kickPulse = anim.song.kickPulse;
      clocks.sectionIntensity = anim.sectionIntensity;
      clocks.dropPulse = anim.dropPulse;
      clocks.flowPhase = anim.flowPhase;
      clocks.timeSec = anim.timeSec;
      clocks.bpm = bpm;
      clocks.pulse = anim.profile.pulse;
      const frame = choreographer.advance(clocks, dtSec, {
        energy: motion,
        bob: 0,
        groove: 0.5,
        jaw: 0,
        family: null,
        blend: "crossfade",
      });
      pose.set(frame.pose);
      const beatless = Math.max(0, 1 - frame.danceLock / OPEN_BELOW);
      const open = beatless * beatless * (3 - 2 * beatless);
      if (open > 1e-3) {
        const breath = Math.sin(anim.timeSec * 0.9);
        mulBoneEuler(pose, B.L_upperArm, 0, 0, ARMS_OPEN * open * (1 + 0.14 * breath));
        mulBoneEuler(pose, B.R_upperArm, 0, 0, -ARMS_OPEN * open * (1 + 0.14 * Math.sin(anim.timeSec * 0.9 + 0.8)));
        mulBoneEuler(pose, B.head, -0.3 * open, 0, 0);
      }
      forwardKinematics(pose, world);
      groundToFloor(world, pose[CH_LIFT]);
      PARTS.forEach((p, i) => {
        const a = B[p.from] * 3;
        if (p.to) for (let k = 0; k < 3; k++) tail[k] = world.pos[B[p.to] * 3 + k];
        else boneTail(world, B[p.from], tail, 0);
        out.caps[i * 4] = world.pos[a];
        out.caps[i * 4 + 1] = world.pos[a + 1];
        out.caps[i * 4 + 2] = tail[0];
        out.caps[i * 4 + 3] = tail[1];
        out.solids[i * 4] = world.pos[a + 2];
        out.solids[i * 4 + 1] = tail[2];
      });
      // The skull: a circle SKULL_OFFSET up the head bone.
      quatRotate(world.rot, B.head * 4, 0, SKULL_OFFSET, 0, tail, 0);
      out.skull[0] = world.pos[B.head * 3] + tail[0];
      out.skull[1] = world.pos[B.head * 3 + 1] + tail[1];
      out.skull[2] = world.pos[B.head * 3 + 2] + tail[2];
      out.skull[3] = HEAD_RADIUS;
      const box = out.box;
      const cover = (x: number, y: number, r: number): void => {
        box[0] = Math.min(box[0], x - r);
        box[1] = Math.min(box[1], y - r);
        box[2] = Math.max(box[2], x + r);
        box[3] = Math.max(box[3], y + r);
      };
      box.set([Infinity, Infinity, -Infinity, -Infinity]);
      cover(out.skull[0], out.skull[1], HEAD_RADIUS * 1.12 + BOX_MARGIN);
      for (let i = 0; i < FIGURE_CAPSULES; i++) {
        cover(out.caps[i * 4], out.caps[i * 4 + 1], out.solids[i * 4 + 2] + BOX_MARGIN);
        cover(out.caps[i * 4 + 2], out.caps[i * 4 + 3], out.solids[i * 4 + 3] + BOX_MARGIN);
      }
      const [nx, ny] = TILES;
      const w = (box[2] - box[0]) / nx;
      const h = (box[3] - box[1]) / ny;
      const reach = JOIN_REACH + Math.hypot(w, h) / 2;
      for (let t = 0; t < nx * ny; t++) {
        const x = box[0] + ((t % nx) + 0.5) * w;
        const y = box[1] + (Math.floor(t / nx) + 0.5) * h;
        let bits = Math.hypot(x - out.skull[0], y - out.skull[1]) < HEAD_RADIUS * 1.12 + reach ? 2 ** FIGURE_CAPSULES : 0;
        for (let i = 0; i < FIGURE_CAPSULES; i++) {
          const r = Math.max(out.solids[i * 4 + 2], out.solids[i * 4 + 3]);
          if (segmentDistance(x, y, out.caps, i * 4) < r + reach) bits += 2 ** i;
        }
        out.near[t] = bits;
      }
      return out;
    },
  };
}

