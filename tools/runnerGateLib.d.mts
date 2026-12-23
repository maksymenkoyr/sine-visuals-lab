// Types for runnerGateLib.mjs, which tests/runnerGate.test.ts imports. Kept in
// sync by hand.

export type Review = "skipped" | { found: number; fixed: number; rejected: number; deferred: number };
export interface SceneResult {
  check: string;
  look: string;
}
export interface RunnerRecord {
  v?: number;
  head: string;
  review: Review;
  scenes: Record<string, SceneResult>;
  tempo: string | null;
}
export interface PullRequest {
  state: string;
  draft: boolean;
  base: string;
  fork: boolean;
  behind: number;
  mergeState: string;
  files: string[];
  sceneIds: string[];
  commits: { sha: string; fromMain: boolean }[];
  checks: { name: string; result: string }[];
  required: string[];
  issues: { number: number; labels: string[] }[];
  record: RunnerRecord | null;
  restores?: boolean;
}
export interface LogEntry {
  at: string;
  issue?: number;
  tokens?: number;
  pr?: number;
  title?: string;
  merge?: boolean;
  no?: { rule: string; say: string }[];
}

export function sceneIds(names: string[]): string[];
export function scenesTouched(files: string[], ids: string[]): { scenes: string[]; shared: boolean };
export function parseReview(text: string | undefined): Review;
export function parseScene(text: string | undefined): [string, SceneResult];
export function renderRecord(record: Partial<RunnerRecord> & Pick<RunnerRecord, "head" | "review">): string;
export function newestRecord(comments: { authorAssociation: string; body: string }[]): RunnerRecord | null;
export function judge(pr: PullRequest): { rule: string; ok: boolean; say: string }[];
export function weekStart(now: number): number;
export function startProblem(labels: string[], log: LogEntry[], now: number, limit?: number): string;
export function weekSummary(log: LogEntry[], now: number, limit?: number): { since: string; tokens: number; limit: number; yes: LogEntry[]; no: LogEntry[] };
