# Ember (`ember`)

Red fire rising out of black: a full-screen fluid simulation fed red dye and
an upward push by a row of burners along the bottom, so the fire rolls over
itself, curls and sheds mushroom-capped blobs; the dye fades as it climbs,
which leaves the black above. Over a few bars the fire swells up the screen
and sinks back, lowest on a downbeat. Fresh fuel burns orange, older dye cools
to deep red, warm air hangs around it and sparks climb out of it. Kicks surge
the burners, flash at the fuel and throw sparks; the bass heats it, loudness
speeds it up, louder sections churn the fluid harder, highs bring sparks. Released.

## Where the code is

- `src/render/scenes/ember/card.ts` — the scene's card, loaded with the page: id,
  name, `SETTINGS` (exported for the body), the `gallery` record and `loadBody`.
  The body spreads the card, so the registered settings are the body's own objects.
- `src/render/scenes/ember/index.ts` — the body, loaded after first paint: a
  hand-rolled `Scene` (not
  `createFullscreenScene`: the display samples the sim's own texture, as
  Sky's does). Owns the sim (`createFluidSim` in `MIRROR_OFF`,
  edge pass off), the splats it feeds each frame (burners, stirrers, the
  bed), the warm start (`WARM_SEC`, `WARM_STEPS`), and the constants that
  set force, dye and timing (`BURN_*`, `STIR_*`, `BED_*`, `LIFT_*`,
  `BAR_*`, `PACE_*`).
- `src/render/scenes/ember/glsl.ts` — `buildDisplayFrag`: one temperature a
  pixel, from the dye's density and its fast-fading tag channel (what is
  fresh), shaded by the slope of the folds, plus the rims, the kick's flash
  and the warm air; `HEAT_RAMP_GLSL` turns it into colour, or the room
  palette does.
- `src/render/scenes/ember/haze.ts` — the warm air: the dye as light, blurred
  twice in a small target.
- `src/render/scenes/ember/sparks.ts` — the spark pool (no GL) and the shaders
  of its one additive draw. Tested in `tests/emberSparks.test.ts`.
- `src/render/scenes/ember/motion.ts` — `SWELL_SHAPE` (the measured swell),
  `swellAt`, `swellRate`, `advanceSwell` (steers it onto the bar line),
  `barSurge`, `planSteps` (the sim steps a frame may take), the kick envelopes
  (`advanceLift`, `advanceFlash`), and the splat paths: `burnerAt` (`BURNERS` along the bottom) and `stirrerAt`
  (`STIRRERS`, force-only, through the body). Tested in
  `tests/emberMotion.test.ts`.
- Shared systems: `fluidSim.ts` (the stable-fluids solver Neon Fluid and Sky
  use — units and codecs are in its header), drives (`lift` on a hit;
  `churn`, `heat`, `rise` and `sparks` on levels).

## References

- "Red Abstract Wave Loop 4K UHD Ambient TV Background Screen Visuals | No
  Sound" by ALIVE SCREENS — https://youtu.be/vg2cB1EeJpo — studied at
  1:00–1:30 for the look and the motion only: a silent, 3-hour ambient loop
  with no chapters. Measured in the `/ref` bundle `vg2cB1EeJpo`. Its picture
  is itself a fluid simulation; Ember is an independent design on our own
  solver. Nothing in the reference syncs to music, so every reaction here is
  our own.

## Measurements

2026-10-21, bundle `vg2cB1EeJpo` (clip 60–90 s of the video, 1280×720, 30 fps):

- Silent: no beat grid, every "on beat" in the report is the 120 BPM
  placeholder grid.
- An exact 8.0 s loop: the frames at 0, 8 and 16 s are identical, and the
  regime-change lines repeat every 8 s (bright +1.7σ at 2/10/18/26 s, −1.9σ
  at 8/16/24 s).
- No hard cuts at 30 fps; every change is a fade. The 19.7 s "strobe"
  (0.40 s apart) is the loop's swirl phase, not a flash.
- Mean brightness folded on the 8 s period, in 0.5 s steps: 0.087, 0.062,
  0.073, 0.106, 0.138, 0.155, 0.153, 0.151, 0.162, 0.170, 0.159, 0.138,
  0.136, 0.146, 0.145, 0.128 — the source of `SWELL_SHAPE`.
- Palette: `#070000` 26%, `#3c0000` 19%, `#730000` 18%, `#aa0000` 21%,
  `#df0000` 15%; saturation 0.85.
- Flow: features climb at 0.08 half-heights/s at r 0.5; the −1.7°/s
  "rotation" is the fluid's own swirl, not a camera spin.

Red-channel shares, reference vs Ember at rest (ref-shoot on the silent
bundle audio, the same 21 shots):

| bin | ref | noise version (10-21) | fluid version (10-24) |
|---|---:|---:|---:|
| mean | 0.408 | 0.434 | 0.429 |
| <0.1 | 0.19 | 0.25 | 0.37 |
| 0.1–0.3 | 0.18 | 0.11 | 0.08 |
| 0.3–0.5 | 0.30 | 0.15 | 0.08 |
| 0.5–0.7 | 0.16 | 0.23 | 0.11 |
| 0.7–0.85 | 0.09 | 0.23 | 0.14 |
| ≥0.85 | 0.08 | 0.03 | 0.22 |

