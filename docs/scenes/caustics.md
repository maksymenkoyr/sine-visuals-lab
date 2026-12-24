# Caustics (`caustics`)

The bright wandering filaments you see on the floor of a sunlit pool — domain-warped
value noise sharpened into thin ridges, with a beat ripple and a sparkle on
treble hits riding on top. Ships from the initial commit and is on main
(not a draft).

## Page

Thin threads of light wandering over dark water, drawn live and moved by your music: free, in your browser, nothing to install.

Each beat sends a ripple ring through the water that bends the light as it passes. High sounds, like hi-hats and cymbals, make the threads sparkle. Each new chord snaps the light into flat steps with a bright line along every edge, like a contour map, before it melts back into water. The water drifts faster as the music gets louder.

Put it on a big screen at a party or behind a DJ set and let it run: it keeps following the music with nobody at the controls.

## Where the code is

- `src/render/scenes/caustics.card.ts` — the scene's card, loaded with the page: id,
  name, `SETTINGS` (with the master `SPARKLE` setting they macro to), the
  `gallery` record and `loadBody`. The body passes the card's settings on, so the
  registered settings are the body's own objects. Sparkle's old fine dials sit
  at the end of the Look group as dev-only rows (`SceneSetting.dev`): in the
  Look fold on the dev server, absent from a production build.
- `src/render/scenes/caustics.ts` — the body, loaded after first paint
  (`createFullscreenScene`, the `FRAG` template, and an `extraUniforms` closure that advances the
  drift phase, Speed pump's own accumulator, loudness calibration for Speed
  boost's rate and Beat ripple's own emitter/profile every frame).
