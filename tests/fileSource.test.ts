import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isSongFile, openSongs, songName, type SongEvents, type SongPlayer } from "../src/audio/fileSource.ts";

// Node has no sound: enough of Audio, AudioContext and object URLs to follow
// which song plays when. A file whose name says "broken" fails as one does
// that the browser can't decode, and a "slow" one never gets loaded.

/** The one that plays; any later one only tries a file. */
let audio: FakeAudio;
let audios: FakeAudio[];
let refuse: boolean;
let contexts: FakeContext[];
let latencySec: number;
const urls = new Map<string, File>();

class FakeAudio extends EventTarget {
  paused = true;
  ended = false;
  error: unknown = null;
  duration = NaN;
  currentTime = 0;
  playing: string | null = null;
  constructor() {
    super();
    audios.push(this);
    audio = audios[0]!;
  }
  set src(url: string) {
    const file = urls.get(url)!;
    this.playing = file.name;
    this.error = null;
    this.ended = false;
    this.duration = NaN;
    this.currentTime = 0;
    queueMicrotask(() => {
      if (this.playing !== file.name || file.name.includes("slow")) return;
      if (file.name.includes("broken")) {
        this.error = {};
        this.say("error");
        return;
      }
      this.duration = 100;
      this.say("loadedmetadata");
      this.say("loadeddata");
    });
  }
  say(type: string): void {
    this.dispatchEvent(new Event(type));
  }
  play(): Promise<void> {
    if (refuse) return Promise.reject(Object.assign(new Error(), { name: "NotAllowedError" }));
    this.paused = false;
    this.ended = false;
    this.say("play");
    return Promise.resolve();
  }
  pause(): void {
    this.paused = true;
    this.say("pause");
  }
  end(): void {
    this.ended = true;
    this.say("ended");
  }
  removeAttribute(): void {
    this.playing = null;
  }
  load(): void {}
}

const node = () => ({ connect: (to: unknown) => to, disconnect: vi.fn(), delayTime: { value: 0 } });

class FakeContext extends EventTarget {
  state = "running";
  destination = {};
  track = Object.assign(new EventTarget(), { stop: vi.fn() });
  late = node();
  get outputLatency(): number {
    return latencySec;
  }
  constructor() {
    super();
    contexts.push(this);
  }
  createMediaElementSource = node;
  createDelay = () => this.late;
  createMediaStreamDestination = () => ({ stream: { getTracks: () => [this.track] } });
  createMediaStreamSource = vi.fn(node);
  close = vi.fn(() => Promise.resolve());
}

const file = (name: string, type = "audio/mpeg") => new File(["x"], name, { type });

function events() {
  return { onJump: vi.fn(), onChange: vi.fn(), onUnplayable: vi.fn(), onClose: vi.fn() } satisfies SongEvents;
}

/** Until every file has loaded or failed. */
const settle = () => new Promise((done) => setTimeout(done));

