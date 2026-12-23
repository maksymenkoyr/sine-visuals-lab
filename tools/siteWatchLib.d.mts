// Types for siteWatchLib.mjs, for the test that imports it.
export interface Address {
  host: string;
  path: string;
}
export interface Answer {
  status?: number | null;
  body?: string;
  error?: string | null;
  refused?: boolean;
}
export interface Line {
  site: string;
  path: string;
  status: number | null;
  version: string | null;
  ageDays: number | null;
  problem: string | null;
  refused: boolean;
}
export interface Issue {
  number: number;
  state: string;
  body?: string | null;
  created_at: string;
  updated_at: string;
  closed_at?: string | null;
  closed_by?: { type: string } | null;
}
export type Step =
  | { do: "nothing" }
  | { do: "open"; title: string; labels: string[]; body: string }
  | { do: "comment" | "close"; number: number; body: string };

export const VERSION_PATH: string;
export const OLD_DAYS: number;
export const COMMENT_EVERY_H: number;
export const HUSH_DAYS: number;
export const BLIND_HUSH_DAYS: number;
export const BLIND_MIN_DAYS: number;
export const AGE: string;
export const BLIND: string;
export function judge(address: Address, answer: Answer, now: number): Line;
export function askTwice(addresses: Address[], ask: (address: Address) => Promise<Line>, wait: () => Promise<unknown>): Promise<Line[]>;
export function span(ms: number): string;
export function mark(about: string): string;
export function newest(issues: Issue[], about: string): Issue | undefined;
export function outageStep(host: string, lines: Line[], last: Issue | undefined, now: number): Step;
export function blindStep(lines: Line[], last: Issue | undefined, now: number): Step;
export function ageStep(line: Pick<Line, "version" | "ageDays">, last: Issue | undefined, now: number): Step;
