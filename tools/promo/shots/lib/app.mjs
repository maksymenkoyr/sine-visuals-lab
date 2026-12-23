// The page helpers of shots/stills.mjs: opening the app on the synthetic feed, the panel, and finding
// things by their visible text. stills.mjs sets BASE in the environment before it imports this file,
// and stamps window.__S when the app reads ?bpm=, which open() waits for.

const BASE = process.env.BASE || "https://www.sinevisualslab.com";
const BPM = 124; // the synthetic feed's tempo
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const OVERLAY_CSS = `
.pv-cur{position:fixed;left:0;top:0;width:26px;height:26px;margin:-13px 0 0 -13px;border-radius:50%;z-index:2147483500;
  pointer-events:none;background:rgba(255,255,255,.92);border:3px solid rgba(20,24,40,.85);
  box-shadow:0 0 0 2px rgba(255,255,255,.55),0 4px 14px rgba(0,0,0,.5);transition:transform .08s ease;transform:translate(-100px,-100px)}
.pv-cur.down{width:20px;height:20px;margin:-10px 0 0 -10px;background:#7ff3ff}
`;

/** Navigate, wait for boot, inject the fake cursor and hide the hint. */
export async function open(page, scene, { query = "" } = {}) {
  await page.goto(`${BASE}/?audio=synthetic&bpm=${BPM}${query}#/v/${scene}`, { waitUntil: "load" });
  await page.waitForFunction(() => typeof window.__S === "number", null, { timeout: 15000 });
  await sleep(3500);
  await page.addStyleTag({ content: OVERLAY_CSS });
  await page.evaluate(() => {
    const cur = document.createElement("div");
    cur.className = "pv-cur";
    document.documentElement.appendChild(cur);
    addEventListener("mousemove", (e) => { cur.style.transform = `translate(${e.clientX}px,${e.clientY}px)`; }, true);
    addEventListener("mousedown", () => cur.classList.add("down"), true);
    addEventListener("mouseup", () => cur.classList.remove("down"), true);
    setInterval(() => document.querySelectorAll("div,span").forEach((e) => { if (e.children.length === 0 && /Press \? for shortcuts/.test(e.textContent)) e.style.setProperty("display", "none", "important"); }), 80);
  });
}

export const openPanel = (page) => page.evaluate(() => document.querySelector("#menuBtn")?.click());
export const hideChrome = async (page) => {
  await page.keyboard.press("h");
  await page.addStyleTag({ content: "#roomCode,#sceneTag,#sceneNav,#outBar,#fsBtn,#menuBtn,#panelBtn,#hud,#fxBar,#recRow,.vc-power-square{visibility:hidden!important}" });
  await sleep(400);
};

const OWN = `(e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim()`;
export const scrollTextTo = (page, text, block = "start", nth = 0) => page.evaluate(([text, block, nth, OWN]) => {
  const own = eval(OWN);
  const el = [...document.querySelectorAll("*")].filter((e) => own(e).toLowerCase() === text.toLowerCase())[nth];
  el?.scrollIntoView({ block });
  return !!el;
}, [text, block, nth, OWN]);
export const clickText = (page, text) => page.evaluate(([text, OWN]) => {
  const own = eval(OWN);
  const el = [...document.querySelectorAll("*")].find((e) => own(e).toLowerCase() === text.toLowerCase());
  el?.click();
  return !!el;
}, [text, OWN]);
