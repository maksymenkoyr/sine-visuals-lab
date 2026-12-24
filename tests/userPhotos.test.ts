import { beforeEach, describe, expect, it, vi } from "vitest";

/** One browser: what it keeps outlives a page, which is a fresh copy of the modules. */
let kept: Map<string, string>;
let pictures: Map<string, unknown>;
/** Whether there is no more room for it: in localStorage, in the database. */
let full: { texts: boolean; pictures: boolean };

/** Runs something in the window that has this storage. */
function inWindow<T>(its: Storage, run: () => T): T {
  const here = globalThis.localStorage;
  vi.stubGlobal("localStorage", its);
  try {
    return run();
  } finally {
    vi.stubGlobal("localStorage", here);
  }
}

/** Every window of the browser hears the others, a moment later. */
class FakeChannel {
  static all: FakeChannel[] = [];
  onmessage: ((event: { data: unknown }) => void) | null = null;
  readonly home = globalThis.localStorage;
  readonly name: string;
  constructor(name: string) {
    this.name = name;
    FakeChannel.all.push(this);
  }
  postMessage(data: unknown) {
    for (const other of FakeChannel.all) {
      if (other !== this && other.name === this.name) queueMicrotask(() => inWindow(other.home, () => other.onmessage?.({ data })));
    }
  }
}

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
      getAllKeys: () => {
        queueMicrotask(() => change.oncomplete?.());
        return { result: [...pictures.keys()] };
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
  FakeChannel.all = [];
  vi.stubGlobal("BroadcastChannel", FakeChannel);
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
  const { reloadSyncedStores, captureSyncedStorage, applySyncedStorage } = await import("../src/net/syncedStores.ts");
  /** What this page's pop-out gets on Play. */
  const look = () => captureSyncedStorage({ ...storage, key: (i) => [...kept.keys()][i] ?? null, length: kept.size });
  return { ...store, rollPhotos, reloadSyncedStores, applySyncedStorage, look };
}
type Page = Awaited<ReturnType<typeof openPage>>;

