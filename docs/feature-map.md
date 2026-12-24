# Feature map

Every feature a visitor can meet, arranged as a tree by where they meet it,
and marked by how much it matters. [Architecture](architecture.md) is the
other half: how the code behind these features hangs together. This note
answers "what is there, and what is it worth", so it names each feature's
owning file and leaves the how to that file's header.

## How importance is marked

Each feature carries one mark:

| Mark | Tier | Means |
|---|---|---|
| ●●● | Core | Every visit goes through it. Without it there is no product. |
| ●●○ | Key | What makes one of the two audiences say yes. |
| ●○○ | Depth | For people who open the panel and tweak. |
| ○○○ | Under the hood | Readouts, diagnostics and plumbing a visitor never asks for. |

Two things decide the mark. Where the site measures it (scenes and audio
sources only, see Measured below), the numbers decide. Everywhere
else the mark is a judgement against the two audiences:

- **Hosts**: home-party hosts who want a nice vibe with no effort. "Just turn
  it on." A TV or a second monitor is a bonus, not the pitch.
- **DJs**: small DJs and artists who want their set to look good and be
  remembered, with no budget or crew for visuals.

A judged mark is a claim to test, not a finding. Change it when a measurement
says otherwise.

## The map

```mermaid
flowchart LR
  app(["Sine Visuals Lab"])

  app --> gallery["Gallery"]
  app --> view["Scene view"]
  app --> out["Other screens"]
  app --> engine["Engine"]

  gallery --> big["The big card"]
  gallery --> featured["Recommended"]
  gallery --> drafts["Draft scenes"]

  view --> start["Start: mic, screen audio or a song"]
  view --> picture["The picture"]
  view --> corner["Corner controls"]
  view --> panel["Controls panel"]

  picture --> crossfade["Crossfades"]
  corner --> fs["Fullscreen"]
  corner --> sceneList["Scene list"]
  corner --> fx["Held effects"]
  corner --> rec["Record a clip"]

  panel --> soundIn["Sound in: Input, Bands, meters"]
  panel --> look["Look: Master, Scene, Looks, Palette"]
  panel --> wires["Wires: signal to setting"]
  panel --> power["Machine: Power, Output"]
  panel --> show["Show: Set pads + Autopilot, Overlay, MIDI"]

  out --> popout["Pop-out output + Cue/Play"]
  out --> room["Room: phone + TV"]

  engine --> analysis["Audio analysis + tempo"]
  engine --> auto["Auto"]
  engine --> governor["Quality governor"]

  classDef core fill:#1f6fb2,stroke:#1f6fb2,color:#ffffff
  classDef key fill:#59bbfb,stroke:#2b8fd4,color:#08243a
  classDef depth fill:#cfe9fc,stroke:#8cc6ef,color:#08243a
  classDef hood fill:#eef1f4,stroke:#b9c2cb,color:#3a4652

  class app,gallery,view,start,picture,big,featured,fs,analysis,auto core
  class drafts,out,popout,room,crossfade,fx,rec,corner,show,sceneList key
  class panel,soundIn,look,wires depth
  class engine,power,governor hood
```

Darker means more important.

## The tree

### Gallery

- ●●● **Gallery** — the first screen: one big card, then rows of scenes that
  scroll sideways. A tile plays a synthetic demo feed under the pointer until
  live audio starts · `src/ui/gallery.ts`, and which scene goes where:
  `src/ui/homeRows.ts`
  - ●●● **The big card** — the newest scene, or for somebody who comes back
    the news of the last release · `src/ui/homePicks.ts`
  - ●●● **Recommended** — a few scenes picked by hand, each with a line that
    says what it is · `RECOMMENDED` in `src/ui/homePicks.ts`
  - ●●○ **New, More scenes, In development** — the rest, newest first, each
    scene once; an empty row isn't there · `sceneStage` (each scene's own
    `gallery.stage`, `src/render/scenes/sceneModules.ts`)
  - ●●○ **Draft scenes** — rougher scenes, greyed out behind the gallery's
    draft toggle. Measured: more than half of all scene views land on drafts
    or scenes in development · `DRAFT_SCENE_IDS`
  - ●○○ **Source picker** — Mic, Screen or a song file, chosen before a scene
    opens · `src/audio/sourcePref.ts`
  - ●○○ **Keep it on the home screen** — a phone that comes back is offered it
    once; there it opens without the browser's bars · `src/ui/homeScreen.ts`
  - ○○○ **Version label and channel badge** — Stable or Insiders, links to the
    version history · `src/version.ts`

