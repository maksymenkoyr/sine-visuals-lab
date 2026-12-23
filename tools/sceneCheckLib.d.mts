// Types for sceneCheckLib.mjs (see its header), so tests/sceneCheck.test.ts
// type-checks against the plain-JS tool.

export const GRID: { w: number; h: number };
export const CELL_BYTES: number;

/** One sample of the picture: GRID.w x GRID.h cells of CELL_BYTES bytes. */
export type Sample = Uint8Array;
/** Named properties of a run's look, in steps a viewer would notice. */
export type Look = [name: string, value: number][];

export interface RunMetrics {
  used: number;
  light: number;
  /** The light of the darkest moments. */
  lightLow: number;
  dark: number;
  clip: number;
  chroma: number;
  detail: number;
  motion: number;
  far: number;
  /** Null without enough kicks to tell. */
  kick: number | null;
  kickLift: number | null;
  follows: number | null;
  stillSec: number;
  blackSec: number;
  whiteSec: number;
  flashesPerSec: number;
}

/** compareRuns() with lookDistance()'s distance beside it. */
export interface Compared {
  peak: number;
  share: number;
  step: number;
  distance: number;
}

/** The fields of a SceneSetting the sweep needs. */
export interface SweptSetting {
  key?: string;
  label?: string;
  min: number;
  max: number;
  step: number;
  default: number;
  type?: string;
  options?: readonly string[];
}

export interface SweepRow {
  v: number;
  kind: "in" | "default" | "past";
}

export interface JudgedRow extends SweepRow {
  metrics?: object;
  error?: string;
  fromDefault?: Compared;
}

export interface Verdict {
  fault: string;
  text: string;
  at?: number;
}

export function usedShare(px: Sample): number;
export function measureRun(samples: Sample[], o: { hz: number; kicks?: number[]; level?: number[] }): RunMetrics;
export function compareRuns(a: Sample[], b: Sample[]): { share: number; peak: number; step: number; stepPeak: number };
export function lookOf(samples: Sample[], o: { hz: number; kicks?: number[] }): Look;
export function lookDistance(a: Look, b: Look, floor?: number[]): { distance: number; moved: string[] };
export function lookNoise(looks: Look[]): number[];
export function changeOver(looks: Look[], apart: number): number;
export function miniOf(samples: Sample[], hz: number): Uint8Array;
export function energyOf(o: { motion: number; light: number }): number;
export function sceneVerdict(o: {
  songs: object[];
  quiet: object | null;
  shapes?: object[];
  fast?: object | null;
  calm?: boolean;
  errors?: string[];
  later?: number | null;
}): { pass: boolean; faults: string[]; notes: string[]; numbers: Record<string, number | null> };
export function songIds(bpms: number[]): string[];
export function controlsNow<C extends { key: string }>(keys: string[], fresh: C[], last?: C[]): C[];
export function pickWindow(entry: { frames: number; loud: number[]; kicks: number[] }, sec: number, fps: number, from?: number): number;
export function settleOf(looks: Look[], step: number): number;
export function sweepValues(spec: SweptSetting, count?: number): SweepRow[];
export function strongWireFault(m: Partial<RunMetrics> | null, plain: Partial<RunMetrics>): string | null;
export function isPlugged(spec: { drive?: { default: unknown } }): boolean;
export function effectOf(cmp: Compared, o?: { used?: number; chaotic?: boolean }): number;
export function wireWindow(
  heard: Record<string, number[][]>,
  shared: { feed: string; from: number },
  sec: number,
): { feed: string; from: number } | "asleep" | "unread" | null;
export function controlVerdicts(
  spec: SweptSetting,
  rows: JudgedRow[],
  between: (i: number, j: number) => Compared | undefined,
  ctx: { base: object; chaotic: boolean },
): { strength: number; look: number; verdicts: Verdict[] };
export function doubles(
  controls: { key: string; minis: Uint8Array[]; strongest: number }[],
  base: Uint8Array,
  atLeast?: number,
): { a: string; b: string; overlap: number }[];
