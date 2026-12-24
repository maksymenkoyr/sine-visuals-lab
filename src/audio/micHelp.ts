import { isIOS, isSafari, type BrowserEnv } from "../net/deviceKind.ts";
import type { MicPermission } from "./sourcePref.ts";

/**
 * What to tell a visitor whose browser gave this page no microphone: what is in
 * the way, and the one thing to do about it in the browser they are in. Shown
 * where a source is picked: ui/firstMinute.ts, index.html's #audioPrompt, the
 * gallery's error line.
 *
 * Only one way is named per browser, with the words on its own buttons, looked
 * up on 23 December 2026 in the makers' help pages. Those say little about
 * Firefox and Samsung Internet on Android, which get Chrome's, and nothing about
 * the smaller browsers on iOS, which get the switch iOS itself has for each app.
 *
 * A second tap is worth trying first wherever the browser didn't store the no:
 * Safari asks again inside every tap, even right after "Don't Allow" (WebKit's
 * UserMediaPermissionRequestManagerProxy::getRequestAction), and so does any
 * browser whose question was closed without an answer.
 */

/** What an app that opens links in a browser of its own leaves in the user agent, and the app's name. */
const APP_BROWSERS: readonly (readonly [RegExp, string])[] = [
  [/Instagram/, "Instagram"],
  [/FBAN|FBAV|FB_IAB/, "Facebook"],
  [/musical_ly|BytedanceWebview|TikTok/i, "TikTok"],
  [/Snapchat/, "Snapchat"],
];

/** The app whose own browser this is, if it is one. */
export function appBrowser({ userAgent }: BrowserEnv): string | undefined {
  return APP_BROWSERS.find(([words]) => words.test(userAgent))?.[1];
}

const onMacSafari = (who: BrowserEnv): boolean => isSafari(who) && !isIOS(who);

/** The way to the site's own microphone switch, as the end of a sentence. */
function micSwitch(who: BrowserEnv): string {
  const ua = who.userAgent;
  if (isIOS(who)) {
    if (isSafari(who)) return "tap the button beside the address → Website Settings → Microphone → Allow";
    if (/CriOS/.test(ua)) return "tap the microphone in the address bar, or allow it in the Settings app → Apps → Chrome";
    return "allow it in the Settings app → Apps → this browser, or open this page in Safari";
  }
  if (/Android/.test(ua)) return "tap the icon left of the address → Permissions → Microphone → Allow";
  if (/Firefox/.test(ua)) return "click the crossed-out microphone beside the address, remove the block and reload the page";
  if (onMacSafari(who)) return "in the menu bar, Safari → Settings for This Website → Microphone → Allow";
  return "click the icon left of the address and switch the microphone on";
}

const sentence = (text: string): string => `${text[0]!.toUpperCase()}${text.slice(1)}.`;

/** Why there is no microphone. `permission` is what the browser says after the refusal, where it tells. */
export function micProblem(err: unknown, permission: MicPermission, who: BrowserEnv): string {
  const { name, message } = err instanceof Error ? err : { name: "", message: String(err) };
  const realBrowser = isIOS(who) ? "Safari" : "Chrome";
  // There is no navigator.mediaDevices to ask.
  if (name === "TypeError") return `This browser can't use a microphone. Open this page in ${realBrowser}, or play a song file.`;
  if (name === "NotFoundError") return "No microphone found on this device. Plug one in, or play a song file.";
  if (name === "NotReadableError" || name === "AbortError") return "Another app or a call has the microphone. Close it and try again.";
  if (name !== "NotAllowedError") return `The microphone didn't open: ${message}`;
  // Chrome says only in the message that the no came from the phone's or computer's own settings.
  if (/system/i.test(message)) {
    return "This device keeps the microphone from the browser. Allow it in the device's settings, under the browser's permissions.";
  }
  const app = appBrowser(who);
  if (permission === "denied" && !app && !isIOS(who) && !onMacSafari(who)) return `The microphone is blocked for this page. ${sentence(micSwitch(who))}`;
  const otherwise = app
    ? `If ${app} doesn't ask, its own browser can't listen: tap ⋯ and open this page in ${realBrowser}.`
    : `If it doesn't ask: ${micSwitch(who)}.`;
  return `The browser needs your yes to listen. Tap again and choose Allow. ${otherwise}`;
}