### Scene view

- ●●● **Start: mic, screen audio or a song** — the start prompt opens the mic,
  a song file, or on a desktop a shared tab's or screen's audio ·
  `src/audio/capture.ts`
  - ●○○ **Input device** — which input "mic" means, e.g. a USB interface fed
    from a DJ mixer · `src/audio/inputDevice.ts`
  - ●●○ **Song file** — plays songs from this device, picked or dropped
    anywhere on the page, with a bar to pause, jump and skip; no permission to
    give and no room noise · `src/audio/fileSource.ts`, `src/ui/songBar.ts`
  - ●●○ **A phone's first minute** — a start screen with the flash warning, the
    microphone, a song file or the demo; then a bar that shows it hears the
    music, or names what is in the way (too quiet, too loud, a hum, no sound);
    the picture fills the screen · `src/ui/firstMinute.ts`
  - ●●○ **A refused microphone** — one line on how to allow it again in the
    browser at hand, on a phone and on a laptop · `src/audio/micHelp.ts`
- ●●● **The picture** — the scene itself, drawn on live audio ·
  `src/render/sceneHost.ts`
  - ●●○ **Crossfades** — a scene change blends old into new, or cuts, starting
    on a beat; Cut or Fade and the Length are picked at the foot of the scene
    list · `src/render/crossfade.ts`, `src/render/sceneTransition.ts`
  - ●○○ **Pro options** — scene options locked until a Pro subscription exists;
    playable only in a dev build · `src/render/pro.ts`
- ●●○ **Corner controls**
  - ●●● **Fullscreen** — the chrome fades away while the picture plays ·
    `src/ui/fullscreen.ts`
  - ●●○ **Held effects** — effects that are on only while a key or button is
    held, from the bar at the bottom. For DJs · `src/ui/effectControls.ts`,
    the list is `EFFECTS` in `src/render/heldEffects.ts`
  - ●●○ **Record a clip** — saves the picture with its sound, cropped for a
    phone or a square post. For DJs, and for our own promos ·
    `src/ui/recordControls.ts`, `src/ui/clipRecorder.ts`
  - ●●○ **Scene list** — the scene's name in the top-left row opens every
    scene, to switch without going back to the gallery. For DJs ·
    `src/ui/scenePicker.ts`
  - ●○○ **Back to gallery, Stop, Room badge** — the top-left row ·
    `src/app.ts`
  - ○○○ **Wake lock** — keeps the screen on while a scene plays ·
    `src/ui/wakeLock.ts`
