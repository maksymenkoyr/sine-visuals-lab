import { beforeEach, describe, expect, it, vi } from "vitest";

/** One of this device's cameras: it comes on once `allow` is called, or not at all once `refuse` is. */
function fakeCamera(deviceId: string) {
  const track = { label: deviceId, getSettings: () => ({ deviceId, width: 16, height: 9 }), stop: vi.fn(), addEventListener: vi.fn() };
  const answers: { allow: () => void; refuse: (name: string) => void }[] = [];
  return {
    track,
    answers,
    ask: () =>
      new Promise((resolve, reject) =>
        answers.push({
          allow: () => resolve({ getVideoTracks: () => [track], getTracks: () => [track] }),
          refuse: (name) => reject(new DOMException("no", name)),
        }),
      ),
  };
}

/** Long enough for everything that needs no answer. */
const settle = () => new Promise((later) => setTimeout(later, 0));

describe("turning a camera on", () => {
  let cameras: Record<string, ReturnType<typeof fakeCamera>>;
  let desk: typeof import("../src/ui/photoDesk.ts");
  let photos: typeof import("../src/render/userPhotos.ts");
  const row = () => photos.getUserPhotos().list.map((p) => p.device);

  beforeEach(async () => {
    vi.resetModules();
    cameras = { front: fakeCamera("front"), back: fakeCamera("back") };
    const getUserMedia = ({ video }: { video: { deviceId?: { exact: string } } }) => cameras[video.deviceId?.exact ?? "front"]!.ask();
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
    vi.stubGlobal("BroadcastChannel", class { postMessage() {} });
    vi.stubGlobal("Storage", class {});
    vi.stubGlobal("localStorage", Object.assign(new Storage(), { getItem: () => null, setItem: () => {}, removeItem: () => {} }));
    desk = await import("../src/ui/photoDesk.ts");
    photos = await import("../src/render/userPhotos.ts");
  });

  it("puts one on the list, however often it was asked for while the browser asked for permission", async () => {
    void desk.turnCameraOn();
    void desk.turnCameraOn();
    await settle();
    cameras.front!.answers[0]!.allow();
    await settle();
    expect(row()).toEqual(["front"]);
    expect(cameras.front!.answers).toHaveLength(1);
  });

  it("puts another in its place, once the first is off", async () => {
    void desk.turnCameraOn("front");
    await settle();
    cameras.front!.answers[0]!.allow();
    await settle();
    void desk.turnCameraOn("back");
    await settle();
    expect(cameras.front!.track.stop).toHaveBeenCalled();
    cameras.back!.answers[0]!.allow();
    await settle();
    expect(row()).toEqual(["back"]);
  });

  it("stays off when it is turned off while another one is coming", async () => {
    void desk.turnCameraOn("front");
    await settle();
    cameras.front!.answers[0]!.allow();
    await settle();
    void desk.turnCameraOn("back");
    await settle();
    photos.removeUserPhoto(photos.getUserPhotos().up!);
    cameras.back!.answers[0]!.allow();
    await settle();
    expect(row()).toEqual([]);
    expect(cameras.back!.track.stop).toHaveBeenCalled();
  });

  it("says why it doesn't come on, and nothing any more once it does", async () => {
    void desk.turnCameraOn();
    await settle();
    cameras.front!.answers[0]!.refuse("NotReadableError");
    await settle();
    expect(row()).toEqual([]);
    expect(desk.cameraTrouble()).toBe("Another program has the camera.");
    void desk.turnCameraOn();
    await settle();
    cameras.front!.answers[1]!.allow();
    await settle();
    expect(row()).toEqual(["front"]);
    expect(desk.cameraTrouble()).toBe("");
  });
});
