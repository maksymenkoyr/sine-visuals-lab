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
  users: Map<string, string[]>;
  heard: Set<string>;
  checks: { name: string; result: string }[];
  required: string[];
  issues: { number: number; labels: string[] }[];
  record: RunnerRecord | null;
  recordHolds: boolean;
  installs: boolean;
  excuses: boolean;
  raises: boolean;
  restores: boolean;
}
type PackageJson = { scripts?: Record<string, string>; [key: string]: unknown };
/** What git knows about commits; `merged` is null when the two conflict. */
export interface History {
  parents(commit: string): string[];
  tree(commit: string): string;
  onMain(commit: string): boolean;
  merged(a: string, b: string): string | null;
}
export interface LogEntry {
  at: string;
  issue?: number;
  tokens?: number;
  session?: string;
  total?: number;
  pr?: number;
  title?: string;
  head?: string;
  merge?: boolean;
  no?: { rule: string; say: string }[];
}

export const OWNERS_CALL: string;
export const SCENES_DIR: string;
export function importGraph(found: { file: string; code: string }[]): Map<string, string[]>;
export function reached(graph: Map<string, string[]>, start: string, dir?: string): Set<string>;
export function sceneUsers(graph: Map<string, string[]>, cards: { file: string; id: string }[]): Map<string, string[]>;
export function scenesTouched(files: string[], users: Map<string, string[]>): { scenes: string[]; shared: boolean };
export function changesInstall(before: PackageJson, after: PackageJson): boolean;
export function excusesMore(before: { findings: string[] }, after: { findings: string[] }): boolean;
type Budget = { pages: Record<string, number>; pinned: number };
export function raisesBudget(before: Budget, after: Budget): boolean;
export function onlyMainSince(from: string, head: string, git: History): boolean;
export function restoresMain(trees: { head: string; main: string; before: string; beforeThat: string }): boolean;
export function parseReview(text: string | undefined): Review;
export function parseScene(text: string | undefined): [string, SceneResult];
export function renderRecord(record: Partial<RunnerRecord> & Pick<RunnerRecord, "head" | "review">): string;
export function newestRecord(comments: { authorAssociation: string; body: string }[]): RunnerRecord | null;
export function judge(pr: PullRequest): { rule: string; ok: boolean; say: string }[];
export function weekStart(now: number): number;
export function spentEntry(log: LogEntry[], issue: number, total: number, session?: string): Omit<LogEntry, "at">;
export function startProblem(labels: string[], log: LogEntry[], now: number, limit?: number): string;
export function weekSummary(log: LogEntry[], now: number, limit?: number): { since: string; tokens: number; limit: number; answers: Map<number, LogEntry> };
