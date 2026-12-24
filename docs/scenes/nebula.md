# Nebula (`nebula`)

A slow flight through a glowing gas cloud: violet, blue and magenta masses
whose crinkled edges burn white-blue with a red-orange fringe, fine veins
and churning texture inside them, and dark voids full of stars ahead. The music brightens the cloud
(Glow), swells and lights pockets of the clouds and burns their edges white on each kick (Flare), speeds the flight up as a
section builds (Surge), lights the gas from inside with the melody (Inner
light), sends a burning wave through it on a drop (Drop shock), leans the
colours with how bright the sound is (Colour tilt) and makes the stars
flash on the hats (Twinkle); in silence it only drifts, the gas slowly
changing shape where it is (Gas drift), and its colours wander round the
wheel over most of an hour. Released.

## Where the code is

- `src/render/scenes/nebula/card.ts` — the scene's card, loaded with the page: id, name,
  `SETTINGS`, the `gallery` record and `loadBody`. The body spreads the card, so the
  registered settings are the body's own objects.
- `src/render/scenes/nebula/index.ts` — the body: the rest of the scene, loaded after first
  paint. The four draws (gas, resolve into the history, scale-up with glare, stars),
  `GAS_HEIGHT` per quality preset, and the flight constants (`BASE_SPEED`, `SURGE_GAIN`).
- `src/render/scenes/nebula/volume.ts` — `bakeVolume`: the gas as a
  tileable 3D texture with a mip chain, baked on the GPU once per mount
  (gas, detail and two warp channels).
- `src/render/scenes/nebula/glsl.ts` — `GAS_BODY`, the raymarch (edge band,
  inner shells and veins integrated per step, the fine detail near the
  edge, edge emphasis, the tunnel, hue-keeping tone map); `RESOLVE_BODY`,
  which folds each frame into the history; and `OUT_BODY`, the scale-up
  with glare. The band, shell, fine detail, tunnel and colour constants sit
  at the top.
- `src/render/scenes/nebula/history.ts` — the temporal resolve on the JS
  side: the march's per-frame sub-pixel offsets and the last frame's camera
  as the resolve reads it (`HISTORY_SCALE`, `MAX_JUMP`).
- `src/render/scenes/nebula/flight.ts` — the camera on the JS side: the
  weaving path (`PATH_X`, `PATH_Y`, tunnel radius `PATH_R`), where a flight
  may start (`OPENINGS`), the roll
  (`ROLL`), the colour wander (`HUE_WANDER`), the gas's own reshaping
  (`CHURN`, run by Gas drift) and the repeats every sampled
  field shares (`PERIOD`, `PERIOD_Z`). Nothing that grows reaches the GPU
  (noiseHash.ts's header says why).
- `src/render/scenes/nebula/stars.ts` — the stars as GL points: a field,
  Plummer clusters and a disk band; power-law brightness that falls with
  distance; pale blackbody tints; halo and spikes on the bright ones; and
  gas that dims and reddens them up to the depth the gas pass leaves in its
  alpha.
- `tests/nebulaFlight.test.ts` — bounded uniforms, an orthonormal view, no
  jump at the camera's wrap, deterministic stars, and Gas drift leaving the
  camera's read of the gas alone.
- `tests/nebulaHistory.test.ts` — the sub-pixel offsets, and a gas parcel
  reprojected to where the last camera saw it across the camera's wraps.
- Drives (src/render/drives.ts): `glow` on `anim.energy`, `flare` on
  `anim.kickOnset`, `surge` on
  `anim.sectionIntensity` (read in JS through `drives.value`), `inner` on
  `anim.lead` and `tilt` on `anim.centroid` (both read in JS through
  `drives.value`), `flare`, `shock` on `anim.dropOnset` and `twinkle` on `anim.hats`
  are hit drivers read through `drives.fired`; Flare and Twinkle are sized by
  `drives.hitSize`. `gasDrift` starts on an empty patch: no wire, the
  slider's pace, until one is plugged in (flight.ts's `gasDriftRate`).
- `src/render/scenes/nebula/reactions.ts` — the JS-side state of Flare,
  Twinkle, Drop shock, Inner light and Colour tilt: the kick's light in
  each pocket pattern (`kickLit`), the two flash slots, the burst's centre and
  clock, and the two signals' swings.
- `tests/nebulaReactions.test.ts` — a kick's light and its patterns,
  Twinkle's slots and flash, the drop's
  front and burn, the lean's direction, and bounded uniforms over a long
  session.

## References

- "Electric Space 4K Screensaver: Glowing Violet Filament Drift" —
  https://youtu.be/hKckckhpbYY (a 2-hour silent Blender render, no
  chapters; the uploader describes procedural volumetric shaders and
  particle stars). Studied for the look (rim colour order, glow, how much
  of the frame is lit, hues, stars), the motion (a weaving fly-through
  that rolls back and forth) and the slow colour wander over the two hours.
  The video is silent by design, so it says nothing about sync: every
  reaction here is this scene's own design. The picture is independent
  work; nothing of the render was used beyond the measured numbers.
  `/ref` bundles: `violet-filament` (60–100 s, first PR) and `violet-loop`
  (0–200 s, the whole loop, second attempt).

## Measurements

2026-10-21, `violet-filament` (60–100 s of the video), first PR, reference
vs ours.

- Audio: silent (`NO USABLE AUDIO`); no hard cuts at 30 fps in 40 s; the two
  STROBE lines are false: brightness held 0.21–0.22 through both.
- Motion (report): zoom +0.005 log-scale/s mean; rotation −0.6 to −1.6°/s
  (clockwise) per regime; radial flow ∝ r^0.45–1.23 at 0.04–0.05
  half-heights/s at r 0.5 (a flat zoom, not a tunnel); 63–73% of elongated
  objects lie along the radius.
