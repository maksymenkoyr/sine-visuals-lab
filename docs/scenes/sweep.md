# Sweep (`sweep`)

One shape drawn as a stack of copies, each copy's place, size and turn blended
from a tail end to a head end along a path, coloured by its place in the stack
on a cyclic palette and outlined. By default three such bodies of clearly
different sizes lie on one flat, deep ground: a giant whose broad stripes cross
the frame, the lead with its accent head over it, a smaller partner beside
them. The music moves the heads along their paths, scrolls the colours, swells
the lead and pushes the shapes on with each kick, slides the copies apart with
the bass, re-rolls the paths each phrase and changes the ground with the song's
sections and its beat. A Presets row at the top of the Scene card brings back
each piece of the reel. Released.

## Where the code is

- `src/render/scenes/sweep/stack.ts` — the pure model, pinned by
  `tests/sweep.test.ts`: `PALETTES` (+ `ROOM_PALETTE`), `SHAPES`,
  `OUTLINE_STYLES`, `BODIES` and `bodyKnobs` (what each body makes of the
  knobs), `rollPath`/`PathRoll` (what a seed decides), `stackGeometry`,
  `span`, `endScales` (Size, Taper), `softTail`, `boundarySpeed` (the bound the
  shader's copy skip relies on, with `SHAPE_BLEND_SLOPE` for a drifting shape),
  `headOf`, `newPathDivisor`, `liftKnob` (what a wire adds to a setting),
  `songReading`/`songPart`/`groundColour` (the Ground), `stopsOn` (the palette
  moved clear of it), and
  `SW`/`packFrame` (the one vec4 array the shader reads).
- `src/render/scenes/sweep/glsl.ts` — `SWEEP_FRAG_BODY`: `shapeSdf` and the
  blend between two neighbouring shapes (`copyAt`), `cubeFace`,
  `pal5`/`roomPal`, `roomGround` (the Ground under the Room palette),
  `body` (one body's front-to-back copy loop with its skip,
  and the lines capped by `LINE_SHARE`), and `main`, which layers the bodies.
- `src/render/scenes/sweep/card.ts` — the scene's card, loaded with the page: id,
  name, `SETTINGS` (with the `EMPTY` jack default), `Scene.panel` (the Presets row
  and the Path section), the `gallery` record and `loadBody`. The body spreads the
  card, so the registered settings are the body's own objects.
- `src/render/scenes/sweep/index.ts` — the body, loaded after first paint: the
  `LIFT` coupling the empty jacks use, `SIZE_LIFT`/`TRAVEL_LIFT`,
  `SPEED_GAIN`/`FLOW_GAIN`/`MORPH_GAIN`, the ground's glide, and the path seed
  plus local re-rolls.
- `src/render/scenes/sweep/pieces.ts` — `PIECES`, the reel's pieces as knob
  values (each with its reel time, path seed and hint), and `presetValues`
  (everything a Presets pill writes: every setting but `KEPT_BY_PIECES` from
  `REEL_BASE`, then the piece's own).
- `src/ui/widgets/presetPills.ts` — the Presets section: one pill per piece,
  written through the slider path, the matching pill pressed. Generic: any
  scene can hand it presets.
- `src/ui/widgets/sweepPath.ts` — the Path section: the New path row and a
  New path button that writes the path seed setting.
- Shared systems: drives (`src/render/drives.ts` — its header's rule 1 now
  allows a jack that starts unplugged, for this scene), `noiseHash.ts` (the
  dither), the room palette roles (the Room palette).

## References

- "Colorem" by Fabio Catapano (u/fcatapano), a generative series featured on
  Behance, posted to r/creativecoding — studied as inspiration for its
  generator, palettes and edge treatment:
  https://www.reddit.com/r/creativecoding/comments/rn2yty/behance_featured_my_generative_series_colorem/
  The post's video is a silent 20 s 720×720 reel of ten pieces, 2 s each.
  Bundle `colorem` (`tools/.cache/refs/colorem/`, video in
  `tools/.cache/refs/_downloads/colorem.mp4`).

## Measurements

2026-10-05, all on the `colorem` bundle; scripts under `sweep/scripts/`.

- Cadence: a hard cut every 2.000 s (the bundle's `act` spikes at 2, 4 … 18 s;
  its CUTS finding saw 7 of the 9 — light-ground cuts). Audio −91 dB: no sync
  to measure.
- Grounds and palettes per piece (`measure_pieces.py`, k-means): the source of
  `PALETTES`. Moving heads travel about 0.13 half-heights/s.
- The generator (`deconstruct.py`, `slit.py`): old copies drift 0.14–0.58
  px/frame against 2–4 px/frame for the head, and slit-scans along each head's
  path show copies fanning out between a still tail and a moving head
  (Contours, Rings), colours scrolling through a still stack (Rings, Smear) and
  moving stripes (Flame). Every piece is one stack at different knob values.
- Overlaps multiply (`finetouch.py`): Panels' blue × purple predicts `#12357c`,
  the overlap is `#184192` (error 25 against 81 for a plain see-through
  blend); Cubes' overlap `#2d0a10` (43 vs 157); Rings (20 vs 79). Each overlap
  is darker than both colours.
- No lens colour split: R/B against G ≤ 0.5 px on Panels; the edge fringes are
  the copies just behind the head. No grain, no vignette.
- Copy spacing along Contours: even (median gap ratio 1.00).
- Contours' band profile (`edgeprofile.py`): a white highlight about 6 px, a
  dark line about 3 px (luma 60–70), then a fill grading violet → teal → pale
  over about 25 px — the Bevel outline and Rim.
- Cost, 1080p, each piece's values (`PIECES`): loop iterations per pixel
  (a debug build writes the count as colour), copy skip off → on, mean / per
  8×4 block max: Smear 14.8/15.1 → 3.4/3.6, Contours 5.4/5.5 → 1.6/1.7, Halo
  1.7 → 0.9, Drip 11.8 → 2.7, Rings 6.8/7.2 → 3.3/3.6, Candy 8.4 → 2.8, Panels
  10.2/10.6 → 3.1/3.3, Cubes 23.3/23.7 → 5.6/5.9, Haze 18.6 → 15.1, Flame
  51.7/52.1 → 23.6/24.2. Frames with and without the skip match pixel for
  pixel. GPU ms before the skip: 1.2–3.1 for most pieces, Haze 4.9, Flame
  11.6 (caustics 4.2 in the same run); after it, timings were too noisy to
  read — the user's Chrome shares the GPU.

## Decisions and pivots

- 2026-10-05, v1: eight recipes behind a Look picker, a new piece each phrase,
  head speed from energy, name Sweep (the user's picks). Speed has no floor.
- 2026-10-05, the user: "some split is kind of synthetic … deconstruct them".
  The measurements above showed one generator, so the Look picker became its
  own knobs (shape, stretch, copies, size, taper, twist, pair; travel, bend,
  aim, spread, trail; palette, shift, bands, head, rim, sheen, faces; opacity,
  multiply, outline and its style and reach; blur, head blur, fade, steps).
  The mosaic and stripe pieces, left out of v1, are now reachable (Steps; a
  dense Drop stack on Flame).
- 2026-10-05, the user: every control connectable to a driver, buttons where
  driving isn't straightforward; jacks with no natural signal start empty
  (their pick over a default wire each). drives.ts's rule 1 was amended to
  allow it. New path is a button writing a seed setting — it reaches the
  output and a room's TV and is kept in a Look; Shape and Palette stay chip
  pickers.
- Re-analysis for polish: Multiply between the stacks and onto the ground, the
  Bevel outline, the Room palette as a real option.
- The copy skip (`boundarySpeed`): same picture, 2–4× fewer iterations.
- 2026-10-06: #368 landed Level (`feature.level`, 0 in silence); Speed and
  Colour flow moved onto it from All level and Mid level, which read mic hiss.
- A setting keyed `bands` compiled to `uBands`, the common band array — the
  shader failed and the app fell back to Spectrum. Renamed `bandCount`;
  `tests/sweep.test.ts` checks no setting uniform collides with a common one.
- 2026-10-06, the user: a few presets on top, based on the reel. The reel's
  pieces became a Presets row, the first section of the Scene card, one pill
  per piece. A press sets every knob (the piece's values, the rest at their
  defaults) and the piece's path seed, keeps New path's cadence and every
  wire, and rebuilds the card like a Look apply. `pieces.json` moved into
  `pieces.ts` so the pills and the shoot scripts read one list. Opacity and
  Outline reach got a finer step so Panels' and Smear's values sit on it.
- 2026-10-06, the user: "add shape drift + add movement affecting it". Asked
  what drift should look like, they picked "morphs along the path" over the
  whole stack morphing together and a wobbling outline. **Shape drift**
  (Form) gives each copy a place on the Shape list by its path parameter,
  counted from where the span starts, so only movement changes it: the head
  turns into the next shapes as it travels and the trail keeps the ones it
  passed. Then: "but also free morphing, and morphing influenced by music".
  **Morph** (Motion, Pace) is a phase added to every copy, so the whole stack
  morphs on by itself, or with drift the shapes scroll along it. Its jack
  starts on Bass hit (my pick: Level already drives Speed and Colour flow),
  and `MORPH_GAIN` is that pulse's decay rate, so a full-height hit moves the
  shapes on by one. Between two shapes the distance fields blend by a
  smoothstep, so each shape holds a moment. Both default to 0, so the pieces
  and saved Looks stay as they were. The copy skip's bound gained a drift
  term; with the skip forced off, three drift-heavy configs (Box, Blob with
  Spread, Pair and Twist, Cube with 160 copies; Morph on) matched pixel for
  pixel at three frames each (`gpu-bench --dump`).
- 2026-10-08 — New path became a hit driver (the Reaction row, Flat or Sized; drives.ts's header, "Hit drivers"). It is flat-only: a new path either starts or it doesn't.
- 2026-10-24 — Id, name, settings, panel and gallery record moved to `src/render/scenes/sweep/card.ts`, so the scene's code loads after the page's first paint. Nothing visible changed. (#536)
- 2026-10-30, #802: Morph moved from the bass hit to the Kick.
  - tune-real on a real song (around-the-world) then silence, main → this
    change: song change median 0.79 → 0.79, p95 1.16 → 1.19; silence
    median 0.00 → 0.00, p95 0.00 → 0.00; hits a minute on the song 408 →
    432, in silence 0 → 0; main's bass / mid / treble lanes 146 / 128 /
    242 a minute against kick / clap / hats / chord 112 / 42 / 282 / 116.

- 2026-12-23 (#907) — finished for release: fewer controls, a full frame, no moiré.
  The owner's words the day before, about all their scenes: "quite unfinished",
  "some controls are unneded", "default setup is behind", "delete useles
  controls".
  - **Lines.** A line takes at most `LINE_SHARE` of the stripe it sits in,
    measured at the pixel (the copy in front is measured on edges), and goes
    out before the stripe is a few pixels. A fixed line covered the fill where
    copies bunch up: that was the shimmer and the white tail.
  - **Bodies.** Pair and Multiply became **Sweeps**, one to four bodies
    (`BODIES`). The giant re-rolls every second path at half the pace, so a cut
    never replaces the whole picture. Two bodies are the reel's pair and still
    print like ink; from three on, bodies paint over each other: inking the
    partner through the lead read as a tangle.
  - **Ground.** Paper, Ink, or Song (default): three deep flat colours per
    palette, by the song's section and whether a beat holds, gliding over
    seconds, never on a beat. Stops as bright as the ground move off it
    (`clearOf`).
  - **Wires.** Size starts on Kick and swells the lead only; Travel starts on
    Low, let in by the input's own level. The other empty jacks stay empty.
  - **Morph** is on at 0.15. A new path starts from the picked Shape again, so
    Shape keeps its meaning with Morph up; the giant keeps its own phase.
  - **Cut:** Rim, Sheen, Faces, Head, Shift, Trail, Twist, Steps, Opacity
    (nothing anyone could see, or a fault). Aim and Spread are now rolled by
    the path seed. Blur, Fade, Outline reach and Head blur are one **Soft
    tail**. Ten rows in plain view and the New path button, nine advanced.
  - **Pieces.** They write `REEL_BASE`, not the scene's defaults, so defaults
    can move without moving them. New path seeds were searched for the old
    directions. Candy lost its steps, Rings its see-through (it is nested discs
    now); Haze keeps its soft head, since Soft tail reaches the head near its
    top. Honey's stops were turned round and Candy's accent changed for them.
  - Tried and taken out: ink overprint with three bodies; a gradient inside the
    heads (flat reads as print); Morph running on across paths (Shape meant
    nothing after half a minute); the pale-teal and mid-violet grounds; the
    house finish at 0.15 and 0.3 (it only greys the lines, so `finish` is
    unset).
  - Fast check, frame used / song against silence / after a kick / lightness /
    flashes a second: 9% / 2.4x / +41% / 90% / 0 → 66% /
    83.1x / +21% / 57% / 0.5. The kick figure is
    relative, and everything else moves more now.
  - tune-real on a 121 bpm song, then silence: change median 8.47, p95 14.26
    on the song; 0.00 and 0.00 in silence; a quiet hiss also held the picture
    still.
  - Cost: gpu-bench at 1080p, defaults, on a busy machine: 1.6–6.2 ms against
    0.6–3.6 ms before; beside Caustics in the same run about two thirds of it
    against a third. The picture went from 9% of the frame to 66%. A bound per
    quarter of the span for the copy skip was tried and gave nothing. With the
    skip forced off, three frames matched pixel for pixel.
  - Review. A held beat keeps the ground at its middling colour: the section
    reading alone sank to the quiet one within a minute of any steady song.
    Stops keep a least brightness gap to a deep ground; the Room palette has
    grounds of its own. The Size and Travel wires add at most a share of the
    setting, so a kick can't triple a small body. Old looks open as other pictures.
  - Two blind judges, shown both versions unlabelled, chose the new look (97%
    sure each); a third scored it 28 of 32 on the bar in `docs/scene-factory.md`,
    against 7. What the old one did better: one clear object with calm space
    round it; the new one is crowded in places.

## Tuning notes

- Each reel piece's knob values are in `pieces.ts` (`PIECES`), the Presets
  pills; `lookcodes.ts` prints a Look link for each (`?look=…#/v/sweep` after
  the app's address). They are by eye; Smear is the furthest off.
- Speed and Colour flow read Level, and Travel's bass is gated by it, so
  silence holds the picture still;
  synthetic audio always reads loud — check silence with a hiss wav on a
  fake mic.
- The scene's own defaults are judged on real songs with three bodies; a
  default changed alone compounds, so look at the whole sheet.
- Fine stripes make the fast check call sliders chaotic and judge them by
  averages: Size, Travel and Path then read far weaker than their strips look.
- Quality: copies scale down on weaker presets (`uDetail`); blur and outlines
  keep the look.

## Known issues and next steps

- Smear's two lobes (teal head, ink trail) aren't reproduced.
- Haze and Flame are the costliest pieces; a high Soft tail defeats the copy skip.
- A copy's turn follows the picked Shape, not the drifted one: a Box or Cube
  picked sits upright, any other picked shape lies along the path, whatever
  each copy has morphed into.
- New path's lower half waits four phrases or more, longer than the fast
  check's window, which therefore reports it as doing nothing.
- On an upright phone screen paths still run across, so long ones leave the
  sides.
- The reference media isn't archived yet (`ref-archive.py` is blocked from a
  worktree session).

## Materials

- `sweep/colorem/` — our half of the bundle (report, data), from
  `tools/ref-keep.py`.
- `sweep/scripts/`: `measure_pieces.py` (per-piece grounds, palettes, sizes),
  `deconstruct.py` and `slit.py` (the generator), `finetouch.py` and
  `edgeprofile.py` (blend, colour split, spacing, band profile), `crops.py`
  (native-resolution crops), `lookcodes.ts` (each piece's Look link, or with
  `--json` the pieces as the next two scripts read them), `shoot_pieces.mjs`
  + `pair_pieces.py` (ours beside
  the reel; the paired sheet holds reference frames, so it stays in the local
  cache).
- The reference media: the local `/ref` cache; the private archive once
  `tools/ref-archive.py colorem` has run.

## Resume here

- `npm run dev`, then `/#/v/sweep`; the owner hasn't seen the 2026-12-23
  version yet: the grounds and the three retuned pieces are theirs to judge.
- `npm run scene-check -- sweep` for the numbers and the picture sheet.
- Compare against the reel: `lookcodes.ts --json` into a file outside the
  repo, `shoot_pieces.mjs` with it, then `pair_pieces.py`.
- Cost: `tools/gpu-bench.mjs` reads Sweep at its defaults; to bench a piece,
  swap its values in as defaults for the run. With other GPU work on the
  machine, count loop iterations instead of timing.
- Gotchas: a setting key must not compile to a common uniform's name; the
  worktree shell guard rejects heredocs and runtime-computed paths — write a
  script file instead.

## History

- #370 — v1: eight recipes and a Look picker; then v2: one generator, its
  knobs wireable, the Path widget, the copy skip.
- #379 — v2 again (#370's branch couldn't take the rebase), then the Presets
  row: the reel's pieces as pills at the top of the card.
- #391 — #379 rebased onto main past its scene-list conflict with Chaikin.
- #395 — Shape drift along the path, and Morph on bass hits.
