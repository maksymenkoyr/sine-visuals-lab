# Vocabulary

The words the controls panel uses for making a scene react to the sound. Every
user-facing string about this — labels, hints, tooltips, aria text, summaries —
uses these words and only these. The code keeps its own older names (the
right-hand column), so this note is the translation table between the two.

The model in one line: **an input node's jack → a wire (with its modifier) → an animation node's port.**

The panel reads in two columns: **input nodes** on the left (the meters hold
them) and **animation nodes** on the right (a scene's reactive settings). The
wires run between them, and each wire carries its own **modifier**, the stage
that reshapes an input node's value on its way to that one setting.

## Nouns

| Say | Means | Don't say | In code |
|---|---|---|---|
| **input node** | A live value measured from the sound or the tempo tracker: Kick, Treble level, Tempo lock, Beat wave. Its panel label comes from `driveSourceLabel` (`src/ui/driveSources.ts`); one input, one name, the same on its row, its wire and its pill. | signal, meter, source, input | `SignalId`, `DriveSourceChoice` |
| **hit** / **level** | The two kinds of input node. A **hit** fires once per sound, such as Kick or Hats, and its monitor is a track of **notes**; an instrument's hit has its level beside it as a second input node (Kick level), drawn as the floor of that track. A **level** moves all the time, such as Treble level or Lead, and its monitor is a line graph. A hit's wire adds **Height**: **Fixed** (every hit full height) or **Graded** (as tall as the hit), where the hit has a size. Both take a modifier. "+ Add by name" lists them under **Hits** and **Levels**. | event, trigger, signal (for a level), edge | `kind: "edge"` / `"level"` in `src/render/signals.ts`; `HitHeight` (`src/render/gateWindow.ts`); `DRIVE_ADD_GROUPS` (`src/ui/driveSources.ts`) |
| **jack** | The ring on an input node's row, in the meters. An input node goes *out* of its jack. | output, socket | `src/ui/jack.ts` |
| **animation node** | A scene setting that can follow input nodes. Shorten to **setting** once the sentence has said which one. | reactive setting, driver, drive row, patched setting, destination | a `SceneSetting` with a `drive` |
| **port** | The ring at the left of an animation node's row. Wires end here; clicking it pins the setting. | input port, jack | the row's `port` button (`buildDriveRow`) |
| **wire** | One connection from an input node's jack to a setting's port. In the wire panel each wire is one line, named after its input node. | cable, source, patch, link | one `DriveSource` in a `DrivePatch`'s `sources`; drawn by `src/ui/cableLayer.ts` |
| **wire panel** | Opens under a pinned setting. Lists its wires, how they mix, and its graph. Headed **Wires**. | patch panel, Receives | `buildPatchPanel` |
| **modifier** | A wire's own Window, Smoothness, Length and Invert (the setting falls as the input rises). In the wide layout they open, with the wire's Height and weight, from the wire's knot on its cable (a click on the knot, `src/ui/cableKnots.ts`; also from the summary chip on the wire's line); in the stacked layout and Solo they show under the wire's line in the wire panel, after its Height. It belongs to that one wire: two settings on the same input node each have their own, and unplugging the wire drops it. A wire's modifier starts off and reads exactly what the plain wire reads. Named after the word other tools use (Notch's modifiers, Bitwig's modulators). | shaping node, filter, effect, processor, sound-transforming node | `DriveSource.mod`, `WireMod` (`src/render/wireMod.ts`), `src/ui/wireModControls.ts`, `src/ui/cableKnots.ts` |
| **heat** | How hot an animation node, a wire or an input node runs: how much of its range it swung over the meter span, hotter on loud music and colder on quiet music. Shown as a thin strip under a setting's graph and under an input node's monitor, in the Heat history card, as a dot after a wire's name, and as a glow under the **heat lens** (L, or the HEAT chip); colder = barely moves, hotter = big moves on loud music. | activity, temperature | `src/ui/heat.ts` |
| **built-in** | What a scene does with a setting before anything is wired: its own reaction, written by the scene. Summaries read "Built-in: …". | scene mix, scene default (for the reaction itself) | the `"scene"` `DriveSetting`; text from `drive.sceneLabel` |
| **mix** | How a setting's wires combine — one of `MIX_OPTIONS` (`src/ui/deviceMenu.ts`). Reserved for this; never reuse it for the built-in reaction. | combine, blend mode | `DriveMix` |
| **reaction** | What a setting that acts once per hit does on each hit: a burst, a jump, a cut. Its graph draws a dot per reaction. The **Reaction** row under the graph picks **Flat** (every reaction full size) or **Sized** (as big as its hit stood out); a setting whose reaction has no size shows Sized greyed out. | trigger, event, fire | `SceneSetting.drive.hit`, `HitReadout` (`src/render/standout.ts`) |
| **condition** | Under the gate mix ("Only when"), a wire whose input node opens the gate rather than moving the setting. The others **play**. | gate source, trigger | `DriveSource.when` |
| **Shortest** / **Longest** / **Sink** / **On the beat** | Four rows right under the line of a setting that does one thing each time its wire climbs up through that line, such as Alien's Dance cut: **Shortest** is the least time between two reactions, **Longest** the most (it reacts by itself then), **Sink** how far the line drops between the two, and **On the beat** whether the reaction at Longest waits for a beat. They belong to the setting's own wire settings, not to the scene's sliders, and Reset to scene default puts them back. | cut slider, timer, trigger, wait | `SceneSetting.drive.trigger`, `src/render/lineTrigger.ts`, `getDriveTrigger` (`src/render/driveStore.ts`) |
| **meters** | The left column of cards that *show* the sound. A meter is a display; the input nodes in it are what you wire. | — | `METERS_COLUMN`, `src/ui/audioMeters.ts` |
| **filter** | A material the whole picture of a scene is drawn again in, such as Blocks or Old TV, while the scene runs on underneath. One at a time, kept per scene and saved in looks. Picked from the tiles of the Filter card; a tile held down shows its filter only that long. **Size** is how big its cells or lines are, **Amount** how much of the plain scene it covers, **Punch** how far a hit moves it. | effect (Strobe and the others, which you hold), shader, overlay (the text and logo) | `FILTER_NAMES` (`src/render/sharedSettings.ts`), `src/render/filterStage.ts` |
| **finish** | What is laid over a finished picture so that all scenes look like one product: a soft glow, a fine grain, darker edges, softer whites. One slider in the Master card, kept per scene and saved in looks; 0 is the scene as drawn. | post effects, bloom, filter (those replace a picture's look; the finish never does) | `src/render/pictureStage.ts`, `SceneCard.finish` |
| **whole picture** | Seven sliders that work on any scene's finished picture: **Symmetry**, **Tiles**, **Twist**, **Trails**, **Hue drift**, **Brightness** and **Vignette**. Folded away in the Master card, kept per scene and saved in looks. Each rests until it is moved; each can be wired, and none is wired to begin with. | post effects, meta bank, global | `WHOLE_SETTINGS` (`src/render/sharedSettings.ts`), `src/render/wholePictureStage.ts` |
| **Random** | The Looks card's button that rolls new values for the scene's settings, its palette and the whole picture sliders, moving at most two of those off their rest. It leaves alone wires, settings on Auto, switches that are on, the Style, the filter, the finish, Scale and Expansion, and settings folded away or kept per item. Undo takes a roll back. | shuffle, dice | `src/render/randomLook.ts` |
| **sound source** | The microphone, line input or shared tab the sound comes from. The only thing in the panel called a source. | — | `AudioSource` |

## Verbs

| Say | For |
|---|---|
| **pin** / **unpin** | Opening and closing a setting's wire panel (click its label or port; Esc unpins). |
| **lock** / **let go** | Chladni's Mode ladder: holding the plate on one figure whatever the music does. Not **pin**, which opens a wire panel. |
| **plug in** / **unplug** | Adding or removing a wire: click an input node's jack, or drag it onto a setting's row, a "+ Add by name" chip, or Unplug. To unplug, also click the wire's cable. |
| **switch off** / **switch on** | Muting a wire without unplugging it, with the switch on its line or at the top of its knot; its weight, height and role are kept. |
| **only this** / **all back** | The **O** chip on a reactive setting's row (beside A and T), and a button in its wire panel, that switch off every other setting's reaction so only this one moves, then bring them back; a preview on this screen, the wires are kept. |
| **receive** | What a setting does with its wires: "what this setting receives". |
| **reset to scene default** | Throwing away the wires and going back to the scene's own starting state, built-in or wired. |

## Why these words

- **Nodes, not signals and settings.** The panel is a patch bay: something
  goes in on the left, gets shaped on its wire, and moves a picture on the
  right. Calling the two ends by the same kind of word (input node, animation
  node) makes that read at a glance. "Signal" is still the right word for the
  audio itself (a "cleaner signal" from a line input), so it stays out of the
  node vocabulary.
- **Input node, not meter.** A meter is the card that draws the sound; the
  thing with a jack is a value inside it. Calling both "meter" made "plug in
  a meter" sound like dragging a whole card.
- **Animation node, not driver.** The input node is what drives; the setting
  is what gets driven. "Driver" points the arrow backwards, and the code
  already uses `drive` for what comes *into* a setting.
- **Wire, not cable or source.** The panel already says "cable" for a real
  audio cable (the line-input and USB hints), and "source" for the sound
  source. A wire is the one thing drawn between a jack and a port.
- **Built-in, not scene mix.** "Mix" is the control right next to it; two different things can't share the word.
- **Sound card.** The first meter: what you hear before any beat logic. A thin
  live spectrum over Bass, Mid and Treble, then **Bands**: rows for
  single bands, each named by its Hz. Click a bar
  on the spectrum to give that band its own row and click it again to drop
  it; a band wired to a setting always shows its row. Then **Level**, the
  song's loudness on a fixed decibel scale (a quiet room reads low), which is
  what a scene and a wire on Level follow; `levelOf` in `src/render/signals.ts`
  falls back to the band mean for a frame with no song reading. Then
  **Hits**: a drum roll with a track and a jack for Any, then one for each
  instrument the song layer hears (`HIT_TRACKS` in `src/ui/audioMeters.ts`),
  then Onset surge. An instrument's track has two jacks, its hits and the
  level they are picked from; the level is drawn as a filled floor under the
  notes, and a dashed line marks where the hit fires, on the device that hears
  the music only. A **note** on Any is one reading that cleared its line: filled
  when it counted, hollow when it came too soon after the last, faint white
  when the room was too quiet. An instrument's note is filled when it counted,
  brighter the higher its level stood. Its fold id (`"sound"`) is new, so the old Dynamics fold doesn't carry
  over.
- **Stems card.** Right after Sound: Lead, the held part of the sound, then
  Keys, each a line with its own colour and jack. Lead is measured only on the
  device with the mic; Keys comes from the song layer, so every device has it.
- **Song card.** Playing (is music on), Section (how intense this stretch is
  against the last while), then **Drop**: a track like an instrument's on the
  Hits roll, with the drop level as its filled floor, a note where the drop
  fired and a dashed line where the level has to climb to fire it. That line is
  a fixed mark, so every device shows it. Drop has two jacks, the hit (Drop)
  and the level (Drop level). The music dials follow.

## Writing new copy

- Name the input node by its panel label, the setting by its row label: "Plug
  Kick into Beat Expand", "Unplug Kick".
- Prefer the concrete noun to the abstract one: "this wire", not "this
  source" or "this input".
- The code names in the right-hand column are not wrong and don't need
  renaming (`SignalId`, `SIGNALS` and the rest keep "signal"); they just never
  reach the screen.