- Picture (report): glow e-fold 7–13 px at 720p; lit 9–11.5% of pixels;
  ground `#1a0d26`–`#231135`; lit hues magenta 300° 43–74%, violet 270°
  24–53%, rose 330° up to 25%.
- Frame statistics (`scripts/stats.py`, 640×360): reference frames luma
  0.18–0.23, p50 0.11–0.17, p90 0.37–0.47, >0.6 1.2–4.4%, saturation
  0.54–0.61, lit hue 270–278°. First PR at rest: luma 0.17–0.20, p90
  0.34–0.37, lit hue 253–259°.
- `tools/tune-real.mjs` (Levitating, 30 s from 4 s, first PR): song change
  median 4.39 / p95 6.96, 352 hits/min; silence 0.91 / 1.15, 0 hits.

2026-10-24, `violet-loop` (0–200 s) and the whole video, second attempt.

- The flight is an exact 200 s loop: a frame's gradient map correlates
  0.995 with the frame 200, 400 and 600 s later (`scripts/loop.py period`).
  The first scan's 40 s window saw a fifth of it.
- The colour grade wanders the whole wheel over the two hours, back and
  forth, never stepping: lit hue 267° at 0 s, 3° at 600, 211° at 1200, 142°
  at 2280, 2° at 2760, 290° at 3600, 0° at 4560, 66° at 6000, 287° at 7080
  (`scripts/loop.py hue`, one frame every 2 min). Every 10 min the geometry
  is the same frame in a different colour.
- No lens split: the shift that best aligns the red channel's edges to the
  blue's is 0 px in every tile of two full-resolution frames (`scripts/ca.py`,
  correlation 0.6–1.0). The red-orange fringe is a colour band of the gas.
  At 4× zoom a rim runs, from the void inward: dark maroon, red, orange,
  white, blue, violet.
- Camera, per 10 s of the loop (`series.tsv`): zoom −0.035 to +0.036
  log-scale/s (in and out), roll −1.2 to +2.75°/s, brightness 0.13–0.27
  (lowest at 130–160 s, crossing open space). 67–76% of elongated objects
  lie along the radius in every regime.
- 20–26 s carry the channel's animated SUBSCRIBE button; most of the scan's
  "transitions" from 17 to 26 s are that overlay, and its three STROBE lines
  are false like the first scan's.
- Motion, frame-to-frame correlation at fixed lags (`scripts/lagcorr.py`,
  160×90 grey; ours from a real-time recording at rest):

  | lag | 0.25 s | 0.5 s | 1 s | 2 s | 4 s | 8 s |
  |---|---|---|---|---|---|---|
  | reference (4 × 50 s of the loop) | 0.96–0.97 | 0.90–0.92 | 0.77–0.83 | 0.56–0.66 | 0.33–0.46 | 0.15–0.25 |
  | ours | 0.95 | 0.88 | 0.75 | 0.62 | 0.47 | 0.30 |

- Frame statistics at the same six phrase beats (ref-shoot, 8–48 s, ours at
  rest; `scripts/stats.py`): reference luma 0.19–0.24, p50 0.16–0.20, p90
  0.36–0.50, >0.6 0.8–5.4%, saturation 0.60–0.65, lit hue 270–280°; ours
  luma 0.16–0.23, p50 0.11–0.17, p90 0.34–0.51, >0.6 2.0–6.4%, saturation
  0.65–0.68, lit hue 262–275°. Over 20 frames of the whole loop the
  reference spans luma 0.15–0.25 and p90 0.33–0.49.
- Hue shares of lit pixels (luma > 0.21, `scripts/hues.py`): reference, 7
  frames of the loop, violet 39–62%, blue 17–30%, magenta 16–21%, rose
  4–14%, red 1–8%; ours at the six beats violet 48–79%, blue 1–40%, magenta
  8–16%, rose 1–4%, red 0–2%.
- `tools/tune-real.mjs` (Levitating, 30 s from 4 s, on main's audio engine
  v5):

  | source | change med | change p95 | hits/min | energy | fps |
  |---|---|---|---|---|---|
  | song | 4.88 | 6.64 | 324 | 0.66 | 112 |
  | silence | 1.83 | 2.75 | 0 | 0.00 | 112 |

  The silence row is the designed flight, now at the reference's measured
  pace; the song moves the picture 2.4× more at p95.
- GPU, `tools/gpu-bench.mjs` at 3024×1890 on the M1 Pro (high): 9.3 ms a
  frame, against Caustics 7.7 ms in the same run. The first full-resolution
  march measured 112 ms; stars searched per pixel cost 8.5 ms, as points
  0.4 ms.

2026-10-24, realistic stars (same day, after the volume merged).

- GPU, `tools/gpu-bench.mjs` at 3024×1890 on the M1 Pro, main then this
  change in the same session: Nebula 13.36 → 13.62 ms, inside the noise
  (Caustics moved 12.48 → 10.08 ms between the same two runs; the machine
  was loaded, hence both above the earlier 9.3 ms).
- `tools/tune-real.mjs` (Levitating, 30 s from 4 s):

  | source | change med | change p95 | hits/min | energy | fps |
  |---|---|---|---|---|---|
  | song | 4.63 | 6.32 | 246 | 0.66 | 113 |
  | silence | 1.76 | 2.59 | 0 | 0.00 | 115 |

  Song over silence at p95 stays 2.4×: the stars don't react, and the
  reactions are unchanged.
- First paint JS: output.html and tv.html each grew about 1.7 kB gzipped,
  since every scene loads eagerly; their budgets went up 1 kB each.

2026-10-25, a sharper scale-up (the owner: "a bit blurry").

- `tools/gpu-bench.mjs` at 3024×1890 on the M1 Pro (high), median of three
  interleaved rounds, by the gas target's height: 540 (high's) 9.3–10 ms,
  720 16 ms, 900 24 ms, 1080 33 ms. The march's cost follows its pixel
  count.
