import { SONG_ACCEPT, type SongPlayer } from "../audio/fileSource.ts";
import { formatElapsed } from "./clipFormat.ts";
import { FONT_LABEL, FONT_MONO, INPUT_GREEN, STACK_BELOW_PX, withAlpha } from "./controlsTheme.ts";
import { setLiveText } from "./liveText.ts";

/**
 * The bar that is up while this page plays a song file (audio/fileSource.ts):
 * pause, a line to jump along, the song's name, the next song, and stop. Also
 * the ways a file gets in, a song or a photo: dropped anywhere on the window,
 * pasted, or, for songs, picked.
 *
 * The bar has a row to itself above the scene's bottom buttons: --song-row makes
 * index.html's --bottom-rows that much taller, so whatever stands above those
 * buttons makes room for it.
 */
const stylesheet = `
:root:has(#songBar.up):not(:has(body.desk)) { --song-row: 56px; }
#songBar {
  position: fixed; left: 50%; bottom: calc(var(--button-rows) + 8px); transform: translateX(-50%);
  z-index: 16; /* over the gallery (15): the song goes on while browsing */
  display: none; align-items: center; gap: 4px; box-sizing: border-box;
  width: min(460px, calc(100vw - 32px)); height: 48px; padding: 0 4px;
  border: 1px solid rgba(255, 255, 255, 0.16); border-radius: 3px; background: rgba(6, 6, 10, 0.86);
  color: #fff; transition: opacity 0.4s;
}
#songBar.up { display: flex; }
body.in-gallery #songBar { bottom: 16px; }
/* The room's badge has the gallery's corner (index.html), where a narrow window has no room beside it. */
@media (max-width: 920px) { body.in-gallery:has(#songBar.up) #roomCode { bottom: calc(16px + var(--song-row)); } }
body.chrome-idle:not(.desk) #songBar { opacity: 0; pointer-events: none; }
/* The desk's effect buttons aren't at the bottom, so there the bar shares the row of the last ones. */
body.desk #songBar { left: 16px; bottom: 12px; transform: none; width: min(460px, calc(100vw - 340px)); }
/* The gap between the open panel's two columns, as #outBar's (controlsTheme.ts). */
@media (min-width: ${STACK_BELOW_PX + 1}px) {
  body:not(.desk):has(.vc-root.vc-open) #songBar { left: calc(50% + 32px); width: min(460px, calc(100vw - 750px)); }
}
@media (min-width: ${STACK_BELOW_PX + 1}px) and (max-width: 1100px) {
  body:not(.desk):has(.vc-root.vc-open) .songTime { display: none; }
}
/* Where the open panel leaves no room for PLAY and the bar both, PLAY stays: in a low window, and
 * under an unfolded Power card. */
@media (max-height: 400px) {
  :root:has(body:not(.desk)):has(#outBar.up):has(.vc-root.vc-open) { --song-row: 0px; }
  body:not(.desk):has(#outBar.up):has(.vc-root.vc-open) #songBar { display: none; }
}
@media (min-width: ${STACK_BELOW_PX + 1}px) and (max-width: 1400px) {
  :root:has(body:not(.desk)):has(#outBar.up):has(.vc-root.vc-open .vc-cols-wrap:not(.vc-cols-folded) .vc-power-card:not(.vc-folded)) { --song-row: 0px; }
  body:not(.desk):has(#outBar.up):has(.vc-root.vc-open .vc-cols-wrap:not(.vc-cols-folded) .vc-power-card:not(.vc-folded)) #songBar { display: none; }
}
.songBtn {
  display: grid; place-items: center; flex: none; width: 36px; height: 40px; padding: 0;
  border: 0; border-radius: 3px; background: none; color: rgba(255, 255, 255, 0.8); cursor: pointer;
}
.songBtn:hover, .songBtn:focus-visible { color: #fff; background: rgba(255, 255, 255, 0.08); outline: none; }
.songBtn[hidden] { display: none; }
.songBtn svg { width: 16px; height: 16px; fill: currentColor; }
.songMid { flex: 1; min-width: 0; padding: 0 6px; }
.songHead { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
.songName { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 400 13px/1.3 ${FONT_LABEL}; }
.songTime { flex: none; font: 400 11px/1.3 ${FONT_MONO}; color: rgba(255, 255, 255, 0.6); }
.songLine {
  -webkit-appearance: none; appearance: none; display: block; width: 100%; height: 18px; margin: 0;
  background: none; cursor: pointer; --done: 0%;
}
.songLine:focus-visible { outline: 1px solid ${withAlpha(INPUT_GREEN, 0.7)}; }
.songLine::-webkit-slider-runnable-track {
  height: 3px; border-radius: 2px;
  background: linear-gradient(to right, ${INPUT_GREEN} var(--done), rgba(255, 255, 255, 0.22) var(--done));
}
.songLine::-moz-range-track {
  height: 3px; border-radius: 2px;
  background: linear-gradient(to right, ${INPUT_GREEN} var(--done), rgba(255, 255, 255, 0.22) var(--done));
}
.songLine::-webkit-slider-thumb {
  -webkit-appearance: none; width: 4px; height: 14px; margin-top: -5.5px; border-radius: 1px; background: #fff;
}
.songLine::-moz-range-thumb { width: 4px; height: 14px; border: 0; border-radius: 1px; background: #fff; }
#songDrop {
  position: fixed; inset: 12px; z-index: 40; display: none; place-content: center; gap: 6px; text-align: center;
  border: 1px dashed ${INPUT_GREEN}; border-radius: 6px; background: rgba(5, 7, 10, 0.82); pointer-events: none;
  color: #fff; font: 400 26px/1.3 ${FONT_LABEL};
}
#songDrop.up { display: grid; }
#songDrop small { font: 400 12px/1.4 ${FONT_MONO}; letter-spacing: 0.06em; color: rgba(255, 255, 255, 0.7); }
`;

