import type { InputHealthReading } from "../audio/inputHealth.ts";
import { BANDS_AMBER, FONT_LABEL, FONT_MONO, INPUT_GREEN, withAlpha } from "./controlsTheme.ts";
import { FLASH_WARNING } from "./flashWarning.ts";
import { setLiveText } from "./liveText.ts";

/**
 * A phone's or tablet's first minute, for a visitor who opened the page
 * themselves (src/app.ts decides who that is):
 *
 * - the start screen, over the dimmed demo until the page has a sound source:
 *   the flash warning, the microphone, a song file, or the demo as it is. After
 *   a refused microphone it says what to do (audio/micHelp.ts);
 * - the hearing bar, from the moment the microphone opens until the page has
 *   shown that it hears something. When it doesn't, the bar names what is most
 *   likely in the way, and stays until that is over or it is tapped away.
 *
 * A laptop has neither: it keeps index.html's #audioPrompt, which a phone gets
 * too once its start screen is done.
 *
 * `createHearing` is what the bar says, without the page, so
 * tests/firstMinute.test.ts can walk every way it can go.
 */

type Trouble = "clipping" | "skipping" | "silent" | "hum" | "quiet";
export type Hearing = "listening" | "finding" | "beat" | "sound" | Trouble;

export interface Heard {
  health: InputHealthReading["kind"];
  /** 0..1, how far the silence gate lets the sound through (audio/silenceGate.ts). */
  gate: number;
  /** The metronome runs: the beat is found. */
  onBeat: boolean;
}

// How long the page may take before the bar gives its verdict. Measured on 48
// starts in the middle of a song (clean files, a laptop's microphone in a quiet
// and in a noisy room, phone videos of a party; 23 December 2026): by then the
// beat was found in 47, and none of them read as too quiet.
export const VERDICT_SEC = 10;
/** How long good news stays up. */
export const GOODBYE_SEC = 2.5;
const GATE_OPEN = 0.5;
/** Over how many of the last seconds the gate counts, and how much of them it
 *  must have been open for the sound to count as heard. */
const HEARD_SPAN_SEC = 5;
const HEARD_SHARE = 0.5;
/** Reached half a second into a sound: enough to stop saying only "Listening". */
const NOTICED_SHARE = 0.1;

/** What the bar shows beside its words: `level` is FeatureFrame.level, `pulse` 1 on a beat and falling after it. */
export interface HeardNow extends Heard {
  level: number;
  pulse: number;
}

/** What the hearing bar says from tick to tick; null once it has nothing left to say. */
export function createHearing(): { advance(dtSec: number, heard: Heard): Hearing | null } {
  let sec = 0;
  let openShare = 0;
  let goodbyeSec = 0;
  let says: Hearing | null = "listening";

  return {
    advance(dtSec, { health, gate, onBeat }) {
      if (says === null) return null;
      const open = gate > GATE_OPEN;
      sec += dtSec;
      openShare += ((open ? 1 : 0) - openShare) * (1 - Math.exp(-dtSec / HEARD_SPAN_SEC));

      let next: Hearing = says;
      // A shut gate means the metronome runs on hiss.
      if (says === "beat" || (onBeat && open)) next = "beat";
      else if (sec >= VERDICT_SEC) next = health !== "ok" ? health : openShare < HEARD_SHARE ? "quiet" : "sound";
      else if (openShare > NOTICED_SHARE) next = "finding";

      goodbyeSec = next === says ? goodbyeSec + dtSec : 0;
      says = (next === "beat" || next === "sound") && goodbyeSec >= GOODBYE_SEC ? null : next;
      return says;
    },
  };
}