- Sharpness as mean luma gradient over two fixed bench frames (90, 240):
  bilinear at 540 1.53 / 1.65; Catmull-Rom at 540 1.61 / 1.73; bilinear at
  720 1.61 / 1.74; Catmull-Rom with the glare off at 1080 1.86 / 2.00;
  Catmull-Rom plus unsharp 0.5 at 540 1.82 / 1.96; unsharp 1.0 2.05 / 2.20
  (grainy). Mean luma moved under 0.1%.
- Cost of the chosen scale-up, same bench, interleaved: 9.27 → 9.89 ms;
  Caustics 7.65 ms in both.

2026-10-25, a leaner march.

- A stats frame: 73% of the march's steps lie wholly in empty space (about
  35 of a pixel's 48 on average), and no pixel reaches the step cap. The
  march is bound by arithmetic, not by its texture reads.
- `tools/gpu-bench.mjs` at 3024×1890 on the M1 Pro (high), prototype on a
  quiet machine: 8.99–9.10 → 4.21–4.24 ms (skipping void steps alone 5.76,
  the exp-form tanh alone 6.61–6.67); Caustics 7.62 ms throughout. This
  build against main, loaded machine, two interleaved rounds: 16.62 / 15.44
  → 8.14 / 8.50 ms, Caustics 11.8–15.9 ms.
- Bench frames 30 and 150 against main: 122 and 373 of 5.7 M pixels differ,
  by at most 2/255.
- Tried and dropped, no gain: skipping the detail read in empty space,
  ending rays at a lower transmittance, skipping the tunnel's exp far from
  its axis. A per-frame table for the tunnel path saved 0.3 ms and moved
  pixels by up to 9/255.
- `tools/tune-real.mjs` (Levitating, 30 s from 4 s):

  | source | change med | change p95 | hits/min | energy | fps |
  |---|---|---|---|---|---|
  | song | 4.81 | 6.51 | 330 | 0.66 | 119 |
  | silence | 1.89 | 2.79 | 0 | 0.00 | 119 |

  Song over silence at p95 2.3×, as before: the look and the reactions are
  unchanged.

2026-10-26, Gas drift.

- `tools/tune-real.mjs` (Levitating, 30 s from 4 s, Gas drift 1):

  | source | change med | change p95 | hits/min | energy | fps |
  |---|---|---|---|---|---|
  | song | 4.77 | 6.40 | 326 | 0.66 | 119 |
  | silence | 1.93 | 2.97 | 0 | 0.00 | 120 |

  Song over silence at p95 2.2×. Silence alone, 20 s from 4 s, by Gas
  drift: 0 1.74 / 2.36, 1 1.93 / 2.97, 8 3.07 / 3.64.

