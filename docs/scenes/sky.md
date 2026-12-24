# Sky (`sky`)

Looking up at a soft early-evening sky: fluid-sim clouds ride one wind over a
far, paler cloud layer. Bass swings the sun's light on them, each kick lights one
from inside, and as a song goes on they gather low and spread again while the
evening sinks to gold and climbs back. The beat also plays through illusions of the viewer's own eye — streaks
of floaters a wandering brush stamps on each beat, a ring of light (pale,
or split into a spectrum by Rainbow) that glints through them on each beat,
Haidinger's brush turning over the centre of view and swelling on the beat,
and blue-field sprites darting all over the sky, surging on each beat. The
sky can run a 24-hour day with no night (Day drift, off by default). Featured: `stage: "released"` in
its `gallery` record (`sky/card.ts`).

## Where the code is

- `src/render/scenes/sky/card.ts` — the card, loaded with the page: id, name,
  `SETTINGS` and the `gallery` record (`scenes/sceneModules.ts`); `loadBody`
  imports `index.ts`.
- `src/render/scenes/sky/index.ts` — the scene module, loaded after first paint:
  re-exports the scene.
- `src/render/scenes/sky/sky.ts` — the whole scene (the body): `SETTINGS` comes
  from the card, the display
  shader (`buildDisplayFrag`), and the pure, tested helpers the render loop
  drives it with. The file header walks through every part.
  - Clouds: `DRIFTER_SEEDS` sources sized by `drifterSigma`, placed by
    `driftCenter`, carried by the wind (`carriedX`, `flowPace`) and gated on
    and off by `drifterPuff`, which Cloud cover opens; `bankPlace` gathers them
    low; `cloudLightSwing` turns the bass into light; `flashMayStart`, `pickFlash`
    and `flashAt` are Cloud flash; `smoothCloudLight` eases the readings; the far
    layer is `farDrift`,
    `farCloudFlow` and the shader's `farCloudAt`; the shader's `cloudBumpedAt` is the one cloud
    field that both the cloud pass and the floaters' keep-off check read.
  - Floater stamps: `stepBrush` (the wandering spawn point), 
    `pickSwarmCenter` (nudges a stamp to the clearest spot near the
    brush), `spawnFloaters`, `floaterCountFromEnergy`, `createWavePool`
    (per-stamp `life`), `waveLifeSec`, `floaterGain`; in the shader
    `streakDensity`, `floaterPath`, `floaterStrand`, `floaterProfile` and
    `drawFloater`, sized by `FLOATER_SCALE`. Floater glide shifts each
    stamp's grid by its own drift (step 4 of `main`).
  - Beat light waves: `sweepSlot` and the shader's `lightWaveAt`; Rainbow's
    colour comes from `spectrumAt` (ring spectrum, floater rim fringe).
  - Blue-field sprites: `spriteSpeed`, `advanceSpritePhase`
    (`SPRITE_PERIOD_SEC`); in the shader `spritesAt` and `spriteArc`.
  - Gradient dither: the last step of `main`.
  - The slow path: `pathBeats` counts a song's beats, `pathAt` turns them into a
    there-and-back, one for the light and one for Cloud bank.
  - Day cycle: `goldenShare`, `warmedPhase`, `dayRatePerSec`, `advanceDayOffset`, `nightSpeedup`,
    `sunElevation`; in the shader `dayWeights` and `dayMix` over the
    `DAY_KEY_E` keys.
  - Haidinger's brush: `advanceBrushPhase`; its beat swell `brushSwell`.
- `src/render/scenes/fluidSim.ts` — the stable-fluids solver, shared with Neon
  Fluid. Sky passes `SKY_SPLAT_SLOTS` as its `splatSlots` and `edge: false`.
- `tests/sky.test.ts`; the solver's pure helpers are tested in
  `tests/fluid.test.ts`.
