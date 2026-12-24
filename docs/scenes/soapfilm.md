# Soap Film (`soapfilm`)

A close look at a draining soap film, lit by one soft lamp on black. The top
is too thin to reflect anything and is black; its edge crosses the frame as a
wavy silver line, and under it lie gold, magenta and blue, folded by the flow.
The bass stirs the film, a kick punches a pair of swirls into it, hi-hats set
off glints on the folds, a held note slides the whole film through its colours,
a loud part lifts the edge and a quiet one lets it sink, and a drop tears the
film open before a fresh one comes down. In
development, added 2026-12-23; not on main yet (issue #836).

## Where the code is

- `src/render/scenes/soapfilm/card.ts` — the card: `SETTINGS`, `gallery`,
  `loadBody`, the default Finish.
- `src/render/scenes/soapfilm/film.ts` — the physics as plain numbers:
  `thicknessOf` (and `THICKNESS_GLSL`, the same function for the shader),
  `filmColor`, `buildRamp`. Tested in `tests/soapfilm.test.ts`.
- `src/render/scenes/soapfilm/motion.ts` — how far the film has drained, the
  tear and the fresh film after it, the kicks' punches and shove (`joltOf`),
  the thin patches that rise, the beads. Clocks tested in the same file.
- `src/render/scenes/soapfilm/sim.ts` — the flow, and the film it carries.
- `src/render/scenes/soapfilm/glsl.ts` — the picture: colour times what the
  film mirrors, then the lens, then the beads.
- `src/render/scenes/soapfilm/index.ts` — reads settings and drives, steps the
  rest, draws.
- Shared systems: drives (`swirl` and `tear` on hits; `stir`, `slide`,
  `swell`, `shimmer` and `lamp` on readings), `detectSimFormat` from `fluidSim.ts`, the
  house finish.

## References

- Inspiration: thin-film interference itself, and how gravity sorts a real
  draining film into bands, black at the top. No footage was studied and
  nobody's code was read.
- Our own sketch, "Soap Film", one of the ten on the page "Ten New Scenes"
  (Materials). Taken from it: the idea, two-beam interference summed over
  wavelengths, thick film sinking, holding the first silver back.

## Measurements

Second round, 2026-12-23, `npm run scene-check -- soapfilm`:

| Scene | Frame used | Song against silence | After a kick | Lightness | Energy | Flashes/s | Verdict |
|---|---|---|---|---|---|---|---|
| before | 88% | 11.9x | +24% | 38% | 0.69 | 0 | pass |
| now | 92% | 11.7x | +22% | 40% | 0.72 | 0 | pass |
| after the review | 92% | 12.7x | +28% | 38% | 0.71 | 0 | pass |

After the review every control is "fine" again: they change between 23% (Finish) and
97% (Lamp) of the picture, and each wire moves what it is on. At the lower quality a
busy machine is swept at, Finish asks for a longer range; it is the slider all scenes
share, so its end stays.

The pattern of the noise moves the kick figure by itself: over four of them (`LATTICE`
0, 5, 9 and 14) the median of the songs lies between +18 and +31%, the average between
+23 and +27%. 14 was taken because it shows kicks best.

Two blind judges, shown the first round and this one without being told which was which,
both chose this one, 66% and 57% sure, which doesn't count as a clear difference. A
third scored them 25 and 26 of 32 on the bar, with none of its sixteen points missing in
either.

`tools/tune-real.mjs soapfilm` after the review, 20 s from 4 s, song against silence,
change in % of full scale per 100 ms:

| source | change med | change p95 | hits/min | kick/min | hats/min | drops/min |
|---|---:|---:|---:|---:|---:|---:|
| song, 121 BPM | 5.60 | 10.18 | 417 | 105 | 297 | 0 |
| silence | 0.41 | 0.61 | 0 | 0 | 0 | 0 |
| song, 103 BPM | 5.15 | 10.96 | 315 | 90 | 258 | 0 |
| silence | 0.43 | 0.64 | 0 | 0 | 0 | 0 |
| song, 93 BPM | 5.29 | 9.99 | 387 | 81 | 315 | 0 |
| silence | 0.45 | 0.75 | 0 | 0 | 0 | 0 |

Cost against the first round, `tools/gpu-bench.mjs`, 1920x1080, ten alternating
pairs: in the five pairs the machine left undisturbed the median ratio is 1.02
(about 2.5 ms each); under load single pairs went from 0.2 to 4.3. The review's fixes
cost nothing: 2.67 ms before and 2.66 after, in the one of four pairs that ran
undisturbed.

First round:

2026-12-23, `npm run scene-check -- soapfilm`, six real songs and silence:

| Scene | Frame used | Song against silence | After a kick | Lightness | Energy | Flashes/s | Verdict |
|---|---|---|---|---|---|---|---|
| soapfilm | 88% | 11.9x | +24% | 38% | 0.69 | 0 | pass |

Every control "fine". The weakest is Shimmer: 12% of the picture at its top.

2026-12-23, `tools/tune-real.mjs soapfilm`, 20 s from 4 s, change in % of full
scale per 100 ms:

| source | change med | change p95 | hits/min | kick/min | hats/min | drops/min |
|---|---:|---:|---:|---:|---:|---:|
| song, 121 BPM | 5.14 | 9.39 | 393 | 111 | 279 | 0 |
| silence | 0.58 | 0.79 | 0 | 0 | 0 | 0 |
| song, 103 BPM | 5.12 | 9.72 | 306 | 105 | 144 | 0 |
| silence | 0.57 | 0.71 | 0 | 0 | 0 | 0 |
| song, 93 BPM | 4.73 | 8.44 | 384 | 81 | 300 | 0 |
| silence | 0.56 | 0.77 | 0 | 0 | 0 | 0 |

No drop fired in those stretches; the tear was seen in scene-check's sweep of
Tear, on a real song that has one.

Cost, 2026-12-23, `tools/gpu-bench.mjs`, 1920x1080, M1 Pro, machine shared
with other work, two runs in one session:

| scene | GPU ms | wall ms |
|---|---:|---:|
| Ember | 54.1 / 44.2 | 27.7 / 22.5 |
| Soap Film | 17.7 / 21.3 | 11.9 / 16.0 |

Only the ratio means anything there: under half of Ember.

## Decisions and pivots

2026-12-23 (#912), second round: the deep check's plan, carried out.

- Scene line before and after: the first table under "Measurements".
- Rise and fall (`swell`) is new: the black's edge climbs in a loud part, sinks
  in a quiet one and slowly tilts. Only the edge moves, while drawing; the flow
  knows nothing of it. The plan's reach was cut on the upper side
  (`SWELL_RISE`, `EDGE_TOP`): the film filled the frame to its top.
- Light: the grey is taken out of the thin gold (it was beige), the room's
  light is deeper rose, the lamp is slightly warm (white made thin gold olive),
  hangs under the edge wherever it goes, and swings with the song's phrases
  against the song's own average.
- The fur on the quiet edge was rounding. The film's place is now stored as the
  distance from its height, where half floats are fine enough. Spreading the
  film more, as planned, only softened the hairs.
- A window is mirrored in the film. Bent by the fine slope it broke into dots;
  it reads the slope over a wider span.
- Shimmer: the planned glints, cut out of the ripples, stood in ranks like
  dashed lines. Now the folds flare and carry separate sparks. The ripples stop
  growing at 1, past it they were zebra stripes. With those gone the top went
  from 2 to 3.
- The film after a tear comes down folded, with its threads at under half
  strength: at full strength it looked like corrugated card.
- Ranges: Kick swirls to 3, Lamp 0.15 to 2.55, Closeness to 2.1, Drain speed to
  4.5 and advanced. Tear rests at 0.75, so the ring fits the frame. "Bands" is
  now "Colour bands". Finish rests at 0.2: more only hazed the black.
- An unplugged Lamp or Rise and fall rests at the middle of its reaction, not
  at silence.
- Tried and taken out: a filter on the velocity against the fur (it was not the
  cause), and fading the window where a fold squeezes it (jagged).
- Review: a kick pushes equally hard at every frame rate, a resize or quality step keeps the film.
  A drop doesn't jump the camera, tears less in portrait and waits for the last curtain. Lamp and
  tilt run on the scene's own clock, readings past 1 saturate (`readingOf`), and the noise is
  noiseHash.ts's, which made other folds (`LATTICE`). A look saved before this may open as a
  different picture.

First round, 2026-12-23 (#912):

- Passes of its own, not `fluidSim.ts`: the film acts on the flow (at every
  point thick film sinks and thin film rises), and the shared solver takes its
  forces only as a list of round splats. Its dye also only fades and is only
  added to; this film is pulled to a level, torn to nothing and laid anew.
- The flow carries a parcel's place in the film, not its thickness as the
  sketch did. Thickness is worked out while drawing, so draining is one number,
  the black's edge is as sharp as the screen, and zero stays zero whatever Lead
  does.
- Lead multiplies the thickness, never adds to it, or a hole would light up.
- Fresh film is a mark the flow carries. A marked parcel looks like one on an
  undrained film, so when the marks cover everything the drain is set back and
  the marks wiped with no jump.
- First version: stirred far too hard. The levels mixed, the frame went silver
  and grey and the horizon was gone. Stirring down, buoyancy and the pull to
  level up.
- Silver was a wide grey field; the film now starts thick enough that silver is
  only the line at the edge.
- The lamp became a shape with an edge, bent by the slope of the film, over a
  dim room. That is what made it look wet. The room's light is slightly rose:
  under a white one, gold out of the lamp's reach went to mud.
- A kick was hard to tell from the stirring (+2%). A drag that grows with speed
  ends a jet within a beat, and a kick shoves the film around it outwards at
  once, since swirls take a beat to turn. Nothing flashes.
- Shimmer was straight stripes across the screen and looked like corduroy. The
  ripples now follow the film's own levels, so they bend with every fold.
- The tear was dropped to a hole that leaves film at both sides: the first one
  emptied the frame on the drop, the moment it should be fullest. The fresh
  film brings its bands down with it, or it would be black over black. The rim
  went from a clay ring to clear water, and gathers the film it sweeps.
- Dropped: a wide glow of its own (it showed as blocks, and the house finish
  has one), and a dither in the simulation (it showed as fur on the edge).
- Room colours put three of the palette's inks in for red, green and blue. Off
  by default: real film colours are the scene.

## Tuning notes

- The look rests on the balance of `STIR_BASS`, `LEVEL_RATE` (`index.ts`) and
  `LEVEL_PULL` (`sim.ts`). More stirring needs more of the other two, or the
  horizon goes.
- Judge at full size (`--stills`): the edge, the shimmer and the beads don't
  show in the sheets.
- `--set drain=4.5 --stills 4,8,12` shows a whole life of the film quickly.
- `edgeOf` (`film.ts`) is the one place the black's edge is worked out. The
  camera leaves Rise and fall out on purpose.
- The film texture's place is a distance from its height: add `1.0 - uv.y` when
  reading it.
- Lower presets run coarser grids (`TIERS` in `sim.ts`).

## Known issues and next steps

- Against the bar in `docs/scene-factory.md`: depth is mostly the beads and the
  soft corners; the film is one plane. A second film behind it is the next
  candidate. Every layout still has a horizon, now at other heights and tilts.
- Kicks in a loud part can throw film up to the top of the frame for a moment.
- In a quiet passage the gold in the lamp is a broad, even field.
- Two screens of one room each run their own film, so a picture spread over
  several screens doesn't join.
- Without fractional render targets (old TVs) a still-folding pattern stands
  in: no swirls or tear, and a drop does nothing. That path was drawn on a
  desktop by forcing it, never run on such a device.
- The owner hasn't seen it yet.

## Materials

- `soapfilm/artifacts/sketch.js` — our sketch, from the page "Ten New Scenes":
  https://claude.ai/artifact/JNxqtVLBz3xfpRsriEzrH9
- No reference media.

## Resume here

- `npm run dev`, then `/?audio=synthetic&bpm=120#/v/soapfilm`.
- `node tools/scene-check.mjs soapfilm --only scene`, then
  `--stills 2,12,22`, then without either for the controls.
- A scene's own settings become uniforms: a key like `bands` collides with the
  common `uBands`, hence `bandCount`.

## History

- Branch `scene-soapfilm`: the first version, for #836.
- Branch `scene-soapfilm-2`: the second round.
- Branch `soapfilm-fixes`: the review's fixes.
