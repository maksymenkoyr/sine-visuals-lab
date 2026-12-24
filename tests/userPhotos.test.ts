import { beforeEach, describe, expect, it, vi } from "vitest";

/** One browser: what it keeps outlives a page, which is a fresh copy of the modules. */
let kept: Map<string, string>;
let pictures: Map<string, unknown>;
/** Whether there is no more room for it: in localStorage, in the database. */
let full: { texts: boolean; pictures: boolean };

/** As much of a database as the photos ask of one: a table by key, whose changes come through or not. */
function fakeDatabase() {
  const transaction = () => {
    const change: Record<string, (() => void) | undefined> = {};
    const table = {
      put: (value: unknown, key: string) => {
        queueMicrotask(() => {
          if (!full.pictures) pictures.set(key, value);
          change[full.pictures ? "onabort" : "oncomplete"]?.();
        });
        return { result: key };
      },
      get: (key: string) => {
        queueMicrotask(() => change.oncomplete?.());
        return { result: pictures.get(key) };
      },
      delete: (which: string | { from: string; to: string }) => {
        const [from, to] = typeof which === "string" ? [which, which] : [which.from, which.to];
        for (const key of [...pictures.keys()]) if (key >= from && key <= to) pictures.delete(key);
        queueMicrotask(() => change.oncomplete?.());
        return {};
      },
    };
    return Object.assign(change, { objectStore: () => table });
  };
  return {
    open() {
      const request: Record<string, unknown> = { result: { transaction, createObjectStore: () => {} } };
      queueMicrotask(() => (request.onsuccess as () => void)());
      return request;
    },
  };
}

beforeEach(() => {
  kept = new Map();
  pictures = new Map();
  full = { texts: false, pictures: false };
  vi.stubGlobal("indexedDB", fakeDatabase());
  vi.stubGlobal("IDBKeyRange", { bound: (from: string, to: string) => ({ from, to }) });
  class BrowserStorage {}
  vi.stubGlobal("Storage", BrowserStorage);
  vi.stubGlobal("localStorage", Object.assign(new BrowserStorage(), storage));
});

const storage = {
  getItem: (key: string) => kept.get(key) ?? null,
  setItem: (key: string, value: string) => {
    if (full.texts) throw new Error("QuotaExceededError");
    kept.set(key, value);
  },
  removeItem: (key: string) => void kept.delete(key),
};

async function openPage() {
  vi.resetModules();
  const store = await import("../src/render/userPhotos.ts");
  const { rollPhotos } = await import("../src/render/photoRoll.ts");
  const { reloadSyncedStores } = await import("../src/net/syncedStores.ts");
  return { ...store, rollPhotos, reloadSyncedStores };
}
type Page = Awaited<ReturnType<typeof openPage>>;

const picture = (says: string) => ({ file: new Blob([says], { type: "image/jpeg" }), w: 4, h: 3 });
const ids = (page: Page): string[] => page.getUserPhotos().list.map((p) => p.id);
async function pageWith(...says: string[]): Promise<Page> {
  const page = await openPage();
  for (const word of says) await page.addUserPhoto(picture(word));
  return page;
}

const TEXTURE = { picture: {} as WebGLTexture, relief: {} as WebGLTexture, w: 4, h: 3 };
const SIDE = 100;
const freed: string[] = [];
/** What the clips and cameras were told, by id: since when they run, or that they rest. */
const told = new Map<string, number | "rest">();
/** A roll whose photos arrive at once, save those in `missing`. `frame` waits for them. */
function rollOf(page: Page, missing: string[] = []) {
  freed.length = 0;
  told.clear();
  const roll = page.rollPhotos(
    async ({ id, kind }, side) => {
      if (missing.includes(id)) return null;
      const live = kind && { run: (since: number) => void told.set(id, since), rest: () => void told.set(id, "rest"), end: () => {} };
      return { ...TEXTURE, w: side, id, live } as typeof TEXTURE;
    },
    (texture) => freed.push((texture as unknown as { id: string }).id),
  );
  const frame = async (step = false, sec = 1) => {
    const now = roll.now(sec, step, SIDE);
    await Promise.resolve();
    return now;
  };
  const settle = async (step = false) => {
    await frame(step);
    await frame();
    return frame();
  };
  return { roll, frame, settle, on: () => ids(page)[roll.place()] };
}