const TROUBLE: Record<Trouble, string> = {
  quiet: "Too quiet to hear the music. Turn it up, or get closer to the speaker.",
  silent: "The microphone gives no sound at all. Another app or a call may have it.",
  clipping: "Too loud for this microphone. Move away from the speaker.",
  skipping: "The sound keeps breaking up. Close other apps that use the microphone.",
  hum: "The microphone hears a hum. If this device is charging, unplug it.",
};
const NEWS: Record<Exclude<Hearing, Trouble>, string> = {
  listening: "Listening…",
  finding: "Finding the beat…",
  beat: "On the beat",
  // Loud enough and no beat in it: people talking, or music without drums.
  sound: "Moving with the sound",
};
const isTrouble = (says: Hearing): says is Trouble => says in TROUBLE;

const METER_SEGMENTS = 12;

// Behind this scrim a scene can flash as it likes: a full white or a saturated
// red strobe changes the screen by less than WCAG 2.2's flash thresholds
// (relative luminance 0.1, and 20 on its red scale), so nobody meets the
// flashing before the line that warns of it.
const SCRIM_ALPHA = 0.76;

const stylesheet = `
#startScreen {
  position: fixed; inset: 0; z-index: 14; box-sizing: border-box; overflow-y: auto;
  display: flex; flex-direction: column; align-items: center; justify-content: space-between; gap: 24px;
  padding: calc(16px + env(safe-area-inset-top)) calc(20px + env(safe-area-inset-right))
    calc(20px + env(safe-area-inset-bottom)) calc(20px + env(safe-area-inset-left));
  background: rgba(0, 0, 0, ${SCRIM_ALPHA}); color: #fff; font: 400 16px/1.45 ${FONT_LABEL};
  opacity: 0; visibility: hidden; transition: opacity 0.4s, visibility 0.4s;
}
#startScreen.up { opacity: 1; visibility: visible; }
#startScreen:focus { outline: none; }
/* The scene's own buttons wait behind it, for a screen reader and a keyboard too. */
body:has(#startScreen.up) :is(#sceneNav, #outBar, #fxBar, #recRow, #fsBtn, #menuBtn, #roomCode, #sceneTag, .vc-power-square) {
  visibility: hidden !important;
}
#startScreen button { font: inherit; color: inherit; cursor: pointer; }
.smBack {
  align-self: flex-start; min-height: 44px; padding: 0 14px; border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 3px; background: rgba(6, 6, 10, 0.6); font: 400 13px/1 ${FONT_MONO} !important; letter-spacing: 0.1em;
}
.smBack[hidden] { display: none; }
.smBody { width: 100%; max-width: 440px; display: flex; flex-direction: column; gap: 12px; margin-top: auto; }
.smScene { margin: 0; font: 500 34px/1.1 ${FONT_LABEL}; overflow-wrap: anywhere; }
.smNote { display: flex; gap: 10px; margin: 0 0 8px; font-size: 14px; line-height: 1.45; color: rgba(255, 255, 255, 0.78); }
.smNote svg { flex: none; width: 18px; height: 18px; margin-top: 1px; fill: none; stroke: ${BANDS_AMBER}; stroke-width: 1.6; }
.smNote[hidden] { display: none; }
.smProblem { padding: 12px 14px; border: 1px solid ${withAlpha(BANDS_AMBER, 0.55)}; border-radius: 3px; background: ${withAlpha(BANDS_AMBER, 0.1)}; color: #fff; }
.smButtons { display: flex; flex-direction: column; gap: 12px; }
.smGo {
  display: flex; flex-direction: column; justify-content: center; align-items: flex-start; gap: 3px;
  width: 100%; min-height: 66px; padding: 10px 18px; box-sizing: border-box; text-align: left;
  border: 1px solid rgba(255, 255, 255, 0.4); border-radius: 3px; background: rgba(6, 6, 10, 0.6); font-size: 18px !important;
}
.smGo small { font: 400 11px/1.3 ${FONT_MONO}; letter-spacing: 0.06em; opacity: 0.72; }
.smGo.main { border-color: #fff; background: #fff; color: #08080c !important; }
.smDemo { min-height: 44px; border: 0; background: none; font-size: 15px !important; color: rgba(255, 255, 255, 0.78) !important; }
#startScreen button:focus-visible { outline: 2px solid ${INPUT_GREEN}; outline-offset: 2px; }
/* A tablet, or a phone on its side: the words beside the buttons, or in the middle of a wide screen. */
@media (min-width: 700px) and (min-height: 501px) { #startScreen { padding-bottom: 14vh; } }
@media (max-height: 500px) {
  .smBody { flex-direction: row; align-items: flex-end; gap: 28px; max-width: 860px; }
  .smWords, .smButtons { flex: 1; min-width: 0; }
  .smNote { margin: 0; }
}
.smWords { display: flex; flex-direction: column; gap: 12px; }

#hearBar {
  position: fixed; left: 50%; bottom: calc(var(--bottom-rows) + 12px); transform: translateX(-50%); z-index: 6;
  display: flex; align-items: center; gap: 12px; box-sizing: border-box; min-height: 44px; padding: 0 14px;
  width: max-content; max-width: min(440px, calc(100vw - 32px));
  border: 1px solid rgba(255, 255, 255, 0.16); border-radius: 3px; background: rgba(6, 6, 10, 0.86);
  color: #fff; font: 400 14px/1.4 ${FONT_LABEL};
  opacity: 0; visibility: hidden; transition: opacity 0.4s, visibility 0.4s; --c: ${INPUT_GREEN};
}
#hearBar.up { opacity: 1; visibility: visible; }
#hearBar.trouble { --c: ${BANDS_AMBER}; padding: 10px 4px 10px 14px; border-color: ${withAlpha(BANDS_AMBER, 0.55)}; }
/* The open panel shows the same and more. */
body.in-gallery #hearBar, body:has(.vc-root.vc-open) #hearBar { display: none; }
.hbDot { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--c); }
.hbMeter { flex: none; display: flex; gap: 2px; }
.hbMeter i { width: 4px; height: 16px; border-radius: 1px; background: rgba(255, 255, 255, 0.16); }
.hbMeter i.on { background: var(--c); }
.hbClose {
  display: none; flex: none; width: 44px; height: 44px; margin: -6px 0; padding: 0; border: 0; background: none;
  color: rgba(255, 255, 255, 0.8); font: 400 20px/1 ${FONT_LABEL}; cursor: pointer;
}
#hearBar.trouble .hbClose { display: block; }
`;