`tools/tune-real.mjs ember` on around-the-world (30 s from 4 s), change as %
of full scale per 100 ms:

| version | source | change med | change p95 | hits/min |
|---|---|---:|---:|---:|
| noise (10-21) | song | 1.64 | 2.72 | 284 |
| noise (10-21) | silence | 0.37 | 1.11 | 0 |
| fluid (10-24) | song | 0.56 | 0.92 | 288 |
| fluid (10-24) | silence | 0.35 | 0.42 | 0 |

The fluid version moves less in absolute terms (a fluid answers a push over
a beat or so), but its silence is calmer, so song/silence p95 is 2.2× for
both.

## Decisions and pivots

- 2026-10-21 — Sync hypotheses from the `/ref` report, none of which the
  runtime can see (the reference is silent): the swell is an 8 s timer; the
  fire climbs continuously; every change is a fade. Kept as the rest state;
  music reactions are ours: the swell's period becomes whole bars at the
  held tempo (the default bar count at `REST_BPM` equals the reference's
  period), kicks lift the fire, the bass heats it, section intensity drives
  churn.
- 2026-10-21 — First version (#652's first commit): layered noise fronts in
  one fragment shader, tuned side by side against the reference.
- 2026-10-24 — Owner: "source looks better. like u missed couple shaders".
  The reference is a fluid sim with a soft glow; noise fronts can't roll
  over, curl or shed blobs, and one pass had no glow. Rebuilt on
  `fluidSim.ts` with a display pass that blurs the dye through two rings of
  taps. Tuned against the reference by ref-shoot: more, narrower burners for
  its row of lobes; weak stirrers (strong ones made two or three whorls take
  over the frame); a wide dye bed so the box's return flow can't pull black
  down between the plumes; dye kept under the sim's cap so the body has
  tones, not one flat red; the halo on the body's own curve (raw density
  saturated the output); a warm start so a mount isn't black for seconds.
- 2026-10-24 — On a four-on-the-floor song the first lift settings filled
  the whole frame with flat red; the lift's extra push and dye were cut, and
  the glow now flares with each kick so it reads before the fluid answers.
- 2026-10-24 — Id, name, settings and gallery record moved to `src/render/scenes/ember/card.ts`, so the scene's code loads after the page's first paint. Nothing visible changed. (#536)
- 2026-10-30, #802: Lift's wire moved from the bass hit to the Kick.
  - tune-real on a real song (around-the-world) then silence, main → this
    change: song change median 0.84 → 0.79, p95 2.28 → 2.27; silence
    median 0.35 → 0.35, p95 0.42 → 0.42; hits a minute on the song 416 →
    400, in silence 0 → 0; main's bass / mid / treble lanes 146 / 138 /
    242 a minute against kick / clap / hats / chord 120 / 50 / 276 / 130.
- 2026-10-30, #804: Rise speed's drive on the pace of the rise moves with
  Level, which now reads audio v6's Loudness (the song's loudness on a fixed
  decibel scale), not the band mean.
  - tune-real on a real song (around-the-world) then silence, before →
    after: at full level change median 0.82 → 0.83, p95 2.21 → 2.46 on the
    song, median 0.35 → 0.35, p95 0.43 → 0.43 in silence; hits a minute 424
    → 406 on the song, 0 → 0 in silence; with the song 20 dB down change
    median 0.82 → 0.8, p95 2.21 → 2.27 on the song, median 0.35 → 0.36, p95
    0.41 → 0.43 in silence; hits a minute 408 → 398 on the song, 0 → 0 in
    silence.
