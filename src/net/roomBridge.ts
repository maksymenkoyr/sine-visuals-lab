import { statusKey, type OutputBridge, type OutputProgram, type OutputStatus } from "./outputBridge.ts";
import type { MainPlay } from "./mainPlay.ts";

/**
 * Play to the room's Main screens, from a device that may, as an `OutputBridge` so the
 * same bar (ui/outputControls.ts) and keys (ui/outputKeys.ts) drive it as drive
 * the pop-out window.
 *
 * It is only a thin face on a `MainPlay` (net/mainPlay.ts), which owns the
 * rules. Main lives in the room (server/lookDoc.ts): every member receives it,
 * and each device's own look is its preview. This bridge turns that into the
 * bar's words:
 *
 *  - Play sends this device's look to Main: a tap switches every Main screen at
 *    once, a hold glides there within a scene (a scene change crossfades over one
 *    bar instead: render/compositor.ts). The glide is walked by the TV and the pop-out; a laptop's or an
 *    iPad's own main window follows a glide with a plain switch (known limit).
 *  - Play reaches Main only while this device may Play (`mayPlay`: the owner,
 *    or a device the owner has allowed). Without the right the status says
 *    `canPlay: false`, so the bar hides PLAY; it still says whether Main
 *    matches this device and still offers Take Main, and `go` sends nothing.
 *  - There is no Cue for the room: `canCue` is false, so the bar hides CUE
 *    unless the pop-out (which does have one) is open next to it.
 *  - `differs` is "Main is not what this device shows" (MAIN ≠ YOURS), and only
 *    while the room is open: a closed room can't be played to, so it must not
 *    keep a combined bar on "differs" after Play reached only the pop-out.
 *  - `changedBy` is set while someone else played over a device that had
 *    unplayed edits (also only while open); `take()` is that device's "Take Main".
 *
 * Following is MainPlay's job, not this bridge's: it hears the room's look
 * through its own events (snapshot, patch, ack, reject, disconnect), so there
 * is nothing to re-send here after a reconnect or a refusal. The only thing the
 * bridge drives is the clock: `update` ticks MainPlay, which re-reads this
 * device's look and works out whether it is on air.
 *
 * "Open" means another device of the room is online: with nobody else there,
 * Play has nobody to reach and the bar stays away. So that the first device to
 * join (a phone or iPad scanning the QR) opens on what the laptop shows rather
 * than on whatever Main was last played, the room's owner is live while it is
 * alone (`liveWhenAlone`): `update` plays its look to Main as soon as the two
 * differ, with no bar and no Play. The first other device online ends that,
 * and Main waits for Play again.
 *
 * `combineBridges` lets one bar drive the pop-out and the room together on the
 * laptop. Play goes to every open bridge (the pop-out and Main), a held Cue only to
 * the bridges that can cue (the pop-out).
 */

export interface RoomBridgeOptions {
  /** The room's Main, as this device plays to and follows it. */
  play: MainPlay;
  /** Another member of the room is online right now. */
  present: () => boolean;
  /** This device may Play to Main right now: the owner, or a device the owner
   *  has allowed. */
  mayPlay: () => boolean;
  /** Clicked "POP OUT" where there is nothing to open: show the room view. */
  showRoom: () => void;
  /** This device may keep Main in step with its look while nobody else is
   *  online (see the header): the room's owner, once the roster has listed it. */
  liveWhenAlone?: () => boolean;
}

/** What the app holds: a plain output bridge. */
export type RoomBridge = OutputBridge;