const ICONS = {
  play: "M3 1.5v13l11-6.5z",
  pause: "M3 2h3.5v12H3zM9.5 2H13v12H9.5z",
  next: "M2 2v12l8.5-6zM11.5 2H14v12h-2.5z",
  stop: "M3.4 2.2 8 6.8l4.6-4.6 1.2 1.2L9.2 8l4.6 4.6-1.2 1.2L8 9.2l-4.6 4.6-1.2-1.2L6.8 8 2.2 3.4z",
} as const;

/** What the window says while files are held over it. */
const DROP_WORDS = {
  song: ["Drop to play", "The song stays on this device"],
  photo: ["Drop to show", "The photo stays on this device"],
  clip: ["Drop to show", "The clip stays on this device"],
  any: ["Drop a song, a photo or a clip", "It stays on this device"],
};

/** Before the drop a browser tells no more than each file's type, and that not always. */
function dropWords(held: DataTransfer): string[] {
  const types = [...held.items].map((item) => item.type);
  const all = (kind: string): boolean => types.length > 0 && types.every((type) => type.startsWith(kind));
  return all("image/") ? DROP_WORDS.photo : all("video/") ? DROP_WORDS.clip : all("audio/") ? DROP_WORDS.song : DROP_WORDS.any;
}

/** Firefox says only every third of a second that a file is still held over the window. */
const HELD_MS = 500;

export interface SongBarDeps {
  /** Null while no song is the source. */
  player(): SongPlayer | null;
  /** Files dropped, pasted or picked, whatever they are. */
  onFiles(files: File[]): void;
  onStop(): void;
}

export interface SongBar {
  /** Opens the system's file picker; call it inside a click. */
  pick(): void;
  /** The player or its state changed. */
  refresh(): void;
}

