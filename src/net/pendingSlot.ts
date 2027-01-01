/**
 * The socket an unpaired TV holds while it shows its pairing QR.
 *
 * The slot is a throwaway room (`newRoomCode`, as a laptop's room gets its code)
 * that never gets claimed: the TV sits in it as a plain keyless renderer and
 * listens for exactly one thing, the `adopt` message the room relays when a
 * phone POSTs to the slot (src/net/adopt.ts is the phone's half,
 * server/worker.ts has the route). The slot's code is printed on the TV, so
 * anyone can sit in it too, and the adopt carries the room key: the TV joins
 * presenting the nonce its QR carries (the `adopt` query value), and the room
 * delivers an adopt only to sockets that presented the nonce it names
 * (server/roomRules.ts `adoptTag`). Whether the message is for this TV is still
 * the caller's check (src/tv.ts); this class only turns socket text into a
 * parsed AdoptMessage.
 *
 * Deliberately smaller than a room connection (room.ts): no clock sync and no
 * pings, because nothing here is timed and the slot carries no frames; text
 * only, so anything binary is ignored. It does redial after a drop, by the same
 * rules as a room connection (redial.ts), since a TV left on its QR screen for an
 * evening will lose the socket at some point. An adopt that lands while it is
 * redialling is lost; the phone is told "no screen" and scans again.
 *
 * A terminal close (the slot code was claimed by someone else's laptop between
 * minting and joining) is reported through `onDenied` instead of retried: the
 * caller swaps in a fresh slot. `onLink` tells it whether a scan would get
 * through at all, so the screen can say so.
 */

import { roomWsUrl } from "./room.ts";
import { parseAdoptMessage, type AdoptMessage } from "./roomMessages.ts";
import { isTerminalClose } from "./reconnect.ts";
import { serverOffUntil } from "./allowance.ts";
import { WORKER_ORIGIN } from "./config.ts";
import { Redial } from "./redial.ts";

/** `off`: the server answers nobody until then (epoch ms). */
export type SlotLink = { kind: "open" } | { kind: "lost" } | { kind: "off"; until: number };

export interface SlotHandlers {
  onAdopt: (m: AdoptMessage) => void;
  onDenied?: () => void;
  onLink?: (link: SlotLink) => void;
}

export class PendingSlot {
  private ws: WebSocket | null = null;
  private closed = false;
  private readonly redial = new Redial({
    dial: () => this.connect(),
    offUntil: () => serverOffUntil(WORKER_ORIGIN, this.code),
    onOff: (until) => this.on.onLink?.({ kind: "off", until }),
  });

  constructor(
    private readonly code: string,
    private readonly deviceId: string,
    /** The nonce in the TV's QR; see the header. */
    private readonly nonce: string,
    private readonly on: SlotHandlers,
  ) {
    this.connect();
  }

  close(): void {
    this.closed = true;
    this.redial.stop();
    const ws = this.ws;
    this.ws = null;
    try {
      ws?.close();
    } catch {
      // Already gone.
    }
  }

  private connect(): void {
    if (this.closed) return;
    let ws: WebSocket;
    try {
      ws = new WebSocket(roomWsUrl(this.code, "renderer", this.deviceId, { adopt: this.nonce }));
    } catch {
      this.lost(false);
      return;
    }
    this.ws = ws;
    let opened = false;
    // Every handler ignores a socket that is no longer `this.ws`, so a late
    // event from one we closed cannot start a second retry loop.
    ws.addEventListener("open", () => {
      if (this.ws !== ws) return;
      opened = true;
      this.redial.opened();
      this.on.onLink?.({ kind: "open" });
    });
    ws.addEventListener("message", (e: MessageEvent) => {
      if (this.ws !== ws || typeof e.data !== "string") return;
      const m = parseAdoptMessage(e.data);
      if (m) this.on.onAdopt(m);
    });
    ws.addEventListener("close", (e: CloseEvent) => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (isTerminalClose(e.code)) {
        this.closed = true;
        this.on.onDenied?.();
        return;
      }
      this.lost(opened);
    });
  }

  private lost(hadOpened: boolean): void {
    if (this.closed) return;
    // A drop is no news yet: the first redial usually gets through.
    if (!hadOpened) this.on.onLink?.({ kind: "lost" });
    this.redial.schedule(hadOpened);
  }
}
