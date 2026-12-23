import type { SceneStage } from "../render/scene.ts";

/**
 * What the home screen shows and in which order (ui/gallery.ts draws it): one
 * big card, then rows of tiles, then the folded drafts.
 *
 * Every scene is on the page once, in the first place that wants it, so the
 * rows together are the whole list, and a row left with nothing isn't there.
 * Rows of their own for "everything" and "released" would have repeated most
 * of the tiles above them.
 *
 * The big card has the newest scene, or the last release's news while they are
 * new and later than it (ui/homePicks.ts). Somebody on their first visit gets
 * the scene either way: they have nothing to compare a release with. It never
 * shows a paid scene.
 */

export interface HomeScene {
  id: string;
  stage: SceneStage;
  /** YYYY-MM-DD; null for a paid scene, which has no date. */
  added: string | null;
  /** This device can run it. */
  enabled: boolean;
  paid: boolean;
}

/** What a release brought, as the big card tells it. */
export interface HomeNews {
  /** The day it came out, YYYY-MM-DD. */
  added: string;
  label: string;
  title: string;
  line: string;
  /** Where the card leads, in a tab of its own. */
  href: string;
}

export type HomeRowId = "recommended" | "new" | "more" | "development";

export interface HomeRow {
  id: HomeRowId;
  /** Scene ids, left to right. */
  scenes: string[];
}

export interface HomePage {
  big: { scene: string } | { news: HomeNews } | null;
  rows: HomeRow[];
  drafts: string[];
}

/** How long a scene or a release counts as new. */
const NEW_FOR_DAYS = 60;
/** Fewer new ones than this look like a gap, not a row; they stay with the others. */
const NEW_ROW_MIN = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

function newestFirst(a: HomeScene, b: HomeScene): number {
  return (b.added ?? "").localeCompare(a.added ?? "");
}

export function homePage(
  scenes: readonly HomeScene[],
  picks: readonly string[],
  opts: { news: HomeNews | null; returning: boolean; now: number },
): HomePage {
  const left = new Map(scenes.map((s) => [s.id, s]));
  const take = (wanted: readonly HomeScene[]): string[] => {
    for (const s of wanted) left.delete(s.id);
    return wanted.map((s) => s.id);
  };
  const where = (fits: (s: HomeScene) => boolean): HomeScene[] => [...left.values()].filter(fits);
  const isNew = (added: string): boolean => opts.now - Date.parse(added) < NEW_FOR_DAYS * DAY_MS;

  const drafts = take(where((s) => s.stage === "draft"));

  const newest = where((s) => s.enabled && !s.paid && s.added !== null).sort(newestFirst)[0];
  const { news } = opts;
  const newsFirst = news !== null && opts.returning && isNew(news.added) && (!newest || news.added > newest.added!);
  let big: HomePage["big"] = null;
  if (newsFirst) big = { news };
  else if (newest) big = { scene: take([newest])[0] };

  const rows: HomeRow[] = [];
  const row = (id: HomeRowId, wanted: readonly HomeScene[]): void => {
    if (wanted.length > 0) rows.push({ id, scenes: take(wanted) });
  };
  row("recommended", picks.map((id) => left.get(id)).filter((s) => s !== undefined && s.enabled) as HomeScene[]);
  const fresh = where((s) => s.enabled && s.added !== null && isNew(s.added));
  if (fresh.length >= NEW_ROW_MIN) row("new", fresh.sort(newestFirst));
  row("more", where((s) => s.stage === "released"));
  row("development", where((s) => s.stage === "development"));
  return { big, rows, drafts };
}
