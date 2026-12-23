/**
 * Decides whether somebody who has come back is offered the app on their phone's
 * home screen (ui/homeScreenCard.ts has the offer itself, loaded only for them).
 *
 * Made once, on the gallery, and never on a first visit. That they have been
 * here before is read off the room this browser saved then (net/sessions.ts),
 * so nothing is written down about visits; only that the offer was seen is.
 *
 * This half runs with the page: Chrome on Android hands out its own question
 * once (`beforeinstallprompt`), and that can come before the other file has.
 */

import type { HostRoomSession } from "../net/sessions.ts";

const STORAGE_KEY = "vibe.homeScreenOffered";
/** A page loaded this long after the saved room was made is another visit, not a reload. */
const NEXT_VISIT_MS = 60 * 60 * 1000;

/** Chrome's own question, kept until the card's button asks it. */
export interface InstallPrompt extends Event {
  prompt(): Promise<unknown>;
}

/** Whether this browser was here on an earlier visit, by the room it saved last. A
 *  visit that outlives the old room puts a new one over it, which then says so
 *  itself: a reload mustn't make a first visit of it. */
export function beenHere(room: HostRoomSession | null, now: number): boolean {
  return room !== null && (room.again === true || now - room.ts > NEXT_VISIT_MS);
}

function alreadyOffered(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== null;
  } catch {
    return true; // it could never be remembered, so it would come back on every visit
  }
}

export function rememberOffered(): void {
  try {
    localStorage.setItem(STORAGE_KEY, "1");
  } catch {
    // Storage is full or off: it is offered again next time.
  }
}

/** For somebody who has `beenHere`: puts the card up through `show`, as soon as they have a
 *  way and the gallery is there. */
export function offerHomeScreen(show: Promise<(card: HTMLElement) => void>): void {
  const inApp = matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
  if (inApp || alreadyOffered()) return;
  const file = import("./homeScreenCard.ts").catch(() => null);
  const offer = async (prompt: InstallPrompt | null): Promise<void> => {
    const card = (await file)?.homeScreenCard(navigator, prompt);
    if (card) (await show)(card);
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