- ●○○ **Controls panel** — the left column, opened with the gear or S ·
  `src/ui/deviceMenu.ts`
  - ●○○ **Typed values** — click any slider's number and type one in place;
    a scene setting can go past its slider, which stretches to fit, marked ⚠ ·
    `src/ui/typedValue.ts`, `src/render/customValues.ts`
  - ●○○ **Sound in**
    - ●○○ **Input card** — Source and device; nothing else about the sound
      is a setting · `src/ui/deviceMenu.ts`
    - ○○○ **Meters: Sound, Stems, Hits, Beat, Song** — live readouts of
      what the analysis hears; each row's jack is a signal you can wire.
      Sound is a thin spectrum over Level, Bass, Mid, Treble
      and a row for each band you click on the spectrum (or wire), then
      the Hits roll: Any, an instrument track for each of the song layer's
      hits with its level as the track's floor (two jacks, and a dashed
      firing line on the device that hears the music), and Onset surge;
      Stems holds Lead and Keys; Song holds Playing, Section, a Drop track
      like an instrument's on the Hits roll (the drop level as its floor, two
      jacks, a dashed firing line every device shows) and the dials ·
      `src/ui/audioMeters.ts`, the dials are `MUSIC_DIALS`
    - ○○○ **Heat history** — the last meter card, folded by default: one
      strip per wired setting and per signal, second by second · `src/ui/audioMeters.ts`
      - ●○○ **Tap tempo** — tap Ctrl or the Beat card's Tap to set the
        tracker's BPM. For DJs · `src/render/tapTempo.ts`
  - ●○○ **Look**
    - ●○○ **Master card** — Scale, Expansion and its shape for the whole
      scene, its Finish (a soft glow, grain and darker edges over the
      picture), and Auto for everything · `src/ui/leashGauge.ts`,
      `src/render/pictureStage.ts`
    - ●○○ **Scene card** — the scene's own settings, each with Auto and
      Reset, plus any custom widget the scene declares ·
      `src/render/sceneSettings.ts`, `src/ui/widgets/registry.ts`
    - ●●○ **Looks card** — save the current settings as a named Look, apply
      it, or share it as a code. For both audiences: a host applies a Look
      someone else made · `src/ui/looksCard.ts`, `src/render/sceneLooks.ts`
    - ●●○ **Palette card** — the colour scheme, from `PALETTES`. The
      cheapest change that makes a scene feel new · `src/render/palette.ts`
  - ●○○ **Wires** — an input node's jack wired to an animation node's port, so
    the setting follows the sound. Words in [Vocabulary](vocabulary.md) ·
    `src/render/drives.ts`, `src/ui/cableLayer.ts`,
    `src/ui/driveSources.ts`
  - ●●○ **Show** — cards for playing a set live
    - ●●○ **Set card** — pads of Looks from any scene, fired by click or
      the number keys. For DJs · `src/ui/setCard.ts`,
      `src/render/sceneSet.ts`
      - ●●○ **Autopilot** — changes the scene by itself when the song
        changes: a cut on a drop, a slow fade into a breakdown. For hosts:
        one switch, nothing to set up first ·
        `src/render/matchAutopilot.ts`, `src/audio/songChange.ts`
        - ●○○ **Plays pads** — or it fires the pads every few bars, in order
          or shuffled. For DJs · `src/render/setAutopilot.ts`
    - ●●○ **Overlay card** — a line of text and a logo over the visuals, on
      this screen, the pop-out and a paired TV. A DJ's name on the screen ·
      `src/ui/overlayCard.ts`, `src/render/overlayLayout.ts`
    - ●○○ **MIDI card** — connect a controller, learn knobs onto sliders
      and pads onto keys. Hidden where the browser has no Web MIDI. For DJs
      who own a controller · `src/ui/midiCard.ts`, `src/ui/midiInput.ts`
  - ○○○ **Machine**
    - ○○○ **Power card** — Quality, Energy saving, Panel blur, and live load
      readouts. Titled Preview while an output window is open ·
      `src/ui/powerCard.ts`
    - ○○○ **Output card** — the pop-out window's own Quality and Resolution ·
      `src/render/outputPower.ts`
  - ●○○ **Keys list, keycaps and tooltips** — every shortcut, from
    `SHORTCUTS`; hold Shift to see the keycaps · `src/ui/keyHints.ts`,
    `src/ui/tooltip.ts`

### Other screens

- ●●○ **Pop-out output** — a chrome-free second window for a projector or a
  second monitor. For DJs · `src/output.ts`, `src/net/outputSync.ts`
  - ●○○ **Projector grade** — Black floor, Midtones and Colour on the Output
    card, for a cheap projector's grey blacks and washed-out colour ·
    `src/render/pictureGrade.ts`, `src/ui/powerCard.ts`
  - ●●○ **Cue and Play** — hold Cue to try a change on the output, Play to
    send it; hold Play to glide · `src/ui/outputControls.ts`,
    `src/ui/outputKeys.ts`
- ●●○ **Room** — devices that share one look over the network ·
  `src/ui/roomView.ts`, `server/roomCore.ts`
  - ●●○ **Phone as controller** — scan the laptop's QR: the phone or iPad
    opens on the room's picture, full screen, and a tap brings up the whole
    panel.
    Measured: a few sessions a month · `src/net/room.ts`, `src/app.ts`
    (`handheldScreen`)
  - ●●○ **TV** — a screen that draws the room's picture, paired by its own QR
    or a typed code. For hosts, as the bonus · `src/tv.ts`
  - ○○○ **Ears and screen per device** — whether a device listens itself or
    follows another's sound, and whether it shows Main or its own scene ·
    `src/net/ears.ts`, `server/roomDevices.ts`