const WARNING_ICON = `<svg viewBox="0 0 18 18" aria-hidden="true"><path d="M9 2 16.5 15.5h-15zM9 7v4M9 12.9v.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

/** What the start screen asks for. */
export interface StartAsk {
  scene: string;
  /** "Microphone", or the kind of input the visitor chose instead. */
  input: string;
  /** Why the last try gave no microphone. */
  problem: string | null;
  /** A try is under way: the browser's own question may be up. */
  asking: boolean;
}

export interface FirstMinuteDeps {
  /** "phone" or "tablet", as the page names it to its owner. */
  device: string;
  /** Null where the page has no gallery to go back to. */
  onGallery: (() => void) | null;
  onMic(): void;
  onSong(): void;
  onDemo(): void;
}

export interface FirstMinute {
  /** Puts the start screen up, or takes it down (null). A try that began without
   *  it (the microphone is already allowed) doesn't bring it up. */
  ask(what: StartAsk | null): void;
  /** A microphone has opened: the hearing bar starts over. */
  opened(): void;
  /** Every tick a scene shows. `read` gives null while no microphone drives the picture. */
  hear(dtSec: number, read: () => HeardNow | null): void;
}

export function createFirstMinute(deps: FirstMinuteDeps): FirstMinute {
  const style = document.createElement("style");
  style.textContent = stylesheet;
  document.head.append(style);

  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ""): HTMLElementTagNameMap[K] => {
    const el = document.createElement(tag);
    el.className = className;
    if (text) el.textContent = text;
    return el;
  };
  const button = (className: string, text: string, onClick: () => void): HTMLButtonElement => {
    const el = make("button", className, text);
    el.type = "button";
    el.addEventListener("click", onClick);
    return el;
  };

  // ---- the start screen ----
  const start = make("div", "");
  start.id = "startScreen";
  start.setAttribute("role", "dialog");
  start.setAttribute("aria-label", "Start");
  start.tabIndex = -1;
  const back = button("smBack", "‹ GALLERY", () => deps.onGallery?.());
  back.hidden = deps.onGallery === null;
  const sceneName = make("h2", "smScene");
  const warning = make("p", "smNote");
  warning.innerHTML = WARNING_ICON;
  warning.append(FLASH_WARNING);
  const problem = make("p", "smNote smProblem");
  problem.setAttribute("role", "alert");
  const mic = button("smGo main", "", () => deps.onMic());
  const micName = make("span", "");
  const micHint = make("small", "");
  mic.append(micName, micHint);
  const song = button("smGo", "", () => deps.onSong());
  song.append(make("span", "", "Play a song file"), make("small", "", `From this ${deps.device}`));
  const demo = button("smDemo", "Watch the demo first", () => deps.onDemo());
  const words = make("div", "smWords");
  words.append(sceneName, warning, problem);
  const buttons = make("div", "smButtons");
  buttons.append(mic, song, demo);
  const body = make("div", "smBody");
  body.append(words, buttons);
  start.append(back, body);

  // ---- the hearing bar ----
  const bar = make("div", "");
  bar.id = "hearBar";
  const dot = make("span", "hbDot");
  const line = make("span", "");
  line.setAttribute("role", "status");
  const meter = make("span", "hbMeter");
  meter.setAttribute("aria-hidden", "true");
  const segments = Array.from({ length: METER_SEGMENTS }, () => make("i", ""));
  meter.append(...segments);
  const close = button("hbClose", "×", () => {
    hearing = null;
    showBar(null);
  });
  close.setAttribute("aria-label", "Close");
  bar.append(dot, line, meter, close);
  document.body.append(start, bar);

  let hearing: ReturnType<typeof createHearing> | null = null;
  let shown: Hearing | null = null;
  let lit = 0;

  function showBar(says: Hearing | null): void {
    if (says === shown) return;
    shown = says;
    bar.classList.toggle("up", says !== null);
    if (says === null) return; // keeps its words while it fades
    bar.classList.toggle("trouble", isTrouble(says));
    setLiveText(line, isTrouble(says) ? TROUBLE[says] : NEWS[says]);
  }

  return {
    ask(what) {
      const wasUp = start.classList.contains("up");
      const up = what !== null && (wasUp || !what.asking);
      start.classList.toggle("up", up);
      if (!what || !up) return; // keeps its words while it fades
      setLiveText(sceneName, what.scene);
      const said = what.asking ? null : what.problem;
      problem.hidden = said === null;
      setLiveText(problem, said ?? "");
      setLiveText(micName, what.asking ? "Waiting for your answer…" : said ? "Try the microphone again" : "Listen to the music");
      setLiveText(micHint, `${what.input} · the sound stays on this ${deps.device}`);
      if (!wasUp) start.focus({ preventScroll: true });
    },
    opened() {
      hearing = createHearing();
    },
    hear(dtSec, read) {
      if (!hearing) return;
      const heard = read();
      const says = heard && hearing.advance(dtSec, heard);
      showBar(says);
      if (!heard) return;
      if (says === null) {
        hearing = null;
        return;
      }
      // The root: a phone's microphone reads music at about 0.2, which would light two segments.
      const nowLit = Math.round(Math.sqrt(Math.min(1, heard.level)) * METER_SEGMENTS);
      if (nowLit !== lit) {
        lit = nowLit;
        segments.forEach((el, i) => el.classList.toggle("on", i < lit));
      }
      dot.style.transform = says === "beat" ? `scale(${1 + heard.pulse})` : "";
    },
  };
}
