// Where the time goes with a camera on, in Firefox and Chromium at three sizes: how
// long a frame takes to send to the graphics card, and how fast the page draws with
// and without sending it. The camera is the browsers' made-up one.
//
//   node docs/scenes/photo/scripts/camera-cost.mjs
import { chromium, firefox } from "playwright";
import http from "node:http";
const server = http.createServer((q, r) => { r.writeHead(200, { "content-type": "text/html" }); r.end("<!doctype html><canvas id=c width=1280 height=720></canvas>"); }).listen(0);
const port = server.address().port;
for (const [name, launch] of [["firefox", () => firefox.launch({ firefoxUserPrefs: { "media.navigator.streams.fake": true, "media.navigator.permission.disabled": true } })], ["chromium", () => chromium.launch({ channel: "chromium", args: ["--enable-gpu", "--use-angle=metal", "--ignore-gpu-blocklist", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] })]]) {
  const browser = await launch();
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.log(name, e.message));
  await page.goto(`http://localhost:${port}/`);
  for (const [w, h] of [[1920, 1080], [1280, 720], [640, 480]])
    console.log(name, w, h, JSON.stringify(await page.evaluate(async ([w, h]) => {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: w }, height: { ideal: h } } });
      const v = document.createElement("video");
      v.muted = true;
      v.srcObject = stream;
      await v.play();
      const gl = document.getElementById("c").getContext("webgl2", { alpha: false });
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      const run = (upload) => new Promise((done) => { const up = [], frames = []; let last = performance.now(), n = 0, news = 0; const cb = () => { news++; v.requestVideoFrameCallback(cb); }; v.requestVideoFrameCallback?.(cb); const tick = () => { const now = performance.now(); frames.push(now - last); last = now; if (upload) {
        const t = performance.now();
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, v);
        gl.generateMipmap(gl.TEXTURE_2D);
        up.push(performance.now() - t);
      } if (++n < 200)
        requestAnimationFrame(tick);
      else {
        const q = (a, p) => +a.sort((x, y) => x - y)[Math.floor(p * (a.length - 1))]?.toFixed(1);
        done({ frame: [q(frames, 0.5), q(frames, 0.95)], upload: upload ? [q(up, 0.5), q(up, 0.95)] : undefined, news });
      } }; requestAnimationFrame(tick); });
      const out = { got: `${v.videoWidth}x${v.videoHeight}`, still: await run(false), uploading: await run(true) };
      stream.getTracks().forEach((t) => t.stop());
      return out;
    }, [w, h])));
  await browser.close();
}
server.close();
process.exit(0);
