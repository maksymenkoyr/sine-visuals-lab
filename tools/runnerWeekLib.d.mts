// Types for runnerWeekLib.mjs, which tests/runnerWeek.test.ts imports. Kept in
// sync by hand.

export interface Change {
  number: number;
  title: string;
  url: string;
  say: string;
  img?: string;
  alt?: string;
  alone?: boolean;
}

export function gist(body: string, room?: number): string;
export function firstPicture(body: string, repo: string): { url: string; alt: string } | null;
export function weekPage(week: { since: Date; merged: Change[]; held: Change[]; waiting: Change[]; tokens: number; limit: number }): string;