2026-11-01, the four music reactions (Levitating; `tools/tune-real.mjs`, 30 s
from 4 s, and an in-page probe of the reactions' state over 90 s).

- `tools/tune-real.mjs`, the four new settings at their defaults, then all
  four at 0, same session:

  | source | change med | change p95 | hits/min | energy | fps |
  |---|---|---|---|---|---|
  | song, reactions on | 4.94 | 6.61 | 324 | 0.66 | 120 |
  | silence, reactions on | 1.98 | 2.95 | 0 | 0.00 | 119 |
  | song, reactions off | 4.80 | 6.57 | 308 | 0.66 | 119 |
  | silence, reactions off | 1.97 | 3.01 | 0 | 0.00 | 119 |

  The frame-change metric hardly moves: the reactions change light and
  colour, not where things are, and the flight dominates it.
- What they hear over 90 s: Twinkle fired 155 times (about 1.7 a second),
  Drop shock once. Lead sat at p05 0.61, p50 0.82, p95 0.98; the centroid at
  p05 0.01, p50 0.19, p95 0.69.
- Read raw, Inner light was a near-constant lift and Colour tilt sat warm
  (median lean +0.71, p95 pinned at +1). Read against the song's own recent
  level (reactions.ts's `Swing`): Inner light's level p05 0.23, p50 0.34,
  p95 0.98; the lean p05 −0.94, p50 +0.30, p95 +1, changing side about
  every six seconds.
- The same nine sheet frames, song, reactions on against off: luma mean
  0.313 against 0.267, p50 0.330 against 0.258, saturation of lit pixels
  0.57 against 0.58, lit hue p50 274° against 263°. The bodies glow
  brighter with the lead, as on the prototype; the owner's call whether to
  lower it.

2026-11-05, Gas drift's wire (Levitating, 20 s from 6 s unless noted).

- `tools/tune-real.mjs`, 30 s from 4 s, nothing plugged in:

  | source | change med | change p95 | hits/min | energy | fps |
  |---|---|---|---|---|---|
  | song | 5.13 | 6.74 | 326 | 0.66 | 120 |
  | silence | 1.95 | 3.01 | 0 | 0.00 | 120 |

  Song over silence at p95 2.2×, as before.
- The gas alone (flight, Surge, stars, Colour drift and the other reactions
  off, Glow unplugged), change median / p95, Gas drift 1 unless noted:

  | wire | song | silence |
  |---|---|---|
  | none | 0.445 / 0.527 | 0.450 / 0.532 |
  | none, slider 3 | 1.10 / 1.28 | |
  | none, slider 5 | 1.68 / 2.36 | |
  | none, slider 8 | 3.19 / 4.85 | |
  | Level, weight 1 | 1.63 / 2.01 | 0.450 / 0.531 |
  | Level, weight 2 | 3.40 / 5.03 | |
  | Section, weight 1 | 1.67 / 2.07 | |
  | Lead, weight 1 | 1.38 / 1.66 | |
  | Kick, weight 1 | 0.91 / 1.51 | |
  | Kick, weight 2 | 1.23 / 2.19 | |
  | Level, weight 1, slider 0 | 0.000 / 0.000 | |

- The whole scene, default settings, song: no wire 5.13 / 6.84 and 5.03 /
  6.81 (two runs), Level 5.48 / 7.69, Kick 5.34 / 7.09; Level in silence
  1.79 / 3.00. The flight still leads, so the wire shows as the gas
  quickening, not as a new motion.

2026-11-07, finer gas. Stills at 3024×1890 (a 1512×945 window at 2×, a
MacBook's Retina canvas), the flight held at fixed distances by a temporary
hook; main and this change served side by side.

- What read as low resolution, at 2× zoom: every rim was a chain of beads
  about 3.5 screen pixels apart. They were the march's per-pixel grain
  (steps land differently from pixel to pixel, worst where a ray grazes the
  thin edge band), stretched from the 540-pixel target to 1890 and lifted by
  the unsharp step. A march at the screen's full height shrank them to a
  pixel-sized hatch; quarter-length steps calmed the bodies but not the
  grazing rims; with no jitter the grain became a comb of step bands.
- Under the beads the gas held nothing finer than the detail read's
  smallest lattice cell, about 0.1 world units: 30 to 80 screen pixels at the
  2 to 5 units most gas is seen from. The reference's 720p frames crinkle
  and churn down to a few pixels.
- `tools/gpu-bench.mjs` at 3024×1890 on the M1 Pro (high), main, by the gas
  target's height: 540 5.3 ms, 720 8.2, 945 13.0; Caustics 7.7.
- The fine detail's two reads cost about 2% of the frame (bench, with
  Caustics as the yardstick in each run).
- This change against main: on a quiet machine 5.3 → 6.7 ms (Caustics 7.7);
  in a loaded pair 6.15 → 7.88 (Caustics 8.2 in both). The resolve itself is
  about 0.4 ms of that: cut to a single read it measured 6.26–6.34. In the
  app at 60 fps (`--app`, per draw; its numbers run high, compare within a
  run): gas 4.9–5.5 ms on both, scale-up 6.7–7.3 on both, the new resolve
  5.7, stars 1.4–1.6 → 1.6.
- Frame statistics (`scripts/stats.py`) at six distances along the flight
  (3 to 43), main → this change: mean luma 0.192–0.481 → 0.193–0.470 (each
  within 0.011), p50 the same, share above 0.6 0.026–0.331 → 0.023–0.306,
  saturation the same, lit hue 253–260° → 257–263°. The light and colour
  hold; what changed is the structure.
- `tools/tune-real.mjs` (Levitating, 30 s from 4 s), main then this change:

  | source | change med | change p95 | hits/min | energy | fps |
  |---|---|---|---|---|---|
  | song, main | 5.04 | 6.74 | 308 | 0.67 | 116 |
  | silence, main | 1.93 | 2.97 | 0 | 0.00 | 117 |
  | song | 4.93 | 6.62 | 320 | 0.66 | 113 |
  | silence | 2.09 | 3.15 | 0 | 0.00 | 111 |

  Song over silence at p95 2.3× → 2.1×: the finer texture moves a little
  more in silence; the reactions are unchanged.
- A drop on the synthetic feed, filmed in the page at 60 fps
  (`scripts/clip.mjs --synthetic`): Drop shock's burn reads as on main frame
  for frame, with no trail behind its front.

2026-11-07, Gas drift reshapes in place (Levitating; the gas alone is
flight, Surge, stars, Colour drift and every reaction at 0, in silence,
20 s from 6 s; `scripts/slide.mjs` with frames 2 s apart). First measured
on 11-07 before the finer gas and the temporal resolve merged; measured
again on 11-10 on top of them, both below.

- Slide against reshape: correlation at no shift / at the best shift, the
  best shift's mean length, and how consistent its direction is (1 = one
  way every time):

  | Gas drift | build | at 0 | best | shift | consistency |
  |---|---|---|---|---|---|
  | 8 | 11-07 main (flow + churn circle) | 0.295 | 0.588 | 10.8 px (the probe's limit) | 0.99 |
  | 8 | 11-07 churn circle alone | 0.926 | 0.926 | 0 px | — |
  | 8 | 11-07 this change | 0.649 | 0.687 | 2.4 px | 0.17 |
  | 1 | 11-07 this change | 0.942 | 0.942 | 0 px | — |
  | 8 | 11-10 main (finer gas, resolve) | 0.300 | 0.601 | 10.8 px (the probe's limit) | 0.99 |
  | 8 | 11-10 this change on it | 0.667 | 0.703 | 2.3 px | 0.22 |

- The gas alone, `tools/tune-real.mjs` change median / p95 in silence:
  11-07 main 0.49 / 0.60 at Gas drift 1 and 3.36 / 4.56 at 8; the churn
  circle without the flow 0.08 / 0.09 and 0.28 / 0.33; this change 0.23 /
  0.28 at 1. On 11-10, at Gas drift 1: main 0.58 / 0.70, this change
  0.31 / 0.39.
- `tools/tune-real.mjs`, 30 s from 4 s, default settings, main then this
  change in the same session:

  | build | source | change med | change p95 | hits/min | energy | fps |
  |---|---|---|---|---|---|---|
  | 11-07 main | song | 5.05 | 6.84 | 316 | 0.66 | 120 |
  | 11-07 main | silence | 1.94 | 2.96 | 0 | 0.00 | 118 |
  | 11-07 this | song | 4.80 | 6.73 | 332 | 0.67 | 119 |
  | 11-07 this | silence | 1.92 | 2.79 | 0 | 0.00 | 120 |
  | 11-10 main | song | 4.94 | 6.49 | 314 | 0.66 | 106 |
  | 11-10 main | silence | 2.10 | 3.16 | 0 | 0.00 | 119 |
  | 11-10 this | song | 4.68 | 6.44 | 334 | 0.66 | 120 |
  | 11-10 this | silence | 2.09 | 3.07 | 0 | 0.00 | 120 |

  Song over silence at p95 2.4× on 11-07 and 2.1× on 11-10, main and this
  alike; the flight still sets the scene's pace. With the resolve, frames
  of the gas alone at Gas drift 8 keep every outline crisp as it reshapes:
  the history is held to what each frame shows.

## Decisions and pivots

- 2026-10-21 — Sync hypotheses from the scan: no trigger at all (silent
  reference); continuous drift only; no cuts; no strobes. So the reactions
  were designed, and the owner chose them from a proposal: loudness → Glow,
  hits → Flare, sections → Surge.
- 2026-10-21 — Stacked noise planes instead of a raymarched volume: the
  reference measured as a flat zoom, and planes give the parallax at a
  fraction of the GPU cost.
- 2026-10-21 — Rims tried as `fwidth`-sized iso-lines: read as a
  topographic map and speckled on the high octaves. Replaced by a rim width
  that grows with the plane's scale.
- 2026-10-24 — Second attempt, asked for by the owner ("one more try"):
  the planes read as flat glowing sheets where the reference has volumetric
  masses. Kept the id, the record and the owner's reactions; replaced the
  picture with a raymarch through a baked, tileable 3D noise texture, where
  the gas glows only in a band around one density. Rims, inner folds and
  necks come from rays grazing that band, the way a lit shell looks.
- 2026-10-24 — Sync hypotheses held from the whole-loop scan: still no
  trigger; the camera's weave and roll are continuous; the colour wander is
  a timer, not a section response. The reactions stay the owner's design.
- 2026-10-24 — Point samples of the thin band drew wood-grain contours; each
  step now integrates the band from the density at both ends (erf), which
  also lets steps stay long. The same integral lights the inner shells and
  the veins.
- 2026-10-24 — Full-resolution marching cost 112 ms at Retina size: the gas
  now marches into a target capped per quality preset and is scaled up with
  a mip-chain glare; stars moved from a per-pixel search to GL points.
- 2026-10-24 — The gas is stretched along the flight by giving z a longer
  repeat than x and y. A first version stretched the sample coordinate
  instead, which broke the repeat the camera wraps by; every sampled field
  now repeats a whole number of times per period.
- 2026-10-24 — A smooth shell's limb brightening left bodies as bright as
  their rims ("glassy"). Edge emphasis scales the band by how slowly the
  ray crosses it, a deliberate non-physical step toward the reference's
  rim-over-body contrast.
- 2026-10-24 — The tunnel of open space around the camera's path fades with
  distance, so the vanishing point holds distant clouds instead of an empty
  hole.
- 2026-10-24 — Colour drift is on by default at the reference's measured
  pace, starting from violet on every mount. My call, not yet confirmed by
  the owner.
- 2026-10-24 — Id, name, settings and gallery record moved to `src/render/scenes/nebula/card.ts`, so the scene's code loads after the page's first paint. Nothing visible changed. (#536)
- 2026-10-24 — The owner found the stars fake: every core clipped to white
  at one size, brightness spanned only 4× with the dimmest draw the
  brightest, one blue-white tint, an even scatter, and a hard cut behind
  gas. Four fixes were compared live side by side
  (https://claude.ai/artifact/GHxEyV9p1VWhAyyQkVvXqn); the owner picked all
  four together, bloom at 0.6, and a more physical clustering model if one
  exists. Built: brightness drawn from N(>L) ∝ L^-3/2 and dimmed as 1/d²;
  pale blackbody tints; the core capped at white with the rest going to a
  halo and four faint spikes (`BLOOM`); Plummer-profile clusters sized by
  the dN/dM ∝ M^-2 cluster mass function, an exponential disk band and a
  uniform field; gas optical depth that climbs to the opaque depth and
  takes blue first. The Stars setting now cuts on a draw of its own, so
  raising it fills the field at every brightness.
- 2026-10-24 — On the linear brightness most of the field fell below
  visibility at 720p and the voids read emptier than before; cores are now
  drawn on a stretched curve (`CORE_GAMMA`, `CORE_GAIN`), as astrophotos
  are, while halo and spikes stay linear.

- 2026-10-25 — The owner found the cloud a bit blurry. The gas target was
  stretched to the screen with bilinear filtering; raising its height buys
  little sharpness for a lot of GPU, since most of the softness is in the
  gas itself. Chosen: a Catmull-Rom scale-up plus an unsharp step against
  the target's first mip (`SHARPEN`), for 0.6 ms. Turning the glare off
  dimmed the picture more than it sharpened it, so it stays.
- 2026-10-25 — The march skips the light and absorption of a step whose
  both ends lie in empty space, and branches each erf to its clamp outside
  its range; both are exact. Metal's built-in tanh was a quarter of the
  march, so the erf spells it out through exp. Together they halve the
  scene's GPU time.

- 2026-10-26 — The owner asked for gas drift, meaning both motions: the
  cloud streaming across the flight like wind and the shapes reshaping in
  place. One setting, Gas drift, scales both: the flow offsets where the gas
  is sampled (kept within one period), and the churn clock that was a fixed
  rate. The tunnel stays on the camera's path, so the flow never fills it;
  the stars don't flow, so the gas slides across them. On by default at a
  gentle pace under the flight's own; my call, not yet confirmed by the
  owner.
- 2026-10-30, #802: Flare's wire moved from the bass hit to the Kick.
  On 11-04, rebased onto #810, Twinkle (on Hats) fires on v6's hat edge
  too, like every Hats driver.
  - tune-real on a real song (around-the-world) then silence, main → this
    change: song change median 5.06 → 5.04, p95 6.74 → 6.74; silence
    median 1.97 → 1.94, p95 2.96 → 2.97; hits a minute on the song 412 →
    418, in silence 0 → 0; main's bass / mid / treble lanes 154 / 128 /
    244 a minute against kick / clap / hats / chord 108 / 44 / 278 / 120.
- 2026-10-30, #804: Glow's drive on the nebula's brightness moves with
  Level, which now reads audio v6's Loudness (the song's loudness on a fixed
  decibel scale), not the band mean.
  - tune-real on a real song (around-the-world) then silence, before →
    after: at full level change median 4.97 → 4.96, p95 7.01 → 6.88 on the
    song, median 2.04 → 2.13, p95 3.06 → 3.15 in silence; hits a minute 374
    → 370 on the song, 0 → 0 in silence; with the song 20 dB down change
    median 5.05 → 5.02, p95 6.81 → 6.95 on the song, median 2.32 → 1.91, p95
    2.99 → 2.96 in silence; hits a minute 370 → 386 on the song, 0 → 0 in
    silence.

- 2026-10-30 — The owner asked for new audio reactions. Four were
  prototyped in a live page running a copy of the scene's march, glare and
  stars (https://claude.ai/artifact/D39meUNZGjwpdh9mbqtJuB), each on a
  signal the scene didn't use yet. The owner kept Twinkle (Hats), Inner
  light (Lead) and Colour tilt (Centroid) as shown. Drop shock's first
  version also drew a thin lit shell around the burst, which read as a
  "donut" and was rejected, while the wave through the clouds was liked; a
  second round showed five waves (Front, Push, Echo, Ignite, Away from us)
  and the owner picked Ignite, the front that leaves the gas burning behind
  it. The camera's lurch on a drop went at the owner's word ("just the wave
  through the gases"): the flight keeps its pace. Inner light's first try
  lifted the fill as much as the veins and turned the bodies milky; most of
  its gain now goes to the veins.
- 2026-11-01 — On a real song Lead stayed high the whole way and the
  centroid's spread was several times the prototype's, so read raw Inner
  light only told music from silence and Colour tilt sat warm. Both now read
  their signal against its own median over the last half-minute, in units
  of its spread there (reactions.ts's header). A mean was tried first and
  the centroid's rare bright spikes kept the lean warm; a median stepped
  toward took most of a minute to settle.
- 2026-11-05 — The owner asked to expose Gas drift to signals. It starts on
  an empty patch rather than a default wire: "in silence it only drifts" is
  the scene's own motion, and nothing was asked to change until a wire goes
  in. A wire multiplies the slider's rate instead of replacing it, so a
  silent wire keeps the drift and a slider at 0 still holds the gas still.
- 2026-11-07 — The owner found the gas low-resolution ("can we do better
  gas quality in nebula? it seems to have low res") and offered the gas
  simulation of their portfolio site's v2 cover: a fog sea, a shallow-water
  layer over terrain raymarched with noise billows. Studied, not carried
  over as such: it moves fog over ground, a 3D simulation on a grid this
  scene could afford would be coarser than the bake, and the reference is a
  procedural render. Two of its rendering habits did carry over: reading
  one noise texture again at turned, finer scales, and picking the noise's
  mip level from the pixel's footprint. A taller gas target alone cost 8.2
  ms at 720 and 13 ms at 945 and still left the gas smooth.
- 2026-11-07 — Chosen: fine detail near the edge (the detail channel read
  twice more, down to a few pixels, through a mip chain the bake now builds)
  and a temporal resolve (each frame marched with a new sub-pixel offset and
  start offsets, averaged into a history twice the target's height, moved
  by the depth the light came from and held to what the frame shows).
  Without the resolve the fine detail was grain; without the fine detail the
  resolve gave clean but still smooth lobes.
- 2026-11-07 — Isotropic fine detail turned to grain; stretched along the
  flight about as much as the gas is, it combed into long streaks at the
  sides of the view; half that read most like the reference's crinkled
  edges. Inner shells that saw all of it crazed the bodies with bright
  lines; they see `SHELL_FINE` of it. A new setting, Fine detail, scales it,
  and at 0 the gas runs smooth as before and the reads are skipped. Its
  default, 1, is my call, not yet confirmed by the owner.
- 2026-11-07 — The owner found Gas drift moving the camera: "it should
  change clouds shape but not move them all in one direction like a wind".
  This replaces the 10-26 reading of the ask as both motions. The flow slid
  the whole gas as one block, which on screen is a sideways camera move; it
  is gone. Alone, the old churn (a small circle in the warp field) only
  wobbled the outlines and came back, nearly still at the default. The
  warp's read point now wanders along one slow sine per axis (`CHURN`),
  each about half the warp's coarsest cell, so outlines change for good
  while every mass stays where it is; the probe finds no direction to it.
  Its pace at Gas drift 1 is my call: about half the old default's motion,
  all of it reshaping; the owner hasn't seen it yet. Rebased on 11-10 onto
  the temporal resolve, which had moved its history by the flow too: it now
  follows the camera alone (history.ts's `prevCamUniforms`).
- 2026-12-22 (#913) — Finishing pass, after the owner said of all their scenes that
  "some controls are unneded", ranges are off and the "default setup is
  behind". `npm run scene-check`, six real songs:

  | | Frame used | Song against silence | After a kick | Lightness | Flashes/s |
  |---|---|---|---|---|---|
  | before | 99% | 3.5x | +4% | 43% | 0.5 |
  | after | 99% | 2.2x | +23% | 45% | 0.5 |

  The check always opens at 215, the calmest of the ten places below; over all
  of them the song moves it 2.2 to 4.6 times as much as silence.

  - Flare. A kick only brightened rims that were already near white, and the
    resolve spread it over eight frames. It now lights pockets inside the
    clouds, picked from the warp channels the march already reads, so it
    costs no texture read; the sky stays black. Four patterns take turns.
    The resolve takes in more of each new frame for a quarter second after a
    kick (`historyShare`), or the light arrives late and lingers.
  - The kick's light is the gas's own deep colour with a little of the veins'
    (`KICK_PALE`). In the veins' pale colour a hit bleached the biggest clouds;
    with more of it in the veins and less in the fill it bleached them more,
    because a ray crosses many veins. The body colour squared was too neon.
    While a hit lasts, whatever is brighter than its surroundings gains
    (`KICK_CRISP`) and the glare is held back (`KICK_CLEAR`); taking light from
    the gaps too drew a dark outline round every cloud.
  - Fine detail is cut: 0 to 2 changed 8% of the picture. Its default is
    built in.
  - Inner light. Its fill and the shells turned the bodies milky before the
    veins showed. Most of the gain moved to the veins, the slider bends
    upward so its last third still shows, and it rests lower.
  - Glow rests lower, which leaves a kick room to swell; its range now runs
    from a dim but whole nebula to just before the clouds wash out.
  - Drop shock rests lower and ends before the wave goes flat; the wave puts
    less light in the bodies (`SHOCK_BODY`, `IGNITE_FILL`), so the veins
    still show inside the burning gas. It is still the Ignite wave.
  - Gas drift's top half did nothing more, so it is gone. Colour drift and
    Twinkle reach further. Roll, Inner light, Twinkle, Colour drift and
    Colour tilt are behind Advanced; nine controls stay in plain view.
  - Opening place. Each mount starts at one of `OPENINGS`; which one
    follows the wall clock (`openingAt`), so the preview, the output window
    and a room's TV open on the same sky. Looked at every 5 units from 0 to 300 at rest, then twelve of
    them for 24 s of a 121 BPM song. The ten kept, by `travel`:
    - 0: the old opening, a knotted column left and a wide lit wall right.
    - 35: a veined wall fills the left, one bright mound lower right.
    - 50: a small bright cloud alone in the middle, walls at the edges.
    - 80: violet wall left and blue bridge right, arched over black sky.
    - 160: two smooth walls with a gap of stars down the middle.
    - 205: a ragged ceiling of gas over an open, starry lower half.
    - 215: a narrow dark canyon with a burning bright knot at its end.
    - 230: streaks left, a long blue arm reaching up to the right.
    - 255: a coral-like tangle left, black sky above, a cone right.
    - 275: a tongue of gas hanging into the middle, a mound under it.
  - GPU: old and new drawn in turn in one page from the same opening, a kick
    every half second, 480 pairs at 1920x1080, three runs: 1.06, 1.06 and 1.05
    of the old frame's time (about 10 ms); 1.06 to 1.10 in the ten frames after
    a kick. `tools/gpu-bench.mjs` plays no kick, so it doesn't show this.
  - A 121 BPM song, then silence (`tools/tune-real.mjs`): change median 6.29
    and p95 11.75 per 100 ms against 2.06 and 2.86; 111 kicks a minute
    against 0.
  - Four rounds of two blind judges each, old and new unlabelled, and none
    found a clear difference. The first two tied; in the third both leaned to
    the new one, 58 % and 57 % sure; in the last, with the swell, one chose the
    new one (68 %) and one the old (57 %), and a third judge gave 28 of 32 on
    the bar against 29. It stays because the kick was the fault, and still
    pictures hardly show a kick. What all three of the last round disliked:
    half a minute in, a near cloud fills half the frame as one flat magenta
    wall. Finer texture on gas this near is the next thing to try.
  - Tried and taken out: pockets at the plan's first strength and edges (a
    kick added 13%, and in some views no pocket fell on screen, so every
    cloud now takes a small share, `POCKET_REST`); a random pattern per kick
    (it shifted Twinkle's random stars, so one slider changed the other's
    picture); Inner light with equal gain on shells and veins (milky at 2);
    travel 100 (one flat dark cone fills the opening) and 290 (too like 50).
  - Review, 2026-12-23. The four patterns now add 0.018 to 0.021 to the frame's lightness (0.017 to 0.021 before), over the ten openings of a 121 BPM song.
  - Each pattern keeps its own fading light, so fast hits no longer move it to other clouds, and at Flare 0 a kick changes nothing.
  - Flare answers hits, not a level: a level wired to it flashes once each time it climbs, by default at full size.
  - Looks saved before this pass may open as a different picture: Inner light, Glow and Drop shock have new ranges.
  - A kick now also swells the pockets it lights (`KICK_SWELL`): their edges push out into the sky and settle back with the light. At Flare 0 neither happens; the swell stops growing at `KICK_SWELL_TOP`.
  - After a kick, by opening, before then after: 0 +22/+30%, 35 +19/+22%, 50 +17/+26%, 80 +18/+28%, 160 +16/+27%, 205 +21/+28%, 215 +20/+23%, 230 +13/+23%, 255 +18/+27%, 275 +14/+21%.
  - Lit more alone it stayed at +14% from 230. Tried and taken out: a slower settling for the swell (weaker) and a bigger swell (more flashes and grain); a quicker or slower fall of the light changed little.
  - Edges the swell pushes out show a little grain for about a tenth of a second. `KICK_HIST_NEW` went from 0.45 to 0.3 for it, which left less; the rest is accepted.
  - The swell leaves the march's steps in the void as long as before. At first it shortened them, and on the `floor` preset, which has few, far clouds blinked out on every kick. There a kick now adds 25% from 160, 25% from 50, 26% from 230 and 29% from 0 (20, 23, 22 and 28% with the shorter steps; 16, 12, 10 and 21% with no swell).
  - One opening holds for `OPENING_HOLD_MS`: reopened within it, the scene starts at the same place.

## Tuning notes

- Judge the look at rest (ref-shoot on the silent bundle) against the
  reference first, then on a real song; synthetic kicks keep Flare firing.
- Judge a kick on frames just before, 0.05 s and 0.12 s after it: the
  check's own sheet is a third of a second apart and can miss it.
- Inner light, Flare and Drop shock all light the inside of the clouds: more
  fill in any of them flattens the others.
- Matched statistics hid a worse picture twice (milky bodies, then glassy
  ones): compare side by side, then check the numbers.
- Gas sets how much of the view is cloud; Roll how far the view swings;
  Colour turn rotates the gas's colours, not the stars', about the grey axis (0 is the
  reference's violet); Colour drift sets how fast the wander runs; Gas drift how fast the
  gas reshapes in place on its own (0 holds it still); a wire on it
  quickens that, by a level far more than by a hit, whose push is brief.
- To tell a reshape from a slide, run `scripts/slide.mjs` on the gas alone:
  frame change can't, since a slide moves as many pixels.
- Inner light and Colour tilt swing against the song's own recent level,
  so judge them a half-minute into a song; at its start they ease in.
- Judge the edges' crinkle on a Retina-sized frame at 1:1, in motion as
  well as at rest: thumbnails hide it, and a single still of a freshly
  mounted scene shows the grain the history hasn't averaged yet.

## Known issues and next steps

- Hue varies by region more than the reference's does: blue takes 1–40% of
  the lit pixels per beat against its 17–30%, so some stretches read all
  violet.
- Bodies sit a little darker and glassier than the reference's busy,
  streaky masses (p50 0.11–0.17 against 0.16–0.20).
- The gas repeats every `PERIOD_Z`, so the ten openings are about six
  layouts seen from different paths and rolls, not ten different clouds.
- A kick reads less on fast songs: at 174 BPM the next one comes before the
  light has fallen.
- At Drop shock's top the front still crosses a big body as a pale disc.
- No `auto` weight tables yet; every setting is manual.
- The first frames after a mount or a resize are grainy until the history
  fills, about eight frames. Filmed at Flight speed 3.5, the edge of the
  view, where the gas moves fastest, kept its detail with no trail; a
  faster jump than `MAX_JUMP` in one frame restarts the history.
- About 0.87× Caustics' GPU time at Retina size on high; lower presets
  shrink the gas target, the history with it, and the step count.
- The first frame stalls on the volume bake (about 10 ms) and, most likely,
  the gas shader compiling; pre-warming the program is untried.

## Materials

- `nebula/violet-filament/` and `nebula/violet-loop/` — the `/ref` reports,
  their data and our ref-shoot frames, kept with `tools/ref-keep.py`
  (`violet-filament` holds the first PR's frames).
- `nebula/scripts/`: `rest.mjs` (the scene with a wav as the mic, chrome
  hidden; `--video` for a real-time recording), `clip.mjs` (a real-time
  clip at Retina size recorded in the page, sharp enough to judge the fine
  detail in motion; 2026-11-07), `lagcorr.py` (motion as
  correlation at fixed lags), `stats.py` (luma, saturation, lit hue),
  `hues.py` (hue shares of lit pixels), `loop.py` (loop period and colour
  over the video), `ca.py` (lens-split test), `pair.py` (reference over
  ours tiles), `shot.mjs` (synthetic-audio screenshots, first PR),
  `slide.mjs` (whether the picture slides one way or reshapes in place).
- The reactions' prototype: the private page
  https://claude.ai/artifact/D39meUNZGjwpdh9mbqtJuB (versions 1 to 3).
- The reference video, frames and comparison sheets: the local `/ref` cache
  and the private archive (`tools/ref-archive.py violet-filament
  violet-loop`).

## Resume here

- `npm run dev`, then `/?audio=synthetic&bpm=120#/v/nebula`.
- Side by side at rest: `node tools/ref-shoot.mjs tools/.cache/refs/violet-loop --scene nebula --port P --min-rank 16 --max-beats 6 --size 1280x720`,
  then `scripts/stats.py` and `scripts/hues.py` on its frames.
- Motion: `node docs/scenes/nebula/scripts/rest.mjs <prefix> --port P --wav tools/.cache/refs/violet-loop/audio.wav --video 24`,
  then `scripts/lagcorr.py video` on the recording.
- `node tools/gpu-bench.mjs --port P --scenes nebula,caustics --w 3024 --h 1890` for cost; `node tools/tune-real.mjs nebula --wav <song.wav> --port P` for song vs silence.
- In motion at Retina size: `node docs/scenes/nebula/scripts/clip.mjs <out.webm> --port P --wav tools/.cache/refs/violet-loop/audio.wav`
  (`--synthetic` for a drop about 13 s in). Stills at one spot of the
  flight need a fixed `createFlight(travel)` in index.ts for the run: the
  opening follows the clock, so `gpu-bench` costs differ from one
  `OPENING_HOLD_MS` to the next too, `--seed` or not. `scene-check`'s clock
  stands still, so it always opens on 215.
- Homebrew ffmpeg needs `DYLD_LIBRARY_PATH=/opt/homebrew/Cellar/x265/4.2/lib`;
  through `uv run` that only works as ffmpeg/ffprobe wrapper scripts on `PATH`.
- A sampler named after a setting's uniform (`uGas`) fails to compile.

## History

- First PR (#651, 2026-10-21, closed unmerged): the scene as stacked noise
  planes, its record and the flight test.
- Second attempt (#681, 2026-10-24): the raymarched volume, measured
  against the whole 200 s loop.
- Realistic stars (#684, 2026-10-24).
- A sharper scale-up (#701, 2026-10-25).
- A leaner march (2026-10-25): half the GPU time, same picture.
- Finer gas (2026-11-07): fine detail at the edges and a temporal resolve.
- Finishing pass (2026-12-22): kicks light the clouds from inside, ten
  openings, Fine detail cut, ranges and defaults trimmed.
