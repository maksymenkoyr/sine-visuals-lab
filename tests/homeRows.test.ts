import { describe, expect, it } from "vitest";
import { homePage, type HomeNews, type HomeScene } from "../src/ui/homeRows.ts";
import { RECOMMENDED, RELEASE_NEWS } from "../src/ui/homePicks.ts";
import { tileByKey } from "../src/ui/galleryKeys.ts";
import { awayFromMiddle } from "../src/ui/galleryPlay.ts";
import { listScenes } from "../src/render/scene.ts";
import { sceneAdded, sceneStage } from "../src/render/scenes/index.ts";

const NOW = Date.parse("2026-12-24");
const scene = (id: string, stage: HomeScene["stage"], added: string | null, more: Partial<HomeScene> = {}): HomeScene => ({ id, stage, added, enabled: true, paid: false, ...more });
const news = (added: string): HomeNews => ({ added, label: "New in 9.9.9", title: "t", line: "l", href: "https://example.com" });
const page = (scenes: HomeScene[], picks: string[] = [], opts: Partial<Parameters<typeof homePage>[2]> = {}) => homePage(scenes, picks, { news: null, returning: true, now: NOW, ...opts });
const row = (home: ReturnType<typeof homePage>, id: string) => home.rows.find((r) => r.id === id)?.scenes;

describe("the big card", () => {
  const scenes = [scene("old", "released", "2026-08-01"), scene("young", "development", "2026-11-10"), scene("rough", "draft", "2026-12-20")];

  it("has the newest scene that isn't a draft", () => {
    expect(page(scenes).big).toEqual({ scene: "young" });
  });

  it("passes over one this device can't run, and a paid one", () => {
    const more = [...scenes, scene("heavy", "released", "2026-12-01", { enabled: false }), scene("sold", "released", "2026-12-02", { paid: true })];
    expect(page(more).big).toEqual({ scene: "young" });
  });

  it("has the release's news while they are later than the newest scene", () => {
    const later = news("2026-12-23");
    expect(page(scenes, [], { news: later }).big).toEqual({ news: later });
    expect(page(scenes, [], { news: news("2026-11-01") }).big).toEqual({ scene: "young" });
  });

  it("keeps the news from a first visit, and drops them once they are old", () => {
    expect(page(scenes, [], { news: news("2026-12-23"), returning: false }).big).toEqual({ scene: "young" });
    expect(page(scenes, [], { news: news("2026-12-23"), now: Date.parse("2027-04-01") }).big).toEqual({ scene: "young" });
  });

  it("isn't there without a scene for it", () => {
    expect(page([scene("rough", "draft", "2026-12-20")])).toEqual({ big: null, rows: [], drafts: ["rough"] });
  });
});

describe("the rows", () => {
  const scenes = [
    scene("a", "released", "2026-08-01"),
    scene("b", "released", "2026-08-02"),
    scene("c", "development", "2026-09-01"),
    scene("d", "development", "2026-09-02"),
    scene("e", "development", "2026-09-03"),
    scene("f", "draft", "2026-08-01"),
  ];

  it("shows every scene once, wherever it goes", () => {
    const home = page(scenes, ["d", "a"]);
    const shown = [(home.big as { scene: string }).scene, ...home.rows.flatMap((r) => r.scenes), ...home.drafts];
    expect(shown.sort()).toEqual(scenes.map((s) => s.id));
  });

  it("recommends the picks in their own order, without the ones that can't be opened", () => {
    expect(row(page(scenes, ["d", "a", "gone", "f"]), "recommended")).toEqual(["d", "a"]);
    const weak = scenes.map((s) => (s.id === "d" ? { ...s, enabled: false } : s));
    expect(row(page(weak, ["d", "a"]), "recommended")).toEqual(["a"]);
    expect(row(page(weak, ["d", "a"]), "development")).toEqual(["c", "d"]);
  });

  it("has a row of new ones only when there are three", () => {
    const fresh = (n: number) => Array.from({ length: n + 1 }, (_, i) => scene(`n${i}`, "development", `2026-12-0${i + 1}`));
    expect(row(page([...scenes, ...fresh(2)]), "new")).toBeUndefined();
    expect(row(page([...scenes, ...fresh(3)]), "new")).toEqual(["n2", "n1", "n0"]);
  });

  it("puts what is left under More scenes and In development, and leaves out an empty row", () => {
    expect(page(scenes, ["a"]).rows).toEqual([
      { id: "recommended", scenes: ["a"] },
      { id: "more", scenes: ["b"] },
      { id: "development", scenes: ["c", "d"] },
    ]);
    expect(page(scenes, ["a", "b"]).rows.map((r) => r.id)).toEqual(["recommended", "development"]);
  });
});

describe("what is picked by hand", () => {
  it("recommends scenes that are there, are no drafts and say what they are", () => {
    expect(new Set(RECOMMENDED).size).toBe(RECOMMENDED.length);
    for (const id of RECOMMENDED) {
      const s = listScenes().find((s) => s.id === id);
      expect(s, id).toBeDefined();
      expect(sceneStage(id), id).not.toBe("draft");
      expect(sceneAdded(id), `${id}: a paid scene is never recommended`).not.toBeNull();
      expect(s?.line, `${id}: no line on its card`).toBeTruthy();
    }
  });

  it("has the last release's news with a real date", () => {
    expect(RELEASE_NEWS.added).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(RELEASE_NEWS.label).toMatch(/^New in \d+\.\d+\.\d+$/);
  });
});

describe("the arrow keys", () => {
  // The big card, a row scrolled by one tile, and one of three.
  const placed = [
    { tile: "big", top: 100, centerX: 500 },
    { tile: "r1", top: 500, centerX: -50 },
    { tile: "r2", top: 500.5, centerX: 150 },
    { tile: "r3", top: 500, centerX: 350 },
    { tile: "d1", top: 700, centerX: 100 },
    { tile: "d2", top: 700, centerX: 300 },
  ];
  const go = (from: string, key: string) => tileByKey(placed, from, key);

  it("moves along a line and stops at its ends", () => {
    expect(go("r1", "ArrowRight")).toBe("r2");
    expect(go("r2", "ArrowLeft")).toBe("r1");
    expect(go("r1", "ArrowLeft")).toBeNull();
    expect(go("r3", "ArrowRight")).toBeNull();
  });

  it("goes to the nearest tile of the next line, where it stands on the screen", () => {
    expect(go("big", "ArrowDown")).toBe("r3");
    expect(go("d1", "ArrowUp")).toBe("r2");
    expect(go("r3", "ArrowDown")).toBe("d2");
    expect(go("big", "ArrowUp")).toBeNull();
    expect(go("d2", "ArrowDown")).toBeNull();
  });
});

describe("the tile in the middle of a phone's screen", () => {
  const big = { left: 16, right: 374, top: 175, bottom: 500 };
  const small = { left: 16, right: 196, top: 550, bottom: 740 };

  it("is the big card while it covers the middle, whatever is nearer by its centre", () => {
    expect(awayFromMiddle(big, 390, 844)).toBe(0);
    expect(awayFromMiddle(small, 390, 844)).toBeGreaterThan(0);
  });

  it("measures to the nearest edge, sideways too", () => {
    expect(awayFromMiddle({ left: 200, right: 380, top: 400, bottom: 440 }, 390, 844)).toBe(5);
  });
});
