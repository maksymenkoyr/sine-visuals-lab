// Takes the settings' help texts out of what a page loads before its first
// paint. Every scene card says in a `description:` what each of its settings
// does (src/render/sceneSettings.ts), and those texts are about half of what
// the cards weigh. Only the panel shows them, a row at a time; the pop-out and
// a TV never do, and load every card all the same.
//
// A Vite plugin (vite.config.ts), on `vite build` only: each of these texts
// becomes a key ("#12"), and src/ui/helpTextTable.ts, empty in the source,
// gets them all. The panel fetches that file late and turns a key back into its
// text (src/ui/helpTexts.ts). The dev server, Vitest and the other tools read
// the cards as they are written.
//
// Moved is only what is known without running the card: a string, or strings
// joined by `+`. A template with `${…}` stays in its card, and works from
// there. tests/helpTexts.test.ts holds this over every scene card.

import { globSync, readFileSync } from "node:fs";
import ts from "typescript";

const SCENES = "src/render/scenes/";
const TABLE = "src/ui/helpTextTable.ts";

/** What stands in a card for the text at `place` in the table: helpTexts.ts's KEY reads it. */
const keyOf = (place) => `#${place}`;

function staticText(node) {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (!ts.isBinaryExpression(node) || node.operatorToken.kind !== ts.SyntaxKind.PlusToken) return null;
  const left = staticText(node.left);
  const right = staticText(node.right);
  return left === null || right === null ? null : left + right;
}

/** Where a module writes a help text, and what it says: `{ start, end, text }` each, in order. */
export function findHelpTexts(code, fileName) {
  if (!code.includes("description")) return [];
  const sf = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const found = [];
  const visit = (node) => {
    if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name) && node.name.text === "description") {
      const text = staticText(node.initializer);
      if (text) found.push({ start: node.initializer.getStart(sf), end: node.initializer.end, text });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

/** The module with a key in place of each of its help texts, or null when it
 *  has none. `table` gets the texts it doesn't have yet. */
export function moveHelpTexts(code, fileName, table) {
  let out = code;
  const found = findHelpTexts(code, fileName);
  for (const { start, end, text } of found.toReversed()) {
    if (/^#\d+$/.test(text)) throw new Error(`${fileName}: the help text "${text}" reads as a key`);
    if (!table.includes(text)) table.push(text);
    out = out.slice(0, start) + JSON.stringify(keyOf(table.indexOf(text))) + out.slice(end);
  }
  return found.length > 0 ? out : null;
}

export function helpTextsPlugin() {
  let root = "";
  const table = [];
  return {
    name: "viz-help-texts",
    apply: "build",
    enforce: "pre",
    configResolved(config) {
      root = `${config.root}/`;
    },
    // Fills the table before any module is read: Rollup may ask for it before it gets to the last card.
    buildStart() {
      table.length = 0;
      for (const file of globSync(`${SCENES}**/*.ts`, { cwd: root }).sort()) moveHelpTexts(readFileSync(root + file, "utf8"), file, table);
    },
    transform(code, id) {
      if (id === root + TABLE) return { code: `export const HELP_TEXTS = ${JSON.stringify(table)};`, map: null };
      if (!id.startsWith(root + SCENES) || !id.endsWith(".ts")) return null;
      const out = moveHelpTexts(code, id, table);
      return out === null ? null : { code: out, map: null };
    },
  };
}
