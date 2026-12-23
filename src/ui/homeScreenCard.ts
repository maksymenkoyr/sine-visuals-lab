import { appBrowser } from "../audio/micHelp.ts";
import { isIOS, isSafari, type BrowserEnv } from "../net/deviceKind.ts";
import { FONT_LABEL, INPUT_GREEN } from "./controlsTheme.ts";
import { rememberOffered, type InstallPrompt } from "./homeScreen.ts";

/**
 * The card that offers a returning visitor the app on their phone's home screen,
 * where it opens without the browser's bars (ui/homeScreen.ts decides who gets
 * it). On an iPhone, whose browsers give a page no full screen
 * (ui/fullscreen.ts), that is the largest the picture gets.
 *
 * Chrome and its relatives on Android hand the page their own question, which
 * waits for the tap on the card's button. Safari, and Chrome on an iPhone, have
 * no such thing: there the card names the taps, in the words of Apple's and
 * Google's help pages (read 23 December 2026). Anywhere else there is no way
 * worth naming, and no card.
 */

export type HomeScreenWay = "button" | "share";

/** How this visitor gets there, or null where they can't. */
export function homeScreenWay(who: BrowserEnv, hasPrompt: boolean): HomeScreenWay | null {
  if (hasPrompt) return "button";
  const knowsShare = isSafari(who) || /CriOS\//.test(who.userAgent);
  return isIOS(who) && !appBrowser(who) && knowsShare ? "share" : null;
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
    rememberOffered();
  });
  seen.observe(card);
  return card;
}

/** The card for this visitor, or null where there is no way to the home screen. */
export function homeScreenCard(who: BrowserEnv, prompt: InstallPrompt | null): HTMLElement | null {
  const way = homeScreenWay(who, prompt !== null);
  return way && buildCard(way, prompt && (() => void prompt.prompt()));
}