- Shared systems: `beatListener.ts` (one shared `beat` listener — its
  edge feeds both the floater stamp and the light sweep); `sceneCommon.ts`'s common
  uniforms and `ROOM_UV_GLSL` (clouds use room space; the eye illusions use
  this device's own screen).

## References

No `/ref` video. The scene was built from still images the user pasted into
the build session, with sources not recorded, kept with our screenshots and
measurement scripts in the local bundle `tools/.cache/refs/sky-stills/`
(see its `README.md`). All were studied for look and structure only:

- Photos of eye floaters (bundle `ref/01`, `03`, `06`) — the floater look.
  `06` was decisive: a floater is a hollow, see-through tube with a bright
  rim and a dark fringe, and the dots are the same profile as a disk.
- Real-sky photos (`ref/02`, `04`, `05`) — cloud coverage, the hazy pastel
  palette, and internal shading contrast.
- Two web-page graphics of text-grid streaks (`ref/07`, `08`) — a slanted,
  stair-stepped streak of `>` with `_` along its fringe and an `o` hotspot.
  Their *arrangement* became how floater waves are laid out; the look stayed
  our floaters (see Decisions, 2026-09-24).
- Concept origin: the "Open Sky Illusions" preview artifact built at the
  start of the session, with seven candidate sky-gazing illusions. The user
  picked three: blue field entoptic phenomenon (later cut), floaters and
  Haidinger's brush.
- A product landing page's gradient background (the Codex page), pasted
  2026-09-27 as "the colour palette I like; the darkest it gets should be
  around there". Studied for its colour palette only; it set the Horizon
  glow key. Local bundle `sky-palette-ref`.
- A phone photo of fair-weather cumulus on a deep blue sky, pasted
  2026-09-28 with "too many settings right now". Studied for cloud
  structure (count, sizes, heaped outlines, lit tops over grey bases) and
  the midday blue. Local bundle `sky-cumulus-ref`.

## Measurements

- 2026-09-22 — open-sky photo (`ref/02`): 40.2% of pixels above lum 180,
  core ~242. Ours after the threshold fix: 40.4% above lum 200, core 248.5.
- 2026-09-23 — hazy cumulus (`ref/05`): lum p1 = 150, internal std ~24,
  shadow fold RGB ≈ (156,151,172), highlight ≈ (255,255,254). Ours: std
  ~13.9, accepted since run-to-run noise is large.
- 2026-09-23 — our dye density inside cloud (debug render): median ~0.8,
  p90 ~1.65, about 3× Storm's. So the shadow weights were recalibrated
  (0.85/0.52) rather than reusing Storm's (1.9/1.15), which collapsed
  shadow to ~0.
- 2026-09-23 — floater cross-section (`ref/06`, sky lum ~172): dark fringe
  −15..−20, rim +10..+15, interior +2..+4. Tube ≈ 0.034 of screen height
  wide (rim ≈ 0.007, fringe ≈ 0.008), strands 0.25–0.35 long, dot radius
  ~0.03. Ours after the rebuild: fringe −10%, rim +8%, interior +2%, with
  rim-to-rim 0.026 thinned to match 0.017.
- 2026-09-24 — text grid (`ref/07`, `08`): column pitch 19 px, row pitch
  26 px on a 740 px-tall frame (0.0257 × 0.0351 of height). Glyph RGB
  ≈ (225,232,253) on (160,183,249). `>` is ~11×10 px with a ~2.5 px
  stroke, `o` ~12 px, `_` ~12 px with a ~7 px gap.
- 2026-09-24 — sky colour. The pre-change sky was hue 220°. The first
  pink-purple pass (zenith 239°, horizon 274°) was too purple. Final:
  zenith 234°, horizon 257°, brightness 0.67 → 0.61.
- 2026-09-24 — `?audio=synthetic` over ~8 s: 16 broadband onsets, 0
  low/mid/high onsets.
- 2026-09-24 — a drifted day spends under 10% of its time in the skipped
  night (`nightSpeedup`, pinned by a test).
- 2026-09-27 — darker, narrower sky (`SKY_SPREAD` 0.6, `SKY_LEVEL` 0.86).
  Mean colour of the top and bottom tenth of a 1280×800 frame, Day drift 0,
  clouds included. Early evening (Time of day 0.71): hue 226° → 315°
  became 229° → 261°, lightness 0.49 / 0.81 became 0.42 / 0.71. Sunset
  (0.745): 242° → 8° became 259° → 357°, bottom saturation 0.89 → 0.53.
  Midday barely moves (217° / 214° either way).
- 2026-09-27 — sun pushed out (`SUN_DISTANCE` 1.4). By the shader's own
  glow terms at the default Time of day (0.71), the nearest frame edge
  was 0.16 from the sun (halo 0.68, core 0.24 of full strength) and is
  now 0.54 (halo 0.27, core ~0). At noon the sun moved from on the top
  edge to 0.2 above it. Bottom-tenth lightness at golden hour (0.745)
  went 0.67 → 0.63.
- 2026-09-27 — palette reference (`sky-palette-ref`, background only,
  text and the app window masked, `measure_palette.py`): hue p5..p95
  224°..244°. Luma p10 / p25 / p50 / p75 / p90 = 0.30 / 0.53 / 0.64 /
  0.76 / 0.86, darkest 5% (0.108, 0.137, 0.322). k-means palette, dark to
  light: (0.152, 0.179, 0.395), (0.420, 0.445, 0.690), (0.468, 0.524,
  0.883), (0.604, 0.636, 0.885), (0.710, 0.747, 0.941), (0.847, 0.861,
  0.970).
- 2026-09-27 — our new floor (Time of day 0.9), measured the same way:
  hue 227°..235°. Luma 0.31 / 0.35 / 0.56 / 0.75 / 0.88. Palette (0.255,
  0.304, 0.690), (0.354, 0.397, 0.742), (0.471, 0.507, 0.805), (0.608,
  0.631, 0.869), (0.735, 0.754, 0.950), (0.871, 0.888, 0.998). The light
  and mid tones match. The dark end stops at luma 0.31 (the reference's
  corners reach 0.14), and the gradient keeps more of the frame near the
  zenith, so the median is 0.56 vs 0.64. Before this, the floor's top was
  navy, about (0.21, 0.17, 0.29).
- 2026-09-28 — cumulus photo (`sky-cumulus-ref`, `measure_clouds.py`,
  cloudness from blue-minus-red): coverage 32.8%, 8 clouds ≥ 0.3% of the
  frame plus 7 smaller pieces, the biggest holding 27% of the cloud area,
  size (equivalent diameter / sqrt(frame area)) p50 0.21, outline
  crinkliness 3.1 (the haze between clouds counts). Clear sky top (0.231,
  0.366, 0.590), bottom (0.332, 0.508, 0.700). Cloud luma p5 / p50 / p95
  0.77 / 0.84 / 0.90.
- 2026-09-28 — ours before the rework, same portrait frame at noon: one
  smoky hook-shaped mass, 3 clouds, the biggest holding 93%, crinkliness
  2.3, and a pale horizon with no clear sky in the bottom fifth.
- 2026-09-28 — ours after the cumulus round (reverted the same day, see
  Decisions), two samples 20 s apart: coverage 27–28%, 7–8
  clouds plus fragments, the biggest 24–33%, size p50 0.17–0.22,
  crinkliness 1.5–1.6. Clear sky top (0.231, 0.368, 0.593), bottom
  (0.328, 0.501, 0.697). Cloud luma p5 / p50 / p95 0.85 / 0.95 / 0.96.
- 2026-09-28 — frame rate, real GPU, 2560×1600: 120 fps before (the
  display cap), 48 with the cumulus round's edge noise, 120 again once
  clear sky skipped it.
- 2026-10-04 — banding: a contrast-stretched patch of the early-evening sky
  (default look, 1600×1000, real GPU) showed clean 8-bit steps, each a
  row band with a faint colour cast where the channels stepped on different
  rows. With Gradient dither at its default the same patch is even grain.
- 2026-10-04 — GPU cost of the rainbow/sprites/glide/dither round,
  `tools/gpu-bench.mjs` at 2560×1600, interleaved with main's `sky.ts`: the
  GPU kept switching between two clock states, so read the ratio, not the
  ms. In the fast state main 5.7 ms, this round 7.1–7.2 ms; in the slow
  state 15.0–15.4 against 18.5–22. Sprites were the first draft's big cost
  (+6.5 ms in the slow state with a 3×3 cell search); the 2×2 search and
  the reach cull brought that down to the numbers above.

The clouds answer the beat: bass swings the light on them and each kick lights
one from inside, while the sky behind stays still. The eye's own illusions (a new
patch of floaters, the ring of light through them, the bowtie's swell) come on
the same beat. The scene was calm on purpose until 2026-12-23.

## Decisions and pivots

- 2026-09-22 — Concept: a real gas sim for clouds, with the music carried
  by sky-gazing optical illusions. v1 had blue field dots, floaters and
  Haidinger's brush (#133, `36608e4`).
- 2026-09-23 — Blue field dots cut; they read as noise. A gain/gamma
  density remap couldn't make a cloud edge (a smooth remap of a smooth
  field stays smooth), so it became a real `smoothstep` threshold.
  Floaters became curved strokes (`19477e3`).
