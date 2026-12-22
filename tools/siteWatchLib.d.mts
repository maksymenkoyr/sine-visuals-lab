// Types for siteWatchLib.mjs, for the test that imports it.
export interface Address {
  host: string;
  path: string;
}
export interface Answer {
  status?: number | null;
  body?: string;
  error?: string | null;
}
export interface Line {
  site: string;
  path: string;
  status: number | null;
  version: string | null;
  ageDays: number | null;
  problem: string | null;
}
export interface OpenIssue {
  number: number;
  created_at: string;
  updated_at: string;
}
export type Step =
  | { do: "nothing" }
  | { do: "open"; title: string; labels: string[]; body: string }
  | { do: "comment" | "close"; number: number; body: string };

export const VERSION_PATH: string;
export const OLD_DAYS: number;
export const COMMENT_EVERY_H: number;
export function judge(address: Address, answer: Answer, now: number): Line;
export function askTwice(addresses: Address[], ask: (address: Address) => Promise<Line>, wait: () => Promise<unknown>): Promise<Line[]>;
export function span(ms: number): string;
export function outageTitle(host: string): string;
export function isAgeTitle(title: string): boolean;
export function outageStep(host: string, lines: Line[], open: OpenIssue | undefined, now: number): Step;
export function ageStep(line: Pick<Line, "version" | "ageDays">, open: OpenIssue | undefined): Step;