- ●○○ **Look share codes and scene links** — a Look or a scene travels as a
  link · `src/render/sceneLooks.ts`, `src/router.ts`

### Engine

Nothing here has a button, but the Core features stand on it.

- ●●● **Audio analysis** — bands, levels, hits, all normalised to the room's
  own loudness · `src/audio/features.ts`, `src/audio/engine/`
- ●●● **Tempo and beat** — the tracker, beat clock and metronome that put
  motion on the beat · `src/audio/engine/tempo.ts`,
  `src/audio/engine/clock.ts`, `src/render/metronome.ts`
- ●●● **Auto** — every setting resolves from the music unless someone pinned
  it. This is what makes "just turn it on" true · `src/render/autoTune.ts`,
  `src/render/musicProfile.ts`
- ○○○ **Quality governor** — steps quality down under sustained load so the
  frame rate holds · `src/render/governor.ts`
- ○○○ **Usage beacon** — counts scenes run on live audio, nothing else ·
  `src/net/usage.ts`, `server/usage.ts`

## Measured 2026-10-05

From `npm run usage`: the last 30 days, visitors only (the owner's `?me=1`
browsers left out). 71 sessions and 346 scene views. One day, 2026-10-01,
holds 37 of the sessions, so the sample is small and lumpy.

**How people start** (sessions):

| Source | Device | Sessions |
|---|---|---|
| mic | desktop | 37 |
| mic | mobile | 18 |
| screen audio | desktop | 12 |
| phone in a room | mobile | 4 |

**Scene views** (featured scenes marked ★):

| Scene | Views | Sessions opened on it |
|---|---|---|
| caustics ★ | 61 | 20 |
| chladni ★ | 40 | 14 |
| physarum2 ★ | 26 | 12 |
| sky ★ | 23 | 6 |
| fluid | 16 | 1 |
| storm | 16 | 3 |
| slats | 16 | 3 |
| cymatics | 13 | 4 |
| ink | 12 | 0 |
| dancers | 11 | 0 |
| silk | 10 | 1 |
| kaleidoscope | 10 | 0 |
| gates | 9 | 1 |
| ambience | 8 | 1 |
| ferrofluid | 8 | 0 |
| moire | 7 | 0 |
| petri | 7 | 1 |
| tessera | 6 | 0 |
| powder | 6 | 0 |
| shards | 6 | 0 |
| spectrum | 6 | 0 |
| moire2 | 6 | 1 |
| physarum | 5 | 1 |
| crystal | 5 | 1 |
| particles | 4 | 0 |
| tunnel | 4 | 1 |
| mesh | 3 | 0 |
| riso | 2 | 0 |

What it says:

- **The mic is the way in.** 55 of 71 sessions started on a mic, and 22
  were on a phone. The start flow on a phone is Core, not an afterthought.
- **People browse.** About five scene views per session. The four featured
  scenes open 52 of the 71 sessions and are the top four by views.
- **Drafts are used.** 196 of the 346 views are draft scenes, so the draft
  toggle is a Key feature, not a hiding place.
- **Rooms are rare.** Only 4 sessions came from a phone in a room. That fits
  "a TV is a bonus".

What it can't say: whether anyone opens the panel, pops out an output,
records, holds an effect, fires a pad or Autopilot, saves a Look, changes
the palette or pairs a TV. The beacon (`src/net/usage.ts`) only reports
scenes run on live audio. Every mark on those features is judged. To measure them, the beacon would need
more anonymous event kinds, which `PRIVACY.md` would then have to describe.

## Keeping this note current

- When a feature lands, moves or goes, edit its line in the tree and its
  box in the map in the same PR.
- Marks change only with a reason: a measurement, or a change in who the
  audiences are. Say which in the PR.
- The Measured section is a dated snapshot. Re-run `npm run usage` and
  rewrite it whole; don't patch single numbers.
