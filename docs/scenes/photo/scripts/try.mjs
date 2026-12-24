// Tries the clip and the camera in a real page with the pop-out and a second tab
// beside it: in step in both windows, one camera after two quick presses, none in
// the other tab, off everywhere at once, and a camera another program holds. Each
// line begins with ok or FAIL.
//
//   node docs/scenes/photo/scripts/try.mjs <clip.mp4> [folder for screenshots]
//   ENGINE=firefox …   (WebKit's test build has no camera)
//
// A clip to try with, its index at the end as phones write it:
//   ffmpeg -f lavfi -i testsrc2=s=1920x1080:r=30 -t 12 -pix_fmt yuv420p clip.mp4
import { chromium, firefox, webkit } from "playwright";
import { createServer } from "vite";
import { mkdirSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
const clip = resolve(process.argv[2]);
const out = resolve(process.argv[3] ?? "out");
const engine = process.env.ENGINE ?? "chromium";
mkdirSync(out, { recursive: true });
const root = fileURLToPath(new URL("../../../..", import.meta.url)).replace(/\/$/, "");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stills = readdirSync(root + "/src/ui/stills").filter((f) => /\.(webp|jpg|png)$/.test(f)).slice(0, 3).map((f) => `${root}/src/ui/stills/${f}`);
process.chdir(root);
const server = await createServer({ root, configFile: root + "/vite.config.ts", logLevel: "silent", server: { port: Number(process.env.PORT ?? 5471), fs: { strict: false } } });
await server.listen();
const origin = server.resolvedUrls.local[0].replace(/\/$/, "");
const browser = await { chromium, firefox, webkit }[engine].launch(engine === "chromium" ? { channel: "chromium", args: ["--enable-gpu", "--use-angle=metal", "--ignore-gpu-blocklist", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } : engine === "firefox" ? { firefoxUserPrefs: { "media.navigator.streams.fake": true, "media.navigator.permission.disabled": true } } : {});
const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1200, height: 750 } });
context.setDefaultTimeout(9000);
await context.addInitScript(() => {
  const make = document.createElement.bind(document);
  window.films = [];
  document.createElement = (tag, ...rest) => { const el = make(tag, ...rest); if (tag === "video")
    window.films.push(el); return el; };
  try {
    localStorage.setItem("vibe.deskOn", "0");
  }
  catch { }
  window.tracks = [];
  const ask = navigator.mediaDevices?.getUserMedia?.bind(navigator.mediaDevices);
  if (ask)
    navigator.mediaDevices.getUserMedia = async (want) => { if (want.video)
      window.asked = (window.asked ?? 0) + 1; if (want.video && window.refuse)
      throw new DOMException("no", window.refuse); const s = await ask(want); if (want.video)
      window.tracks.push(...s.getVideoTracks()); return s; };
});
const watch = (p, name) => p.on("pageerror", (e) => console.log("ERROR in", name, e.message.slice(0, 400)));
const live = (p) => p.evaluate(() => window.tracks.filter((t) => t.readyState === "live").length);
const clipAt = (p) => p.evaluate(() => { const v = window.films.filter((f) => !f.paused && Number.isFinite(f.duration) && f.duration > 0).at(-1); return v ? { at: v.currentTime + performance.timeOrigin * 0, now: Date.now(), of: v.duration } : null; });
const row = (p) => p.evaluate(async () => { const { up, list } = (await import("/src/render/userPhotos.ts")).getUserPhotos(); return list.map((x) => (x.kind ?? "photo") + (x.id === up ? "*" : "")).join(" "); });
const says = (p) => p.evaluate(() => [...document.querySelectorAll(".vc-exp-hyp[role=status], #photoInvite.up small")].map((e) => e.textContent).filter(Boolean).join(" | "));
const until = async (what, test, ms = 9000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) {
  if (await test())
    return console.log("ok  ", what, `(${Date.now() - t0} ms)`), true;
  await sleep(100);
} console.log("FAIL", what); return false; };
const page = await context.newPage();
watch(page, "page");
const url = `${origin}/?audio=synthetic&bpm=120#/v/photo`;
try {
  await page.goto(url);
  await page.waitForSelector("#photoInvite.up", { timeout: 20000 });
  // 1. a clip and three photos in one go
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.locator("#photoInvite button").first().click()]);
  await chooser.setFiles([clip, ...stills]);
  await until("a clip and three photos are in", async () => (await row(page)).split(" ").length === 4, 30000);
  console.log("    ", await row(page));
  await page.evaluate(async () => { const s = await import("/src/render/sceneSettings.ts"); const { getScene } = await import("/src/render/scene.ts"); const next = getScene("photo").settings.find((x) => x.key === "next"); s.setSceneSettingValue?.("photo", next, 0); });
  const pop = await context.newPage();
  watch(pop, "pop-out");
  await pop.goto(`${origin}/output.html`);
  await until("the pop-out plays the clip", async () => (await clipAt(pop)) !== null, 15000);
  await sleep(1500);
  {
    const [a, b] = await Promise.all([clipAt(page), clipAt(pop)]);
    if (a && b) {
      let d = a.at - b.at - (a.now - b.now) / 1000;
      d -= Math.round(d / a.of) * a.of;
      console.log(Math.abs(d) < 0.35 ? "ok  " : "FAIL", "the clip is as far on in both windows: apart by", Math.round(d * 1000), "ms of", a.of.toFixed(1), "s");
    }
    else
      console.log("FAIL no clip runs", a, b);
  }
  // 2. the camera: pressed twice, played, turned off
  await page.evaluate(() => document.getElementById("menuBtn")?.click());
  await page.waitForSelector('.vc-photos button[aria-label="Use the camera"]', { state: "attached" });
  await page.evaluate(() => { const b = document.querySelector('.vc-photos button[aria-label="Use the camera"]'); b.click(); b.click(); });
  await until("one camera on the list after two presses", async () => /camera\*$/.test(await row(page)) && (await row(page)).match(/camera/g).length === 1);
  await sleep(600);
  console.log("    ", await row(page), "live cameras here", await live(page));
  console.log((await live(pop)) === 0 && !/camera/.test(await row(pop)) ? "ok   the pop-out has none before Play" : "FAIL the pop-out has it before Play");
  await page.evaluate(() => { const b = [...document.querySelectorAll("button")].find((x) => /^play$/i.test(x.textContent.trim())); b?.click(); });
  await page.keyboard.press("Enter");
  await until("the pop-out shows the camera after Play", async () => (await live(pop)) === 1, 12000);
  await pop.screenshot({ path: `${out}/${engine}-pop-camera.jpg`, type: "jpeg", quality: 80 });
  // 3. another tab leaves it alone and opens none
  const tab = await context.newPage();
  watch(tab, "tab");
  await tab.goto(url);
  await sleep(3500);
  console.log((await live(tab)) === 0 && !/camera/.test(await row(tab)) && (await tab.evaluate(() => window.asked ?? 0)) === 0 ? "ok  " : "FAIL", "another tab has no camera and asks for none:", await row(tab));
  await tab.evaluate(async () => { const { addPhotos } = await import("/src/ui/photoDesk.ts"); const blob = await new Promise((r) => { const c = document.createElement("canvas"); c.width = 640; c.height = 400; const x = c.getContext("2d"); x.fillStyle = "#c62"; x.fillRect(0, 0, 640, 400); c.toBlob(r, "image/png"); }); await addPhotos([new File([blob], "x.png", { type: "image/png" })]); });
  await sleep(500);
  console.log((await tab.evaluate(() => window.asked ?? 0)) === 0 ? "ok  " : "FAIL", "nor when it adds a photo");
  await tab.close();
  console.log(/camera/.test(await row(page)) && (await live(page)) === 1 ? "ok  " : "FAIL", "the first tab still has its camera:", await row(page));
  // 4. off means off, everywhere
  await page.locator('[aria-label="Turn the camera off"]').click({ force: true });
  const t0 = Date.now();
  await until("off here", async () => (await live(page)) === 0, 4000);
  await until("off in the pop-out", async () => (await live(pop)) === 0, 4000);
  console.log("     both off", Date.now() - t0, "ms after the press; rows:", await row(page), "|", await row(pop));
  await sleep(1200);
  await pop.screenshot({ path: `${out}/${engine}-pop-after.jpg`, type: "jpeg", quality: 80 });
  // 5. a camera that can't be opened again
  await page.evaluate(() => { document.querySelector('.vc-photos button[aria-label="Use the camera"]').click(); });
  await until("on again", async () => (await live(page)) === 1);
  await page.evaluate(() => { location.hash = "#/"; });
  await sleep(3200);
  console.log("     cameras on in the gallery:", await live(page));
  await page.evaluate(() => { window.refuse = "NotReadableError"; location.hash = "#/v/photo"; });
  await until("a camera another program has is off the list", async () => !/camera/.test(await row(page)), 12000);
  await page.evaluate(() => { if (!document.querySelector(".vc-photos")?.offsetParent)
    document.getElementById("menuBtn")?.click(); });
  await sleep(1500);
  console.log("     the panel says:", await says(page));
  await page.screenshot({ path: `${out}/${engine}-trouble.jpg`, type: "jpeg", quality: 80 });
  // 6. nothing left over
  console.log("     kept texts:", await page.evaluate(() => JSON.stringify({ photos: JSON.parse(localStorage.getItem("vibe.photos") ?? "null")?.list?.length, camera: localStorage.getItem("vibe.photoCamera") })));
}
catch (e) {
  console.log("STOPPED", e.message.slice(0, 700));
  await page.screenshot({ path: `${out}/${engine}-stopped.jpg`, type: "jpeg" }).catch(() => { });
}
finally {
  await Promise.race([browser.close(), sleep(5000)]);
  await server.close();
}
process.exit(0);
