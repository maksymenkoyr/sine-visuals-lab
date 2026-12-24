// The runner's weekly page: what went to Insiders this week in pictures, what
// was held back and why, what waits for the owner, and the tokens it took.
// `runner-gate.mjs week <folder>` gathers all that and writes the page, which
// Claude then puts in the owner's private artifact. Nothing here touches the
// network or a file.
//
// Everything shown is text other tools and people wrote on GitHub, so it only
// ever reaches the page through esc().

const esc = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const count = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
const millions = (n) => `${Math.round(n / 1e6)}M`;

/** Markdown as plain words. */
const plain = (text) =>
  text
    .replace(/<[^>]*>/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*`]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** Paragraphs that say where a pull request comes from, not what it does. */
const NOT_ABOUT_IT = /^(#|\||```|- |(supersedes|replaces|follow-up|part of|closes|refs|stacked)\b)/i;

/** What a pull request's text says first: its opening sentences, as many as fit in `room` characters. */
export function gist(body, room = 170) {
  const paragraph = body
    .split(/\n\s*\n/)
    .filter((p) => !NOT_ABOUT_IT.test(p.trim()))
    .map(plain)
    .find(Boolean);
  if (!paragraph) return "";
  const sentences = paragraph.match(/.+?[.!?](?=\s|$)|.+$/g) ?? [];
  let said = sentences.shift().trim();
  if (said.length > room) return `${said.slice(0, room).replace(/\W*\s\S*$/, "")}…`;
  while (sentences.length && said.length + sentences[0].length <= room) said += ` ${sentences.shift().trim()}`;
  return said;
}

/**
 * The picture that shows a pull request's change: `{ url, alt }`, or null. Most show the old look
 * first, so one that says "after" wins, then any that doesn't say "before". Only a picture that
 * pr-shots.mjs put in this repo counts.
 */
export function pictureOf(body, repo) {
  const all = [...body.matchAll(/!\[([^\]]*)\]\((\S+?)\)|<img\b[^>]*?\bsrc="([^"]+)"/g)]
    .map(([, alt = "", inline, html]) => ({ url: inline ?? html, alt }))
    .filter(({ url }) => url.startsWith(`https://raw.githubusercontent.com/${repo}/`));
  const says = (word) => (p) => new RegExp(`\\b${word}\\b`, "i").test(`${p.alt} ${p.url.split("/").pop().replaceAll("_", "-")}`);
  return all.find(says("after")) ?? all.find((p) => !says("before")(p)) ?? all[0] ?? null;
}

const STYLE = `
:root{color-scheme:light dark;--bg:light-dark(#fff,#170c12);--ink:light-dark(#1f0f18,#f8edf2);--dim:light-dark(#674f5b,#c6adb9);--line:light-dark(#e8d8e0,#4a323e);--band:light-dark(#bd0f5d,#850d43);--hot:light-dark(#bd0f5d,#ff77ad)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--ink);font:400 16px/1.45 Barlow,"Avenir Next",system-ui,sans-serif;overflow-x:clip}
h1,h2{font-family:"Barlow Condensed","Avenir Next Condensed","Arial Narrow",sans-serif;line-height:1.05;margin:0 0 10px;text-wrap:balance}
h1{font-size:clamp(32px,4.4vw,48px)}h2{font-size:28px}
p{margin:0;max-width:68ch}ul{list-style:none;margin:0;padding:0}a{color:var(--hot);text-underline-offset:3px}a:focus-visible{outline:3px solid;outline-offset:3px}
img{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;object-position:top;border-radius:4px;background:#000;margin-bottom:8px}
.band{padding:26px max(4vw,16px)}.in{max-width:1240px;margin:auto}
.top{background:var(--band);color:#fff}.top a{color:#fff}.top .in{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:20px 48px;align-items:end}
.bar{height:10px;border-radius:5px;background:#fff4;margin-top:14px;max-width:420px}.bar i{display:block;height:100%;border-radius:5px;background:#fff}
.top li{padding:6px 0;border-top:1px solid #fff5}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,270px),1fr));gap:22px 18px}
.grid a,.rest a{color:var(--ink);font-weight:600;line-height:1.25}.grid p,.rest p{color:var(--dim);font-size:15px;margin-top:3px}
.rest{margin-top:28px}.rest ul{columns:2 340px;column-gap:48px}.rest li{padding:9px 0;border-top:1px solid var(--line);break-inside:avoid}
li p::first-letter{text-transform:uppercase}span{color:var(--dim)}.top span{color:inherit}footer{color:var(--dim);padding-top:0!important}
@media(max-width:760px){.top .in{grid-template-columns:minmax(0,1fr)}}`;

/** A change's title, without the issue number many end in: the change's own follows it. */
const link = ({ number, title, url }) => `<a href="${esc(url)}">${esc(title.replace(/\s*\(#\d+\)$/, ""))}</a> <span>#${number}</span>`;
const list = (heading, items) => (items.length ? `<section class=rest><h2>${heading}</h2><ul>${items.map((i) => `<li>${link(i)}${i.say ? `<p>${esc(i.say)}</p>` : ""}</li>`).join("")}</ul></section>` : "");

/**
 * The page. `since` is the week's Monday as a Date. `merged`, `held` and `waiting` hold
 * `{ number, title, url, say }`; a merged one also `img` (its file beside the page) with `alt`, and
 * `passed` when the runner had said yes to exactly what was merged. `tokens` is what the runner
 * logged, not the owner's own sessions.
 */
export function weekPage({ since, merged, held, waiting, tokens, limit }) {
  const day = since.toLocaleDateString("en-GB", { day: "numeric", month: "long" });
  const passed = merged.filter((m) => m.passed).length;
  const pictured = merged.filter((m) => m.img);
  const share = Math.min(100, Math.round((100 * tokens) / limit));
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>This week's changes</title>
<meta name="claude:search" content="What changed in the app this week, in pictures: every change that reached Insiders, what was held back and why, what waits for the owner, and the tokens the week took. Also: weekly report, runner, changelog.">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@700&family=Barlow:wght@400;600&display=swap">
<style>${STYLE}</style></head><body>
<header class="band top"><div class=in>
<div><h1>${merged.length ? `${count(merged.length, "change")} went to Insiders this week` : "Nothing went to Insiders this week"}</h1>
<p>The week from ${esc(day)}.${passed ? ` The runner said yes to ${passed === merged.length ? "all" : passed} of them: every check passed.` : ""}</p>
${tokens ? `<div class=bar><i style="width:${share}%"></i></div><p>Building with nobody there took ${millions(tokens)} of its ${millions(limit)} tokens for the week.</p>` : ""}</div>
<div>${waiting.length ? `<h2>Waiting for you</h2><ul>${waiting.map((w) => `<li>${link(w)}${w.say ? `<p>${esc(w.say)}</p>` : ""}</li>`).join("")}</ul>` : "<h2>Nothing waits for you</h2>"}</div>
</div></header>
<main class=band><div class=in>
<ul class=grid>${pictured.map((m) => `<li><img src="${esc(m.img)}" alt="${esc(m.alt)}" loading=lazy>${link(m)}<p>${esc(m.say)}</p></li>`).join("")}</ul>
${list("Held back", held)}
${list(pictured.length ? "Also in" : "What went in", merged.filter((m) => !m.img).map(({ say, ...m }) => m))}
</div></main>
<footer class=band><div class=in><p>To take a change back, name it. Each one is a single merge, so taking it back is a single step.</p></div></footer>
</body></html>
`;
}
