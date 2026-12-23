/**
 * When a room socket is dialled again after it drops: one of these per
 * connection (room.ts, pendingSlot.ts).
 *
 * The ordinary wait is the backoff in reconnect.ts. A dial that never opened
 * may instead mean the server is off for the rest of the day (allowance.ts), so
 * after one of those the server is asked, at most every ASK_EVERY_MS, before
 * the wait is chosen. If it is off, `onOff` hears until when and nothing is
 * dialled before then: otherwise every open page would dial four times a minute
 * all day.
 */

import { runAt } from "./allowance.ts";
import { reconnectDelayMs } from "./reconnect.ts";

const ASK_EVERY_MS = 60_000;

export interface RedialOptions {
  dial: () => void;
  /** When the server answers again, or null if it isn't off (allowance.ts `serverOffUntil`). */
  offUntil: () => Promise<number | null>;
  onOff: (until: number) => void;
}

export class Redial {
  private attempt = 0;
  private askedAt = Number.NEGATIVE_INFINITY;
  /** Calls off whatever is pending: the wait, or the question before it. */
  private cancel: (() => void) | null = null;

  constructor(private readonly o: RedialOptions) {}

  /** A socket opened, so the next drop starts the backoff over. */
  opened(): void {
    this.attempt = 0;
  }

  /** A socket is gone; `hadOpened` tells a drop from a refused dial. Does nothing while a dial is already due. */
  schedule(hadOpened: boolean): void {
    if (this.cancel) return;
    if (hadOpened || Date.now() - this.askedAt < ASK_EVERY_MS) this.waitBackoff();
    else void this.ask();
  }

  stop(): void {
    this.cancel?.();
    this.cancel = null;
  }

  private waitBackoff(): void {
    const timer = setTimeout(() => this.dial(), reconnectDelayMs(this.attempt++));
    this.cancel = () => clearTimeout(timer);
  }

  private async ask(): Promise<void> {
    this.askedAt = Date.now();
    let current = true;
    this.cancel = () => {
      current = false;
    };
    const until = await this.o.offUntil();
    if (!current) return;
    if (until === null) {
      this.waitBackoff();
      return;
    }
    this.cancel = runAt(until, () => this.dial());
    this.o.onOff(until);
  }

  private dial(): void {
    this.cancel = null;
    this.o.dial();
  }
}
