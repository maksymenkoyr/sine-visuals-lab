import type { Plugin } from "vite";

export function findHelpTexts(code: string, fileName: string): { start: number; end: number; text: string }[];
export function moveHelpTexts(code: string, fileName: string, table: string[]): string | null;
export function helpTextsPlugin(): Plugin;
