import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** One camera as a browser gives it: a stream with one track. */
function fakeStream(label: string, settings: MediaTrackSettings) {
  const track = { label, getSettings: () => settings, stop: vi.fn(), addEventListener: vi.fn() };
  return { track, stream: { getVideoTracks: () => [track], getTracks: () => [track] } as unknown as MediaStream };
}

describe("cameras", () => {
  const front = fakeStream("FaceTime HD Camera", { deviceId: "front" });
  const getUserMedia = vi.fn(async () => front.stream);

  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
    getUserMedia.mockClear();
    front.track.stop.mockClear();
  });
  afterEach(() => void vi.useRealTimers());

  it("is opened once for all who show it, and goes off a moment after the last of them", async () => {
    const { openCamera } = await import("../src/render/camera.ts");
    const first = await openCamera("");
    expect(first).toMatchObject({ device: "front", mirrored: true });
    first.letGo();
    const second = await openCamera("front");
    const third = await openCamera("front");
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    second.letGo();
    second.letGo();
    vi.runAllTimers();
    expect(front.track.stop).not.toHaveBeenCalled();
    third.letGo();
    expect(front.track.stop).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(front.track.stop).toHaveBeenCalledTimes(1);
    await openCamera("front");
    expect(getUserMedia).toHaveBeenCalledTimes(2);
  });

  it("asks again after a refusal", async () => {
    const { openCamera } = await import("../src/render/camera.ts");
    getUserMedia.mockRejectedValueOnce(new DOMException("no", "NotAllowedError"));
    await expect(openCamera("")).rejects.toThrow("no");
    await expect(openCamera("")).resolves.toMatchObject({ device: "front" });
  });

  it("goes off at once for another one, and is opened anew after that", async () => {
    const { openCamera, stopCamera } = await import("../src/render/camera.ts");
    await openCamera(""); // the browser's pick, which is the front one
    stopCamera("front");
    await Promise.resolve();
    expect(front.track.stop).toHaveBeenCalled();
    await openCamera("");
    expect(getUserMedia).toHaveBeenCalledTimes(2);
  });

  it("is a mirror only when it looks at whoever stands before the screen", async () => {
    const { facesViewer } = await import("../src/render/camera.ts");
    const faces = (label: string, facingMode?: string): boolean => facesViewer(fakeStream(label, facingMode ? { facingMode } : {}).track);
    expect(["FaceTime HD Camera", "Logitech BRIO", "Integrated Webcam"].map((label) => faces(label))).toEqual([true, true, true]);
    expect(["Cam Link 4K", "USB Video", "OBS Virtual Camera", "Back Camera"].map((label) => faces(label))).toEqual([false, false, false, false]);
    expect(faces("camera2 1", "user")).toBe(true);
    expect(faces("camera2 0", "environment")).toBe(false);
  });
});