export function createRoomBridge(opts: RoomBridgeOptions): RoomBridge {
  const { play } = opts;
  const listeners: Array<(s: OutputStatus) => void> = [];

  function status(): OutputStatus {
    const p = play.status();
    // Before the room has told this device its Main there is nothing to differ from.
    // A closed room can't be played to, so it never reads as differing or changed
    // (else a combined bar would stay on OUT ≠ PREVIEW after Play reached only the pop-out).
    const open = opts.present();
    return { open, cue: false, differs: open && p.known && !p.onAir, canCue: false, changedBy: open ? p.changedBy : null, canPlay: opts.mayPlay() };
  }

  function emitIfChanged(): void {
    const s = status();
    const key = statusKey(s);
    if (key === lastStatusKey) return;
    lastStatusKey = key;
    for (const cb of listeners) cb(s);
  }

  // The bar reads the status itself when it is built; listeners hear changes from there.
  let lastStatusKey = statusKey(status());
  play.onStatus(emitIfChanged);

  return {
    open: opts.showRoom,
    status,
    onStatus: (cb) => void listeners.push(cb),
    // The room has no Cue: a held key or button does nothing here.
    setCue() {},
    go(glideMs) {
      if (!opts.mayPlay()) return false;
      const result = play.play(glideMs);
      emitIfChanged();
      return result === "glide";
    },
    program() {
      const scene = opts.present() && opts.mayPlay() ? play.mainScene() : null;
      return scene === null ? null : { scene, same: play.status().onAir };
    },
    goScene(scene, lengthMs, whole) {
      if (!opts.present() || !opts.mayPlay()) return;
      play.playScene(scene, lengthMs, whole);
      emitIfChanged();
    },
    update(nowMs) {
      play.tick(nowMs);
      // tick re-reads the look on its own clock, so onAir is never staler than that.
      const p = play.status();
      if (p.known && !p.onAir && !opts.present() && opts.liveWhenAlone?.()) play.play();
      emitIfChanged();
    },
    take() {
      play.take();
      emitIfChanged();
    },
    // Frames reach a TV from HostConnection.sendFrame. A TV's quality is not the
    // Power card's output choice: it is the TV's own record in the room, set in
    // the Room view (server/roomDevices.ts `quality`).
    pushFrame() {},
    sendPower() {},
    // Held effects are not part of a TV's look; they reach the pop-out only.
    sendEffects() {},
    outputStatus: () => null,
  };
}

/** One bar for several outputs. `open` is the first one's (the pop-out's: it is
 *  the one that can be opened); Play goes to every output that is open and Cue
 *  only to those that can cue. The status says "open" while any is, "cue" while
 *  any is cued, "differs" while any shows something other than the preview and
 *  "canCue" while an open one can cue, "canPlay" while any open one can (or
 *  none is open, so the bar shows PLAY as it would alone); `changedBy` is the first one set, and so is
 *  the scene of `program`, which is the same as this window's only when every one is. `take` reaches every output that has one. Frames, power and render readouts are
 *  the first output's, the pop-out's. */
export function combineBridges(bridges: [OutputBridge, ...OutputBridge[]]): OutputBridge {
  const [first] = bridges;
  const live = (): OutputBridge[] => bridges.filter((b) => b.status().open);
  function status(): OutputStatus {
    let open = false;
    let cue = false;
    let differs = false;
    let canCue = false;
    let anyCanPlay = false;
    let changedBy: string | null = null;
    for (const b of bridges) {
      const s = b.status();
      open = open || s.open;
      cue = cue || s.cue;
      differs = differs || s.differs;
      canCue = canCue || (s.open && s.canCue);
      anyCanPlay = anyCanPlay || (s.open && s.canPlay !== false);
      changedBy = changedBy ?? s.changedBy ?? null;
    }
    return { open, cue, differs, canCue, changedBy, canPlay: !open || anyCanPlay };
  }
  return {
    open: () => first.open(),
    status,
    onStatus(cb) {
      let lastKey = "";
      const relay = (): void => {
        const s = status();
        const key = statusKey(s);
        if (key === lastKey) return;
        lastKey = key;
        cb(s);
      };
      for (const b of bridges) b.onStatus(relay);
    },
    setCue(on) {
      // Holding reaches only an open output that can cue. Releasing reaches
      // every output, open or not (a Cue can outlive a window); the room's
      // setCue does nothing, so only the pop-out hears it.
      for (const b of bridges) {
        const s = b.status();
        if (!on || (s.open && s.canCue)) b.setCue(on);
      }
    },
    go(glideMs) {
      let glided = false;
      for (const b of live()) glided = b.go(glideMs) || glided;
      return glided;
    },
    program() {
      let shown: OutputProgram | null = null;
      for (const b of bridges) {
        const p = b.program();
        if (p) shown = shown ? { scene: shown.scene, same: shown.same && p.same } : p;
      }
      return shown;
    },
    goScene(scene, lengthMs, whole) {
      for (const b of live()) b.goScene(scene, lengthMs, whole);
    },
    update(nowMs) {
      for (const b of bridges) b.update(nowMs);
    },
    take() {
      for (const b of bridges) b.take?.();
    },
    pushFrame: (frame, extras, params) => first.pushFrame(frame, extras, params),
    sendPower: () => first.sendPower(),
    sendEffects: (effects) => first.sendEffects(effects),
    outputStatus: () => first.outputStatus(),
  };
}
