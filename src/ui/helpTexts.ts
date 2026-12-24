import { lateModule } from "../lateModule.ts";

/**
 * A setting's `description` is its help text, except in a production build:
 * there it is a key into a table the page fetches after its first paint
 * (tools/helpTextsPlugin.mjs has why). So whatever shows one takes it through
 * `withHelpText`, or a visitor reads "#12".
 *
 * A row built before the table is here gets its text when that comes. It isn't
 * fetched any sooner for a waiting row: on a slow line the first picture goes
 * before the hints.
 */

const KEY = /^#\d+$/;

let table: readonly string[] | null = null;
const waiting: (() => void)[] = [];
const after: (() => void)[] = [];

lateModule("The settings' help texts", async () => {
  table = (await import("./helpTextTable.ts")).HELP_TEXTS;
  for (const run of [...waiting.splice(0), ...after]) run();
});

/** Hands `use` the help text behind a setting's `description`: at once if it is here, else when it comes. */
export function withHelpText(description: string, use: (text: string) => void): void {
  if (!KEY.test(description)) use(description);
  else if (table) use(table[Number(description.slice(1))] ?? "");
  else waiting.push(() => withHelpText(description, use));
}

/** Runs `then` when the late texts have just been put where they belong. */
export function afterHelpTexts(then: () => void): void {
  after.push(then);
}
