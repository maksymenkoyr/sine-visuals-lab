import { keepRunning, setAudioSession } from "./capture.ts";
import type { CaptureHandle } from "./types.ts";

/**
 * Plays song files from this device, and lets the rest of the app listen to
 * them like to any other source. A file is read where it lies: nothing of it
 * is sent anywhere or kept.
 *
 * Two contexts, on purpose. `speakers` only plays: with nothing else in it, a
 * slow frame or the engine's worklet can't make the music crackle, and it may
 * buffer more than something that listens should. `ears` is what a
 * microphone's context is: the analysers and the engine hang off it. A
 * MediaStream joins the two, and a recorded clip gets its sound from it too.
 *
 * Here the page makes the sound itself, so it would hear a beat before the
 * room does: hardly on a laptop's own speakers, a fifth of a second on a
 * Bluetooth one. `late` holds the stream back by what the browser says the
 * speakers take, less what the picture takes (PICTURE_LAG_SEC).
 *
 * A jump (another place in the song, another song) would be heard as a drop
 * and throw the tempo off, so after one `listen()` gives a source to hear from
 * the start. `ears` stays: Safari starts a new context only inside a tap, and
 * the next song begins without one.
 */

/** What the file picker offers and a drop takes, beside anything the system itself calls audio. */
const SONG_ENDINGS = [".mp3", ".m4a", ".aac", ".wav", ".flac", ".ogg", ".oga", ".opus", ".aif", ".aiff"];
export const SONG_ACCEPT = ["audio/*", ...SONG_ENDINGS].join(",");

/** How long a sound takes from the stream to the light it moves: to the frame
 *  that has the hit about 46 ms in Chrome and 62 ms in Safari (30 kicks each),
 *  and a refresh or two of the screen. */
const PICTURE_LAG_SEC = 0.07;
const MAX_LATE_SEC = 0.5;
/** Every change of the delay skips or repeats a bit of sound, so a small one isn't worth it. */
const LATE_STEP_SEC = 0.02;

export function isSongFile(file: Pick<File, "name" | "type">): boolean {
  const name = file.name.toLowerCase();
  return file.type.startsWith("audio/") || SONG_ENDINGS.some((ending) => name.endsWith(ending));
}

export function songName(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, "").replaceAll("_", " ").trim() || fileName;
}

export interface SongState {
  name: string;
  /** Its place in the list, from 1, and the list's length. */
  at: number;
  of: number;
  playing: boolean;
  timeSec: number;
  /** 0 until the browser has read it. */
  lengthSec: number;
}

export interface SongEvents {
  /** The sound jumped: time to `listen()` again. */
  onJump(): void;
  /** Something in `state()` changed. */
  onChange(): void;
  /** The browser can't play this one, so it was left out. */
  onUnplayable(name: string): void;
  /** The music is over for good: its handle was stopped, or none of the songs is left. */
  onClose(): void;
}

export interface SongPlayer {
  state(): SongState;
  /** What the app hears from here on. Its `stop()` ends the music and lets go of the files. */
  listen(): CaptureHandle;
  /** Plays these now; what was still to come follows them. */
  add(files: readonly File[]): void;
  /** Pauses or goes on; after the last song it starts over with the first. */
  toggle(): void;
  seek(sec: number): void;
  next(): void;
}

/** Call inside the tap or drop that brought the files, or the browser may keep
 *  them silent until `toggle()` is. Resolves once a song can be heard; rejects
 *  when the browser can play none. */
export async function openSongs(files: readonly File[], on: SongEvents): Promise<SongPlayer> {
  const audio = new Audio();
  const speakers = new AudioContext({ latencyHint: "playback" });
  const ears = new AudioContext({ latencyHint: "interactive" });
  const letGo = [keepRunning(speakers), keepRunning(ears)];
  const song = speakers.createMediaElementSource(audio);
  const late = speakers.createDelay(MAX_LATE_SEC);
  const out = speakers.createMediaStreamDestination();
  song.connect(speakers.destination);
  song.connect(late).connect(out);

  const list = [...files];
  let at = 0;
  let url = "";
  let ear: AudioNode | null = null;
  let closed = false;

  // Refused without a tap, or overtaken by the next song: the bar's Play button is the way on.
  const play = (): void => void audio.play().catch(on.onChange);

  function start(i: number): void {
    at = i;
    URL.revokeObjectURL(url);
    url = URL.createObjectURL(list[i]!);
    audio.src = url;
    setAudioSession("playback");
    play();
    on.onChange();
  }

  function go(i: number): void {
    start(i);
    on.onJump();
  }

  function holdBack(): void {
    const sec = Math.min(MAX_LATE_SEC, Math.max(0, (speakers.outputLatency || 0) - PICTURE_LAG_SEC));
    if (Math.abs(sec - late.delayTime.value) > LATE_STEP_SEC) late.delayTime.value = sec;
  }

  function close(): void {
    if (closed) return;
    closed = true;
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    URL.revokeObjectURL(url);
    for (const stopNudging of letGo) stopNudging();
    for (const track of out.stream.getTracks()) track.stop();
    void speakers.close();
    void ears.close();
    setAudioSession("auto");
    on.onClose();
  }

  const player: SongPlayer = {
    state: () => ({
      name: songName(list[at]!.name),
      at: at + 1,
      of: list.length,
      playing: !audio.paused && !audio.ended && !audio.error,
      timeSec: audio.currentTime,
      lengthSec: Number.isFinite(audio.duration) ? audio.duration : 0,
    }),
    listen() {
      ear?.disconnect();
      const sourceNode = ears.createMediaStreamSource(out.stream);
      ear = sourceNode;
      return { kind: "file", context: ears, sourceNode, stream: out.stream, stop: close };
    },
    add(more) {
      list.splice(at + 1, 0, ...more);
      go(at + 1);
    },
    toggle() {
      if (audio.ended || audio.error) go(0);
      else if (audio.paused) play();
      else audio.pause();
    },
    seek(sec) {
      const over = audio.ended;
      audio.currentTime = sec;
      if (over) play();
    },
    next() {
      if (at + 1 < list.length) go(at + 1);
    },
  };

  for (const type of ["play", "pause", "playing", "durationchange", "timeupdate"]) audio.addEventListener(type, on.onChange);
  audio.addEventListener("timeupdate", holdBack);
  audio.addEventListener("seeked", on.onJump);
  audio.addEventListener("ended", () => {
    if (at + 1 < list.length) go(at + 1);
    else on.onChange();
  });
  return new Promise((resolve, reject) => {
    audio.addEventListener("loadeddata", () => resolve(player), { once: true });
    audio.addEventListener("error", () => {
      if (closed) return;
      const [bad] = list.splice(at, 1);
      const name = songName(bad!.name);
      on.onUnplayable(name);
      if (list.length === 0) {
        close();
        // The way a pulled cable or an ended share says it (app.ts's attachCapture); stop() alone doesn't.
        for (const track of out.stream.getTracks()) track.dispatchEvent(new Event("ended"));
        reject(new Error(`This browser can't play ${name}`));
      } else if (at < list.length) go(at);
      else {
        at = list.length - 1;
        on.onChange();
      }
    });
    start(0);
  });
}