- 2026-12-22 (#904) — Finished through the scene factory. Owner's direction: "delete
  useles controls. some have bad range either to narrow or to wide and default
  setup is behind".
  - Colour: brightness curves that piled up at full red became one temperature
    and a ramp from near-black through deep red and a short orange to pale
    yellow. The sim's unused tag channel marks fresh fuel, so cores burn hot
    and rolls cool as they age. Folds turn to a light from the fire bed.
  - Air: a real wide blur replaced the far ring's smoke, which showed as
    copies of the fire. Sparks are new, on their own paths.
  - Music: kicks flash at the fuel instead of flaring the whole frame; the
    swell settles with its lowest point on a downbeat, and each bar starts
    with a small push; loudness moves the pace much further.
  - Controls: Swell length cut (its rows only showed the fluid drifting to
    another arrangement; it stays at `SWELL_BARS`). Sparks added. Rim glow is
    advanced. Fire height now sets where the flames end, not only how solid
    they are. Rise speed's top is within what the sim can step at 60 frames a
    second. Churn's dead upper half is gone. Heat's ends came in. Glow sets how far the air is lit.
  - Fast check, before and after (frame used, song against silence, after a
    kick, lightness, flashes a second): 75%, 1.8x, +32%, 36%, 0, and 82%,
    5.5x, +30%, 27%, 0. The first failed on song against silence.
  - Red-channel shares over the check's four song rows, before and after:
    <0.1 0.19 and 0.30; 0.1–0.3 0.11 and 0.22; 0.3–0.5 0.09 and 0.20; 0.5–0.7
    0.13 and 0.12; 0.7–0.85 0.16 and 0.08; ≥0.85 0.32 and 0.07. Orange and
    hotter is 5% of the frame, pale yellow 1%.
  - tune-real on a real song at 121 BPM, then silence: change median 2.31
    and p95 6.58 on the song, 0.45 and 0.55 in silence (12.0x at p95), 420
    hits a minute on the song and none in silence. The last run of the old
    version (2026-10-30, not rerun) had 0.83 and 2.46, and 0.35 and 0.43.
  - Finish rests at 0.4. Two blind judges saw no difference with it, there or at
    0.9. It stays for its grain: without it the dark reds have flat colour steps
    up to 500 pixels wide, which a projector shows.
  - Tried and taken out: a stronger hot channel and no ceiling on the body's
    heat (pale yellow filled whole plumes on kicks); warm air without a limit
    (it outshone a lobe's dim edge and drew a dark line around it); long
    straight sparks (read as rain); the floor strip (a flat bright line, now
    just off screen, `FLOOR`).
- 2026-12-23 (#904) — Two blind judges, shown both versions unlabelled, chose the new
  look (92% and 93% sure); a third scored it 29 of 32 on the bar in
  `docs/scene-factory.md`, against 18. What the old one did better: bolder
  mushroom silhouettes, and more light in silence.
  - After review: a slow device takes no extra sim steps, so there a fast fire
    slows down, burners included. Rise speed and the Master's Scale reach 0
    again. A wire is capped at a full reading. Sparks keep their light on small
    canvases. Looks saved before 2026-12-23 may open as a different fire:
    Fire height's curve is new, Heat starts higher, Swell length is gone.

## Tuning notes

- In silence the fire is dimmer and slower than the reference, so that a song
  has somewhere to go; the swell keeps the reference's shape and length.
- Fire height sets how fast the dye fades as it climbs, and a little of the
  burners' push.
- `BODY_GAIN`, `HOT_GAIN` and `BODY_TOP` decide between fire and red paint:
  dye reaches the sim's `DYE_MAX`, so small gains go a long way.
- `HAZE_TOP` and the falloff beside it have to keep the sum rising with the
  body's heat, or lobes get dark outlines.
- Room colours off keeps the reference's own red; on, the body follows the
  room palette's ramp.

## Known issues and next steps

- The sim's thin jets with mushroom caps are livelier than the reference.
- A kick lifts the light by 0.016, four times what it did but short of the
  0.02 the plan asked for; the fuel is already near its ceiling there.
- Only one layout: fire from the bottom edge.
- About a tenth dearer than before: 5.7 ms a frame, now 6.3
  (`tools/gpu-bench.mjs`, 1920x1080, taking turns on a quiet machine,
  2026-12-23). At 60 frames a second the sim takes a second step once
  the pace passes 2 sim seconds a second: on loud music that is just above the
  default Rise speed. Below 60 frames a second the fastest fire runs slower.
- Opened with Rise speed or the Master's Scale at 0 the screen stays near
  black: nothing fills the tank.

## Materials

- `ember/vg2cB1EeJpo/` — our half of the `/ref` bundle (report, data, our
  same-beat shots of the 2026-10-24 version), saved with `tools/ref-keep.py`.
- The reference media and comparison sheets: the local `/ref` cache and the
  private archive (`tools/ref-archive.py`), never this repo.

## Resume here

- `npm run scene-check -- ember` for the numbers and the picture strips; next
  is the owner's look.
- `npm run dev`, then `/?audio=synthetic&bpm=120#/v/ember`.
- Same-beat comparison: `node tools/ref-shoot.mjs tools/.cache/refs/vg2cB1EeJpo --scene ember --port <port> --min-rank 8 --max-beats 8`
  (the bundle audio is silent, so this shows Ember at rest, as the reference
  is).
- Real audio: `node tools/tune-real.mjs ember --wav tools/.cache/tempo-tracks/around-the-world/audio.wav --port <port>`.
- Gotchas: Homebrew ffmpeg needed the old x265 keg on `DYLD_LIBRARY_PATH`,
  through wrapper scripts on `PATH` (`/usr/bin/env` strips `DYLD_*`); a
  shader compile error shows up in ref-shoot only as a mic timeout; the
  display's heat saturates easily on raw dye density (up to the sim's
  `DYE_MAX`), so a gain change that "does nothing" usually means the body is
  already at `BODY_TOP`.

## History

- 2026-10-21 — #652, first draft (noise fronts).
- 2026-10-24 — #652, rebuilt on the fluid sim.
- 2026-12-22 — heat ramp, warm air, sparks and a new set of controls.
