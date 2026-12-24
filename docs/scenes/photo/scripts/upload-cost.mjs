// What a moving picture costs on the main thread, in ms (median, 95th percentile,
// most) in three browsers: sending a frame to the graphics card with its smaller
// sizes, and reading a tiny copy back, which a depth guess for each frame would need.
//
//   node docs/scenes/photo/scripts/upload-cost.mjs <clip.mp4>
import { chromium, firefox, webkit } from "playwright";
import { readFileSync } from "node:fs";
import http from "node:http";
const clip = readFileSync(process.argv[2]);
const server = http.createServer((req, res) => {
  if (req.url === "/clip.mp4") {
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? "");
    if (m) {
      const a = +m[1], b = m[2] ? +m[2] : clip.length - 1;
      res.writeHead(206, { "content-type": "video/mp4", "accept-ranges": "bytes", "content-range": `bytes ${a}-${b}/${clip.length}`, "content-length": b - a + 1 });
      return res.end(clip.subarray(a, b + 1));
    }
    res.writeHead(200, { "content-type": "video/mp4", "accept-ranges": "bytes", "content-length": clip.length });
    return res.end(clip);
  }
  res.writeHead(200, { "content-type": "text/html" });
  res.end("<!doctype html><canvas id=c width=1280 height=720></canvas>");
}).listen(0);
const port = server.address().port;
const run = async (name, launch) => {
  const browser = await launch();
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.log(name, e.message));
  await page.goto(`http://localhost:${port}/`);
  const out = await page.evaluate(async () => {
    const v = document.createElement("video");
    v.muted = true;
    v.loop = true;
    v.playsInline = true;
    v.src = "/clip.mp4";
    await v.play();
    const gl = document.getElementById("c").getContext("webgl2", { alpha: false });
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    const small = document.createElement("canvas");
    small.width = 96;
    small.height = 54;
    const ctx = small.getContext("2d", { willReadFrequently: true });
    const up = [], read = [], bitmapRead = [], frames = [];
    let last = performance.now(), n = 0;
    await new Promise((done) => {
      const tick = () => {
        const now = performance.now();
        frames.push(now - last);
        last = now;
        let t = performance.now();
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, v);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.flush();
        up.push(performance.now() - t);
        if (n % 12 === 0) {
          t = performance.now();
          ctx.drawImage(v, 0, 0, 96, 54);
          ctx.getImageData(0, 0, 96, 54);
          read.push(performance.now() - t);
        }
        if (n % 12 === 6)
          createImageBitmap(v, { resizeWidth: 96, resizeHeight: 54 }).then((b) => { const s = performance.now(); ctx.drawImage(b, 0, 0); ctx.getImageData(0, 0, 96, 54); bitmapRead.push(performance.now() - s); b.close(); }).catch((e) => { bitmapRead.push(NaN); });
        if (++n < 360)
          requestAnimationFrame(tick);
        else
          done();
      };
      requestAnimationFrame(tick);
    });
    const q = (a, p) => { const s = a.filter((x) => !Number.isNaN(x)).sort((x, y) => x - y); return s.length ? +s[Math.floor(p * (s.length - 1))].toFixed(2) : null; };
    return { upload: [q(up, 0.5), q(up, 0.95), q(up, 1)], read: [q(read, 0.5), q(read, 0.95), q(read, 1)], viaBitmap: [q(bitmapRead, 0.5), q(bitmapRead, 0.95), q(bitmapRead, 1)], frame: [q(frames, 0.5), q(frames, 0.95), q(frames, 1)], vfc: "requestVideoFrameCallback" in v };
  });
  console.log(name, JSON.stringify(out));
  await browser.close();
};
await run("chromium", () => chromium.launch({ channel: "chromium", args: ["--enable-gpu", "--use-angle=metal", "--ignore-gpu-blocklist"] }));
await run("webkit", () => webkit.launch());
await run("firefox", () => firefox.launch());
server.close();
process.exit(0);