describe("the visitor's photos", () => {
  it("puts a new photo last and up, or only last", async () => {
    const page = await pageWith("a", "b");
    expect(page.getUserPhotos().up).toBe(ids(page)[1]);
    await page.addUserPhoto(picture("c"), false);
    expect(ids(page)).toHaveLength(3);
    expect(page.getUserPhotos().up).toBe(ids(page)[1]);
    expect(await (await page.userPhotoFile(ids(page)[2]!))!.text()).toBe("c");
  });

  it("puts the next one up in the place of one taken away, and none after the last", async () => {
    const page = await pageWith("a", "b", "c");
    const [a, b, c] = ids(page) as [string, string, string];
    page.showUserPhoto(b);
    page.removeUserPhoto(b);
    expect(page.getUserPhotos().up).toBe(c);
    page.removeUserPhoto(c);
    expect(page.getUserPhotos().up).toBe(a);
    page.removeUserPhoto(a);
    expect(page.getUserPhotos()).toMatchObject({ up: null, list: [] });
    expect(kept.size).toBe(0);
    await vi.waitFor(() => expect(pictures.size).toBe(0));
  });

  it("lets the oldest go once there are too many", async () => {
    const page = await openPage();
    for (let i = 0; i <= page.MAX_PHOTOS; i++) await page.addUserPhoto(picture(String(i)), i === 0);
    expect(ids(page)).toHaveLength(page.MAX_PHOTOS);
    // The one that was up is the one that went.
    expect(page.getUserPhotos().up).toBe(ids(page).at(-1));
  });

  it("finds them again on the next page, and keeps what another tab has added", async () => {
    const first = await pageWith("a");
    const second = await openPage();
    expect(ids(second)).toEqual(ids(first));
    expect(await (await second.userPhotoFile(ids(second)[0]!))!.text()).toBe("a");
    await second.addUserPhoto(picture("b"));
    await first.addUserPhoto(picture("c"));
    expect(ids(first)).toHaveLength(3);
  });

  it("goes on with what it has when the kept text can't be read", async () => {
    const page = await pageWith("a");
    const before = page.getUserPhotos();
    kept.set("vibe.photos", '{"list": "nonsense"}');
    page.reloadSyncedStores();
    expect(page.getUserPhotos()).toBe(before);
  });

  it("goes on by itself in a browser that has no room for the list", async () => {
    const page = await pageWith("a");
    full.texts = true;
    for (const word of ["b", "c"]) await page.addUserPhoto(picture(word));
    const [a, b, c] = ids(page) as [string, string, string];
    page.showUserPhoto(a);
    page.removeUserPhoto(b);
    page.reloadSyncedStores();
    expect(ids(page)).toEqual([a, c]);
    expect(page.getUserPhotos().up).toBe(a);
  });

  it("has a photo the database refused until the page closes, and no trace of it after", async () => {
    const page = await pageWith("a");
    full.pictures = true;
    await page.addUserPhoto(picture("b"));
    expect(page.getUserPhotos().up).toBe(ids(page)[1]);
    expect(await (await page.userPhotoFile(ids(page)[1]!))!.text()).toBe("b");
    page.reloadSyncedStores();
    expect(ids(page)).toHaveLength(2);
    const next = await openPage();
    expect(ids(next)).toEqual(ids(page).slice(0, 1));
    expect(next.getUserPhotos().up).toBe(ids(page)[0]);
  });

  it("keeps a long clip in parts, and leaves none of them behind", async () => {
    const page = await openPage();
    const long = new Blob(["a".repeat(33e6), "end"], { type: "video/mp4" });
    expect(await page.addUserPhoto({ file: long, w: 4, h: 3, kind: "clip" })).toBe(true);
    expect(pictures.size).toBe(3);
    const next = await openPage();
    const [clip] = next.getUserPhotos().list;
    expect(clip).toMatchObject({ kind: "clip", w: 4, h: 3 });
    const file = (await next.userPhotoFile(clip!.id))!;
    expect(file.type).toBe("video/mp4");
    expect(file.size).toBe(long.size);
    expect(await file.slice(-4).text()).toBe("aend");
    next.removeUserPhoto(clip!.id);
    await vi.waitFor(() => expect(pictures.size).toBe(0));
  });

  it("says so when the browser has no room for a clip, and leaves no part of it there", async () => {
    const page = await openPage();
    full.pictures = true;
    expect(await page.addUserPhoto({ ...picture("a"), kind: "clip" })).toBe(false);
    expect(pictures.size).toBe(0);
  });

  it("has a camera until the page closes: the next page opens none by itself", async () => {
    const page = await pageWith("a");
    page.addUserCamera({ device: "front", w: 16, h: 9 });
    const [photo, front] = ids(page) as [string, string];
    expect(page.getUserPhotos().up).toBe(front);
    // Another one hangs where the first did.
    await page.addUserPhoto(picture("b"), false);
    page.addUserCamera({ device: "back", w: 16, h: 9 }, front);
    expect(page.getUserPhotos().list.map((p) => p.device)).toEqual([undefined, "back", undefined]);
    expect(page.getUserPhotos().up).toBe(ids(page)[1]);
    const next = await openPage();
    expect(ids(next)).toHaveLength(2);
    expect(ids(next)[0]).toBe(photo);
    expect(kept.get("vibe.photos")).not.toContain("camera");
  });

  it("shows the main window's camera in a pop-out", async () => {
    const page = await openPage();
    page.addUserCamera({ device: "front", w: 16, h: 9 });
    vi.stubGlobal("localStorage", storage); // net/outputStorage.ts's stand-in
    const popOut = await openPage();
    expect(popOut.getUserPhotos()).toEqual(page.getUserPhotos());
  });

  it("takes the pick back with an older look, and keeps every photo", async () => {
    const page = await pageWith("a");
    const before = kept.get("vibe.photoUp")!;
    await page.addUserPhoto(picture("b"));
    kept.set("vibe.photoUp", before);
    page.reloadSyncedStores();
    expect(ids(page)).toHaveLength(2);
    expect(page.getUserPhotos().up).toBe(ids(page)[0]);
    // One from before there were any: the picture has to be that look's, without a photo.
    kept.delete("vibe.photoUp");
    page.reloadSyncedStores();
    expect(ids(page)).toHaveLength(2);
    expect(page.getUserPhotos().up).toBeNull();
    const { frame } = rollOf(page);
    expect(await frame()).toMatchObject({ shown: null, any: false });
  });
});