beforeEach(() => {
  contexts = [];
  audios = [];
  refuse = false;
  latencySec = 0;
  urls.clear();
  vi.stubGlobal("Audio", FakeAudio);
  vi.stubGlobal("AudioContext", FakeContext);
  vi.stubGlobal("document", new EventTarget());
  vi.spyOn(URL, "createObjectURL").mockImplementation((f) => {
    const url = `blob:${urls.size}`;
    urls.set(url, f as File);
    return url;
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("what counts as a song", () => {
  it("goes by the type, or by the ending where the system gives no type", () => {
    expect(isSongFile({ name: "a", type: "audio/x-caf" })).toBe(true);
    expect(isSongFile({ name: "Track 1.FLAC", type: "" })).toBe(true);
    expect(isSongFile({ name: "clip.mp4", type: "video/mp4" })).toBe(false);
    expect(isSongFile({ name: "cover.jpg", type: "image/jpeg" })).toBe(false);
  });

  it("is called what its file is, without the ending", () => {
    expect(songName("Night_Drive (v1.2).mp3")).toBe("Night Drive (v1.2)");
    expect(songName(".mp3")).toBe(".mp3");
  });
});

describe("playing songs", () => {
  function open(...names: string[]): { player: SongPlayer; on: ReturnType<typeof events> } {
    const on = events();
    return { player: openSongs(names.map((n) => file(n)), on), on };
  }

  async function playing(...names: string[]): Promise<ReturnType<typeof open>> {
    const opened = open(...names);
    await settle();
    expect(opened.on.onJump).toHaveBeenCalledTimes(1);
    opened.on.onJump.mockClear();
    opened.player.listen();
    return opened;
  }

  it("plays them in order, and stays with the last one when it ends", async () => {
    const { player, on } = await playing("one.mp3", "two.mp3");
    expect(player.state()).toMatchObject({ name: "one", at: 1, of: 2, playing: true });
    audio.end();
    expect(player.state()).toMatchObject({ name: "two", at: 2, playing: true });
    expect(on.onJump).toHaveBeenCalledTimes(1);
    audio.end();
    expect(player.state()).toMatchObject({ name: "two", at: 2, playing: false });
    expect(on.onJump).toHaveBeenCalledTimes(1);
    expect(on.onClose).not.toHaveBeenCalled();
    player.toggle();
    expect(player.state()).toMatchObject({ name: "one", at: 1, playing: true });
  });

  it("plays an added song at once, and then what was still to come", async () => {
    const { player } = await playing("one.mp3", "two.mp3");
    player.add([file("new.mp3"), file("newer.mp3")]);
    await settle();
    const heard = [player.state().name];
    while (player.state().at < player.state().of) {
      audio.end();
      heard.push(player.state().name);
    }
    expect(heard).toEqual(["new", "newer", "two"]);
  });

  it("goes on with the song that is on when an added one can't be played", async () => {
    const { player, on } = await playing("one.mp3", "two.mp3");
    audio.currentTime = 42;
    player.add([file("broken.aiff")]);
    await settle();
    expect(on.onUnplayable).toHaveBeenCalledWith("broken");
    expect(on.onJump).not.toHaveBeenCalled();
    expect(player.state()).toMatchObject({ name: "one", at: 1, of: 2, playing: true, timeSec: 42 });
    player.add([file("broken.aiff"), file("new.mp3")]);
    await settle();
    expect(player.state()).toMatchObject({ name: "new", at: 2, of: 3, playing: true });
  });

  it("ends up with the last one brought, also while the first is still loading", async () => {
    const { player, on } = open("slow.mp3");
    player.add([file("two.mp3")]);
    player.add([file("three.mp3")]);
    await settle();
    expect(player.state()).toMatchObject({ name: "three", playing: true });
    expect(on.onJump).toHaveBeenCalled();
    expect(on.onClose).not.toHaveBeenCalled();
  });

  it("goes back to the first song when one brought while it was loading can't be played", async () => {
    const { player, on } = open("slow.mp3");
    player.add([file("broken.mp3")]);
    await settle();
    expect(player.state()).toMatchObject({ name: "slow", at: 1, of: 1, playing: true });
    expect(on.onClose).not.toHaveBeenCalled();
  });

  it("is there for a tap where the browser refuses to start by itself and loads nothing", async () => {
    refuse = true;
    const { player, on } = open("slow.mp3");
    await settle();
    expect(on.onJump).toHaveBeenCalledTimes(1);
    expect(player.state()).toMatchObject({ name: "slow", playing: false });
    refuse = false;
    player.toggle();
    audio.say("loadeddata");
    expect(player.state().playing).toBe(true);
    expect(on.onJump).toHaveBeenCalledTimes(1);
  });

  it("leaves out what the browser can't play, wherever it is in the list", async () => {
    const { player, on } = await playing("broken.mp3", "one.mp3", "broken too.mp3");
    expect(on.onUnplayable).toHaveBeenCalledWith("broken");
    expect(player.state()).toMatchObject({ name: "one", at: 1, of: 2 });
    audio.end();
    await settle();
    expect(on.onUnplayable).toHaveBeenLastCalledWith("broken too");
    expect(player.state()).toMatchObject({ name: "one", at: 1, of: 1, playing: false });
  });

  it("closes when it can play none, and lets go of everything", async () => {
    const { on } = open("broken.mp3", "broken too.mp3");
    await settle();
    expect(on.onUnplayable).toHaveBeenCalledTimes(2);
    expect(on.onJump).not.toHaveBeenCalled();
    expect(on.onClose).toHaveBeenCalledTimes(1);
    for (const context of contexts) expect(context.close).toHaveBeenCalledTimes(1);
  });

  it("opens both contexts or neither", () => {
    vi.stubGlobal(
      "AudioContext",
      class extends FakeContext {
        constructor() {
          if (contexts.length === 1) throw new Error("too many");
          super();
        }
      },
    );
    expect(() => open("one.mp3")).toThrow("too many");
    expect(contexts[0]!.close).toHaveBeenCalledTimes(1);
  });

  it("says when the sound jumped, and is heard through the same context after it", async () => {
    const { player, on } = await playing("one.mp3");
    const before = player.listen();
    player.seek(42);
    audio.say("seeked");
    expect(audio.currentTime).toBe(42);
    expect(on.onJump).toHaveBeenCalledTimes(1);
    const after = player.listen();
    expect(before.sourceNode.disconnect).toHaveBeenCalled();
    expect(after.context).toBe(before.context);
    expect(after.stream).toBe(before.stream);
  });

  it("ends for good with its handle's stop", async () => {
    const { player, on } = await playing("one.mp3", "two.mp3");
    const handle = player.listen();
    handle.stop();
    handle.stop();
    expect(on.onClose).toHaveBeenCalledTimes(1);
    expect(audio.playing).toBeNull();
    expect(contexts[0]!.track.stop).toHaveBeenCalled();
    for (const context of contexts) expect(context.close).toHaveBeenCalledTimes(1);
  });

  it("holds the picture back for slow speakers, and leaves it alone for quick ones", async () => {
    await playing("one.mp3");
    latencySec = 0.05;
    audio.say("timeupdate");
    expect(contexts[0]!.late.delayTime.value).toBe(0);
    latencySec = 0.25;
    audio.say("timeupdate");
    const held = contexts[0]!.late.delayTime.value;
    expect(held).toBeGreaterThan(0.1);
    expect(held).toBeLessThan(0.25);
    latencySec = 0.255;
    audio.say("timeupdate");
    expect(contexts[0]!.late.delayTime.value).toBe(held);
  });
});
