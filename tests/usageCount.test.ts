import { afterEach, expect, it, vi } from "vitest";

// src/net/usage.ts reads the page at import and stays silent in a dev build, so
// each test stubs both and imports it fresh.
async function loadPage(status: number) {
  const send = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status }));
  vi.resetModules();
  vi.stubEnv("DEV", false);
  vi.stubGlobal("location", { hostname: "www.example.com", origin: "https://www.example.com", search: "" });
  vi.stubGlobal("navigator", { webdriver: false });
  vi.stubGlobal("document", { referrer: "" });
  vi.stubGlobal("fetch", send);
  const { reportSceneRunning } = await import("../src/net/usage.ts");
  const run = async (scene: string) => {
    reportSceneRunning(scene, "mic");
    await new Promise((done) => setTimeout(done, 0));
  };
  return { run, send };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("counts the first scene and each change of scene", async () => {
  const { run, send } = await loadPage(204);
  for (const scene of ["mesh", "mesh", "storm"]) await run(scene);
  expect(send.mock.calls.map(([url, init]) => [url, JSON.parse(String(init.body))])).toMatchObject([
    ["/api/usage", { e: "start", s: "mesh", src: "mic" }],
    ["/api/usage", { e: "scene", s: "storm", src: "mic" }],
  ]);
});

it("stops for good once the server's day is used up", async () => {
  const { run, send } = await loadPage(429);
  for (const scene of ["mesh", "storm", "sky"]) await run(scene);
  expect(send).toHaveBeenCalledTimes(1);
});