describe("the photos on the graphics card", () => {
  it("steps through them with the music, round and round", async () => {
    const page = await pageWith("a", "b", "c");
    const [a, b, c] = ids(page) as [string, string, string];
    page.showUserPhoto(b);
    const { settle, on } = rollOf(page);
    await settle();
    const seen = [on()];
    for (let i = 0; i < 3; i++) {
      await settle(true);
      seen.push(on());
    }
    expect(seen).toEqual([b, c, a, b]);
  });

  it("has the next one ready, so it comes on the very hit, out of the one before", async () => {
    const page = await pageWith("a", "b");
    const { roll, settle, on } = rollOf(page);
    await settle();
    const before = on();
    const now = roll.now(0.1, true, SIDE);
    expect(on()).not.toBe(before);
    expect(now.from).not.toBeNull();
    expect(now.arrived).toBeGreaterThan(0);
    expect(now.arrived).toBeLessThan(1);
    expect(roll.now(1, false, SIDE).from).toBeNull();
  });

  it("gets a photo again when the screen has grown, with the smaller one up until then", async () => {
    const page = await pageWith("a");
    const { roll, settle } = rollOf(page);
    await settle();
    expect(roll.now(0, false, 4 * SIDE).shown?.w).toBe(SIDE);
    await Promise.resolve();
    expect(roll.now(0, false, 4 * SIDE).shown?.w).toBe(4 * SIDE);
    expect(freed).toHaveLength(1);
    expect(roll.now(0, false, SIDE).shown?.w).toBe(4 * SIDE);
    expect(freed).toHaveLength(1);
  });

  it("comes back to a photo picked by hand, also the one the music started from", async () => {
    const page = await pageWith("a", "b", "c");
    const start = page.getUserPhotos().up!;
    const { settle, on } = rollOf(page);
    await settle();
    await settle(true);
    expect(on()).not.toBe(start);
    page.showUserPhoto(start);
    await settle();
    expect(on()).toBe(start);
  });

  it("stays where the music is when a photo is added behind or taken away elsewhere", async () => {
    const page = await pageWith("a", "b", "c");
    const [a, b, c] = ids(page) as [string, string, string];
    page.showUserPhoto(a);
    const { settle, on } = rollOf(page);
    await settle();
    await settle(true);
    await settle(true);
    expect(on()).toBe(c);
    await page.addUserPhoto(picture("d"), false);
    page.removeUserPhoto(b);
    await settle();
    expect(on()).toBe(c);
  });

  it("passes over photos the browser has lost, and says when there are none left", async () => {
    const page = await pageWith("a", "b", "c");
    const [a, b, c] = ids(page) as [string, string, string];
    page.showUserPhoto(a);
    const some = rollOf(page, [b]);
    await some.settle();
    await some.settle(true);
    expect(some.on()).toBe(c);
    const none = rollOf(page, [a, b, c]);
    for (let i = 0; i < 6; i++) await none.settle();
    expect(await none.frame()).toMatchObject({ shown: null, any: false });
  });

  it("keeps no more than it needs, and frees the rest", async () => {
    const page = await pageWith("a", "b", "c", "d");
    const [a, , , d] = ids(page) as [string, string, string, string];
    page.showUserPhoto(a);
    const { roll, settle } = rollOf(page);
    await settle();
    await settle(true);
    await settle(true);
    await settle();
    expect(freed).toContain(a);
    roll.dispose();
    expect(new Set(freed)).toEqual(new Set(ids(page)));
    expect(freed).toContain(d);
  });

  it("runs a clip only while it is on screen, from when somebody put it up", async () => {
    const page = await openPage();
    await page.addUserPhoto({ ...picture("a"), kind: "clip" });
    await page.addUserPhoto({ ...picture("b"), kind: "clip" }, false);
    const [a, b] = ids(page) as [string, string];
    const { roll, settle } = rollOf(page);
    await settle();
    expect(told).toEqual(new Map<string, unknown>([[a, page.getUserPhotos().at], [b, "rest"]]));
    // Both are on screen while one gives way to the other. The music put this one up, so it begins at its beginning.
    roll.now(0.1, true, SIDE);
    expect(told.get(b)).toBe(0);
    expect(told.get(a)).not.toBe("rest");
    await settle();
    expect(told.get(a)).toBe("rest");
  });

  it("asks for a clip only once, however large the screen gets", async () => {
    const page = await openPage();
    await page.addUserPhoto({ ...picture("a"), kind: "clip" });
    const { roll, settle } = rollOf(page);
    await settle();
    roll.now(0, false, 4 * SIDE);
    await Promise.resolve();
    expect(roll.now(0, false, 4 * SIDE).shown?.w).toBe(SIDE);
    expect(freed).toHaveLength(0);
  });
});
