/** Cross-browser Fullscreen API + "immersed" chrome-hiding state machine.
 *
 *  Safari (desktop and — for `fullscreenEnabled`/`fullscreenElement` — iPad)
 *  still needs the `webkit`-prefixed names; iPhone Safari exposes none of
 *  this at all for non-video elements, so `fullscreenSupported()` is false
 *  there and callers fall back to a chrome-hiding-only "immersed" look.
 *
 *  A page that opens as a screen (a phone or iPad that joined a room by its QR,
 *  see src/app.ts) starts immersed with its chrome already hidden
 *  (`enterHidden`).
 *  Browsers grant fullscreen only inside a tap or a key press, and the page
 *  opened without one, so fullscreen is owed: every tap or key press asks for
 *  it again until it is granted, or until the page leaves immersion.
 *
 *  A phone that has just begun to listen fills its screen too (`fill`, from
 *  src/app.ts). That comes after the browser's question about the microphone,
 *  never with it: Chrome and Firefox drop fullscreen to ask, and Chrome throws
 *  the question away if the page goes fullscreen while it is up
 *  (permission_request_manager.cc). The tap that started it counts for about
 *  five seconds; after that fullscreen is owed.
 */

interface PrefixedFullscreenDoc extends Document {
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface PrefixedFullscreenEl extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

function fullscreenSupported(): boolean {
  const d = document as PrefixedFullscreenDoc;
  return !!(d.fullscreenEnabled ?? d.webkitFullscreenEnabled);
}

export function isFullscreen(): boolean {
  const d = document as PrefixedFullscreenDoc;
  return !!(d.fullscreenElement ?? d.webkitFullscreenElement);
}

// Both requests can legitimately reject — most commonly a race with the
// browser's own native Escape handling (it may exit fullscreen on the same
// keypress that triggers our exit() call, so ours lands on an element that's
// already left fullscreen). Not fatal either way: `fullscreenchange` is what
// actually drives our state, not the resolution of these calls.
async function requestFullscreen(el: HTMLElement): Promise<void> {
  try {
    const e = el as PrefixedFullscreenEl;
    if (e.requestFullscreen) await e.requestFullscreen();
    else if (e.webkitRequestFullscreen) {
      void e.webkitRequestFullscreen();
      await prefixedAnswer();
    }
  } catch {
    // ignored — see comment above
  }
}

const PREFIXED_ANSWER_MS = 1000;

/** The prefixed request (iPads before iPadOS 16.4) returns nothing to wait for: its answer is an event. */
function prefixedAnswer(): Promise<void> {
  return new Promise((resolve) => {
    const done = (): void => {
      window.clearTimeout(timer);
      document.removeEventListener("webkitfullscreenchange", done);
      document.removeEventListener("webkitfullscreenerror", done);
      resolve();
    };
    const timer = window.setTimeout(done, PREFIXED_ANSWER_MS);
    document.addEventListener("webkitfullscreenchange", done);
    document.addEventListener("webkitfullscreenerror", done);
  });
}

async function exitFullscreen(): Promise<void> {
  try {
    const d = document as PrefixedFullscreenDoc;
    await (d.exitFullscreen ? d.exitFullscreen() : d.webkitExitFullscreen?.());
  } catch {
    // ignored — see comment above
  }
}

export interface ImmersiveMode {
  toggle(): void;
  /** Immersed with the chrome hidden at once, fullscreen owed to the next
   *  tap or key press (see the header). */
  enterHidden(): void;
  /** Immersed with the chrome fading as usual; fullscreen now if the last tap
   *  still counts, else owed to the next one (see the header). */
  fill(): void;
  exit(): void;
  active(): boolean;
  /** Leaving the viz for the gallery: stop idle-hiding and show chrome again.
   *  Real browser fullscreen (if any) is left alone. */
  pause(): void;
  /** Back in a viz: resume idle-hiding if immersion is still active. */
  resume(): void;
}

const IDLE_MS = 3000;
const BTN_INACTIVE = { glyph: "⛶", label: "Enter fullscreen" }; // ⛶
const BTN_ACTIVE = { glyph: "⤡", label: "Exit fullscreen" }; // ⤡

export function createImmersiveMode(deps: {
  button: HTMLElement;
  isMenuOpen: () => boolean;
}): ImmersiveMode {
  const { button, isMenuOpen } = deps;

  /** Tracks our own concept of "immersed" — true in real fullscreen, and
   *  also true on the chrome-hiding-only fallback where the API is missing. */
  let immersed = false;
  let paused = false;
  let idleTimer: number | undefined;
  /** Fullscreen wanted and not granted yet (enterHidden, fill). */
  let fullscreenOwed = false;
  let asking = false;

  function setButtonState(): void {
    const active = immersed && !fullscreenOwed;
    const state = active ? BTN_ACTIVE : BTN_INACTIVE;
    button.textContent = state.glyph;
    button.setAttribute("aria-label", state.label);
    button.setAttribute("aria-pressed", String(active));
  }

  function wake(): void {
    document.body.classList.remove("chrome-idle");
    scheduleIdle();
  }

  function scheduleIdle(): void {
    window.clearTimeout(idleTimer);
    if (!immersed || paused) return;
    idleTimer = window.setTimeout(() => {
      if (isMenuOpen()) {
        scheduleIdle(); // menu's up — don't hide the button out from under it
        return;
      }
      document.body.classList.add("chrome-idle");
    }, IDLE_MS);
  }

  /** On `click`, not `pointerdown`: a touch's pointerdown is not a gesture
   *  that may open fullscreen, and a click is in every browser. */
  async function payFullscreen(): Promise<void> {
    // `asking`: the click that owes it, on its way up to the window, would ask a second time.
    if (!fullscreenOwed || !immersed || paused || asking || isFullscreen()) return;
    asking = true;
    await requestFullscreen(document.documentElement);
    asking = false;
  }

  function addIdleListeners(): void {
    window.addEventListener("pointermove", wake);
    window.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", wake);
    window.addEventListener("click", payFullscreen);
    window.addEventListener("keydown", payFullscreen);
  }

  function removeIdleListeners(): void {
    window.removeEventListener("pointermove", wake);
    window.removeEventListener("pointerdown", wake);
    window.removeEventListener("keydown", wake);
    window.removeEventListener("click", payFullscreen);
    window.removeEventListener("keydown", payFullscreen);
    window.clearTimeout(idleTimer);
    document.body.classList.remove("chrome-idle");
  }

  function enter(): void {
    immersed = true;
    setButtonState();
    addIdleListeners();
    scheduleIdle();
    if (fullscreenSupported()) void requestFullscreen(document.documentElement);
  }

  function enterHidden(): void {
    if (immersed) return;
    immersed = true;
    fullscreenOwed = fullscreenSupported();
    setButtonState();
    addIdleListeners();
    if (!paused) document.body.classList.add("chrome-idle");
  }

  function fill(): void {
    if (immersed) return;
    immersed = true;
    fullscreenOwed = fullscreenSupported();
    setButtonState();
    addIdleListeners();
    scheduleIdle();
    void payFullscreen();
  }

  function leave(): void {
    immersed = false;
    fullscreenOwed = false;
    setButtonState();
    removeIdleListeners();
    if (isFullscreen()) void exitFullscreen();
  }

  // The user can also leave fullscreen via Esc or browser chrome — keep our
  // state (and the button glyph) truthful when that happens.
  const onFullscreenChange = () => {
    if (isFullscreen()) {
      fullscreenOwed = false;
      setButtonState();
    } else if (immersed && fullscreenSupported()) leave();
  };
  document.addEventListener("fullscreenchange", onFullscreenChange);
  document.addEventListener("webkitfullscreenchange", onFullscreenChange);

  return {
    toggle() {
      if (!immersed) enter();
      else if (!fullscreenOwed) leave();
      else {
        void payFullscreen().then(() => {
          if (!isFullscreen()) leave(); // refused inside a tap of its own: there is none to have
        });
      }
    },
    enterHidden,
    fill,
    exit() {
      if (immersed) leave();
    },
    active() {
      return immersed;
    },
    pause() {
      paused = true;
      window.clearTimeout(idleTimer);
      document.body.classList.remove("chrome-idle");
    },
    resume() {
      paused = false;
      if (immersed) scheduleIdle();
    },
  };
}