export function createSongBar(deps: SongBarDeps): SongBar {
  const style = document.createElement("style");
  style.textContent = stylesheet;
  document.head.append(style);

  const button = (icon: keyof typeof ICONS, label: string, onClick: () => void): HTMLButtonElement => {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "songBtn";
    el.setAttribute("aria-label", label);
    el.title = label;
    el.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${ICONS[icon]}"/></svg>`;
    el.addEventListener("click", onClick);
    return el;
  };
  const text = (className: string): HTMLSpanElement => {
    const el = document.createElement("span");
    el.className = className;
    return el;
  };

  const bar = document.createElement("div");
  bar.id = "songBar";
  bar.setAttribute("role", "group");
  bar.setAttribute("aria-label", "Song");
  const playBtn = button("play", "Play", () => deps.player()?.toggle());
  const playIcon = playBtn.querySelector("path")!;
  const nextBtn = button("next", "Next song", () => deps.player()?.next());
  const stopBtn = button("stop", "Stop the song", () => deps.onStop());
  const name = text("songName");
  const time = text("songTime");
  const head = document.createElement("div");
  head.className = "songHead";
  head.append(name, time);
  const line = document.createElement("input");
  line.type = "range";
  line.className = "songLine";
  line.min = "0";
  line.step = "1";
  line.setAttribute("aria-label", "Place in the song");
  const mid = document.createElement("div");
  mid.className = "songMid";
  mid.append(head, line);
  bar.append(playBtn, mid, nextBtn, stopBtn);

  const drop = document.createElement("div");
  drop.id = "songDrop";
  const dropWord = document.createElement("span");
  const dropStays = document.createElement("small");
  drop.append(dropWord, dropStays);

  const picker = document.createElement("input");
  picker.type = "file";
  picker.multiple = true;
  picker.hidden = true;
  picker.accept = SONG_ACCEPT;
  picker.addEventListener("change", () => {
    deps.onFiles([...(picker.files ?? [])]);
    picker.value = ""; // or picking the same song again would change nothing
  });
  document.body.append(bar, drop, picker);

  /** The song whose line is under a finger: it shows where it would jump to, and jumps once let go. */
  let held: string | null = null;
  function showTime(sec: number, lengthSec: number): void {
    const length = formatElapsed(lengthSec * 1000);
    setLiveText(time, `${formatElapsed(sec * 1000)} / ${length}`);
    line.style.setProperty("--done", `${lengthSec > 0 ? (sec / lengthSec) * 100 : 0}%`);
    line.setAttribute("aria-valuetext", `${formatElapsed(sec * 1000)} of ${length}`);
  }
  line.addEventListener("input", () => {
    held = name.title;
    showTime(line.valueAsNumber, Number(line.max));
  });
  const letGo = (): void => void (held = null);
  line.addEventListener("change", () => {
    letGo();
    deps.player()?.seek(line.valueAsNumber);
  });
  // Let go where it was taken, or cancelled, a line sends no `change`. One that comes, comes first.
  for (const type of ["pointerup", "pointercancel", "blur"]) window.addEventListener(type, () => setTimeout(letGo));

  let heldTimer = 0;
  const showDrop = (up: boolean, words = DROP_WORDS.any): void => {
    window.clearTimeout(heldTimer);
    if (up) [dropWord.textContent, dropStays.textContent] = words;
    drop.classList.toggle("up", up);
    if (up) heldTimer = window.setTimeout(() => showDrop(false), HELD_MS);
  };
  // A picture dragged by accident within the page, a gallery tile's say, counts as a file too.
  let ownDrag = false;
  window.addEventListener("dragstart", () => (ownDrag = true));
  window.addEventListener("dragend", () => (ownDrag = false));
  const bringsFiles = (e: DragEvent): boolean => !ownDrag && !e.defaultPrevented && (e.dataTransfer?.types.includes("Files") ?? false);
  // Taken wherever it lands and whatever it is: left alone, the browser would
  // open the file in place of this page, in the middle of a show.
  window.addEventListener("dragover", (e) => {
    if (!bringsFiles(e)) return;
    e.preventDefault();
    showDrop(true, dropWords(e.dataTransfer!));
  });
  window.addEventListener("dragleave", (e) => {
    if (e.relatedTarget === null) showDrop(false);
  });
  window.addEventListener("drop", (e) => {
    if (!bringsFiles(e)) return;
    e.preventDefault();
    showDrop(false);
    deps.onFiles([...e.dataTransfer!.files]);
  });
  window.addEventListener("paste", (e) => {
    const files = [...(e.clipboardData?.files ?? [])];
    // Text copied with its look carries a picture of itself: in a text field the text is meant.
    if (files.length === 0 || (e.target as Element | null)?.closest?.("input, textarea, [contenteditable]")) return;
    e.preventDefault();
    deps.onFiles(files);
  });

  return {
    pick: () => picker.click(),
    refresh() {
      const song = deps.player()?.state();
      bar.classList.toggle("up", song !== undefined);
      if (!song) return;
      setLiveText(name, song.of > 1 ? `${song.at}/${song.of}  ${song.name}` : song.name);
      name.title = song.name;
      const doing = song.playing ? "pause" : "play";
      if (playBtn.dataset.does !== doing) {
        playBtn.dataset.does = doing;
        playIcon.setAttribute("d", ICONS[doing]);
        playBtn.title = song.playing ? "Pause" : "Play";
        playBtn.setAttribute("aria-label", playBtn.title);
      }
      nextBtn.hidden = song.at === song.of;
      if (held === song.name) return;
      line.max = String(Math.max(1, Math.round(song.lengthSec)));
      line.value = String(song.timeSec);
      showTime(song.timeSec, song.lengthSec);
    },
  };
}
