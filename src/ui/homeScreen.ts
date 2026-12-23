import { appBrowser } from "../audio/micHelp.ts";
import { isIOS, type BrowserEnv } from "../net/deviceKind.ts";
import { FONT_LABEL, INPUT_GREEN } from "./controlsTheme.ts";

/**
 * Offers somebody who has come back the app on their phone's home screen, where
 * it opens without the browser's bars. On an iPhone, whose browsers give a page
 * no full screen (ui/fullscreen.ts), that is the largest the picture gets.
 *
 * Made once, on the gallery, and never on a first visit. That they have been
 * here before is read off the room this browser saved then (net/sessions.ts),
 * so nothing is written down about visits; only that the offer was seen is.
 *
 * Chrome and its relatives on Android hand the page their own question
 * (`beforeinstallprompt`), which waits for the tap on the card's button. Safari,
 * and Chrome on an iPhone, have no such thing: there the card names the taps, in
 * the words of Apple's and Google's help pages (read 23 December 2026). Anywhere
 * else there is no way worth naming, and no card.
 */

const STORAGE_KEY = "vibe.homeScreenOffered";
/** A page loaded this long after the saved room was made is another visit, not a reload. */
const NEXT_VISIT_MS = 60 * 60 * 1000;

interface InstallPrompt extends Event {
  prompt(): Promise<unknown>;
}

export type HomeScreenWay = "button" | "share";

/** How this visitor gets there, or null where they already are or can't. */
export function homeScreenWay(who: BrowserEnv, inApp: boolean, hasPrompt: boolean): HomeScreenWay | null {
  if (inApp) return null;
  if (hasPrompt) return "button";
  // Safari's agent string ends with its own name; the other browsers on iOS add theirs after it.
  const knowsShare = /CriOS\//.test(who.userAgent) || /Version\/[\d.]+ (Mobile\/\w+ )?Safari\/[\d.]+$/.test(who.userAgent);
  return isIOS(who) && !appBrowser(who) && knowsShare ? "share" : null;
}

export function isNextVisit(roomMadeAt: number, now: number): boolean {
  return now - roomMadeAt > NEXT_VISIT_MS;
}

const stylesheet = `
.hsCard {
  position: relative; box-sizing: border-box; display: flex; flex-direction: column; align-items: flex-start; gap: 10px;
  padding: 14px 52px 16px 16px; border: 1px solid rgba(255, 255, 255, 0.2); border-radius: 3px;
  background: rgba(255, 255, 255, 0.04); font: 400 14px/1.45 ${FONT_LABEL};
}
.hsCard p { margin: 0; color: rgba(255, 255, 255, 0.78); }
.hsCard strong { display: block; font-weight: 500; font-size: 16px; color: #fff; }
.hsCard button { font: inherit; color: #fff; cursor: pointer; }
.hsGo { min-height: 44px; padding: 0 16px; border: 1px solid #fff; border-radius: 3px; background: none; }
.hsClose { position: absolute; top: 4px; right: 4px; width: 44px; height: 44px; padding: 0; border: 0; background: none; font-size: 20px !important; }
.hsCard button:focus-visible { outline: 2px solid ${INPUT_GREEN}; outline-offset: 2px; }
`;

function alreadyOffered(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== null;
  } catch {
    return true; // it could never be remembered, so it would come back on every visit
  }
}

function buildCard(way: HomeScreenWay, ask: (() => void) | null): HTMLElement {
  const style = document.createElement("style");
  style.textContent = stylesheet;
  document.head.append(style);
  const card = document.createElement("aside");
  card.className = "hsCard";
  const text = document.createElement("p");
  const title = document.createElement("strong");
  title.textContent = "Keep it on your home screen";
  text.append(
    title,
    way === "button"
      ? "It opens like an app, without the browser's bars."
      : "It opens like an app, without the browser's bars. Tap Share, then Add to Home Screen. In Safari, Share may be behind the button beside the address.",
  );
  card.append(text);
  if (ask) {
    const go = document.createElement("button");
    go.type = "button";
    go.className = "hsGo";
    go.textContent = "Add to home screen";
    go.addEventListener("click", () => {
      card.remove();
      ask();
    });
    card.append(go);
  }
  const close = document.createElement("button");
  close.type = "button";
  close.className = "hsClose";
  close.textContent = "×";
  close.setAttribute("aria-label", "Close");
  close.addEventListener("click", () => card.remove());
  card.append(close);
  // A visitor who opened a scene by its link may not reach the gallery this time.
  const seen = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    seen.disconnect();
    try {
      localStorage.setItem(STORAGE_KEY, "1");
    } catch {
      // Storage is full or off: it is offered again next time.
    }
  });
  seen.observe(card);
  return card;
}

/** Puts the card up through `show`, as soon as this visitor has a way and the gallery is there. */
export function offerHomeScreen(roomMadeAt: number, show: Promise<(card: HTMLElement) => void>): void {
  const inApp = matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
  if (!isNextVisit(roomMadeAt, Date.now()) || alreadyOffered()) return;
  const offer = async (prompt: InstallPrompt | null): Promise<void> => {
    const way = homeScreenWay(navigator, inApp, prompt !== null);
    if (way) (await show)(buildCard(way, prompt && (() => void prompt.prompt())));
  };
  window.addEventListener(
    "beforeinstallprompt",
    (e) => {
      e.preventDefault(); // Chrome's own bar would ask as well
      void offer(e as InstallPrompt);
    },
    { once: true },
  );
  void offer(null);
}
