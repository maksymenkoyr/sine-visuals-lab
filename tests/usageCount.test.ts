import { afterEach, expect, it, vi } from "vitest";
import type { UsageSource } from "../server/usage.ts";

// src/net/usage.ts reads the page at import and stays silent in a dev build, so
// each test stubs both and imports it fresh.
async function loadPage(status: number, body: string | null = null) {
  const send = vi.fn(async (_url: string, _init: RequestInit) => new Response(body, { status }));
  vi.resetModules();
  vi.stubEnv("DEV", false);
  vi.stubGlobal("location", { hostname: "www.example.com", origin: "https://www.example.com", search: "" });
  vi.stubGlobal("navigator", { webdriver: false });
  vi.stubGlobal("document", { referrer: "" });
  vi.stubGlobal("fetch", send);
  const { reportSceneRunning } = await import("../src/net/usage.ts");
  const run = async (scene: string, src: UsageSource = "mic") => {
    reportSceneRunning(scene, src);
    await new Promise((done) => setTimeout(done, 0));
  };
  return { run, send };
}

afterEach(() => {
  vi.useRealTimers();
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

it("counts a song dropped on a scene that already runs on the microphone, once", async () => {
  const { run, send } = await loadPage(204);
  await run("mesh");
  await run("mesh", "file");
  await run("mesh", "mic");
  await run("mesh", "file");
  expect(send.mock.calls.map(([, init]) => JSON.parse(String(init.body)))).toMatchObject([
    { e: "start", s: "mesh", src: "mic" },
    { e: "source", s: "mesh", src: "file" },
  ]);
});

it("counts the scene and the source when both are new", async () => {
  const { run, send } = await loadPage(204);
  await run("mesh");
  await run("storm", "file");
  await run("sky", "file");
  expect(send.mock.calls.map(([, init]) => JSON.parse(String(init.body)))).toMatchObject([
    { e: "start", s: "mesh", src: "mic" },
    { e: "scene", s: "storm", src: "file" },
    { e: "source", s: "storm", src: "file" },
    { e: "scene", s: "sky", src: "file" },
  ]);
});

it("sends nothing while the server's day is used up, and goes on the day after", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.UTC(2026, 11, 22, 18) });
  const { run, send } = await loadPage(429, "Error 1027");
  for (const scene of ["mesh", "storm", "sky"]) await run(scene);
  expect(send).toHaveBeenCalledTimes(1);
  vi.setSystemTime(Date.UTC(2026, 11, 23, 0, 0, 1));
  await run("sky");
  expect(send).toHaveBeenCalledTimes(2);
});

it("keeps counting after a refusal that is only a rate limit", async () => {
  const { run, send } = await loadPage(429, "Error 1015");
  for (const scene of ["mesh", "storm"]) await run(scene);
  expect(send).toHaveBeenCalledTimes(2);
});
