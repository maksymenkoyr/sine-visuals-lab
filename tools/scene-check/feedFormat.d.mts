// Types for feedFormat.mjs (see its header), so tests/sceneCheck.test.ts
// type-checks against the plain-JS tool.

/** The part of a played-back frame that hammer() reads and changes. */
interface PlayedFrame {
  onset: boolean;
  pulseOnset: boolean;
  bands: Float32Array;
  song: { kick: boolean };
  engine: { kick: number; snare: number; hat: number; surge: number; low: number };
}

export function hammer(frame: PlayedFrame, sec: number, every: number): PlayedFrame;