- Its response math is factored into small pure functions exported specifically so
  `tests/caustics.test.ts` can pin them directly: `focusSharp`, `fogRestingSharp`,
  `fogFloorCut`, `causticDensityScale`, `driftRatePerSec`, `advanceLoudSwell`,
  `advancePump`, `driftFlows`, `advanceDensityFlow` (Caustic
  density's own glide — see Decisions), and the `sparkle*` helpers.
- `src/render/scenes/causticsSparkle.ts` — Sparkle's effect list, its two
  modes (Basic and Adaptive, with Adaptive's rules as `ADAPT_*`), the shape
  curves (`sparkleEnvelope`) and the hit ring buffer (`advanceSparkleHits`).
  Pure; `tests/causticsSparkle.test.ts` pins it, Adaptive's distance from
  Basic included. FRAG draws the effects, and Flare and Tighten straight from
  their own drives.
- `src/render/standout.ts` — the shared standout detector:
  `advanceStandoutAmount` conditions the driver's own rise each frame into a
  launched ring amount, sized by how far it stands out from the everyday
  climbs (Physarum 2's Dose and Alien's Cut fire on the same detector).
  `tests/standout.test.ts` pins it.
- `src/render/scenes/rippleEmitter.ts` — Beat ripple's own continuous ring
  emitter: `createRippleEmitter` keeps every ring in flight as
  a plain `{ageSec, amp}` ring-buffer entry, and `buildProfile` sums them into
  the 1D radial crest/slope profile `caustics.ts` uploads as `uRippleCrest`/
  `uRippleSlope`; see its header for why (and for what it replaced: a fixed
  trigger-launched ring pool, then briefly a real 2D wave simulation).
  `tests/rippleEmitter.test.ts` pins the profile behaviour directly.
- `src/render/scenes/causticsRippleSpots.ts` — Random spot mode of Rings start:
  one `RippleEmitter` per spot, each spot's profile written as one row of an RG
  data texture that FRAG samples and sums. `tests/causticsRippleSpots.test.ts`
  pins it.
- Imports `NOISE_HASH_GLSL`, `NOISE_MASK`, `NOISE_PERIOD`, `wrapFlow` from
  `src/render/noiseHash.ts` — the shared mobile-safe lattice hash (see Decisions
  below; this scene is the reason that module exists).
- Reads the latched one-shot edges on `AnimFrame` (`renderLatch.ts`) rather than
  raw `FeatureFrame` edges; nothing in it reads the phase-locked beat/bar clock
  (`beatClock.ts`) any more — the bar-locked breathe that was its last consumer
  is gone (see Decisions).
- Its reactive settings pick their sources through the per-setting drive picker
  (`SceneSetting.drive`, `src/render/drives.ts`).
- The onset edges this scene reads (`anim.onset`, `anim.lowOnset`, `anim.dropOnset`)
  are gated upstream by `src/audio/silenceGate.ts`; no code in this file implements
  the gate itself.

## References

None — original design. Part of the initial commit, predating the `/ref`
reference-measurement workflow used by later scenes.

## Decisions and pivots

- 2026-08-27 — Initial commit ships Caustics as one of the first scenes.
- 2026-08-27 (`db884a0`) — Fix Focus Snap: decouple resting sharpness from the
  slider, not just the on-beat peak.
- 2026-08-28 (#6) — Focus Snap reworked so `uFocus` bends the beat-pulse response
  curve instead of rescaling sharp's own ceiling (every setting now converges to the
  same peak). That exposed a rainbow "pixel ladder" fringe at high sharpness —
  confirmed by contact-sheet comparisons at focus 0.1 vs 1 to be hue-phase wrapping,
  not luminance banding — fixed with a lower shared sharpness ceiling, a screen-space
  (fwidth) cap on the ridge's `pow()` exponent, easing the domain warp at peak focus,
  and damping the palette's cosine hue modulation where it moves faster than a pixel
  can resolve. Landed alongside an unrelated quality-governor fix (ordinary rAF
  jitter was being misread as GPU overload).
- 2026-08-29 (#28) — Treble sparkle split into a macro over five sub-params
  (brightness, density, grain, warp, spread, sustain), each defaulting to reproduce
  the constant it replaced exactly.
- 2026-08-29 (#34) — Beat ripple reworked to refract the pattern by a ring's radial
  *slope* rather than its height, and to pool multiple rings in flight instead of
  round-robin erasing one still a third as bright as when it started.
- 2026-08-30 (#50) — Focus Snap fixed to actually scale the on-beat peak.
- 2026-08-30 (#51) — Live spectral centroid signal added; drives Spectral hue.
- 2026-08-30 (#48) — Signal-links framework added (`signals.ts`,
  `SceneSetting.reads`); Caustics' `ripple`/`rippleSrc` settings are its first
  consumer, exposing which live signal drives Beat ripple, and the threshold
  `rippleSrc` switches on, as clickable pills in the meters panel.
- 2026-08-30 (#56) — Focus snap decoupled from the resting look entirely: Fog now
  owns the resting sharpness and dark-water floor cut, Focus purely multiplies how
  much a beat pushes above it; Caustic density (noise-sampling frequency) added.
- 2026-08-30 (#55) — `renderLatch.ts` added after Caustics' beat ripple was found
  silently dropping rings on any display outrunning the render-rate cap (a one-shot
  `AnimFrame` edge only ever lasted one tick, so roughly half never reached
  `scene.render()`); Caustics switched to the latched `anim.onset`. The bug surfaced
  while building the Storm scene, but the dropped rings were Caustics' own.
- 2026-09-01 (#59) — Kick surge gets a bounded position jolt (`advanceKickJolt`) on
  top of its rate surge, so a bass hit reads as a strike rather than only a glide.
- 2026-09-01 (#61) — Beat surge becomes a real damped impulse (`advanceLurch`)
  instead of a rate multiplier (a multiplied rate only ever produced a smooth ramp,
  never a hit). Beat churn added as a third, independent beat channel that reshapes
  the filaments (`uChurnDrive`) instead of moving the phase.
- 2026-09-02 (#63) — Loudness surge made to actually track measured loudness:
  `advanceLoudSwell` calibrates its own slow-contracting envelope of
  `FeatureFrame.level`, deliberately not `frame.energy` (the AGC-normalized signal
  re-adapts on a much faster window and would erase the quiet-vs-loud contrast this
  dial exists to show).
- 2026-09-02 (#65) — Spray injection (droplets atomizing off the glint field),
  Sparkle distortion and a finer Sparkle grain floor added.
- 2026-09-12 (#102) — Caustics found to be the first scene to show a mobile-only
  seam/dashed-line bug: the value-noise hash lost precision as the accumulated drift
  phase grew, and mobile GPU compilers disagreed on a shared-corner hash well before
  desktop degraded. Fixed by wrapping every drift offset modulo a fixed period on the
  JS side and hashing the integer lattice cell on the GPU side.
- 2026-09-21 (#121) — That fix extracted into the shared `src/render/noiseHash.ts`
  so Ink Synth (the second scene to hit the same bug) could reuse it; Caustics now
  imports the shared hash instead of owning the fix.
- 2026-09-18 (#115, merged) — Caustics reacting to mic hiss in a near-silent room was
  the report that motivated the global silence gate: a level-based dimmer now
  multiplies the onset-firing comparison upstream, in `features.ts`/`bandEnergy.ts`,
  so `anim.onset`/`anim.lowOnset`/`anim.dropOnset` — read here by Beat ripple, Beat
  surge, Beat churn and Kick surge — go quiet with the room instead of firing on
  hiss. No code in this file changed; the gate lives entirely upstream.
- 2026-09-25 (`337ee13`) — Every `default:` in `SETTINGS` baked from the tuned
  manual values via Option+D (`src/tuning/bakeDefaults.ts`), replacing the round
  defaults that reproduced the constants they replaced exactly. The
  `auto:`/`drive:`/`macro:` tables were untouched.
- 2026-09-26 — Follow-up to the bake: the Focus snap regression guard in
  `tests/autoTune.test.ts` asserted absolute bands that only held for the
  pre-bake default, so it now bounds the *displacement* from `spec.default` —
  the weights are the invariant, defaults move with each bake — and the setting
  comments that still claimed their pre-bake values were reworded to describe
  the dial's mapping instead.
- 2026-09-26 — Beat ripple under a driver that keeps hitting: reported as rings
  that relaunch and never reach the edge of the screen until the signal drops,
  then all "let go" at once. Cause: `createRipplePool` always recycled the
  oldest of 8 slots, and a ring needs ~2.8s to cross to the far corner, so
  anything past ~3 hits/s (busy onsets, a 1/8 grid source on the `ripple`
  drive) pulled rings back to the centre mid-screen — at 5 hits/s no ring got
  past radius ~1.8 of the ~3.06 corner. Now the pool has 16 slots and only
  reuses a slot whose ring is past `RIPPLE_EXIT_RADIUS`; when every ring is
  still crossing, a hit folds into the youngest ring (raising its amplitude,
  so a drop still lands) instead of restarting one. Pinned by the "driver
  that keeps hitting" test in `tests/caustics.test.ts`.
- 2026-09-26 — Two follow-ups from the same "driver that keeps hitting"
  screenshot, once the pool fix above stopped losing rings but a busy mix
  still stacked them densely enough to read as noise instead of individual
  strikes: (1) `drives.fired()` (`src/render/drives.ts`) only understood
  hit-kind sources — a level-kind catalogue source or Beat ripple's own
  drawn line silently fell back to `sceneDefaultFired`, ignoring whatever the
  user had actually picked. Fixed with `src/render/valueTrigger.ts`, a small
  pure Schmitt-trigger module (`createValueTrigger`/`stepValueTrigger`):
  hysteresis (two marks, not one) so a signal hovering at a fixed threshold
  can't chatter, plus a held re-fire (once per beat when locked, else every
  `HELD_REFIRE_FALLBACK_SEC`) so a sustained level source doesn't fire once
  and go dark. `drives.ts`'s `SourceState` now keeps one `ValueTrigger` per
  source, and `fired()` grew an optional `upper` param (the fire mark) that a
  scene can pass through from its own setting. (2) Added `rippleSpacing`
  (Motion group, default 0.7 beats, 0 = no limit) — a floor between ordinary
  rings, sized via `resolveHold` (`beatListener.ts`) the same way Beat
  listener sizes its own hold — and `rippleThreshold` (default
  `VALUE_TRIGGER_UPPER_DEFAULT` = 0.6) — the fire mark a level/line source on
  the ripple drive now reads through. A drop's ring stays exempt from the
  spacing floor (it always rings) but still resets the spacing clock, so an
  ordinary beat right after a drop respects the gap like any other; `fired()`
  is still called every tick regardless of the gap, since it's what consumes
  a grid source's pending edge or advances a level/line source's own trigger.
- 2026-09-27 — Beat ripple rebuilt as a real wave simulation (a "ripple
  tank") after the user found the trigger-launched ring pool above — even
  fixed twice in the previous entries — still behaves badly under any real
  driver that keeps moving (a busy zigzag of hits was the reported case) and
  pointed at a ripple-tank simulator as the feel they actually want: a
  surface that just carries whatever disturbs it, rather than a fleet of
  independently-timed pre-shaped rings competing for a fixed number of
  slots. Replaced: `createRipplePool`, `rippleEnvelope`,
  `MAX_RIPPLES`/`RIPPLE_SPEED`/`RIPPLE_WIDTH`/`RIPPLE_DECAY_PER_SEC`/
  `RIPPLE_ATTACK_SEC`/`RIPPLE_DROP_AMP`/`RIPPLE_SLOPE_NORM`/`RIPPLE_REFRACT`/
  `RIPPLE_EXIT_RADIUS`, the `uRippleRadius`/`uRippleStrength` uniform arrays
  and `FRAG`'s ring-summing loop, and the `rippleSpacing`/`rippleThreshold`
  settings (the previous two entries' own pacing/threshold fixes on top of
  the pool — both are moot once the surface itself absorbs a busy driver
  instead of needing a minimum gap between discrete triggers). New: a
  general GPU simulation-pass hook on `createFullscreenScene`
  (`fullscreenScene.ts`'s `simulation` option — `init`/`step`/`dispose`,
  the framework rebinding the display program/framebuffer/viewport and
  binding `step`'s returned textures afterward), and
  `src/render/scenes/rippleTank.ts`: an explicit leapfrog 2D wave
  simulation (independently derived from the textbook wave equation, not
  ported from Falstad's or any other ripple-tank implementation —
  `AGENTS.md`'s standing rule), state packed as two 16-bit fixed-point
  scalars (current and previous height) across one RGBA8 texel the same
  way `chladni.ts`'s `packPos`/`unpackPos` pack a position pair, and an
  outer sponge band (`spongeDampAt`) that absorbs a wave before the grid's
  always-hard Neumann wall — scaled by the new `waveEdges` setting (Edge
  reflection) so the tank can also read as a bounded, interfering tank
  instead of open water. The driver reaching the tank is a *displacement*
  source: `advanceRippleHighpass` keeps a slow (~0.8s) average of the
  driver signal and feeds the deviation from it, so a steady, unchanging
  driver raises no wave — only a swing does, the way a finger held still in
  real water doesn't ring it. New settings (Motion group, right after
  `ripple`): `waveSpeed` (Wave speed), `waveFade` (Wave fade), `waveEdges`
  (Edge reflection), `waveDrop` (Drop size, the source's own gaussian
  radius). The `ripple` slider itself still scales the tank's overall
  strength, but now on the JS side (scales the *source* driving the sim,
  so 0 = genuinely flat water) rather than scaling the display read of an
  already-computed ring, which stays a bare read of the tank's height/
  gradient (`RIPPLE_REFRACT_K`/`RIPPLE_CREST_GAIN` in `caustics.ts`) — the
  two must never both scale by `uRipple` at once. `RIPPLE_DROP_KICK`
  (renamed from `RIPPLE_DROP_AMP`) is now a one-shot addition to the tank's
  source delta on a drop, decoupled from the tracked driver value so it
  can't produce a matching reverse kick the following frame. Verified with
  a headless Playwright screenshot forcing `ripple:1` with every other
  Motion setting zeroed (see Resume here) — concentric waves visibly
  refracting the caustic filaments, evolving frame to frame, no shader
  compile error.
- 2026-09-27 — The first wave-tank display gains (`RIPPLE_REFRACT_K` 0.25,
  crest gain 0.7) shattered the caustics into fine noise even at the default
  Ripple strength: the slope is in dh/duv, which a few-cell wave makes large.
  Measured with `stepTankCPU` (high grid 512×288, 60 fps, 120 bpm beat pulse
  high-passed, Ripple 0.23, defaults for the wave settings, sampled over
  seconds 4–8): |dh/duv| median 3.1, p90 11.5, p99 29, max 150 (at the
  source); height p90 0.13, p99 0.41, max 2.0. So 0.25 displaced the pattern
  by 7–37 p-space units where the old ring peaked at 0.3. Now
  `RIPPLE_REFRACT_K` 0.012 with a tanh ceiling `RIPPLE_REFRACT_MAX` 0.4
  (p99 ≈ 0.28 displacement), crest `RIPPLE_CREST_GAIN` 1.4 under
  `RIPPLE_CREST_MAX` 0.35 (p99 ≈ 0.18). Headless default-settings frame:
  filaments intact, waves bending them as they pass.
- 2026-09-27 — The wave tank tested against the user's own eye: "nah that's
  not it" — running, it didn't look like the same thing the old rings did,
  and they asked for something between the old pool and the tank rather than
  either extreme. Landed on a continuous ring *emitter*
  (`src/render/scenes/rippleEmitter.ts`) that keeps the old pool's exact ring
  look — the same gaussian crest/slope profile, the mirrored term, the
  short-attack/exponential-decay envelope (`rippleEnvelope` is back, doing
  the same job it did before the tank existed) — but launches ring height in
  proportion to how much the driver *rose* each frame (`advanceEmission`)
  instead of on a yes/no trigger: a clean, isolated hit still reads as
  exactly one full old-style ring, a busy driver naturally ducks itself (each
  rise only launches a ring for however far the signal climbed since it last
  fell back, so a fast run of hits reads as lighter, denser rings rather than
  a machine-gun of full ones), and a slow swell or a held level emits nothing
  at all — the tank's own "only a change should ring the water" property,
  carried over without a separate slow-average high-pass: `advanceRippleHighpass`/
  `RippleHighpassState` are gone, folded into `advanceEmission`'s own
  deadbanded rise detector, tuned on a much shorter timescale (rejecting a
  single tick's own jitter, not a whole section's worth of level). Every ring
  in flight is still a `{ageSec, amp}` entry, but now in an actual ring
  buffer (`createRippleEmitter`) rather than a fixed-size pool with
  youngest-ring-eviction logic, and the per-pixel read is a 1D radial profile
  built on the CPU each frame (`buildProfile`, sampled over
  `PROFILE_MAX_RADIUS`) and uploaded as `uRippleCrest`/`uRippleSlope` float
  arrays, rather than a per-slot uniform array `FRAG` loops over itself.
  Removed entirely: the wave tank (`rippleTank.ts`, `tests/rippleTank.test.ts`),
  `fullscreenScene.ts`'s general `simulation` GPU-pass hook (nothing else had
  picked it up, so it reverted to its pre-tank shape), and the `waveEdges`/
  `waveDrop` (Edge reflection/Drop size) settings — an emitted ring only ever
  travels outward from the centre, so neither a wall to bounce off nor a
  separate source radius applies any more. New: `ringWidth` (Ring width),
  the one shape control a centre-seated emitter still needs, mapped to the
  same gaussian tightness the old pool's fixed `RIPPLE_WIDTH` was.
  `waveSpeed`/`waveFade` (Wave speed/Wave fade) carry over unchanged by name
  and default but now map onto the emitted rings' own travel speed/decay
  (`rippleSpeedFor`/`rippleDecayFor`) instead of the tank's steps/sec and
  per-step damping. `uRipple` (the Beat ripple slider) scales the *display*
  again — crest brightening and slope-based refraction in `FRAG` — not a
  launched ring's own amplitude, the split the very first pool used, reversed
  back from the tank's "scale the source" design. A soft knee (`RIPPLE_CEIL_KNEE`/
  `RIPPLE_CEIL_MAX` in `caustics.ts`) bounds many overlapping rings' summed
  crest/slope without touching a single ring's own peak, so one hit still
  looks bit-for-bit like the old pool's.
- 2026-09-27 — The emitter still looked right only with a hit followed by
  clean silence; with anything between hits "noise kind of resets it each
  time". Cause, which every ripple design so far shared: the input is a hit
  envelope (`max(anim.lowPulse, anim.beatPulse)` by default), and the hit
  detectors fire on hats, ghost notes and small transients too, so each one
  sent a fresh ring from the centre that buried the real hit's ring. Fix, in
  `advanceEmission`: rings are sized by *salience* — how far a rise stands
  above a floor (the running average of background rises, those below
  `SALIENCE_BACKGROUND_FRACTION` of the peak) relative to a peak tracker (see
  the `SALIENCE_*` constants' comment in `rippleEmitter.ts`). Measured on the
  synthetic case in `tests/rippleEmitter.test.ts` (kicks of 1.0 every 0.5 s,
  background hits 0.2–0.4 every 0.1 s, after 4 s): every kick emitted 1.00;
  background hits emitted 0 in most cases, the loudest 0.22. Equal kicks with
  nothing between stay at full rings indefinitely (a hit near the peak never
  raises the floor), and after 8 s of quiet a 0.3 hit that was background
  before rings > 0.7 again.
- 2026-09-27 — The salience bar is now visible: Beat ripple's "What it
  receives" graph in the panel (shown when a source is patched in) draws
  dotted "rings above" / "full ring" lines (`salienceMarks`) and a cyan tick
  under every ring actually sent, taller for a stronger ring. The scene
  publishes them each frame through `src/render/settingMarks.ts`, a small
  general channel any scene can use for its own settings' graphs; the lines
  are heights for a rise from rest (a hit landing on a still-decaying pulse
  tops out higher on the graph than its rise).
- 2026-09-27 — The user couldn't read that graph with a level-type source
  plugged in: the signal sat around 0.8–0.96 while the "full ring" line sat
  at ~0.35 (a jump size from zero, not a height on the curve), "rings above"
  was missing, and rings came in clusters. Cause: salience compared each
  frame's step on its own; a smooth source climbs a little every frame, each
  step below `SALIENCE_EVENT_MIN`, so the trackers never learned it (bar stuck
  at 0) and every climbing frame sent its own small ring. Now
  `advanceEmission` measures a whole *climb* from the last dip: the ring
  grows as the climb crosses the bar and nears the full-ring height, and the
  finished climb teaches the trackers. `salienceMarks` returns real heights —
  last dip (or the signal, between climbs) plus bar / full ring — and the
  panel draws them as traces riding the signal. In
  `tests/rippleEmitter.test.ts`, a level at 0.75 with alternating 0.25 and 0.06
  bumps: every big bump sends one ring (> 0.7), small ones < 0.15, the same at
  30 and 120 fps; a ring never starts below the drawn line. With a clean hit
  source and no background the bar is 0, so "rings above" sits on the signal
  itself: any climb rings.
- 2026-09-27 — Graph still hard to read with two sources added together: the
  result went past 1 and was flattened against the top, the lines went off
  the chart, and two dotted lines plus a bar row were too much to decode. Now
  the chart autoscales to what it shows, Beat ripple publishes one line
  ("reach to ring"; the full-ring line is gone), each ring is a cyan dot on
  the bump that sent it (sized by strength), and a one-line key under the
  graph names both. The panel's native `title` tooltips were dropped too
  (`setHint` in `deviceMenu.ts`): they repeated the bottom hint line's text.
- 2026-09-27 — The dotted line is an adaptive threshold: the floor tracker is
  a noise-floor estimate and the line sits a margin above it. Made
  adjustable as `ringThreshold` (Ring threshold), through `ringThresholdBar`:
  the margin runs 1×–3× the floor, and above the default a fixed minimum
  grows too (so it still bites on a clean source whose floor is 0). The
  default, `RING_THRESHOLD_DEFAULT`, is exactly the old fixed bar (1.5×, no
  minimum). Headless check with Any hit + Loudness patched in: at 0.8 the line
  sits well above the signal and only the kicks ring; at the default the
  quieter hits still send small rings.
- 2026-09-27 — Moved at the user's request from a separate scene setting to
  a slider right under Beat ripple's graph: `SceneSetting.drive.threshold`
  declares it, `driveStore.ts`'s `getDriveThreshold`/`setDriveThreshold` save
  it with the patch (Reset to scene default clears it), and the scene reads
  `drives.threshold("ripple")`. The user had seen no difference from the old
  row; a real mouse drag of the new slider from 0.25 to 1 (Any hit + Loudness
  patched in) raised the dotted line and removed every small ring, leaving
  the kicks — the big hits still ring at any setting, since they are the
  standouts it's measuring against.
- 2026-09-27 — The row's own sparkline showed only the input (`valueOf`),
  clipped at 1 and broken into gaps wherever the loudest source changed
  colour, so it didn't reflect the filtering at all. Now, for a setting whose
  scene reports reactions, it draws the input dimmed with a cyan dot per ring
  sent; it autoscales and joins its colour segments. `settingMarks.ts`
  reactions are now kept per reader ("graph", "row") so the two views don't
  steal each other's rings.
- 2026-09-27 — Ring threshold gets an Off switch (`advanceEmission`'s
  `threshold: number | null`): every climb rings, sized only by how far it
  climbed, no standing out required; `salienceMarks` returns no line while
  off, so the panel draws no dotted line but the ring itself still shows as a
  reaction. The same idea is generalised to every other drive setting:
  `drives.ts` now tracks a per-setting adaptive noise gate for any patched
  setting whose spec doesn't declare its own `SceneSetting.drive.threshold` —
  a floor/peak tracker plus a slider-picked line, off by default, applied as
  a soft knee to `value()`/`uniformPair()`/`valueOf()` and a hard cut to
  `fired()`. Beat ripple keeps its own scene-handled gate exactly as it
  always has; `drives.ts`'s header explains why a setting is never gated both
  ways. `driveStore.ts`'s `getDriveThresholdState`/`setDriveThresholdOn`
  replace the old plain getter/setter so every drive setting's threshold row
  (`deviceMenu.ts`'s `buildThresholdRow`) can carry an on/off state, not just
  a value. Reaction dots on both the graph and the row's own sparkline now
  scale by the square root of their strength rather than linearly, so a range
  of hit sizes actually reads as a range — before, they looked like only two
  or three discrete sizes because a hit-kind source's default height is flat:
  Graded reads the catalogue's own decaying pulse, but the hit *itself*
  always jumps to exactly 1, so a ring landed at full, at whatever a recent
  pulse had decayed to, or not at all. Patching a source's height to Loud, or
  raising the Hit strength card's Dimension, is what actually varies a hit's
  own size before it ever reaches a ring.
- 2026-09-26 — "Tempo breathe" becomes "Breathe": the once-per-bar, tempo-locked
  zoom — and this scene's last read of `beatClock.ts` — was removed, and the dial
  turned into a patch destination whose zoom follows whatever source is wired to
  it (`breatheDrive(0.0)` in FRAG, inert at the Scene default), with its auto
  weights dropped so it is a taste dial like Caustic density rather than something
  the music profile redecides.
- 2026-09-26: slider-direction audit (AGENTS.md "Sliders: right = more").
  Descriptions corrected: Fog is hazier/softer ridges as it rises, and
  Sparkle grain is coarser glints as it rises. The old text said the
  reverse.
- 2026-09-27 — Ring style added (Bump/Wave/Merge, `ringStyle`): a fast driver
  landed rings closer together than a ring's own width, so their
  (always-positive) Bump crests piled into a rising, nearly flat plateau —
  the *slope* that actually refracts the filaments cancelled out in the
  interior of that pile-up, so a busy passage read as "the centre brightens"
  rather than "rings are travelling outward". Wave answers this at the shape
  level: each ring is now a crest plus a trailing trough (a second, identically-
  shaped gaussian subtracted at a fixed offset, both halves mirrored through
  r=0 the same way Bump's own crest is) so the ring is net-zero height and a
  dense train can't accumulate a rising plateau — it keeps reading as
  alternating rings instead. Merge answers it at the emission level instead,
  with no shape change: emissions landing within about one ring-width's own
  travel time fold into a single, capped-amplitude ring, so a fast driver
  reads as fewer, heavier rings rather than more, lighter ones. Both are
  genuine, different fixes for the same complaint (rippleEmitter.ts's own
  `RingStyle` section has the exact maths and the tradeoff each one costs —
  Wave's own young-ring transient in particular). Bump is unchanged and stays
  the default; the three are meant to be compared live, not immediately
  ranked.
- 2026-09-27 — Beat wave (`anim.beatWave`, a drive source everywhere else in
  the panel too) gained an optional every-N-beats divider
  (`DriveSource.every`: 1/2/4/8/16, drives.ts's own doc) so its swing can take
  a whole bar (or two) instead of always one beat; absent/1 is today's plain
  reading, bit-identical.

- 2026-09-27 — Wave, as first built, didn't fix the fast-driver case: a
  steady train of identical rings sums to a plateau, and a crest-minus-trough
  shape built from the same soft gaussians is that plateau minus a shifted
  copy of itself — still flat once the train is steady (the Wave dense-train
  test passed on the build-up region). Headless at 240 bpm, Wave rendered
  close to the no-ripple frame. The real cause in every style is ring width
  versus the gap between rings: the ripple left in a gaussian train falls off
  as exp(−2π²σ²/gap²), so rings need σ ≤ about a quarter of the gap — which
  the default Ring width already misses at an ordinary 120 bpm. Added
  auto-narrowing (`advanceRingRate`/`autoNarrowWidthW`, rippleEmitter.ts's
  Auto-narrowing comment): the ring width is capped at a fraction of the
  current gap, never wider than Ring width, back to full width after a
  pause; Merge keeps the plain width. In `tests/rippleEmitter.test.ts` a 3.7
  rings/s train goes from ≤1 slope sign change over r∈[1, 2.5] to ≥6, with
  >5× the peak-to-peak slope; hits every 2 s keep Ring width. Stills at 240
  bpm still don't show ring spacing legibly, like every Caustics still — to
  be judged live.
- 2026-09-27 — Beat surge, Kick surge and Loudness surge collapsed into two
  dials: Speed boost and Speed pump. Beat surge and Kick surge were the same
  motion (a rate surge plus an additive phase impulse) on two different
  hit sources, and the per-setting drive picker already lets one dial
  choose which hit it reacts to — a second dial for "the other hit" no
  longer earned its keep. Beat surge in particular had also stopped
  working as advertised: it read `drives.fired()`, a boolean edge, so
  wiring it to a level or line source silently kept firing only on
  onsets rather than reading that source's level. The user asked for two
  motions instead: an instant, level-following speed increase ("direct
  increase to drift speed based on current level of energy") and a
  push that decays back to the Drift-speed base rather than tracking its
  input directly ("energy would pump up drift speed but it would slowly be
  going back to the one set by drift... like push acceleration in a car").
  Speed boost (`driftLevel`) is `LEVEL_GAIN * driftLevel * levelValue` added
  straight onto the rate — `levelValue` is this scene's own calibrated
  loudness (`advanceLoudSwell`) by default, same reasoning as the old
  Loudness surge, just linear instead of a geometric swing about a neutral
  pivot. Speed pump (`driftPump`) replaced `advanceLurch`/`advanceKickJolt` with a
  single accumulator (`advancePump`): a hit accelerates a velocity
  (`PUMP_ACCEL`) that decays exponentially (`PUMP_RELEASE_SEC`) and is
  capped (`PUMP_VEL_CAP`), added onto the rate the same additive way. Both
  terms are additive rather than multiplicative on the Drift-speed base —
  the reason either one still moves the pool with Drift speed at 0 — so
  `DRIFT_RATE_MAX` is now a generous backstop the additive model can't
  reach on its own rather than a value the design tries to walk up to.
  Beat churn's own envelope decay constant was renamed from
  `LURCH_DECAY_PER_SEC` to `CHURN_DECAY_PER_SEC` (same value) now that it's
  no longer shared with a lurch; its behavior is unchanged.
- 2026-09-27 — Beat churn removed: it spiked `warpAmt` (the domain warp) on
  every onset with its own ~110ms decay, reshaping the whole field each beat —
  "too chaotic" against the rest of Motion's beat-locked dials, and a
  duplicate of `uTurbulence`'s existing warpAmt channel besides (Mid
  turbulence already reshapes the filaments, and its drive picker already
  lets it react to Any hit instead of only the mid band). Wire Turbulence to
  a hit source for the same beat-locked reshaping in its place.
  `CHURN_DECAY_PER_SEC`/`CHURN_GAIN`/`uChurnDrive`/`churnPulse` are gone with
  it.
- 2026-09-27 — Drift speed, Speed boost and Speed pump grouped into a shared
  colour family (`SceneSetting.family`, a new generic device-menu mechanism —
  see `sceneSettings.ts`, `controlsTheme.ts`'s `FAMILY_ACCENTS` and
  `deviceMenu.ts`'s `renderSceneSettings`) so the three read visibly as one
  thing — "all that is about drift speed" — in the panel instead of three
  unrelated Motion rows. A first cut added a left rail, an indent and a
  caption; the user asked for just the colour ("colour is enough"), so the
  rows sit flush and only their accent changes.
- 2026-09-28 — Caustic density made wirable and smooth, on the user's ask:
  "make it smoother, so the density gradually changes to what is in the
  slider — now if you change it, it ruins it a bit." The ruin was a jump, not
  a zoom: `driftFlows` multiplied the whole accumulated drift phase by the
  density live that frame, so any change rescaled all the distance the field
  had ever travelled and teleported the pattern (worse the longer the scene
  had run; after a ~25 s soak, the frame after a 0.35 → 0.65 change was an
  unrelated mesh). Fix: `advanceDensityFlow` scales only each tick's own
  phase step by the live density and sums it, so a change bends the drift
  rate from then on and never moves what's already travelled; and it glides
  the drawn density toward the target (`DENSITY_GLIDE_SEC` = 0.6 s time
  constant, first tick snaps), uploaded as `uDensityLive` — FRAG no longer
  reads the raw setting uniform. Wirable on Sky's "Scene: steady (no music
  reaction)" convention: slider × `drives.value(key, 1)`, so the slider is the
  peak and a patched source scales it, clamped to 0..1 (a source weight can
  reach 2). The glide applies to the patched reading too — a hit source
  swells density rather than snapping it. Checked headless: before/after
  bursts after the same change (jump vs. ease), and the panel row showing the
  new jack.
- 2026-09-28 — Performance: the spray loop was most of the frame. The user
  reported "huge problems with performance". Timed on an M1 Pro at a
  MacBook Retina canvas (3024x1890) with `tools/gpu-bench.mjs`, Caustics cost
  about 20 ms of GPU per frame in the bench and 19-36 ms in the running app
  (26-27 fps there) — against about 8 ms for Ink and 5 ms for Moiré. Bisecting
  FRAG with `caustics/scripts/shader-bisect.py`: the Spray injection block was
  about 60% of it (about 12.5 ms), the six-octave ridge loop about 7 ms,
  everything else about 1.5 ms. The Beat ripple profile arrays
  (`uRippleCrest`/`uRippleSlope`, the first suspect) cost nothing measurable.
  Spray had been this expensive since #65, but only became everyone's cost
  when the 2026-09-25 "bake params" commit (`337ee13`) raised its default from
  0 to 0.67: it ran `INJECTION_DROPS` droplets for each of the 3x3 nozzle
  cells around every pixel, on every frame. The fix changes no pixel:
  - the loop visits the 2x2 nozzle cells whose centers straddle the pixel,
    not the 3x3 around its own cell, and skips a nozzle outright when it
    sits farther than `INJECTION_LIT_RADIUS` from the pixel. Both are exact
    for the same reason: no droplet lights anything beyond that radius from
    its nozzle (its glow is under 1e-6 there), and a module-load check
    throws if retuning reach, jitter or droplet size ever breaks that;
  - the whole loop is skipped where `sprayGain` (every factor the field is
    multiplied by — crest gate, treble drive, Spray, Sparkle) is zero, so
    dark water and treble-free stretches pay nothing.
  Result, interleaved runs on the bench: 19.7 → 11.1 ms per Retina frame
  (the spray block itself about 12.5 → 3.6 ms); in the app, 26-27 → 38 fps at
  the same canvas. The same deterministic frames rendered before and after
  differ in at most 28 of 921,600 pixels, by 1/255 (the skipped 1e-6 glow
  tails), while switching the spray off changes 6-13% of pixels by up to
  58/255 — so the spray was on screen in the frames compared. Tried and
  dropped: skipping individual far droplets inside the loop measured slightly
  slower (neighbouring pixels diverge). What's left is the ridge loop — see
  Known issues.
- 2026-09-28 — Beat ripple, Ring width, Ring style, Wave speed and Wave fade
  grouped into a second colour family, "Beat ripple", on the user's ask to
  put them "in different colour group" — the four ring controls tune only
  the rings Beat ripple emits, but read as more violet Motion rows between
  Breathe and Drift. Accents go out in the order families first appear, so
  this family (above Drift in `SETTINGS`) takes the first accent and Drift
  speed's family moves to the second.
- 2026-09-28 — Drive-defaults audit: "if a parameter doesn't have a driver
  it should not affect the scene; wire it appropriately to what they were
  using as default, rather than turning it off by default" (one of four
  featured scenes audited — see sky.md, physarum2.md, chladni.md for the
  others). Breathe went from a Scene default that read a bare 0 (no
  reaction until patched) to Bar wave — the once-per-bar zoom it carried
  before #147 removed Breathe's own direct `beatClock` read, brought back
  here through the drive system instead. Spray injection went from a Scene
  default that read a bare 1 (an unfiltered pass-through of Sparkle's own
  gating) to Treble hit, applied as a lift
  (`1.0 + INJECTION_DRIVE_LIFT * injectionDrive(uHighPulse)`) rather than a
  bare multiplier, so unplugging the jack sprays exactly what the slider
  says instead of nothing. Speed boost's own Scene composite
  (`advanceLoudSwell`'s calibrated loudness) was already a real reaction and
  keeps its default, but its swell read (`loudSwellDrive`, feeding
  `uLoudSwell`) now passes `LOUD_NEUTRAL` (0.5) as `drives.value`'s own
  `rest`: an unplugged Speed boost jack used to read 0 there, which
  `loudSwellDrive` treats as a permanent "quiet" tightening that grows with
  the slider, rather than the neutral swell an unplugged jack should show.
  The rate side of the same reading (`driftRatePerSec`) keeps the engine's
  plain rest of 0, its own neutral (an unplugged jack adds no extra speed).
  Caustic density, made wirable earlier the same day on Sky's old "Scene:
  steady" convention (`slider * drive`, 1 at Scene), got the same treatment
  as Sky's ambient jacks: Section by default (the pool resolves finer as a
  song builds), lifted on top of the slider by `densityTargetFor`
  (`DENSITY_DRIVE_LIFT` 0.3 — kept small because the field spans
  `DENSITY_SPAN_OCTAVES`), so unplugging it no longer drops the target to 0,
  the coarsest cells, whatever the slider said.   `advanceDensityFlow` still
  glides every change in. Sparkle, Ripple, driftPump and the rest were
  already real reactions and are untouched.
- 2026-09-29 — Drop reactivity removed entirely (user call, same day on
  Storm): the `dropReactivity` setting and every consumer of it — the
  shader's `dropDrive`/`dropFlash` terms (turbulence warp, the `acc`
  brightness chain) and the section-boost factor in `driftRatePerSec` —
  are gone. The pool no longer swells, brightens or accelerates on
  choruses and drops; `DRIFT_BASE_RATE * s.drift` is the whole base term,
  and the `DRIFT_RATE_MAX` backstop comment's arithmetic was re-derived
  from it (the "every term maxed" test now pins 13, not 14.6). Raw
  section/drop reads never behind the dial (Caustic density's Section
  drive, the onset edges this file reads for ripple) are untouched.
  Stored values, auto flags and Look codes carrying the old key are
  ignored by every reader — they iterate live specs — so no migration.
- 2026-09-29 — Speed boost made rate-only, on the user's report that a high
  setting "starts behaving like breathe — zooming in and out". The dial was
  two channels on one slider: the drift rate (`driftRatePerSec`'s `level`
  term, the speed the label promises) and a loudness swell look fed by the
  same jack through `loudSwellDrive` → `uLoudSwell`, which scaled the sample
  coordinates (`SWELL_ZOOM`, same `p *=` aperture line Breathe rides) and
  lifted the dark-water floor (`SWELL_FLOOR_LIFT`). The swell's amplitude
  was weighted by the slider squared, so it stayed quiet near the default
  and opened up in the top half — high Speed boost read as an aperiodic
  breathing zoom, deeper than full Breathe. Deleted, not promoted to its
  own dial: speed is speed, Breathe already owns the zoom look, Fog already
  owns the floor. `advanceLoudSwell` stays (it still calibrates the rate's
  `levelValue`); `loudSwellDrive`, `SWELL_ZOOM`, `SWELL_FLOOR_LIFT`,
  `uLoudSwell` and the second jack read (`swellValue`, the one that needed
  `LOUD_NEUTRAL` as its rest) are gone.
- 2026-09-29 — Focus snap rebuilt as **Fog pulse**, on the user's ask to
  "rebuild a bit focus snap… logic the same… name a bit different, something
  related to fog… put them in the same colour group… make it reverse". Three
  parts, all in `caustics.ts` + its tests: (1) the label became Fog pulse and
  the two rows Fog/Fog pulse got `family: "Fog"` — Caustics' third colour
  family, taking the next accent in first-seen order after Beat ripple and
  Drift speed; (2) the direction reversed while the logic stayed a pure
  operator on Fog's resting value: `focusSharp` now *divides* rest by
  `(1 + focus·beat·FOCUS_SNAP_RATIO)` instead of multiplying it up, so a beat
  hazes the ridges toward Fog's soft end rather than snapping them crisp,
  always positive and never above rest — which retires `FOCUS_SHARP_MAX`
  (dead under the divide; the anti-ladder `fwidth` cap in FRAG stays for the
  crisp-resting case); (3) the key stays `focus` (uFocus, `focusSharp`,
  `focusDrive`), so wire format, saved looks, drive wiring, auto weights and
  the baked default are untouched. The resting look at any Fog setting is
  unchanged; only the on-beat direction flipped. `tests/caustics.test.ts`
  now pins non-increasing monotonicity in focus ("more pulse = more haze")
  and "never above rest, never zero" in place of the old snap's ceiling case.
- 2026-10-03 — Caustic density's and Breathe's descriptions say "whatever is
  wired in" instead of "its source", following the panel's vocabulary
  (`docs/vocabulary.md`). Copy only; no behaviour changed.
- 2026-10-03 — Beat ripple gets the same Threshold as every other drive
  setting, and Ring threshold moves back out to its own setting
  (`ringThreshold`, in the Beat ripple family under the ring controls). The
  user: the shared threshold "works great but not in beat ripple" — its
  scene-handled `drive.threshold` had taken the row every other setting uses
  for the engine's generic gate. Now `ripple` declares none, so the row under
  its graph is the generic gate (off by default, so nothing changes until
  it's switched on), applied to the signal before `advanceEmission` sees it;
  Ring threshold then decides which climbs that got through send a ring, and
  still draws the "reach to ring" line. It has no Off switch any more — its
  left end is now a bar of 0, the nearest thing. Range widened at the user's
  ask: `ringThresholdBar`'s margin was 1×–3× the floor and is now 0×–6×,
  with the top's fixed minimum 0.25 → 0.5; the default (0.25) still lands on
  the old 1.5×, no minimum. Physarum 2's Dose threshold shares
  `ringThresholdBar`, so its range widened the same way. Because `ripple`
  defaults to its built-in reaction ("scene"), which the generic gate never
  touched, `drives.ts` now gates a built-in reaction read through `value()`
  too (forScene()'s `gateBuiltIn`) — otherwise the new row would do nothing
  at the default. Not migrated: someone who had tuned the old in-row Ring
  threshold has that stored value read as the generic gate's instead. The
  "How Beat Ripple Listens" artifact still describes the old in-row slider
  and Off switch.
- 2026-10-06 — the emission's detector moved out of `rippleEmitter.ts` into
  the shared `src/render/standout.ts`, so Alien's Cut could fire on it the
  way Physarum 2's Dose already did. Renamed, nothing else changed:
  `advanceEmission` → `advanceStandoutAmount`, `ringThresholdBar` →
  `standoutBar`, `RING_THRESHOLD_DEFAULT` → `STANDOUT_THRESHOLD_DEFAULT`,
  `salienceMarks` → `standoutMarks` (its `ringsAbove` is now `reach`), and
  the graph line comes from `standoutLine`. Same constants, same tests.
- 2026-10-08 — Beat ripple gets a Reaction row under its graph (`drive.hit`,
  with `ownDetector`: the scene still runs standout.ts itself). Sized, the
  default, is the amount it always launched. Flat launches one full ring
  per climb that earns half a standout (`advanceStandout` on the same
  emission state, with Ring threshold), the one-ring-per-yes look of the
  first ring pool. The Threshold row under the graph stays the generic gate,
  as decided on 2026-10-03.
- 2026-10-09 — Level glow (#449): the whole pool's brightness used to rise
  with `uEnergy` through a fixed term in FRAG's `acc *=` line, with no setting
  to turn it off. It is now `levelGlow`, a wirable slider ("Level glow", Look
  group) on All level by default. Its default reproduces the old term to within float
  rounding (the slider times `LEVEL_GLOW_GAIN` is the old 0.7 coefficient, same
  1.5 power curve), so existing looks are unchanged; at 0, loudness no longer
  moves the brightness at all, and the base, Beat flash and the ripple crest
  are what is left. It is a multiply, not a lift: that brightening exists only
  with music, so an unplugged jack reads 0 and the glow goes, like Beat flash.
  Caustic density is the one music term that is not zeroed by its slider: its
  own source still lifts the slider (`densityTargetFor`). That is left to #453,
  and `densityTargetFor` is untouched here.
- 2026-10-13 — Caustic density adds filaments instead of zooming (#454).
  The dial used to scale `q` before the whole ridge loop, so the warp, every
  filament's width and the glints zoomed with it. Now only the ridge noise
  (`noise(q * 2.3 * densScale + ridgeFlow)`) is sampled finer or coarser, over
  the same warp, and `sharp / densScale` feeds the ridge exponent so each
  filament keeps its width while there are more or fewer of them. `driftFlows`
  takes two phases: `scaledPhase` (density-scaled, from `advanceDensityFlow`)
  for the ridge samples so drift stays the same speed on screen, and the plain
  `phase` for the warp and glints, which no longer scale. At the dial's middle
  `causticDensityScale` is 1, so that setting renders as before; the shipped
  default is lower, so its pool now has fewer filaments at normal width rather
  than a zoomed-in one. Checked headless on a frozen pool (`drift` 0 and the
  motion drives off) at 0, 35, 50, 75 and 100%, before against after. Not yet
  judged by eye on the real default or with music. Same day the dial's span
  was widened from 2.4 to 3.2 octaves (0.33x..3x the default's filament count).
- 2026-10-13 — Spray injection removed: the "injection" and "injectionReverse"
  settings, the droplet loop in FRAG and every `INJECTION_*` constant (with the
  lattice-period check that existed only for the spray field). The user asked to
  remove the functionality after a demo of it. Sparkle's glints are untouched; the
  spray had only ever added to them, at 0 it changed nothing, and nothing else
  read its drive. A saved Look or share link that lists either key still opens:
  `applyLook` walks the scene's own settings, so the unknown keys are dropped. A
  scene left at the old default (0.67) loses the spray's brightness on lit
  glints and gets that block's GPU time back (the 2026-09-28 entry above
  measured it at about 3.6 of 11.1 ms per Retina frame after its own fix). `tests/drives.test.ts` no longer pins the injection drive.
  The shared `hash2Cell` stays in `noiseHash.ts` (Tangle uses it). Not judged by
  eye on the live pool or with music.
- 2026-10-13 — Treble sparkle rebuilt as two picks: an Effect and a Shape.
  The user asked for "a couple of variations" of sparkle, one "like hitting
  the bell … an exponent animation with a ring on the end", plus "a small
  preview window of the shape". It was worked out in a prototype (Materials:
  Caustics Sparkle Shapes) before any code:
  - v1 drew glints on top of the pool (Grain = today's, Bell = flash + an
    expanding ring, Star, Bloom). The user: "bloom and bell are bad … more
    like adding or transforming effect on main animation instead of adding
    some new ones on top", and the bell "was rather the shape to this
    effect".
  - So v2 split it in two. Effect: what a hit does. Grain, plus Rings and
    Bloom now bent by the water and shown only on lit filaments, plus five
    that change the pool itself (Flare, Tighten, Shimmer, Prism, Run).
    Shape: the effect's strength over time after the hit (Pluck, Bell,
    Swell, Bounce), drawn in the preview.
  - v3 tried echo-style Bell curves. Rejected ("it was better before");
    the user wanted the bell hit to have "vibration fluctuations … more
    often". So v4's Bell is a fast hit plus a fast vibration that starts
    with it and fades on its own time. v5 added a Vibration decay slider,
    and v6 tripled the speed (Speed 12–60 Hz, default 39).
  - "Add this panel as it is" → built. The default stays Grain + Pluck, with
    Length 0.6 s so Pluck fades as fast as the treble pulse the glints rode
    (`PLUCK_TAU`), so an untouched pool looks as before.
  - Sparkle became a hit driver (`drive.hit`, Sized by default): each hit
    starts the shape at its own size.
  - Hits stack, soft-capped, where the old pulse took the max, so very fast
    hats glint a little brighter than before.
  - Spray injection now only sprays with Grain, since the other effects
    have no glints to spray from.
  - Prism samples the ridges three times. Measured headless at 1920×1080
    on an M1 Pro: Grain 4.2 ms, Prism 8.7 ms, Rings 9.5 ms. Rings then got
    a reach check per spot and measured 7.2 ms against Grain's 6.8 ms in
    the same run (GPU clocks drift between runs).
  - The effects were tuned against the prototype and checked headless on
    the synthetic feed only. On the real pool, Rings and Bloom needed a
    finer bend noise and more gain than in the prototype, because the
    scene's coordinates and its brightness multiplier differ.
  - Same day: the user asked for "the ones we had to adjust the curve". The
    shape's rows were there, but they mounted after Treble sparkle and the
    effect's rows, below the panel's fold. They now sit right under the
    curve.
  - 2026-10-14: the user wanted more curve sliders per shape, plus "a
    couple more" from the prototype, "copied exactly". Version 1 of the
    prototype had Attack (instant to swells), Ring width and Brightness.
    Attack now applies to Pluck, Bell and Bounce: the hit first swells up
    exponentially, then plays the shape from its peak. Sparkle ring width
    is for Rings; "Ring width" was already Beat ripple's label. Sparkle
    brightness moved into Grain's rows. New curve dials: Hit decay (Pluck,
    Bell's hit, Bounce), and Rise and Release (Swell). Every dial's middle,
    and Attack 0, draws the curve exactly as before.
  - 2026-10-15: the preview draws only while it is on screen. The Scene
    card is taller than its column, so at the panel's opening scroll the
    preview sat out of view yet redrew its curve, caption and WebGL patch
    on every panel tick. The rows under it still follow the picks on every
    tick.
  - 2026-10-15 — Treble sparkle is no longer a hit driver. The user asked to
    "just remove standout detector from there": its graph showed a cyan
    reaction dot per hit, plus the standout Threshold and the Flat / Sized
    Reaction row. Without `drive.hit`, `drives.fired` passes each edge
    straight through, so every treble onset (or a wire's edge) still plays
    the picked Shape, and every Effect still works. The threshold row is the
    generic gate again. The built-in treble onset is sized by the graded
    `anim.highPulse` instead of the detector's Sized read-out, so a soft hat
    still sparkles less. A wire's edge plays at full size. Not yet looked at
    live with music.
- 2026-10-15 — Colour: Caustics takes the palette's roles (palette.ts
  header) instead of only its cosine curve. The user: "i def don't like lots
  of coulours combinations", then, with screenshots of Sunset, Acid and
  Fire: "ther eis nothign vivd or contrast that would actually look good".
  The cause was the curve: the hue
  phase rode brightness and drifted with time, so every palette swept its
  whole hue loop across the frame, and Sunset, Acid and Fire all passed
  through olive and magenta. The new Colour setting (`colourStyle`) has three
  options:
  - Shades: brightness climbs the palette's ramp, so dim water takes its dark
    end and crests its bright end. Spectral hue now slides the mid-tones
    along the ramp.
  - Shades + accent: the default. The same, with the palette's accent on a
    band just below the brightest crests, which only loud passages reach.
  - Rainbow: the old cosine colouring, unchanged. The user asked to keep it
    for the old Neon look.

  The ramp strength (`SHADE_GAIN`) was picked from contact sheets of every
  palette at 0.6, 1.2 and 2 (headless, synthetic feed): at 0.6 every palette
  sat in its dark half as one dim colour, and 2 reached the bright stops.
  At 2, a loud section floods most of the frame with the ramp's bright end;
  the user saw that and said "all good". The same session added palette.ts's
  Contrast group, made on this scene: six two-hue palettes where the darker
  hue holds the low ramp and the opposite, lighter hue starts at its middle.
  A first draft put the second hue only at the top stops, and it barely
  showed, because most of the frame sits below the middle of the ramp.
- 2026-10-20 — Beat ripple gets "Rings start": Center (the default, unchanged)
  or Random spot. The user asked: "can we make ripple in differente places
  simmilar how dose works in the physarum", and after hearing the options:
  "keep both under switch". Random spot: each ring start, and each drop, takes
  a spot at a new random place on the water, the way Physarum 2's Dose drops
  each colony in a new place. Several spots can be live at once, each with its
  own `RippleEmitter` (`causticsRippleSpots.ts`). A run of emission goes to the
  spot it started in, so Merge only joins emissions within one spot's run. When
  every spot is busy, the spot whose strongest ring is weakest is cleared and
  reused. Auto-narrowing is off in this mode: the spots don't line up into a
  train for it to separate. The per-spot profiles reach FRAG as rows of an RG16F
  data texture, not uniform arrays, because one profile array per spot would
  overrun the fragment-uniform budget. A drop always starts its own spot, so a
  drop on the same frame as a beat makes two rings where Center makes one merged
  ring. Not yet looked at live by the user; `RIPPLE_SPOTS` and `SPOT_REACH` are
  first guesses.
- 2026-10-24 — Id, name, settings, panel and gallery record moved to `src/render/scenes/caustics.card.ts`, so the scene's code loads after the page's first paint. Nothing visible changed. (#536)
- 2026-10-24 (#682) — Treble sparkle came back on real songs. After the audio
  engine took over the lanes (#677), Treble carried only the hits the engine
  named hats, a few a minute in a mix, and the sparkles nearly stopped on
  Billie Jean. The Bass and Treble lanes now also fire on a jump in the engine's
  band level (`src/render/bandEnergy.ts`). No code in this file changed.
  `tools/tune-real.mjs caustics`, 30 s from 4 s, on `main` before #677 (the
  old lanes), at #683 and with the change:

  | song | build | change med | change p95 | hits/min | Bass | Mid | Treble |
  |---|---|---:|---:|---:|---:|---:|---:|
  | Billie Jean | before #677 | 15.59 | 32.63 | 300 | 196 | 202 | 222 |
  | Billie Jean | #683 | 18.62 | 39.70 | 186 | 94 | 78 | 14 |
  | Billie Jean | #682 | 18.03 | 35.45 | 412 | 194 | 76 | 212 |
  | Around the World | before #677 | 17.61 | 33.50 | 282 | 118 | 262 | 248 |
  | Around the World | #683 | 18.96 | 31.36 | 258 | 86 | 134 | 38 |
  | Around the World | #682 | 18.88 | 32.80 | 404 | 154 | 134 | 242 |
  | silence | each run | 1.64–1.65 | 1.93–1.95 | 0 | 0 | 0 | 0 |

  Bass and Treble are back near the old lanes; Mid stays the engine's snares.
  Any hit is higher than before, since the old lanes' Mid also fired on kicks
  and hats. Beat ripple folds the extra hits into rings already in flight, so
  the picture's p95 change stayed between the two older builds. How much sparkle
  looks right is the owner's call, from stills at the same moments of Billie
  Jean before #677, at #683 and with this change (#682's PR).
- 2026-10-26 (#713) — Sparkle cleaned up, with an Adaptive shape. The owner's
  calls, in order:
  - "first name just sparkle": Treble sparkle is Sparkle.
  - "lets remove rings, bloom" and "remove shimmer": the effect pick keeps
    Grain, Prism and Run.
  - "flare and tightening i would export in independant slider": Flare and
    Tighten are their own sliders, default 0, listening to treble hits.
    Asked whether that overlaps Fog pulse: Tighten does. Both move FRAG's
    `sharp`: Fog pulse softens the ridges on the beat, Tighten thins them on
    a hat. So Tighten sits after Fog pulse in the Fog family, and Flare
    after Beat flash.
  - The shape is not a production pick any more. Sparkle shape is Basic, "the
    most basic bulletproof shape" (Pluck, 0.6 s, as before), or Adaptive,
    which the owner said must make "a visable effect so it can't be mellow or
    jsut fine tunning option".
  - "leave all those setting we had as sub setting that u can expand and
    collapsed and they are present only on dev": the Basic shape pick, its
    dials and the five fine constants are dev rows (`SceneSetting.dev`). In a
    production build they have no row and resolve as if never touched.
  - The Sparkle widget and its preview went, so the section is plain rows,
    per the idea the owner approved (Materials).

  The pick moved to a new key, `sparkleFx`. Saved Looks hold `sparkleEffect`
  as an index into the old list, so an old code opens as Grain.

  The first Adaptive (length 2 gaps between hits, size from the treble
  pulse) changed nothing visible. The treble pulse is a flat 1 on every hit,
  because hitStrength.ts's shape is flat. On real songs the treble lane fires
  about every quarter second, so 2 gaps lands near Basic's 0.6 s. Five songs
  were recorded off the probe (`caustics/scripts/sparkle-record.mjs`, 40 s
  from 6 s) and replayed through both. That build differed from Basic by 9–23%
  frame by frame on four of them.

  Adaptive as built:
  - each hit is sized by its stand-out against the recent hits' mean (squared,
    times 1.4);
  - it lasts 1.5 gaps, longer for a bigger hit;
  - held treble trembles.

  Replayed (`caustics/scripts/sparkle-replay.mjs`):

  | song | Basic mean | Adaptive mean | flash spread, Basic → Adaptive | differs frame by frame | trembling |
  |---|---:|---:|---:|---:|---:|
  | Around the World | 0.62 | 0.58 | 0.02 → 0.32 | 33% | 0% |
  | Billie Jean | 0.54 | 0.50 | 0.06 → 0.49 | 53% | 8% |
  | Levitating | 0.14 | 0.22 | 0.11 → 0.40 | 94% | 10% |
  | Still D.R.E. | 0.52 | 0.52 | 0.08 → 0.45 | 61% | 32% |
  | Tarantula | 0.54 | 0.47 | 0.09 → 0.54 | 58% | 30% |

  In the picture, on Billie Jean with every other reaction off and Sparkle 1,
  the canvas's fine detail (`caustics/scripts/sparkle-glint-probe.mjs`) per
  treble flash:

  | | average | weakest flashes (p10) | strongest (p90) | flash spread |
  |---|---:|---:|---:|---:|
  | Sparkle off | 0.70 | | | |
  | Basic | 3.86 | 5.3 | 6.7 | 0.09 |
  | Adaptive | 3.33 | 2.0 | 8.1 | 0.45 |

  tune-real's 64×36 change metric can't see the glint layer. With every
  other reaction off it read Basic 5.51 / 8.99 against Adaptive 5.46 / 8.62.

  The ring test can't tell a cymbal from other held treble
  (`caustics/scripts/sparkle-ring-probe.mjs`). On every song each treble hit
  kept at least a fifth of its level 0.12 s later, in one spread with no gap
  between closed and open hats. The Hats stem was held on longer still, and no
  hit stood out from the last eight by 1.3× or more. Share of hits that would
  tremble, by hold:

  | hold | Around the World | Billie Jean | Levitating | Tarantula | Still D.R.E. |
  |---|---:|---:|---:|---:|---:|
  | 0.6 | 46% | 54% | 61% | 55% | 87% |
  | 0.7 | 12% | 31% | 48% | 46% | 70% |
  | 0.85 (picked) | 0% | 13% | 29% | 34% | 52% |

  So Adaptive trembles on held treble (a cymbal wash, a held synth, Still
  D.R.E.'s piano), and says so.

  `tools/tune-real.mjs caustics` on Billie Jean, 30 s from 6 s:

  | build | change med | change p95 | hits/min | Bass | Mid | Treble |
  |---|---:|---:|---:|---:|---:|---:|
  | defaults (Basic) | 17.51 | 30.69 | 428 | 190 | 88 | 222 |
  | Sparkle shape Adaptive | 18.29 | 32.22 | 418 | 182 | 88 | 218 |
  | Flare and Tighten 0.5 | 16.21 | 31.59 | 402 | 194 | 72 | 220 |
  | silence, each run | 1.64–1.66 | 1.92–1.95 | 0 | 0 | 0 | 0 |

  Flare and Tighten at 0.5 lower the median, since Tighten thins the lines Fog
  pulse widens. Glint detail shows them reacting to hats: with Sparkle off and
  both at 1, the detail per treble flash goes from 0.73 to 3.1.
- 2026-10-26 (#453) — Caustic density split in two, on the owner's ask: "rn
  caustic density slider is unclear. on either its caustics level or how input
  affects its. lets split into two". Caustic density is now a plain slider (no
  jack), and the new Density reach (`densityReach`, Form group) carries the
  wire, Section by default. `densityTargetFor` takes the reach in place of the
  fixed `DENSITY_DRIVE_LIFT`, and Density reach's default is that old lift, so
  existing looks are unchanged. At reach 0 the density holds still, which is
  what #453 asked for. A custom wire saved on Caustic density isn't carried
  over; Density reach starts on its default.

  `tools/tune-real.mjs caustics` on Billie Jean, 30 s from 6 s:

  | build | change med | change p95 | hits/min | Bass | Mid | Treble |
  |---|---:|---:|---:|---:|---:|---:|
  | Density reach default | 18.38 | 34.43 | 414 | 192 | 78 | 218 |
  | Density reach 0 | 18.74 | 34.08 | 410 | 182 | 96 | 212 |
  | Density reach 1 | 3.44 | 15.04 | 422 | 196 | 76 | 218 |
  | silence, each run | 1.65–1.66 | 1.93–1.95 | 0 | 0 | 0 | 0 |

  At reach 1 the song's sections push the mesh to its finest, where the
  filaments are too thin for the 64×36 change thumbnails and, on the contact
  sheet, the pool reads as a flat wash. The top of the slider is that extreme
  on purpose for now; the owner hasn't judged it live yet.
- 2026-10-27 — Contour added, on the owner's ask for "some distinct effect to
  caustics". Two idea pages of six live prototypes each came first (Materials);
  from the second the owner picked Contour alone: "lets add contour 5. just
  this one rest meh". `contour` (Look group) is the slider, wired to Mid hit
  by default. FRAG steps the Shades tone into `CONTOUR_STEPS` flat levels and
  maps it back to light, so Rainbow, whose hue rides the light, steps its
  colours too. A white line runs along every step's edge except the lowest,
  which would outline every speck of dark water. The shape over time is the
  Mid hit drive's own pulse. The prototype held each snap for 120 ms first;
  the scene does not.

  `tools/tune-real.mjs caustics`, 30 s from 6 s:

  | song, Contour | change med | change p95 | hits/min | Bass | Mid | Treble |
  |---|---:|---:|---:|---:|---:|---:|
  | Billie Jean, 0 | 18.00 | 34.36 | 426 | 196 | 76 | 218 |
  | Billie Jean, 0.6 | 19.30 | 33.97 | 408 | 194 | 80 | 218 |
  | Billie Jean, 0.8 (default) | 18.56 | 32.58 | 404 | 192 | 82 | 214 |
  | Levitating, 0.8 (default) | 18.01 | 36.63 | 336 | 114 | 168 | 70 |
  | silence, each run | 1.66–1.67 | 1.94–1.97 | 0 | 0 | 0 | 0 |

  The steps change tone in place, which the 64×36 change thumbnails barely
  register. Stills taken 50 ms after a Mid hit on Billie Jean
  (`caustics/scripts/contour-mid-shots.mjs`) show it plainly: flat terraces
  with white edges at Contour 1, a smooth wash at 0. On a song as busy in the
  mids as Levitating it fires about three times a second. On synthetic audio
  (`?audio=synthetic`) 16 stills over 2.5 s showed no steps at all. Not timed with
  `tools/gpu-bench.mjs`: the work is a few operations per pixel, and only
  while a hit is sounding.
- 2026-10-27 — Caustic density halved and Zoom added, on the owner's ask:
  "make caustic density 50% less slider. add zoom". Read as half the
  filaments at every slider position: `causticDensityScale` and FRAG's
  `densScale` take the `DENSITY_FILAMENTS` factor. The span and the default
  slider value are unchanged, so a saved look comes back sparser. The old
  default's density now sits near 0.66 on the slider. Zoom (`zoom`, the card's first row, in Form
  because `SETTING_GROUPS` renders Camera after Look) divides the pool coordinates before everything else, so ripples,
  the bulge and Breathe's swing magnify with the pattern. It opts out of
  Master Scale because it is framing, not an amount.

  `tools/tune-real.mjs caustics` on Billie Jean, 30 s from 6 s, at the defaults:

  | source | change med | change p95 | hits/min | Bass | Mid | Treble |
  |---|---:|---:|---:|---:|---:|---:|
  | song | 20.87 | 34.71 | 420 | 182 | 94 | 218 |
  | silence | 0.73 | 0.99 | 0 | 0 | 0 | 0 |
- 2026-10-30, #802: The reactions moved from the band hits to the
  instruments: the Beat ripple, Speed pump and Bass swell wires from the
  bass hit to the Kick, Contour from the mid hit to the Chord, and Sparkle
  (with Tighten and Flare) from the treble hit to the Hats.
  - tune-real on a real song (around-the-world) then silence, main → this
    change: song change median 21.46 → 20.67, p95 35.32 → 36.51; silence
    median 0.74 → 0.73, p95 0.98 → 0.98; hits a minute on the song 408 →
    416, in silence 0 → 0; main's bass / mid / treble lanes 150 / 128 /
    242 a minute against kick / clap / hats / chord 112 / 40 / 286 / 124.
  - Sparkle's Adaptive mode (`ADAPT_*` in `causticsSparkle.ts`) was tuned
    on the old treble stand-out and now reads the hats level at the edge,
    so it wants the owner's look.
- 2026-10-30, #803: the scene's drop reaction now fires when audio v6's
  drop level crosses its mark (`DROP_MARK`, `src/render/animClock.ts`), not
  on the Section trend's old drop detector.
  - tune-real on a real song (around-the-world, 60 s) then silence, the
    commit before → this change, one run each: song change median
    19.49 → 19.74, p95 36.92 → 36.49; silence median
    0.74 → 0.73, p95 0.96 → 0.97; hits a minute on the song
    360 → 362, in silence 0 → 0; drops a minute on the song
    0 → 2, in silence 0 → 0.
- 2026-10-30, #804: Level glow's drive on the whole pool's brightness moves
  with Level, which now reads audio v6's Loudness (the song's loudness on a
  fixed decibel scale), not the band mean.
  - tune-real on a real song (around-the-world) then silence, before →
    after: at full level change median 19.7 → 19.02, p95 35.83 → 37.03 on
    the song, median 0.63 → 0.72, p95 0.8 → 0.96 in silence; hits a minute
    374 → 372 on the song, 0 → 0 in silence; with the song 20 dB down change
    median 20.44 → 20.99, p95 36.2 → 38.71 on the song, median 0.73 → 0.74,
    p95 0.99 → 1.01 in silence; hits a minute 400 → 392 on the song, 0 → 0
    in silence.
- 2026-12-23 — Performance: `noise()` reads its lattice from a table. The
  ridge loop is most of the frame, and most of that was the integer hash, four
  of them a call. `src/render/noiseCells.ts` works the values out once and keeps
  them in a texture, a cell's four corners to a texel, so a call is one
  `texelFetch`.
  - The picture is the same: frames 30, 75 and 140 at 1920x1080 don't differ in
    one pixel (`tools/gpu-bench.mjs --dump` and `--compare`).
  - At 3024x1890 on an M1 Pro, old and new in turn, median of six runs:
    7.7 → 3.4 ms. The estimate of 2026-09-28, that the hash was at most 30% of
    the frame, was too low.
  - In the running app (`npm run perf -- --scenes caustics`, other work on the
    machine both times): 379 hitches a minute before, none after.

- 2026-12-22 (#895) — Finishing pass, on the owner's word about all their scenes:
  "some controls are unneded. some have bad range either to narrow or to wide
  and default setup is behind". Loud passages filled the frame with one flat
  cyan; the target was the silent look, thin glowing threads on black, only
  brighter and busier.
  - Cut: Ring width (changed nothing at the defaults, auto-narrowing overrides
    it; now `RING_WIDTH`), Wave fade (21% at most, every row alike; now
    `WAVE_FADE`) and Spectral hue (11% at most, no visible lean; its reaction
    is gone, not pinned). Grain size joined the dev-only sparkle rows.
  - Ranges: Caustic density ends at 0.6 (`DENSITY_TOP`) and Density reach
    pushes toward that, not toward 1, which was a blank sheet. Fog ends at
    0.75; Bass swell and Fog pulse go to 1.5. A slider number still draws the
    same density or fog as before, and so does a saved value past a new end.
    Auto's weights were rescaled with the ranges, so it moves each as far as it
    did.
  - Twelve rows in plain view, thirteen in the groups' disclosures.
  - Defaults: Fog 0.57 to 0.3, Caustic density 0.35 to 0.24, Density reach 0.15
    to 0.25, Fog pulse 0.86 to 0.5, Beat flash 0.75 to 0.55, Contour 0.8 to 0.5,
    Beat ripple 0.21 to 0.3, Bass swell 1 to 1.2.
  - Picture, in Shades and Shades + accent: `ridgeField` also returns `line`,
    how close a pixel is to a filament's core. Level glow and Beat flash light
    the cores more and the fills far less (`musicLight`), a bright core goes
    nearly white (`CORE_WHITE`), and a dim second net drifts the other way in
    the dark water (`underNet`). Rainbow keeps its even light, colours and
    single net.
  - In every colouring: Grain's glints land after Contour's steps, which used
    to outline each glint and read as static, and stay off dark water. Flare
    now burns the filaments white; at full it changes 32%, from 10%.
    `SHADE_GAIN`, which the owner called "all good" on 2026-10-15, is untouched.
  - Tried and taken out: Beat ripple at 0.4 (close rings bent the filaments into
    zigzags and buried the kick, +17% against +22% at 0.3 with all else equal);
    a second net with wide soft ridges (a violet smoke that cost the black) and
    one bent by noise (dearer than the fixed bend, no better).

  The scene line of `npm run scene-check -- caustics`, before and after:

  | Scene | Frame used | Song against silence | After a kick | Lightness | Flashes/s | Verdict |
  |---|---|---|---|---|---|---|
  | before | 96% | 18.0x | +31% | 56% | 4.5 | pass; flashes past 3 a second |
  | after | 91% | 14.4x | +24% | 32% | 2.5 | pass |

  On its sheet the near-black share of the frame 20 and 30 s in went from
  0–6% to 28–54%. `tools/tune-real.mjs`, 30 s from 6 s of a 121 BPM song:

  | source | change med | change p95 | hits/min |
  |---|---:|---:|---:|
  | song, before | 19.11 | 36.91 | 412 |
  | song, after | 14.06 | 23.53 | 420 |
  | silence, before | 0.73 | 0.99 | 0 |
  | silence, after | 0.60 | 1.05 | 0 |

  `tools/gpu-bench.mjs` at 1920x1080, eight interleaved runs on a busy machine:
  median 5.0 ms before, 4.9 ms after, with single runs from 3.3 to 8.4 ms, so no
  difference that this could measure.
- 2026-12-23 (#895) — Two blind judges, shown both versions unlabelled, chose the new
  look, 88 % sure each. A third scored both on the bar in
  `docs/scene-factory.md`: 22 of 32 before, 30 after. What the old one did
  better: its colours swung further within a second.
- 2026-12-23 (#895) — Beat flash never flashes more than three times in a second; past
  that a big flashing area can trigger seizures. The fast check now plays each scene
  a kick every 0.3 s as well, and there more than a quarter of the frame flashed 5.5
  times a second before this round and 3.5 times after it. Now it is 3, also with a
  kick every 0.2, 0.25, 0.3334 and 0.345 s.
  - `src/render/flashLimit.ts` does it, for any scene: it holds the fourth flash of
    a second down and leaves every other light alone. A first try kept two flashes
    a third of a second apart; it cut a kick that climbs over several frames, let
    fast swells through and skipped beats between 172 and 180 BPM.
  - Beat flash is wired to Kick, no longer to Any hit. With three flashes a second to
    give away, off-beat hits took them: 58% to 65% of the kicks in 40 s of the
    check's six songs lit the net, and on the Kick wire 96% or more do. Songs without
    kicks have Level glow.
  - A look saved while Any hit was the default opens on Kick. Left as it was, it
    would lose a third of its kicks.
  - Fast check: 85% of the frame used, 12.6x against silence, +24% after a kick,
    light swings 1.7x, change in 10 s 5.8.
  - tune-real, 20 s of a 121 BPM song then silence: change median 10.99 and p95
    22.30 against 0.78 and 0.92; hits a minute 426 against 0.

## Tuning notes

- Fog sets the resting sharpness and dark-water floor cut (0 = crisp threads on
  black water, 1 = hazy, glowing wash); Fog pulse is a pure divisor on top of it,
  driven by the beat pulse — 0 means no pulse at all, a full reading pulls a beat
  ~1/2.1 as sharp as rest (at the setting's own default), and dragging Fog pulse
  never moves the resting look (`fogRestingSharp`, `focusSharp`).
- The `fwidth`-based per-ridge exponent cap in `FRAG` exists specifically to keep
  the ridge's `pow()` short of a step function — past that point it "pixel-ladders"
  into a rainbow-fringed stair-step, worst exactly where the domain warp bunches
  several octaves' contours together. Fog pulse can't trigger it any more (its beat
  only ever widens lines); the case to eyeball is a crisp resting look (Fog low)
  against a maxed Mid turbulence.
- `MUSIC_LIGHT_FILL` and `MUSIC_LIGHT_LINE` decide whether a loud passage is a
  net or a sheet: raise the first and the fills close over the black again.
  Judge them 20 to 30 s into a loud song, where the flood was worst.
- `UNDER_SHARP` keeps the second net to threads. Lower, it turns to smoke and
  the dark water goes violet.
- Speed boost reads `advanceLoudSwell`'s own slow-contracting (tens-of-seconds)
  calibration of `FeatureFrame.level`, not `frame.energy`, so it settles into the
  room or playback's own observed range instead of re-normalizing away the very
  quiet-vs-loud contrast it exists to show. It feeds only the drift rate —
  never the aperture or floor (see the 2026-09-29 decision).
- Beat ripple's drive picker still chooses what feeds the emitter (Scene default
  is bass hits or any broadband beat, continuous; picking a single catalogue
  source instead reads that source's own level/pulse) — but there's no longer a
  separate fire-mark threshold to tune, the way `rippleThreshold` used to be:
  `advanceEmission` reads whatever the picked source's continuous reading does
  and launches a ring for its own rise, busy or not (see the 2026-09-27
  Decisions entries).
- Speed boost and Speed pump are both additive on top of the Drift-speed base
  (`driftRatePerSec`), not multipliers on it, which is why either one still
  moves the pool with Drift speed itself parked at 0.
- Drift speed's default reproduces the scene's original wander speed exactly (see
  the `driftRatePerSec` regression test, which exists because an earlier version of
  this constant doubled up an attenuation already baked into the flow term and ran
  roughly 6.7x too slow).
- The silence gate's default marks (upstream, in `silenceGate.ts`) were tuned
  against the reported hiss case, not measured on a real mic — if Caustics still
  under- or over-reacts in a quiet room, that is the gate to retune, not this scene.
- Beat ripple's emitter (`rippleEmitter.ts`): `RIPPLE_REFRACT`/`RIPPLE_CEIL_KNEE`/
  `RIPPLE_CEIL_MAX` in `caustics.ts` set how visible the profile reads on
  screen (a single full-strength ring is designed to peak at exactly the
  ceiling's own knee, so it's unaffected by the ceiling at all), and
  `standout.ts`'s `SMOOTH_TAU_SEC`/`RISE_DEADBAND_PER_SEC` (until 2026-10-06
  `advanceEmission`'s `EMISSION_SMOOTH_TAU_SEC`/`RISE_DEADBAND_PER_SEC` in
  `rippleEmitter.ts`, same values) set how much of a real hit's height
  survives conditioning and how slow a
  swell has to be before it's ignored entirely (see that function's own
  comment — its constants are picked against `anim.beatPulse`'s actual decay
  rate, `BEAT_PULSE_DECAY_PER_SEC` in `animClock.ts`, not a round number).
  Judge a single beat the way the old pool was judged — one clear expanding
  ring, not a flash — but also check a *busy* driver (many onsets in a row,
  or a drawn line): it should read as lighter, denser rings that duck each
  other, never a stutter or an unbroken stack of full-strength ones. The
  headless recipe in Resume here isolates the ripple from every other
  reactive setting for exactly this judgment.

- Breathe is a patch destination: its row's dial is only the zoom's depth,
  and the source it swings that depth through is Bar wave by default (once a
  bar), same as the old bar-locked cosine it replaced — not "no reaction at
  all" (see `breatheDrive(0.0)`'s comment in FRAG, now just the stale-"scene"
  fallback, and the `breathe` entry in SETTINGS).


## Known issues and next steps

- The 2026-12-22 pass was judged on stills and measurements. The owner has not
  watched it live, nor picked among the three ring styles at the new default.
- Prism and Run still look much alike in stills; how they differ in motion
  needs a live look.
- Caustic density and Density reach overlap (one does about 70% of what the
  other does). Both stay: the owner asked for the split.
- Adaptive (2026-10-26) is measured on five recorded songs and in a
  side-by-side clip (Materials), not yet watched live by the owner. Its
  tremble fires on any held treble, not only cymbals: nothing the lanes
  give tells them apart (Decisions). It borrows Bell's Speed, which above
  30 Hz can't be shown as such on a 60 Hz screen and reads as a slower
  strobe. Prism roughly doubles the frame's GPU cost while it is picked.
- The treble pulse is a flat 1 on every hit while hitStrength.ts's shape is
  flat, so Basic plays every treble hit the same size. Adaptive reads the
  hit's stand-out instead.

- Nothing in this file hand-rolls trigger/hold/decay logic any more: Kick
  surge and Beat churn were removed on main (Speed pump replaced them), and
  Beat ripple is a continuous emitter (`rippleEmitter.ts`), not a trigger
  design, so the shared beat-listener migration no longer applies here.
- Two older pull-request prototypes this scene's audio coupling grew from — the
  "Flash from level" crossfade and the "Sparkle from line" drive — landed as
  discrete alternative sources on those rows' own pickers rather than as separate
  dials, and the signal-links-to-drive-picker migration they were bundled with
  landed too. The one concern from that era still open is the sparkle
  brightness ceiling possibly not being enough for the most aggressive setting
  some material wants; it has only ever been checked on the synthetic feed
  (see below).
- Random spot's `RIPPLE_SPOTS` and `SPOT_REACH` (`causticsRippleSpots.ts`) are
  untuned first guesses. It costs 4% more than Center: 3.17 ms a frame against
  3.06 at 1920x1080 (four interleaved rounds of 200 frames, 2026-12-23).
- Caustic density's glide (`DENSITY_GLIDE_SEC`) was picked for slider drags;
  nobody has yet watched a hit source patched onto Density reach with real music,
  so whether a hit source reads as too soft under the glide is still open.
- The ring emitter's own constants (see Tuning notes) are screenshot-tuned
  against synthetic audio only, not a measured real-music pass.
- Ring style's Wave option has a real cost for an isolated hit: while a ring
  is younger than roughly its own trough-shift distance (`WAVE_TROUGH_SHIFT_SIGMAS`
  in `rippleEmitter.ts`), its apparent strength swings well off its settled
  value — even reading near-zero for an instant — before matching Bump's own
  peak from then on (that file's own comment has the numbers). Invisible in
  the dense trains Wave exists for; plainly visible on a single, well-spaced
  beat. Still open: whether that reads as an acceptable "developing ripple"
  look or needs a smaller shift (at the cost of the dense-train case) once the
  user has compared the three styles live.
- The ridge loop in FRAG (three `noise()` calls per octave, at the octave count
  `uDetail` picks) is still most of the frame, also after the 2026-12-23 table.

## Materials

- Artifact: [Caustics Patch Bay](https://claude.ai/artifact/5mPSRq9Btjf373FDtsQ8kt). Source saved as `caustics/artifacts/caustics-patch-bay.html`.
- Artifact: [Caustics Signal Recipe](https://claude.ai/artifact/WDRpyQyRzbFAXS58YQaLZX). Source saved as `caustics/artifacts/caustics-signal-recipe.html`.
- Both artifacts are clickable prototypes for choosing what each reactive setting listens to — the UI behind the drives work (PR #130).
- Artifact: [How Beat Ripple Listens](https://claude.ai/artifact/8ZJgP3mSY8Me4U9epRgwB5). Source saved as `caustics/artifacts/beat-ripple-listens.html`. A plain-language, accessible explainer of the current Beat ripple: a live demo (four kinds of made-up music) running a copy of `advanceEmission`'s rules with the same constants, drawing the panel's graph and the water side by side, plus a key, the four steps and a short Q&A. If `advanceStandoutAmount` (`src/render/standout.ts`; `advanceEmission` in `rippleEmitter.ts` until 2026-10-06) or its tracker constants (the old `SALIENCE_*`) change, the copy in that page has to change with them.
- Artifact: [Caustics Ripple Pool](https://claude.ai/artifact/XHPGPwgvy7RvTWuk3ihrnF). Source saved as `caustics/artifacts/caustics-ripple-pool.html`. Old vs new ring pool live under a hit-rate slider, why level/line sources used to silently ignore `fired()`, and a demo of the hysteresis signal→trigger converter shipped as `src/render/valueTrigger.ts` (this file's second 2026-09-26 entry above). Superseded as a picture of Beat ripple itself by the wave-tank rewrite and then the continuous ring emitter (both 2026-09-27 Decisions entries; every version it compares is now history) — the current emitter (`rippleEmitter.ts`) restores most of what that artifact's "old" side showed, now launched continuously off the driver's own rise instead of a yes/no trigger. `valueTrigger.ts` is unaffected and still used elsewhere.
- Artifact: [Caustics Sparkle Shapes](https://claude.ai/artifact/FqAHd9xEBS8cYJzhwoXqUR). Source saved as `caustics/artifacts/caustics-sparkle-shapes.html` (its last version, v6). The prototype the 2026-10-13 sparkle rebuild was chosen in: a live pool with fake hats, the Effect and Shape picks, and the preview window. Its effects are a sketch in its own shader; the scene's are in FRAG.
- Artifact: [Laconic Sparkle](https://claude.ai/artifact/QbuQ31QaQZDCXfHP63mkaC). Source saved as `caustics/artifacts/laconic-sparkle.html`. The idea the 2026-10-26 cleanup was built from: today's Sparkle section beside a slim one, each row tagged with its fate, and a live sketch of the scene picking a shape. Its sketch rule (Pluck sized by hat spacing, Bell on a ringing hit) predates the measurements in Decisions, which changed it.
- Artifact: [Caustics Effects, Round Two](https://claude.ai/artifact/RHkiHYE9T9Wi4Bvcmz1bMA). Source saved as `caustics/artifacts/caustics-effects-round-two.html`. Six live effect prototypes over a copy of FRAG at its defaults, on a beat loop or a song file: Dive, Dye, Wake, Tide, Contour and Scratch. Contour was picked and built (2026-10-27 Decisions); its terraces there are drawn on the page's own copy of the tone. Round one (Standing wave, Whirlpool, Gust, Shatter, Tilt, Stop-motion) is [Caustics Effect Ideas](https://claude.ai/artifact/URQWmfUZnQvtBQBGMerXBC); none of it was built.
- Artifact: [Sparkle: Basic vs Adaptive](https://claude.ai/artifact/PMqbtZJqw7oPqw4xFUk9uX). Page source saved as `caustics/artifacts/sparkle-basic-vs-adaptive.html`. The two clips it plays (Billie Jean through the mic, Sparkle 1, recorded headless) live only in the artifact.
- `caustics/scripts/` — the session scripts used to screenshot, probe or measure the scene, rescued from working sessions; each header says what it's for and how to run it, and they may need adjusting to the current code.
- `caustics/scripts/colour-shot.mjs` and `colour-sheet.py` — the 2026-10-15
  colour work: shoots the scene under each palette at each Colour option from
  one page, then tiles the shots into a contact sheet (palettes as rows,
  options as columns).
- `caustics/scripts/shader-bisect.py` — the 2026-09-28 performance work: times FRAG with one part switched off at a time, and pixel-diffs the scene against any git ref. Runs on `tools/gpu-bench.mjs` (general: any scene, bench or in-app timing), whose header explains why each benchmark frame has to end its render pass on an Apple GPU.

## Resume here

- `npm run scene-check -- caustics` plays real songs to the scene and tries
  every control. Look at its `moments.jpg` 20 and 30 s in first: black water
  between the filaments is what the 2026-12-22 defaults are for.
- `npm run dev`, then open the scene directly:
  `/?audio=synthetic&bpm=120#/v/caustics` (any query goes before the hash).
- `tests/caustics.test.ts` pins the drift-rate, Fog pulse, brightness
  multiplier (`brightnessGain`, `musicLight`, and that FRAG uses them) and loudness
  calibration (`advanceLoudSwell`) invariants directly; Beat ripple's own
  profile invariants (`rippleEnvelope`, `createRippleEmitter`, `buildProfile`)
  are `tests/rippleEmitter.test.ts`'s job, and its emission
  (`advanceStandoutAmount`) is `tests/standout.test.ts`'s, and Random spot's
  spot placement, profile texture rows and spot reuse are
  `tests/causticsRippleSpots.test.ts`'s — run them all before touching any of
  the exported pure functions rather than eyeballing the shader.
- A headless check that Speed boost stays rate-only (no aperture zoom): run
  `caustics/scripts/swell-shot.mjs` against base and against this branch with
  `causticDensity` frozen — base's frame-to-frame distance carries the
  `uLoudSwell` swing this branch removed, and the printed numbers plus the
  saved stills are the comparison.
- A headless render check for Beat ripple specifically: force `ripple:1` and
  zero every other Motion setting via `window.__viz.setParams` (a Playwright
  script following this pattern is what this file's 2026-09-27 Decisions entries
  were verified with) — a black frame means a shader compile error, printed at
  the top of the page's console/pageerror output.
- Any new drift/flow offset added to a noise coordinate in `FRAG` must get a
  matching, wrapped entry in `driftFlows` on the JS side, or it reintroduces the
  mobile seam bug `src/render/noiseHash.ts`'s header documents — the two halves only
  work together.
- Before and after any FRAG change that could cost GPU time, time it with
  `node tools/gpu-bench.mjs --port P --scenes caustics --w 3024 --h 1890`
  (a baseline interleaved, since GPU clocks drift) — the Spray loop went
  unnoticed at 60% of the frame for weeks. A change meant to be invisible can
  be proved so with `caustics/scripts/shader-bisect.py --pixdiff <ref>`.
- Audio-coupling work against this scene can arrive in several places at once
  (hit strength, line sources, the patch bay); check each one's merge state
  before trusting a description of "current" behavior against it.

## History

- `db884a0` (2026-08-27) — Fix Focus Snap: decouple resting sharpness from the slider
- #6 / `b44000d` (2026-08-28) — Focus Snap peak-scaling rework; pixel-ladder and governor fixes
- #28 / `ef3497a` (2026-08-29) — Treble sparkle split into a macro over five sub-params
- #34 / `5edb296` (2026-08-29) — Beat ripple refracts like a real ring, pools instead of erasing
- #48 / `740dedb` (2026-08-30) — Signal-links framework; Caustics is the first consumer
- #50 / `9b52b66` (2026-08-30) — Focus Snap actually scales the on-beat peak
- #51 / `50403ca` (2026-08-30) — Live spectral centroid signal
- #55 / `076fdc8` (2026-08-30) — `renderLatch.ts` fixes dropped beat ripples across skipped render ticks
- #56 / `e39b0c3` (2026-08-30) — Focus snap decoupled from resting state; Fog and Caustic density added
- #59 / `44b7513` (2026-09-01) — Kick surge gets a position jolt
- #61 / `d446710` (2026-09-01) — Beat surge becomes a real lurch; Beat churn added
- #63 / `2054a81` (2026-09-02) — Loudness surge made actually reactive
- #65 / `4ed6414` (2026-09-02) — Spray injection, Sparkle distortion, finer Sparkle grain
- #102 / `919db8c` (2026-09-12) — Fix mobile seams and dashed lines (bounded noise hash)
- #115 (merged 2026-09-18) — Silence gate (global; Caustics was the motivating report)
- #121 / `fb13048` (2026-09-21) — Mobile-seam fix extracted into shared `noiseHash.ts`
- #118 (merged 2026-09-19) — hit history and the shared `beatListener.ts`; Caustics itself doesn't use the listener yet
- #127 / `30e3240`, #130 / `4bc9175`, #136 / `eee37a8` (merged) — graded hit
  strength, the per-setting drive picker, and the multi-source patch bay —
  Caustics' reactive settings now pick their sources through the picker
- #147 (2026-09-26) — Tempo breathe → Breathe: a wirable, inert-until-patched
  zoom (see Decisions)
- #154 (2026-09-27) — Beat ripple: rings always reach the edge, then a continuous ring emitter (`rippleEmitter.ts`) sized by salience, with its threshold drawn on the panel graph (`settingMarks.ts`); level/line drive sources fire through `valueTrigger.ts` (see Decisions)
- #185 (2026-09-28) — Spray loop: 2x2 nozzle cells, far nozzles skipped, gated on its own brightness — the frame's GPU cost roughly halved, no pixel changed (see Decisions)
- #405 (draft, 2026-10-06) — Beat ripple's detector moved to the shared `src/render/standout.ts`, renamed only (see Decisions)
- #449 (2026-10-09) — Level glow: brightness-from-loudness gets its own setting (see Decisions)
- 2026-10-13 — Spray injection removed (see Decisions)
- #508 (draft, 2026-10-13) — Treble sparkle as an Effect and a Shape, with a preview in the Scene card (see Decisions)
- #538 (2026-10-15) — Sparkle preview draws only while on screen (see Decisions)
- 2026-10-15 — Colour: Shades, Shades + accent (default) and Rainbow; the palette's ramp replaces the cosine curve by default (see Decisions)
- 2026-10-20 — Beat ripple: Rings start, Center or Random spot (see Decisions)
- 2026-10-22 — Labels only (#656): the Beat flash and Level glow hints name the inputs as the panel now does (Level, Any hit); no setting, default or wire changed
- 2026-10-24 (#682) — Bass and Treble hits also fire on the engine's band-level jumps; sparkles return on real songs (see Decisions)
- #713 (2026-10-26) — Sparkle: one name, Grain/Prism/Run, Flare and Tighten as sliders, a Basic or Adaptive shape, the old dials dev-only (see Decisions)
- #453 (2026-10-26) — Caustic density split into Caustic density (no jack) and Density reach (the wire) (see Decisions)
- 2026-10-27 — Contour: snares and claps snap the light into steps (see Decisions)
- 2026-12-22 — Finishing pass: three settings cut, new ranges and defaults, the music's light on the filaments, a second net underneath (see Decisions)
- 2026-12-23 — Labels only: Contour's hint and the page name the chords it is wired to since #802, not the snare and clap; no setting, default or wire changed
- 2026-12-24 — The page's picture and clip filmed again, as the scene looks now; its text says threads of light on dark water.