- 2026-09-23 — Storm's two-tap shadow ported to 2D for internal folds,
  and a ring floater variant added (`512bbd4`).
- 2026-09-23 — "Floaters look horrible, can't you compare to the image?"
  The size and aspect statistics had missed that the path was a zigzag:
  independently hashed kinks per point. The path is now heading-integrated
  (`c16982b`).
- 2026-09-23 — The new floater photo showed hollow refractive tubes, so
  floaters were rebuilt as a signed-distance profile that modulates the
  sky multiplicatively (`5825e44`), then shrunk (`34dab4e`).
- 2026-09-23 — Clouds were "one big blob". Ten small spread drifters
  replaced three centre-hugging ones, and the sim's 4-slot splat cap
  (sources past 4 silently dropped) was raised to 12 (`35d9416`).
- 2026-09-23 — Floaters now appear only in waves, as drifting swarms
  that keep off the clouds (`8c88b80`). Floaters form and dissolve one by
  one, and strands are aligned (`4bbc04f`).
- 2026-09-24 — Waves fire on treble, and the text-grid refs arrived. I
  first built literal `>`/`_`/`o` glyphs; the user asked to keep the tube
  floaters and only arrange them like the symbols (`b1dc34a`). Then 2.5×
  smaller (`0e4e094`).
- 2026-09-24 — Darker sky with a slight pink-purple cast, and stronger
  floaters. A rainbow beat wave across the whole sky was rejected: waves
  go only through the floaters (`bf9f548`, `6750ed7`).
- 2026-09-24 — Day cycle, done for quality: key colours on sun elevation,
  a sun halo, sun-lit clouds, stars. The first pass included night
  (`6750ed7`).
- 2026-09-24 — Light waves as thin, dim, fast radial rings in the sky's
  own tints, not a rainbow band. Floater visibility and sustain settings
  added (`535ce65`).
- 2026-09-24 — "Skip night sky": elevation floored at the horizon-glow
  key, drift speeds through those hours, stars removed (`1ad78c0`).
