# Video house style

The calls that apply to every promo video of the app, however it is made. `tools/promo/` records the
app for one: `capture.mjs` films it reacting to a song, `shots/stills.mjs` takes pictures.

## Who watches

Two audiences (the user, 2026-10-05): **small DJs and artists** who want their party or concert to
look good and be remembered but have no budget or crew for visuals; and **home-party hosts** who want
a good vibe with no effort, where a TV or a few monitors is a bonus, not the pitch. Speak in their
situation and their words, never the panel's names.

## Working with the user

- Every step that needs a choice ends on the user's explicit answer. A pleased reply ("oh yeah baby")
  is approval of an idea, not a pick: ask which one.
- A proposal, list or plan table goes in a message of its own, never next to a question tool, which
  hides it ("I didn't see any list"). Then ask in at most five plain lines.
- Change only what was asked, narrowly. A round that added shots nobody asked for was "further from
  what I wanted". "Same X but …" keeps X's look and changes only the named behaviour.
- Judge a look change on frames side by side with the previous round, not by numbers.
- Record each new call that holds for every video here, dated, with what it replaced.

## Type

The system font (SF Pro on the Mac), sentence case. Never the app's Chakra Petch or Share Tech Mono
("I hate it").

## Time and sound

- Every cut lands on a beat of the song. One-beat cuts were "too dynamic" wherever they
  were tried.
- Nothing fades out, picture or music, unless the user asks for the fade. The music plays at
  full level to the last frame and the video stops on a bar line.

## Placement

In 9:16, text sits where it covers no action. Stories covers the top and bottom of the frame with its
own UI, so in a 1080×1920 video for Stories, captions stay between 250 and 1530 px from the top.

## Footage

- Film the live Stable site: every video shows what a visitor gets today. The release must be live
  before recording.
- Scenes hear the song itself through the fake mic, never the synthetic feed (on that feed Chladni
  held one figure and Physarum barely pulsed: "flat, low sync to the music"). Panel takes may use the
  synthetic feed.
- One capture at a time, on the user's Mac (Metal GPU), never CI. Another job's encode makes takes
  stutter: wait for it rather than keep a choppy take.
- Check every take before using it: the frame rate and longest gap `capture.mjs` prints, and a few
  tiled frames, because a reworked panel can make a take silently do nothing.
- No macOS "show mouse clicks" markers ("too ugly").

## Second screens

The pop-out window and a Room TV are drawn as devices: a laptop with its Cue (Space) and Play
(Option) keys lit while pressed, over the second screen, whose frame glows orange during Cue and
flashes green on Play. Cue is a peek: it shows only while Space is held (`src/ui/outputKeys.ts`).
Whether a video shows pairing a TV is that video's call.

## Content

- Never a paid scene, never a scene Stable's `sceneStage` doesn't call released (a draft or one
  in development), never internal work.
- What changed comes from PR bodies, not titles: the best changes hide in bodies, and the user caught
  missed lines twice ("I'm pretty sure something was missed"). Check each claim against the release's
  final state, since a later PR may undo it.

## Songs

The user's songs are usually commercial. Say once that posting needs their rights, offer a silent
master and a cue sheet for adding licensed music in the platform's editor, and never commit songs,
takes, clips or recordings.

## Delivery

Hand over the master, a smaller share copy, a silent copy and a cue sheet (what plays when, with the
song and its time). Send a small preview, since the master is usually too big to send. Give the
path, the length and what was reused or is a stand-in. Post nothing.