/** A pop-out that is sent looks, with a storage of its own (net/outputStorage.ts). */
async function openPopOut(first: Record<string, string>) {
  const own = new Map(Object.entries(first));
  const mirror = {
    getItem: (key: string) => own.get(key) ?? null,
    setItem: (key: string, value: string) => void own.set(key, value),
    removeItem: (key: string) => void own.delete(key),
    clear: () => own.clear(),
    key: (i: number) => [...own.keys()][i] ?? null,
    get length() {
      return own.size;
    },
  };
  const main = globalThis.localStorage;
  vi.stubGlobal("localStorage", mirror);
  const page = await openPage();
  vi.stubGlobal("localStorage", main);
  return {
    shows: () => page.getUserPhotos(),
    send: (look: Record<string, string>) => inWindow(mirror, () => page.applySyncedStorage(look, mirror)),
  };
}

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
    expect(await page.addUserPhoto({ file: long, w: 4, h: 3, kind: "clip" })).toBe("kept");
    expect(pictures.size).toBe(3);
    // Played from there, not from the visitor's file: its disk may be unplugged.
    expect(await page.userPhotoFile(ids(page)[0]!)).not.toBe(long);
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
    expect(await page.addUserPhoto({ ...picture("a"), kind: "clip" })).toBe("brief");
    expect(pictures.size).toBe(0);
    expect(await (await page.userPhotoFile(ids(page)[0]!))!.text()).toBe("a");
  });

  it("refuses a clip whose disk is unplugged while it is saved, and leaves no part of it there", async () => {
    const page = await openPage();
    const long = new Blob(["a".repeat(33e6)], { type: "video/mp4" });
    const slice = long.slice.bind(long);
    vi.spyOn(long, "slice").mockImplementation((from, to) =>
      from === 0 ? ({ arrayBuffer: () => Promise.reject(new DOMException("gone", "NotReadableError")) } as Blob) : slice(from, to),
    );
    expect(await page.addUserPhoto({ file: long, w: 4, h: 3, kind: "clip" })).toBe("unreadable");
    expect(ids(page)).toHaveLength(0);
    await vi.waitFor(() => expect(pictures.size).toBe(0));
  });

  it("frees what a page left behind that was closed while it saved a clip, but not what another tab is saving", async () => {
    const page = await pageWith("a");
    const [a] = ids(page) as [string];
    const id = (ageMs: number): string => `${(Date.now() - ageMs).toString(36)}abcd`;
    const [old, young] = [id(2 * 3600e3), id(1000)];
    for (const key of [`${old}:1`, `${old}:2`, `${young}:2`]) pictures.set(key, new ArrayBuffer(1));
    await openPage();
    await vi.waitFor(() => expect([...pictures.keys()].sort()).toEqual([a, `${young}:2`].sort()));
    // A list that can't be read says nothing about what is on it.
    pictures.set(old, new ArrayBuffer(1));
    kept.set("vibe.photos", "?");
    await openPage();
    await new Promise((later) => setTimeout(later, 5));
    expect(pictures.has(a) && pictures.has(old)).toBe(true);
  });

  it("has one camera at a time, last in the row, until the page closes", async () => {
    const page = await pageWith("a");
    page.cameraOn({ device: "front", w: 16, h: 9 });
    expect(page.getUserPhotos().up).toBe(ids(page)[1]);
    await page.addUserPhoto(picture("b"), false);
    page.cameraOn({ device: "back", w: 16, h: 9 });
    expect(page.getUserPhotos().list.map((p) => p.device)).toEqual([undefined, undefined, "back"]);
    expect(page.getUserPhotos().up).toBe(ids(page)[2]);
    const next = await openPage();
    expect(ids(next)).toEqual(ids(page).slice(0, 2));
    page.removeUserPhoto(ids(page)[2]!);
    expect(ids(page)).toEqual(ids(next));
    expect(page.getUserPhotos().up).toBe(ids(page)[0]);
  });

  it("keeps its camera to itself: another tab has none of it, and doesn't take it away", async () => {
    const page = await pageWith("a");
    page.cameraOn({ device: "front", w: 16, h: 9 });
    const tab = await openPage();
    await tab.addUserPhoto(picture("b"));
    expect(tab.getUserPhotos().list.map((p) => p.kind)).toEqual([undefined, undefined]);
    await page.addUserPhoto(picture("c"), false);
    expect(page.getUserPhotos().list.map((p) => p.kind)).toEqual([undefined, undefined, undefined, "camera"]);
    expect([...kept.values()].join()).not.toContain("front");
  });

  it("says why the camera went off, until something changes", async () => {
    const page = await openPage();
    page.cameraOn({ device: "front", w: 16, h: 9 });
    page.removeUserPhoto(ids(page)[0]!, "NotReadableError");
    expect(page.getUserPhotos()).toEqual({ up: null, at: 0, list: [], cameraTrouble: "NotReadableError" });
    page.reloadSyncedStores(); // the same texts as before
    expect(page.getUserPhotos().cameraTrouble).toBe("NotReadableError");
    await page.addUserPhoto(picture("a"));
    expect(page.getUserPhotos().cameraTrouble).toBeUndefined();
  });

  it("shows the camera in the pop-out from Play on, and turns it off there at once", async () => {
    const page = await pageWith("a");
    const before = page.look();
    page.cameraOn({ device: "front", w: 16, h: 9 });
    const popOut = await openPopOut(before);
    expect(popOut.shows().list).toHaveLength(1);
    const played = page.look();
    popOut.send(played);
    expect(popOut.shows()).toEqual(page.getUserPhotos());
    // Another one is lined up here: the audience keeps the first until Play.
    page.cameraOn({ device: "back", w: 16, h: 9 });
    await Promise.resolve();
    expect(popOut.shows().list.map((p) => p.device)).toEqual([undefined, "front"]);
    page.removeUserPhoto(ids(page)[1]!);
    await Promise.resolve();
    expect(popOut.shows().list).toHaveLength(1);
    // A Cue that is let go sends the look Play left there once more.
    popOut.send(played);
    expect(popOut.shows().list).toHaveLength(1);
  });

  it("asks in a pop-out that opens late whether the camera is still on", async () => {
    const page = await openPage();
    page.cameraOn({ device: "front", w: 16, h: 9 });
    const played = page.look();
    page.removeUserPhoto(ids(page)[0]!);
    const popOut = await openPopOut(played);
    await vi.waitFor(() => expect(popOut.shows().list).toHaveLength(0));
  });

  it("lets Play send photos that came in behind the one that is up", async () => {
    const page = await pageWith("a");
    const before = page.getUserPhotos();
    await page.addUserPhoto(picture("b"), false);
    expect(page.look()["vibe.photoUp"]).toContain(String(before.at));
    page.pickAgain();
    expect(page.look()["vibe.photoUp"]).toContain(String(before.at + 1));
    expect(page.getUserPhotos().up).toBe(before.up);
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