- 2026-09-26 — Patch bay: nine settings carry a `drive` jack, every one
  Scene-default so the look at default didn't move (checked against
  before/after headless screenshots). `waveStrength`'s jack owns the floater
  wave trigger *and* grade (`drives.fired()`/`drives.value()` around the
  treble listener, which still advances every tick so its hold clock keeps
  running — physarum's `beatSeeder` note); `lightWaves`' owns the beat sweep
  the same way; `brushOpacity`'s Scene composite is the shader's own
  `(1.0 - 0.4 * uEnergy)` dim; the remaining six are "steady" ports on the
  ambient amounts (Cloud cover, Flow speed, Turbulence, Floaters, Cloud
  brightness, Floater visibility). Section drops still fire their own wave
  as a scene layer beside the drive (moire's blackout precedent), and
  `waveFrequency`/`floaterSustain`/`timeOfDay`/`dayDrift` deliberately carry
  no jack — hold, lifetime and day-timeline params, per drives.ts's
  boundary; `sky.test.ts` pins both the jack list and the exclusions.
- 2026-09-26 — Wave strength made the master spawn param. Both amounts at
  0.00 still spawned full-size floaters: render() never read them, the
  shader's swell `mix(1.0 - uWaveStrength, 1.0, amp)` *collapsed to full
  size* at amount 0 (lower slider = fatter light tick), and Floaters was
  floored at 0.1. Now `spawnWaveStrength` gates both spawn paths (treble/
  wired and the drop layer) on wave amount × floater product × graded
  strength > 0 — the same product the shader's new off-gate checks, so a
  live wave dies the instant either slider hits 0 — and
  `streakDensity` scales the swell by `uWaveStrength / WAVE_STRENGTH_REF`
  (REF interpolated from the setting's own default, so at the default the
  factor is exactly 1.0 and the shipped look is unchanged). Stronger signal
  → bigger wave at every slider position now, not just near the top.
- 2026-09-26 — Floater rework: one param plus a brush. The two size dials
  (Floaters × Wave strength) read as confusion, so Wave strength and Wave
  frequency were retired outright and spawn became a single mechanism: the
  invisible floater brush (`stepBrush`, stride = the new **Brush move**
  setting) steps on each spawn event and stamps a streak where it stands
  (`pickSwarmCenter` now scores candidates in a ring around the brush,
  cloud drifters only, so a trail accumulates; the shader cloud fade stays
  the second net). **Floaters** owns everything else: its drive gates the
  event (Scene = the shared beat listener, one stamp per beat), grades the
  count (`floaterCountFromEnergy`, loudness-riding), and 0 stops both
  spawning and live drawing (`spawnFloaters` + the shader off-gate, same
  product both sides). The section-drop wave layer went with Wave
  strength; the `streakDensity` swell/anchor curve collapsed to
  `density × amp`. Headless proof: wire Floaters to a Beat grid, watch the
  trail advance, force the amount to 0, watch it vanish.
- 2026-09-27 — Back to the public repo. Sky had gone to the private
  paid-scenes repo on 2026-09-25 (possible paid scene); the user moved it
  back, so it's a free AGPL scene again, at `src/render/scenes/sky/`, with
  its record here instead of the private `RECORD.md`. A review on real
  music and synthetic audio (real GPU, ~57 fps) turned up the list under
  Known issues.
- 2026-09-27 — Featured rather than a draft, on the user's call, in the
  same round that featured Physarum 2 and moved Physarum and Slats behind
  the draft toggle (#173). Replayed onto `main` from #170, whose branch
  predated Physarum 2's registration and no longer merged cleanly.
- 2026-09-27 — "Sky a bit darker, and the spectre narrower." Read as the
  sky's colour range, which ran navy to coral at sunset. Two whole-sky
  trims now apply after the day keys and the sun's glow: `SKY_SPREAD`
  pulls each sky pixel's hue and saturation toward the gradient's mid
  colour while keeping its brightness, and `SKY_LEVEL` dims it. Clouds are
  untouched, so they stand out a little more. The gradient's bounds became
  named constants (`SKY_GRADIENT_LO`/`HI`), so every value the new Sky
  tuning bench sets has a name in `sky.ts`. The bench (Materials) runs
  the real `skyFluidSim.ts` under a port of the sky and cloud passes, with
  compare and variations; the user picks the final look there.
- 2026-09-27 — "I want the sun further from the frame." The sun's path
  hugged the frame (on the top edge at noon, just past the right edge by
  early evening), so its halo and core washed a corner. `SUN_DISTANCE`
  scales the whole path outward from the frame's centre; the bench has
  it as its Sun distance slider.
- 2026-09-27 — "I like the colour palette here; something around there
  should be the darkest it gets", with a pasted indigo-periwinkle-lavender
  gradient. The darkest state is the Horizon glow key, which the sky holds
  from sunset to sunrise. It went from navy over coral to that palette:
  zenith and horizon solved through the sky trims (`solve_key.py`) for a
  saturated indigo top and a lavender-white bottom, lavender-white clouds
  over periwinkle shade, and a lavender sun glow in place of orange.
  Golden hour stays the one warm key. Its top is now as dark as the
  floor's (luma ~0.31), and the floor reads more vivid than the default
  early evening, which the narrowing left a greyish lavender.
- 2026-09-28 — "Too many settings right now", with a photo of scattered
  fair-weather cumulus. Read as: fewer bench controls, and clouds like
  that. Side by side ours was one smoky hook; the rounds that followed:
  - Smoke tails came from the drifters' push shearing each puff; a weak
    push (`DRIFTER_FORCE` 10 → 1) and more viscosity keep puffs compact.
  - Smooth potato outlines: value noise only wobbles an edge. The edge is
    now carved by a cellular "puff" noise (`puffNoise`), subtracted rather
    than multiplied, so it bites the thin edge into round bulges and
    leaves dense interiors whole. The noise runs in the dye texture's
    square texels; in plain uv it was stretched by the frame's aspect.
  - Shading taps read the carved field, so each bulge shades the one below.
  - Clumping was the puff timing, not the flow: at any moment the sources
    that happen to be puffing can sit together and merge. More, smaller
    sources (`SPLAT_SLOTS` 12 → 20) with longer on-phases spread them.
  - The midday key was solved to the photo's blue, compensating the noon
    sun halo, and `SUN_DISTANCE` went 1.4 → 1.7 so the halo stops lifting
    the top.
  - The new edge cost the frame rate (120 → 48 fps); clear sky now skips
    it, which is exact, since it can't reach any threshold there.
  The bench dropped to six controls up front (Sky brightness, Colour range,
  Sun distance, Cloud amount, Cloud size, Bumpiness), the rest folded
  under More controls; its presets and "Before today" went.
- 2026-09-28 — "In the end you definitely made it worse." The cumulus
  round's scene changes are reverted: `sky.ts` and `skyFluidSim.ts` are
  back to the palette-matched commit (soft fluid clouds, 12 slots, the
  strong push, midday key and `SUN_DISTANCE` 1.4 as before). Every round
  was judged on the photo's portrait frame, where the numbers converged;
  on the wide desktop frame the result was small hard-edged blobs that
  looked pasted on, and none of the matched numbers said so. The soft
  airy clouds with wispy tails were the better look. The six-control
  bench stayed, pointing at the restored clouds. Lesson: judge a look
  change on the frame the user watches, side by side with the previous
  version, not only against the reference.
- 2026-09-28 — Drive-defaults audit: "if a parameter doesn't have a driver
  it should not affect the scene; wire it appropriately to what they were
  using as default, rather than turning it off by default" (one of four
  featured scenes audited — see caustics.md, physarum2.md, chladni.md for
  the others). Cloud cover, Flow speed, Turbulence, Cloud brightness and
  Floater visibility had each shipped as a "steady" Scene-default jack that
  only ever reacted once someone patched a source; each now defaults to a
  real signal (Section intensity, All level, Bass level, Mid level, Treble
  level) lifted on top of its own slider (`liftByDrive`/`skyLift`, identity
  at drive 0, `SKY_DRIVE_LIFT` 0.5) instead of a bare `slider * drive`,
  which dropped every one of them to its floor the instant its jack was
  unplugged. Brush opacity's "dims with energy" Scene composite became a
  plain All level default with the dim factor itself moved outside the
  drive macro (`1.0 - 0.4 * brushOpacityDrive(uEnergy)`) — the same look at
  default, but the old `brushOpacityDrive(1.0 - 0.4 * uEnergy)` zeroed the
  whole factor, brush gone entirely, once unplugged. Checked headless
  (synthetic 120 BPM, t=8 s and 10 s, before vs after): at default the soft
  clouds read the same, a touch fuller as the music lifts them; with all six
  jacks unplugged the old build collapsed to faint wisps, the new one shows
  the sliders' own full clouds. The streak-wind
  formula dropped its own `flowSpeedDrive(1.0)` factor outright: Flow
  speed's drive already moves the fluid (through the sim's dt/force), so
  reading it a second time in the wind formula made every streak jump the
  instant any source was patched in. Floaters and Light waves were left
  alone — real composites, not disguised constants.
- 2026-10-02 — Review pass: Sky's private copy of the fluid solver is gone.
  `sky/skyFluidSim.ts` differed from `fluidSim.ts` only in the splat slot
  count, so the count became `createFluidSim`'s `splatSlots` option
  (`SKY_SPLAT_SLOTS` here; `sky.test.ts` checks `DRIFTER_SEEDS` fits) and Sky
  imports the shared module. Sky also passes `edge: false`: it only samples
  `dyeTexture()`, so the Sobel edge pass and its mip rebuild no longer run
  every frame. Checked with `tools/gpu-bench.mjs` dumps of frames 30 and 75
  before and after: 0 pixels changed. The sim solver itself is now shared
  territory (no scene's version moves when it changes).
- 2026-10-02 — Review pass: Time of day is exempt from the device-wide
  Master and Expansion dials (`masterScale: false`). It is a position on a
  24-hour clock, so at Master 0.6 the early-evening 0.71 used to resolve to
  a near-noon 0.43 while the slider still read 0.71 (and Day drift started
  from the wrong hour). Day drift, a rate, stays scaled. Also dropped a stale
  sentence from the drifter comment that described the old three-source
  central blob. No change at the default Master and Expansion.
- 2026-10-02 — Review pass: the seeds the shader hashes are wrapped to
  `SHADER_SEED_PERIOD` on upload (stamps in `createWavePool`'s `upload`,
  sweeps where `sweepSeed` is filled). They counted up for the whole session
  and went straight into `hash21`'s `fract(seed * 123.34)`, so after a few
  thousand stamps (hours of a gig) fp32 left it a handful of values and every
  streak came out nearly the same shape and slant. The JS counters (brush
  walk, swarm centre) keep the full count. Bench dumps of frames 30, 75 and
  200 are identical to before: the first period of stamps and sweeps hashes
  exactly as it did.
- 2026-10-02 — Review pass: the floater stamp loop now culls each stamp
  against its own long half-axis (`STREAK_CULL2`, derived from `STREAK_RAG`
  and `CELL_T_FRINGE`) instead of the largest any stamp could have. Beyond it
  a stamp's density cannot pass `CELL_T_FRINGE`, so the cull is exact: bench
  dumps of frames 30, 75 and 200 (with floaters on screen) show 0 pixels
  changed. Most pixels were running the full `streakDensity` for every live
  stamp; the bench gpu time dropped a little (3.6 to 3.1-3.6 ms, noisy).
- 2026-10-02 — Review pass: the cloud bump and wisp noise followed the mobile
  seams rule in `src/render/noiseHash.ts`. They added the raw session time to
  the noise coordinate and hashed with `fract(p * 123.34)`, the pattern that
  breaks into cell-aligned seams on phone GPUs within hours (and on desktop
  later). `vnoise` now hashes the integer cell with `NOISE_HASH_GLSL`, and the
  drift is a per-octave offset computed in float64 and wrapped on the JS side
  (`cloudNoiseFlows` -> `uCloudFlow`); the streaks' row fray shares `vnoise`,
  so it moved to the integer hash too. Same scales, drift speeds and value
  statistics, so the clouds read the same (checked side by side, bench frames
  30/75/200 and live shots) but the exact pattern differs, so those frames
  changed by design. Not checked on a real phone.

- 2026-10-04 — "Look at the sky, think if there is anything we can
  change to make it better. I want the wave to have a bit of rainbowish
  effect, and add this optical illusion where we have dots all around."
  I named four improvements from a desktop screenshot: banding, floaters on
  a rigid grid, invisible beat effects, and cloud smoke tails. Asked which
  wave and which dots; the answers were "both" (the light wave and the
  floater streaks) and blue-field sprites (the dots cut on 2026-09-23). The
  user took dither, glide and visible beat effects but not the smoke tails,
  "all with controls exposed". Four new settings:
  - **Rainbow** (Look, no jack): the light ring's tint is pulled toward a
    spectrum laid across its width, red leading and violet trailing. The
    floaters get a prism fringe (the tube profile read further out for red,
    further in for blue) plus a rim tint that drifts through the spectrum
    along a streak. At the default the rims show colour between beats too.
  - **Blue-field sprites** (Look, jack default plain Beat): comets with
    short tails on curved paths, one per screen cell at most, sparse at the
    centre of view and mostly hidden by solid cloud. The beat pulse surges
    their clock (`spriteSpeed`, 1 at drive 0) and stretches their tails.
    The v1 dots read as noise; these move like the real thing and carry
    the beat.
  - **Floater glide** (Motion, no jack): each stamp's grid is the shared
    screen grid shifted by glide × its own drift, so at 1 a streak's
    floaters keep their shapes and glide with the wind (0 is the old
    switching grid, pixel for pixel). Once grids differ, overlapping streaks
    clipped each other's floaters at cell edges, so a pixel now draws the
    runner-up streak too whenever its cell isn't the winner's.
  - **Gradient dither** (Look, no jack): triangular per-channel noise of up
    to `DITHER_LSB` 8-bit steps as the last step.

  Beat effects, on the existing sliders: the light glint now also lights a
  pixel-or-two halo around each tube (`SWEEP_HALO_PX`, cut well inside the
  cell — a wider halo showed the cell squares) at a higher `SWEEP_ALPHA`.
  Haidinger's brush swells on each light-wave beat (`brushSwell`). Its tint
  became an additive warm/cool lift: the first try, multiplying the blue
  sky by yellow, made a big olive propeller. Checked headless on the real
  GPU at 1600×1000 with Floaters and Light waves wired to the Metronome:
  defaults, Rainbow 1 with pinned floaters, sprites at 1.
- 2026-10-08 — Light waves and Floaters became hit drivers (the Reaction row, Flat or Sized; drives.ts's header, "Hit drivers"). Sized scales each wave's brightness (a per-slot uSweepAmp next to the start times) and the floater count of a stamp by how far the hit stood out; Flat, the default, is unchanged. Their built-in Scene reaction feeds the detector the beat pulse.
- 2026-10-08 — Legal audit: Sky's own `hash21` was the fract/dot hash
  from a Shadertoy author (Art of Code) whose terms are unclear; the repo
  had retired it everywhere with `FLOAT_HASH_GLSL` (#135) and Sky brought
  it back under an "independently written" comment. Sky now pastes
  `FLOAT_HASH_GLSL` for its one-shot draws (seeds, sprite ids, dither),
  the bench page hashes its lattice with lowbias32, and
  `tests/noiseHash.test.ts` fails if the old constants appear in `src/` or
  `docs/` again. Seeds still wrap to `SHADER_SEED_PERIOD`: the shader
  scales them into sin() phases and noise coordinates too. Headless on the
  real GPU at 1280×800, before and after side by side: the clouds are
  identical (they hash with `NOISE_HASH_GLSL`); only which spots the
  floaters and sprites land on moved.
- 2026-10-24 — Id, name, settings and gallery record moved to `src/render/scenes/sky/card.ts`, so the scene's code loads after the page's first paint. Nothing visible changed. (#536)
- 2026-10-30, #804: Flow speed's drive and the number of Floaters a beat
  releases moves with Level, which now reads audio v6's Loudness (the song's
  loudness on a fixed decibel scale), not the band mean.
  - tune-real on a real song (around-the-world) then silence, before →
    after: at full level change median 0.59 → 0.65, p95 0.8 → 0.93 on the
    song, median 0.2 → 0.2, p95 0.31 → 0.31 in silence; hits a minute 404 →
    400 on the song, 0 → 0 in silence; with the song 20 dB down change
    median 0.58 → 0.62, p95 0.84 → 0.84 on the song, median 0.19 → 0.19, p95
    0.31 → 0.31 in silence; hits a minute 404 → 402 on the song, 0 → 0 in
    silence.

- 2026-12-22 (#902) — Scene factory round, from "delete useless controls, some have
  a bad range, and the default setup is behind". 16 controls became 13, nine
  in plain view.
  - Cut: Turbulence (0% change at every value; `SKY_CURL` holds it) and Brush
    move (it only moved where a patch lands; `BRUSH_STRIDE` holds it).
    Floater visibility merged into Floaters, which now sets how many and how
    clear; a look saved with visibility at 0 shows its floaters again.
  - Behind advanced: Floater sustain, Floater glide, Centre bowtie (was Brush
    opacity: twice the range on the same scale, no wire, hidden by cloud) and Gradient dither,
    which shows no change at any value; whether it goes is the owner's call.
  - Repaired: Cloud cover runs from a clear sky to a mostly covered one. Flow
    speed moves the clouds themselves on the streaks' wind, up to four times
    the default pace, with a second sim step where one can't keep up. Cloud
    light (was Cloud brightness) follows the loudness instead of the mids,
    smoothed. Light waves, Rainbow and Light specks (was Blue-field sprites)
    got a top end that shows. Time of day lost its dead half (0.24 to 0.76).
  - Default: Day drift 0, so the approved evening stays. The bare sky's top
    tenth at 0, 5 and 10 minutes: (0.332, 0.376, 0.534), (0.333, 0.377,
    0.537), (0.331, 0.375, 0.533); the version before went to (0.273, 0.406,
    0.636).
  - Picture: 16 sources instead of 10, few wide and many small, pushed by
    size so a small one stays a puff; a far layer in perspective with haze
    toward the horizon;
    a rim of light on the sun's side; dusk leaning violet, not grey, when
    quiet; the first seconds run ahead so the sky doesn't open empty.
  - No resting Finish. At 0.3 two blind judges saw no difference, at 0.9 both
    preferred the sky without: grain and dark corners lay on it like dust. The
    scene dithers its own gradients.
  - Default: Light specks 0.4 to 0.3, still under where a still frame reads as
    a starry sky.
  - Tried and taken out: wider sources (radius 0.055 to 0.12, the plan's
    figures) joined into one or two smooth blobs; sources as small as 0.026
    with the full push smeared into commas; a plain brightness dim in silence
    turned the clouds dirty grey; more light specks at the default looked
    like stars; the edge noise as plain light and dark made a cloud look like
    mottled stone, and the same noise folded into creases showed its square
    lattice; a warm rim, which the lavender swallowed; and round puffs lit one
    by one, which looked like crumpled paper and led back to the heaped
    clouds turned down on 2026-09-28. The body stays soft, as asked for then.
  - Golden hour from the music (2026-12-23): Cloud light's loudness, read
    over several seconds, sinks the evening sun from Time of day toward the
    golden key and never past it (`warmedPhase`). Silence rests in the
    approved evening. It gives back the travel of colour that Day drift 0
    took away, and the song sets it, not a clock.
  - The scene line, before and after:

    | Frame used | Song against silence | After a kick | Lightness | Flashes/s | Verdict |
    |---|---|---|---|---|---|
    | 64% | 1.8x | +5% | 62% | 0 | moves 1.8 times as much with a song as in silence, wants 2; a kick adds 5% movement, wants 20% |
    | 86% | 2.7x | +7% | 64% | 0 | pass (calm on purpose, so held to the loudness) |

  - `tune-real.mjs` on a 117 BPM song, then silence, measured again after the
    review: change median 0.58 and 0.15, p95 1.24 and 0.21; 231 and 0 hits a
    minute.
  - GPU at 1920x1080, four interleaved rounds of 500 frames: median 3.72 ms
    before, 3.97 after; bare sky now skips the cloud noise. The opening two
    seconds cost twice that (3.71 before, 7.32 after), three sim steps a frame
    and never more.
  - Two blind judges chose the new look (88% and 72% sure); a third scored it 26
    of 32 on the bar in `docs/scene-factory.md`, against 20. What the old one did
    better: it travelled further through the colours of a day, where this one
    keeps to one warm family while the song is loud.
  - Review (2026-12-23): the far clouds had kept up with the near ones or passed
    them; they now drift at 0.1 to 0.4 of that pace at every aspect. Flow speed's
    loudness is smoothed like Cloud light's, so the wind no longer surges on a
    kick. The evening pull starts from nothing at noon, the left edge lost its lit
    stripe before noon, and a resize runs the opening again.
- 2026-12-23 (#925) — Second scene factory round. Blind agents had marked the first at
  18.5 of 32: the same scattered clouds in new places, a steady light, and no hit
  on any cloud. This round had two numbers to reach, Light swings 1.6x and Change
  in 10 s 3.5.
  - The scene line, before and after:

    | Frame used | Song against silence | After a kick | Light swings | Change in 10 s | Lightness | Flashes/s |
    |---|---|---|---|---|---|---|
    | 86% | 2.7x | +7% | 1.0x | 2.1 | 64% | 0 |
    | 82% | 11.2x | +49% | 1.5x | 5.0 | 55% | 2.5 |

  - No longer calm on purpose. The line that said the clouds never answer the
    kick is gone: Cloud flash and the bass take After a kick past the +20% every
    other scene is held to.
  - Cloud light reads Bass, not Level. A mastered song's loudness stays between
    0.75 and 1, so a light on it stood still; bass runs through its whole range
    inside a beat. The slider is now the light a silent sky rests at, and a song
    swings it both ways (`cloudLightSwing`). The lit side carries the swing and
    reaches deeper into a cloud as it brightens; the colour of the shade and the
    sky hold, and the far layer swings along. Between two notes a cloud stays a
    violet shape: it first sank to near black, and both blind judges, who chose the
    new picture all the same, said that looked like flashing.
  - Never more than three flashes a second. Clouds fill more than a quarter of the
    frame, and with a kick every 0.3 s their light flashed four times. When two dips
    came close together, `followBass` leaves the next one out and the clouds stay lit
    through that note.
  - Cloud flash (new): each kick lights one cloud from inside, never the same
    twice running. It outlasts the bass's own fall, or it was lost among clouds
    that were all bright.
  - The slow path (new): the evening's light travels to gold and back in 100
    beats, the clouds gather low and spread in 60 (Cloud bank, new), so the two
    fall out of step. Time of day and Cloud bank got a Section wire that only
    leans on it; unplugged, Time of day holds its light still. Silence nearly
    stops both. Section stands near 1 for the first 40 s of a song and then sinks,
    though it stays as loud; read as it was, it took the gold away for the rest of
    the song (`goldenReach`; `--played 120` shows a scene that late).
  - Darker evening and golden sky, so a lit cloud is a highlight: the owner asked
    for a darker sky twice. Level alone went to slate and brown, so the evening
    keeps its violet (`EVENING_CHROMA`) and a golden sky gets a plum top. The
    approved evening keeps its hour but is dimmer than it was, and the top at gold
    is darker than the "darkest it gets" of 2026-09-27: the owner should look at
    both. Midday and the afterglow take half of it (`DAY_DIM`): at noon the light
    then swings 1.4x and ten seconds change 4.5, against 1.3x and 4.0 without.
  - Ranges: Floater sustain ends at 4 s instead of 8 (0.4 draws the old 0.35);
    Day drift starts at a ten-minute day instead of half an hour; Flow speed
    reaches 6 times the default pace instead of 4; Centre bowtie runs 0 to 1 and
    shows at its default, with no sharp point in its middle; Light specks shows
    from its low end, and its specks swell and brighten on the beat. Cloud cover's
    low end fades slowly, and 0 keeps thin far cloud. Cloud cover's default rose
    from 0.5 to 0.7, because the clouds carry the light.
  - Light waves is now called Floater glint. It and Rainbow are advanced.
  - Light specks fade out over dark sky (`SPRITE_DARK`), where they were stars,
    and their default is lower.
  - Tried and taken out: the flash at the plan's strength (changed 5%, lost among
    the bright clouds);
    a bank on a 48-beat cycle, which drew tall columns behind the falling clouds;
    small far clouds standing at mid-frame in the bank, which grew out of the
    large ones like thumbs; a far veil at 0.42, whose soft squares showed high in
    the frame; the bowtie at the plan's strength, a coloured cross over the scene.
  - The review: a flash from before a change of audio source no longer comes back;
    Light specks turned up shows over a dark sky again, where at its default a few of
    them would be stars; its largest specks are round, neither cut off nor cut in
    half, and still have room to swell on the beat.
  - Cloud flash keeps to three a second too. Each lights another cloud, so what
    counts is how many start (`flashMayStart`). One lit cloud covered a third of a
    phone's frame and under a tenth of a laptop's: wired off the beat at full, it came
    to four a second there with the bass's own light. On a narrow frame it now lights
    less (`FLASH_ASPECT`), and the count stays at three, 3.5 at one tempo.
  - `tune-real.mjs` on a 121 BPM song, then silence: change median 3.81 and 0.18,
    p95 15.33 and 0.24; 441 and 0 hits a minute.
  - GPU at 1920x1080 on a busy machine, eight interleaved rounds of 200 frames:
    median 11.7 ms before, 12.0 after, so about the same. The absolute figures are
    three times a quiet machine's.

## Tuning notes

- Scene-default stamps ride the broadband onset detector, which the
  synthetic feed barely trips, so for headless floater screenshots wire the
  Floaters jack to a **Beat grid** source instead (fires off the beat
  clock), and Reset to scene default afterwards. Real music needs nothing.
- The default Time of day (just after 0.7) lands on the early-evening key,
  the look the user approved before the day cycle existed. A test pins it.
- At the current `FLOATER_SCALE` the tubes are only a few pixels wide, so the
  profile floors its bands at `FLOATER_MIN_PX`.
- Cloud size decides the look more than anything: past `DRIFTER_SIGMA_MAX`
  neighbours join into one blob, and under `DRIFTER_SIGMA_MIN` the push smears
  a puff into a comma.
- Light swings comes from three things together: how dark the sky is
  (`EVENING_LEVEL_HIGH`, `EVENING_LEVEL_LOW`), how far down the clouds go between
  two notes (`CLOUD_DUSK`, `CLOUD_SHADE`), and how much of the frame is cloud.
  Two bass-heavy songs already flash 2.5 times a second against a limit of 3, so
  after changing any of them, or `followBass`, look at Flashes/s.
- The path starts at the spread, violet end on every mount, so a check over the
  first seconds never sees the bank or the gold; use `--stills 2,12,22,32`.
- No `/tune sky` pass yet.
- Sky colours and cloud shapes are tuned on the Sky tuning bench
  (Materials): the same sim and shader maths, six controls up front and
  the rest under More controls, looks saved to its `looks` collection. Its display shader is a hand
  port, and since 2026-12-22 it is behind (sources, far layer, rim, relief, and all of
  the 2026-12-23 light),
  so after changing the sky or cloud passes in `buildDisplayFrag`,
  re-port them in `bench.html` and rebuild with `build_bench.mjs`.

## Known issues and next steps

- Review, 2026-09-27 (headless, real GPU, synthetic 120 BPM and Billie
  Jean through the fake mic):
  - The early evening lasted under half a minute. Fixed 2026-12-22: Day
    drift defaults to 0.
  - Floaters sit on a fixed screen grid (`FLOATER_CELL`), so a drifting
    streak moves by cells switching on and off. Fixed 2026-10-04 by
    Floater glide (default 1); the clouds share the streaks' wind since
    2026-12-22.
  - The two beat-driven effects besides the stamps are hard to see:
    light-wave glints only light pixels inside tubes a few pixels wide,
    and Haidinger's brush wasn't visible in any frame at default opacity.
    On real music the stamps are the only visible reaction. Addressed
    2026-10-04 (glint halo, brush beat swell, sprites surging on the
    beat), checked only on the synthetic feed so far.
- The smoke-tail strands that sometimes trail off a cloud (the drifters'
  push shearing a puff) were raised 2026-10-04 and left as they are.
- Where three or more gliding streaks overlap, only the two densest draw,
  so a third can still be clipped at a cell edge.
  - Wiring a pulsing source to Floaters (from code, not seen): the shader
    reads `uFloaterDensity * floaterDensityDrive(1.0)` every frame for
    both streak size and the off-gate, so every live streak shrinks and
    vanishes between pulses rather than only the spawn following them.
  - Faster than 120 BPM, the longest Floater sustain still outruns
    `MAX_WAVE_BURSTS`, and the oldest live streak is cut off mid-life.

- Waiting for the owner: whether Gradient dither's slider goes, and whether the
  beat's light wave may also cross the clouds.
- Light specks' wire (the surge on the beat) still measures 0%: at the default
  there are only a few, each a few pixels wide.
- Rainbow and Floater glide measure as barely showing. Both only touch the small
  floater patch, and the owner asked for both.
- The gathered bank is large clouds joined into one or two masses. Small far ones
  above them, which would give it depth, don't stand apart yet: they need a layer
  of their own, since one fluid joins whatever comes close.
- Clouds have no middle-sized structure inside; several tries are in the
  2026-12-22 round.
- For the owner to look at: how dark the golden sky's top gets, and whether the
  swing of light on every bass note is too much for this scene (Cloud light's wire
  strength turns it down).
- `/tune sky`; `minQuality` is unset, and there's no floor-tier stress
  test.
- Haidinger's brush turns at a fixed real-time rate, not tempo-locked (an
  open choice).
- Re-patching Floaters or Light waves bypasses the beat listener's hold
  (the one-per-beat cadence belongs to the Scene default only — the
  listener still advances, unused, so its clock stays warm for switching
  back). Same behavior as every other scene's `fired()` drive.
- Free-slip sim walls are kept; a wrap boundary is a possible follow-up.

## Materials

- `docs/scenes/sky/` — the concept artifact's source and the session
  scripts (screenshot series, day sweep, reference measurers); its
  `README.md` lists them.
- Sky tuning bench — [artifact](https://claude.ai/artifact/LDfRvM66zaudcP1svR8px7),
  source in `docs/scenes/sky/artifacts/sky-bench/`, built by
  `docs/scenes/sky/scripts/build_bench.mjs` (inlines the real sim).
  Saved looks: `ArtifactData` list of its `looks` collection; each
  look's `params` uses the bench's own keys, which its "Code for sky.ts"
  panel maps to constant names.
- The pasted reference stills, our screenshots and the measurement outputs
  are the local bundle `sky-stills` (`tools/.cache/refs/sky-stills/` of the
  checkout that built the scene, `.claude/worktrees/sky-scene/`). It isn't
  in the private archive yet: `python3 tools/ref-archive.py sky-stills
  --from .claude/worktrees/sky-scene/tools/.cache/refs`.
- The palette reference is the local bundle `sky-palette-ref`
  (`tools/.cache/refs/sky-palette-ref/` of `.claude/worktrees/sky-public/`),
  not archived yet: `python3 tools/ref-archive.py sky-palette-ref --from
  .claude/worktrees/sky-public/tools/.cache/refs`. `measure_palette.py`
  measured it and `solve_key.py` turned the targets into key values (both
  in `docs/scenes/sky/scripts/`).
- The cumulus photo is the local bundle `sky-cumulus-ref` (same place, not
  archived yet: `python3 tools/ref-archive.py sky-cumulus-ref --from
  .claude/worktrees/sky-public/tools/.cache/refs`). `measure_clouds.py`
  measures it and our renders the same way; `set_consts.py` sets named
  constants in `sky.ts` for a tuning round. The round they served was
  reverted (Decisions, 2026-09-28); the scripts stay for the next one.

## Resume here

- Last round 2026-12-23, the second (Decisions): the open questions are in Known
  issues. `node tools/scene-check.mjs sky --only scene` is the quick look; it
  draws a second before measuring, which is the sky's opening.
- `npm run dev`, then `/?audio=synthetic&bpm=120#/v/sky`. Use a mic or
  real audio source for Scene-default stamps (or wire Floaters to a Beat
  grid, per Tuning notes).
- The scripts in `docs/scenes/sky/scripts/` (and
  `docs/scenes/_shared/scripts/contact.py`):
  - `shot_series.mjs` logs real elapsed time per shot. SwiftShader runs at
    a few fps and each screenshot takes ~2 s, so a "13 s" shot is really
    ~18 s.
  - `shot_day.mjs` sweeps Time of day through `__viz.setParams` (it needs
    `scene: "sky"`).
  - `contact.py` tiles the shots into one sheet.
  - `floater_cross_section.py` and `grid_measure.py` re-measure the
    references (kept in the same folder, rescued from the `sky-scene`
    worktree's `tools/.cache/` on 2026-10-02; they read the stills in the
    `sky-stills` bundle).
- Gotchas that cost time:
  - A backtick in a GLSL comment ends the shader's template string.
  - Restart the dev server after a rebase or long edit runs, since stale
    HMR routing lands on the gallery.
  - The `settingGroups` test requires each settings group to be one
    contiguous run.
  - Timers built from accumulated dt run slow at low frame rates. Time
    waves from `anim.timeSec`.
  - Check an anchor-to-anchor splice doesn't swallow a neighbouring
    function; that dropped `streakDensity` once.
  - Measure thin objects with a brightness cross-section and look at the
    reference and the render side by side. Aggregate statistics validated
    the wrong shape twice.

## History

- `36608e4` — v1: fluid-sim clouds, blue field, floaters, Haidinger's brush.
- `19477e3` — dots cut; curved floaters; a real cloud threshold.
- `512bbd4` — two-tap cloud shading; ring floaters.
- `c16982b` — smooth heading-integrated floater paths.
- `5825e44` — hollow refractive-tube floaters.
- `34dab4e` — floaters ~0.45× smaller.
- `35d9416` — clouds spread as airy puffs; splat slots 4 → 12.
- `8c88b80` — waves only, as swarms that keep off the clouds.
- `4bbc04f` — staggered form/dissolve; aligned strands.
- `b1dc34a` — treble-driven waves laid out like a text-grid streak.
- `0e4e094` — floaters 2.5× smaller (`FLOATER_SCALE`).
- `bf9f548` — darker pink-purple sky, stronger floaters, beat light waves.
- `6750ed7` — day cycle; light waves through floaters only.
- `535ce65` — radial pale light waves; visibility and sustain settings.
- `1ad78c0` — no night sky.
- `8212846` — skyFluidSim rationale after Neon Fluid landed on main.
- #133 — draft PR.
- `dd4ce18` — patch-bay drives: nine Scene-default ports.
- `52e8819` — Wave strength is the master spawn param (0 = no waves).
- `f717614` — one Floaters param + the wandering brush (Wave strength and
  Wave frequency retired).
- Moved back from the private repo to `src/render/scenes/sky/` (#170,
  replayed onto `main` and featured in this PR).
- Darker, narrower sky (`SKY_SPREAD`, `SKY_LEVEL`); Sky tuning bench;
  sun further out (`SUN_DISTANCE`); palette-matched darkest key; a
  cumulus round from a photo, reverted; bench cut to six controls.
- Rainbow, Blue-field sprites, Floater glide, Gradient dither; light-wave
  halo and Haidinger's brush beat swell (2026-10-04).
- #533 (2026-10-15): fluidSim.ts's passes look their uniforms up on first draw, so a mount compiles all of the sim's programs at once. No change on screen. Measured headless (Metal, M1 Pro): a first mount 60 → 40 ms, a revisit 63 → 5 ms, a move from its gallery tile to the scene 50–275 → 38–52 ms, and the longest frame gap after switching back to Sky 25–43 → 10 ms.
