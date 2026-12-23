// Where an arrow key takes the focus among the home screen's tiles
// (src/ui/gallery.ts): along the line it is on, or to the nearest tile of the
// line above or below. A line is whatever stands at one height, so a row that
// scrolls sideways and one line of the unfolded drafts are the same thing here.

export interface PlacedTile<T> {
  tile: T;
  /** On the screen, in px. Tiles come in page order. */
  top: number;
  centerX: number;
}

/** Two tiles of one line can sit a fraction of a pixel apart. */
const SAME_LINE_PX = 2;

export function tileByKey<T>(placed: readonly PlacedTile<T>[], from: T, key: string): T | null {
  const lines: PlacedTile<T>[][] = [];
  for (const p of placed) {
    const line = lines[lines.length - 1];
    if (line && Math.abs(line[0].top - p.top) <= SAME_LINE_PX) line.push(p);
    else lines.push([p]);
  }
  const y = lines.findIndex((line) => line.some((p) => p.tile === from));
  if (y < 0) return null;
  const x = lines[y].findIndex((p) => p.tile === from);
  if (key === "ArrowLeft") return lines[y][x - 1]?.tile ?? null;
  if (key === "ArrowRight") return lines[y][x + 1]?.tile ?? null;
  const next = key === "ArrowUp" ? lines[y - 1] : key === "ArrowDown" ? lines[y + 1] : undefined;
  if (!next) return null;
  const { centerX } = lines[y][x];
  return next.reduce((best, p) => (Math.abs(p.centerX - centerX) < Math.abs(best.centerX - centerX) ? p : best)).tile;
}
