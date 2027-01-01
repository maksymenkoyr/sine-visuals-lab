# Echoes (`echoes`)

One warm-white outline — a circle or a regular polygon — drawn into a
feedback loop that a drifting noise field warps every frame, so it sheds a
fan of echo lines that peel off, bend, pinch to points and fade. A 3D or 4D
wireframe figure instead leaves its echoes in its own space, and each dimension
it adds, adds a direction they multiply in: a 3D figure's fill a grid of copies,
across the screen and back into depth; a 4D figure's fill a block, through the
fourth dimension too; all seen in perspective from a slowly swinging camera. It
opens on a tesseract whose trail crosses the wide side of the screen: the figure
now thick and glowing, its echoes thinner, dimmer and further along the palette.
The music pops it outward on kicks (a ripple that runs down the fan) and spreads
the echoes further apart as the mids get louder. A kick also sends a bright ring
down the fan (Shockwave), Mirror folds the echoes into a kaleidoscope, and Age
tint colours each echo by how far down the fan it is.
Released.

## Where the code is

- `src/render/scenes/echoes/card.ts` — the scene's card, loaded with the page: id, name,
  `SHAPES`, `SETTINGS`, the `gallery` record and `loadBody`. The body spreads the card,
  so the registered settings are the body's own objects.
- `src/render/scenes/echoes/index.ts` — the body, loaded after first paint: the ping-pong
  render-target pair (`ensureTargets`, sized by `TARGET_SCALE` and capped at
  `MAX_TARGET_DIM` like Coil's), and `render()`, which turns settings and
  drives into the step pass's uniforms. The header explains why this is a
  feedback loop and not a drawn stack of copies.
- `src/render/scenes/echoes/glsl.ts` — `buildStepFrag` (one generation of the
  loop: sample one step back along the flow — `turnedFlow`, which turns
  `mirroredFlow` with the outline, itself `flowField` unless Mirror folds it — fade by `uFadeStep`, screen the crisp
  outline from `outlineDist` on top) and `buildDisplayFrag` (the two channels
  to colour: Colours takes the newest line from `LINE_RGB` to `NEW_AT` on the
  room palette's ramp, Age tint takes echoes on to `OLD_AT`; Age tint and the Shockwave rings both read a pixel's
  place in the fan from its freshness). Its header owns the R/G channel
  meaning and why the fade is linear.
- `src/render/scenes/echoes/solids.ts` — the 3D and 4D figures in `SOLIDS`
  (vertices only; edges are derived as nearest pairs), `trailEchoes` (how many
  copies along the row and along each deeper direction, from the Echoes
  setting), `rowCourse`, `rowRoom` and `rowFront` (which way the row runs, how far
  it may spread and how near its figure stands), `poppedRadius` and `heldReading`
  (what a kick or a strong wire may do), `keepWedge` (the part Mirror repeats) and `buildTrail`,
  which multiplies a figure's echoes along its directions in its own space and
  projects them to 2D segments carrying each end's magnification. Its header
  owns the turning, the trail, the flow and the projection. `index.ts` maps the Shape
  chips (`SHAPES`) to flat corner counts or figures, keeps the figure's
  recent turn and size for the trail, and draws the segments with glsl.ts's
  `SEGMENT_VERT`/`SEGMENT_FRAG` as instanced quads instead of the step pass.
- Shared systems: drives (Flow, Kick, and Shockwave as a hit
  driver), `noiseHash.ts`
  (`NOISE_HASH_GLSL` for the field, `wrapFlow` for the drift phase).
- Tests: `tests/echoesSolids.test.ts` (each figure's vertex and edge counts,
  equal edges, projected size, that copies multiply along each direction, that
  they really recede, that the row across the screen stays level, and that a kick
  shows and keeps the figure in the frame); the
  cross-scene tests (`tests/drives.test.ts`,
  `tests/settingGroups.test.ts`, …) cover the rest through `listScenes()`.

## References

- **"Live coding generative visuals during our show called 404"** by
  u/xemantic, r/creativecoding, 2022-11-10
  (<https://www.reddit.com/r/creativecoding/comments/yrux9i/live_coding_generative_visuals_during_our_show/>),
  720×720, 30 fps, 59 s, with the show's audio. A phone video of a concert:
  the visual is projected on the back wall and, in perspective, on the floor;
  the performers' live code is projected beside it, and the venue's haze,
  light beams and the performers are in frame too. Studied for the look and
  the technique only — the projected code names the parameters it was played
  with (a shape's vertex count, its size swinging on a sine of time, a
  noise-driven feedback "impact" and a noise scale), and the scene is our own
  implementation of that idea, not a port of anything. Measured whole (0–59 s)
  in the `/ref` bundle `livecode-wall` (`tools/.cache/refs/livecode-wall/`),
  scanned from a 400×400 crop of the wall projection only (`crop=400:400:180:30`
  on the 720×720 frame) so the floor, the code text and most of the room stay
  out of the measurements.

## Measurements

2026-10-05, bundle `livecode-wall` (report in `echoes/livecode-wall/report.md`):

| What | Reference | Ours |
|---|---|---|
| Clean circle radius (20.2 s, `scripts/circle_fit.py`) | 94 px on the 400 px crop | 0.35 until 2026-12-22 (circumradius, half-heights), 0.6 since |
| Stroke (`scripts/measure_lines.py`, 4 regime frames) | 2 px run median = 0.021 of the radius | 0.023 of the radius until 2026-12-22; since then thicker when new and thinning with age |
| Echo gap between neighbouring lines | median 10.5–14 px (p25 5–9, p75 18–27) ≈ 0.12 of the radius | judged by eye on `compare.png`, see Decisions |
| Line colour (bright pixels minus the local wall) | rgb (1.00, 0.94–0.97, 0.83–0.86) | `LINE_RGB` |
| Hard cuts | none in 59 s; 28 fades of 1–4 frames | none |
| Onset flashes | brightness rise z −0.00 over 32 strong onsets | none when measured; since 2026-10-20 the Shockwave ring (Decisions), 0 turns it off |
| Continuity across the beat | activity 0.26σ, brightness 0.06σ, zoom 0.25σ | continuous |
| Transitions | 18; 9 off-beat with no onset under them | — |
| "Strobes" | 6.3 s and 9.6 s, flash every 0.73 beat (no beat ratio) | not built |
| Bar/phrase brightness | rank 8 z +1.04, rank 16 z +0.43 | not built |
| Tempo (librosa) | 112.3 bpm | our tracker held ×1 for 17 % of the clip (median 134.7) |
| Our onsets vs theirs | — | 68 % of theirs within 60 ms, lag +12 ms |
| Our `section` at the reference's 7 audio boundaries | — | no rise near any |

Burst `009.35` settled the 9.6 s "strobe": frames 11–17 grey the whole frame
evenly, haze included, so they are a house light. From 10.1 s on, the soft
cream fill that grows inside the circle is the visual itself, echoes
overlapping into a sheet.

Reaction check, synthetic 112 bpm, `scripts/radius_burst.mjs` (Flow 0,
Echoes 2, so only the outline shows): at Kick 0.3 a bass hit popped the
radius about 0.08 half-heights and it decayed over about half a beat, on every
beat; the bar wave moved the resting size between pops.

## Decisions and pivots

2026-10-05 — built in one session from `/ref`:

- **Sync hypotheses, and how they held up.** (1) Size swings continuously on
  a timer: the projected code says so and the slit-scan's centre row shows
  slow sine waves. Held; ours puts that swing on the Bar wave instead, as a
  wire, because a scene here should move with the music. (2) The flow field
  drifts continuously ("continuous across the beat" for activity, brightness
  and zoom). Held; Drift is a plain timer. (3) No onset flashes and no hard
  cuts. Held; nothing in the scene flashes. (4) Regime changes are the
  performer typing (9/18 transitions off-beat with no onset). Held; shape,
  Flow and Detail are settings, not triggers, and our `section` signal
  showed no rise at the audio boundaries anyway. (5) The two "strobes" are a
  timer at 0.73 beat; burst `009.35` showed the 9.6 s one is the venue's
  light. Not built. (6) A weak brightening on bar/phrase starts: the only
  audio link, too weak to copy as a flash; Kick (a size pop on bass hits) is
  ours, not the reference's.
- **Cropped to the wall.** The floor projection is the same picture in
  perspective; the code text, the haze beams and the performers are the
  venue. The first full-frame scan's look numbers were swamped by them.
- **A feedback loop, not a drawn stack of copies.** The index.ts header has
  the reasoning; the loop gives the stationary fan, the sheets where the flow
  stalls, and the softening of old echoes without faking any of them.
- **First shoot showed Physarum 2.** The setting key `detail` became
  `uDetail`, a common uniform (`sceneCommon.ts`), so the shader failed to
  compile and the app fell back. Renamed the key `flowDetail`.
- **Tube, not fans.** With the field's cells larger than the outline, every
  echo was the same circle shifted. Made the field finer (`FIELD_FREQ`) and
  the step larger (`STEP_PER_FLOW`) until parts of the outline peel off in
  different directions and cross it, as the reference's do.
- **Linear fade.** A proportional fade left a long tail of faint lines; the
  reference shows a handful of even ones that stop. The fade is now the same
  amount off every generation, so Echoes is exactly how many lines trail,
  and the display pass eases brightness so they stay bright until near the
  end of the fan.
- **Breathe on the plain Bar wave.** A one-source patch on Beat wave every 8
  beats was closer to the reference's slow timer, but no patch default had
  used a divider and the drives test's patch identity check reads Beat wave
  as 0 in its fixture. Moved to `anim.barWave` and lowered the amount.
- **Kick halved.** On four-on-the-floor the pop lands on every beat and
  pumped the outline against the reference's calm drift.
- **Finer octave halved.** It compounds down the fan, so at the first
  strength echoes crinkled where the reference's sweep in smooth arcs;
  compared side by side with the previous version before keeping it.

2026-10-05 — the user asked "can figures morph into each other? can we add
3d figures? 4d?", then "just add 3d and 4d figures" (no morphing):

- **3D and 4D figures as more Shape chips**, appended after the flat ones
  so a saved look's index still means the same shape. Wireframes, turned
  and projected in JS each frame (a few dozen vertices at most), drawn by
  the shader as the nearest of the projected segments — the echo loop is
  unchanged. A 4D figure also turns through two planes that include the
  fourth axis, which is what turns a tesseract inside out.
- **Spin drives the tumble.** One turn phase, with each plane at its own
  multiple, so the Spin slider speeds the whole motion; the phase is never
  wrapped, since wrapping would jump every plane but the first.
- **Sized by a measured average.** Projected as built, the 4D figures and
  the tetrahedron drew about half the size of a circle at the same Size.
  Each figure is now divided by its own average projected size over a sweep
  of turns, measured once, so all of them land within about ±12 % of the
  circle while a 4D figure's swelling as it turns still shows.
- **GPU cost:** `tools/gpu-bench.mjs --app --dpr 2` put the step pass at
  0.81 ms with the circle and 3.74 ms with the 24-cell, the figure with the
  most edges, but a circle re-run straight after read 4.10 ms. On this
  machine the GPU clock and the shared Chrome swing more than the figure
  costs, so no optimisation was made. Pixels beyond the figure's reach skip
  the edge loop.

2026-10-05 — the user, on the figures: "can we just try to have different
effect when we add dimension, so that this echo effect would actually go in
new dimension too … we can't really see/feel the depth and complexity that
3d/4d figures brings":

- **The echoes go into the figure's own space.** Projected flat first and
  then fed to the screen-space loop, a figure's echoes were flat copies of a
  flat picture, so nothing showed its depth. Now each echo is the figure as
  it was a frame earlier, carried one more step along a smooth flow of the
  figure's own dimension — pushed back into depth for a 3D figure, along
  the fourth axis for a 4D one — and the whole trail is projected in
  perspective (`buildTrail`). A 3D trail recedes into a tunnel; a 4D trail
  shrinks inward through the fourth dimension, its echoes nesting like a
  tesseract's inner cube.
- **Depth cues on every line**: each segment end carries its magnification,
  so near lines draw wider and far ones thinner and fogged (`SEGMENT_FOG_*`),
  and the camera swings side to side on the turn phase (`orbitYaw`) so the
  trail shows parallax. A swing, not a full orbit, which would bring the
  trail through the camera.
- **No feedback loop for figures.** The trail is rebuilt each frame from a
  short history of the figure's turn and size (so Kick still ripples down
  it) and drawn as instanced quads with a max blend; the per-pixel segment
  loop and its edge texture are gone, so the GPU-cost note above no longer
  applies. Flat shapes are unchanged.
- **The flow bends sideways, not back toward the viewer.** At full
  strength along the push axis (and along z, the view's depth, for a 4D
  figure) the flow could cancel the recession and grow an echo toward the
  camera; the tests caught it (`tests/echoesSolids.test.ts`'s recession
  check), so those components are damped (`PUSH_AXIS_BEND`).
- **Step doubled after a look.** At the first `TRAIL_STEP_PER_FLOW` the
  copies packed into a solid-looking mass on synthetic audio; doubled, they
  read as distinct copies going back.

2026-10-20 — the user asked for "some cool things" and picked more figures,
Mirror, colour by age and a hit shockwave from a list of four:

- **Three more figures** (dodecahedron, cuboctahedron, 5-cell) appended to
  the Shape chips; same nearest-pair edges and measured size as the others,
  counts checked in `tests/echoesSolids.test.ts`.
- **Mirror folds the flow, not the outline.** `mirroredFlow` reads the field
  inside one wedge and turns or reflects its vector back, so the fan is
  symmetric; the wedge count is always even so the fold closes round the
  circle. Flat shapes only; a figure's trail doesn't use the loop.
- **Shockwave is a bump on the fan, not a second loop.** Freshness falls by a
  fixed amount per generation, so `1 − g` is the pixel's place in the fan and
  a ring is a bump moving along it (`uRingPos`); the rest of the fan dims
  while a ring is out so it reads as light. A hit driver (`anim.lowOnset`,
  Flat or Sized), up to `MAX_RINGS` at once. **On by default**, so by default
  the scene now brightens on a bass hit where the reference never flashed
  (Measurements, "Onset flashes"); Shockwave 0 is the measured calm look.
- **Age tint** shifts hue by the same place in the fan; 0 keeps the measured
  colour, so saved looks are unchanged.
- Real song vs silence (`tools/tune-real.mjs echoes`, Levitating from 8 s for
  25 s, default settings): change median 1.92 / p95 3.24 on the song, 0.35 /
  0.61 on silence (5.3×), no hits on silence. Judged by eye on synthetic
  shots only for the new looks, not side by side with a reference.
- 2026-10-24 — Id, name, settings and gallery record moved to `src/render/scenes/echoes/card.ts`, so the scene's code loads after the page's first paint. Nothing visible changed. (#536)
- 2026-10-30, #802: The Kick and Shockwave settings moved from the bass hit
  to the Kick.
  - tune-real on a real song (around-the-world) then silence, main → this
    change: song change median 1.89 → 1.83, p95 2.95 → 2.91; silence
    median 0.31 → 0.32, p95 0.61 → 0.58; hits a minute on the song 420 →
    414, in silence 0 → 0; main's bass / mid / treble lanes 140 / 138 /
    242 a minute against kick / clap / hats / chord 122 / 42 / 278 / 138.

2026-11-05 and 11-06 — the user: "in echoes as less dimentions as bigger reaction
to music we get", then "if 2d multiplying through one side so each new
dimention should add this multiplying dimention basically", the same idea as
their 2026-10-06 ask for a trail in dim − 1 directions, left open until now:

- **Measured, and it was so.** With Spin and Drift at 0 only the wires move
  the picture, so `scripts/reaction.mjs` reads the music's share alone.
  Travel is how far the lit lines move per 100 ms, read on blocks about a
  tenth of a half-height wide and divided by the light on screen, so a figure
  with many edges doesn't score higher for drawing more of them:

  | Shape | around-the-world, main → now | billie-jean, main → now |
  |---|---|---|
  | Circle | 36 → 37 | 34 → 34 |
  | Square | 35 → 34 | 33 → 33 |
  | Tetrahedron | 23 → 40 | 22 → 38 |
  | Cube | 23 → 35 | 22 → 32 |
  | Octahedron | 22 → 32 | |
  | Cuboctahedron | 20 → 32 | |
  | Dodecahedron | 21 → 30 | |
  | Icosahedron | 18 → 28 | |
  | 5-cell | 22 → 38 | 20 → 35 |
  | Tesseract | 18 → 33 | 17 → 29 |
  | 16-cell | 18 → 31 | |
  | 24-cell | 14 → 28 | |

  Spacing was set on around-the-world; billie-jean played no part. Flat shapes
  are unchanged, so they are the control.
- **Why figures lagged.** Kick and Breathe scale the picture about the centre.
  All of a circle's outline moves square-on, while a figure's edges point every
  way, so many slide along themselves and show nothing, and its lines sit nearer
  the centre (on average about 0.9 of the radius for 3D, 0.7 for 4D). Flow only
  pushed echoes into depth, where perspective shrinks the move.
- **Gains first, then dropped.** A gain per dimension on Kick, Breathe and Flow
  levelled travel by force (36 / 35 / 35 for Circle, Cube, Tesseract), but wasn't
  what the user meant. Multiplying levelled it with no gain at all, so the gains
  were removed before merging.
- **Each dimension adds a direction.** A flat shape's echoes run one way across
  the screen. A 3D figure's run across the screen and back into depth; a 4D
  figure's also run along the fourth axis. Copies multiply, so the music now
  moves every row of them.
- **A fan of fans, not a rigid grid.** Each copy is its parent carried one step
  further, the step taken from where the parent's vertex sat, so each row bends
  its own way. Brightness is the product of the fade along each direction.
- **The row across the screen goes on after the camera's swing.** Before it, the
  swing turned that row toward the viewer and its nearest copies filled the
  frame. `tests/echoesSolids.test.ts` holds this with the camera swung.
- **Spacing and bend, by eye.** At the old step the copies merged into a clump
  and the directions couldn't be told apart, so `DIRECTION_STEP` spreads them.
  The bend then compounded over many more steps and stretched the wireframes
  into long streaks, so it stays on the trail's own step and `BEND` came down.
- **Copies are budgeted.** `ECHOES_SHARE` draws fewer along each direction than
  the Echoes setting, and `MAX_TRAIL_SEGMENTS` caps a frame. Building the trail on
  the main thread (`trailEchoes`, then `buildTrail`):
  0.09 ms for a Cube, 0.67 ms for a Tesseract and 1.05 ms for a 24-cell at the
  default setting, 5.20 ms at worst, a Tesseract at the setting's top. Frame rate
  stayed at 120 fps headless at the default setting for every figure.
- **Silence is a different picture.** With no music Flow rests at half, so a
  figure's copies draw together into a compact block instead of main's one-way
  trail. They spread out when the music comes in.
- **Not level on every reading.** `moved`, the share of light that clears its own
  width, barely changes: 132 / 89 / 61 on main, 134 / 93 / 56 now (Circle, Cube,
  Tesseract, around-the-world), since moving lines now land on other lines. The
  densest figures stay low on travel (24-cell, Icosahedron) and the sparsest run
  high (Tetrahedron, 5-cell). The faintest copies can reach the frame's edge.
- Real song vs silence (`tools/tune-real.mjs echoes`, around-the-world from
  8 s for 20 s, default settings), change median / p95, main → now; no hits
  fired on silence. This reading isn't divided by the light, so it also counts the
  extra lines:

  | Shape | Song | Silence | Song p95 / silence p95 |
  |---|---|---|---|
  | Circle | 1.91 / 2.93 → 1.90 / 3.04 | 0.38 / 0.62 → 0.39 / 0.62 | 4.7× → 4.9× |
  | Cube | 2.98 / 4.51 → 5.56 / 8.86 | 0.81 / 1.20 → 1.01 / 1.44 | 3.8× → 6.2× |
  | Tesseract | 1.99 / 3.04 → 5.74 / 8.11 | 0.58 / 0.89 → 0.65 / 0.84 | 3.4× → 9.6× |

2026-12-22 (#906) — the owner, about all their scenes: "even thos i 'release' they are
quite unfinished. some controls are unneded. some have bad range either to narrow
or to wide and default setup is behind"; "delete useles controls". The bar is a
finished scene in commercial VJ software (`docs/scene-factory.md`):

- **The opening is a tesseract at Size 0.6** in the room palette with Finish on,
  not a small white circle. Two blind judges had preferred it.
- **The trail has a front.** The figure now is thick and bright, and an echo gets
  thinner and dimmer with age. A flat shape's line is now a ridge across its
  width, so the loop's even fade thins it by itself and Echoes is still exactly
  its life. Echoes merge by the brighter one, not by screen, which had filled
  stalls with flat light.
- **The row gets the copies, not the depth.** At even counts per direction a 4D
  trail was a knot in mid-frame. `ECHOES_RUN` gives the row across the screen
  more and each deeper direction fewer, and the deeper ones dim faster. Every
  direction still multiplies.
- **The row uses the wide side.** It runs along the frame's longer side, stops
  spreading before the resting figure would leave the frame (`rowRoom`), and its
  slope swings with Spin, so half a minute later the layout is another one.
- **Shockwave is light.** It used to dim the rest of the trail as much as it lit
  its ring, so a kick added no light. Now it only adds: the row's echo brightens
  and thickens as the ring passes. Copies nested behind the row stay out of it,
  or a ring lit the whole middle at once.
- **Mirror works on 3D and 4D figures.** One wedge of the finished trail, the one
  at the figure now, is drawn again for each arm. Segments outside it are dropped
  first, so the arms cost little.
- **Spin works on every shape**: the flow turns with the outline, so a circle's
  fan and Mirror's arms swing round.
- **Colours and Age tint have a job each**: the newest line and the ground, and
  how far echoes move along the palette. Age tint's fixed olive-and-rust cycle is
  gone. Both at 0 is still the measured warm white on black.
- **Echoes, Size and Detail lost the ends that emptied or broke the picture.**
  The Echoes slider maps to each figure's own range and its last copy fades in, so
  no step is wasted. An old saved look may open as a different picture.
- **Polygons reach a little further than Size** (`cornerReach`): a triangle
  covered far less of the frame than a circle at the same Size.
- **On an upright phone Size counts from the frame's width**, its shorter side, or
  the shape would run off both sides on a kick.
- **Breathe deleted.** It could hardly be seen, followed the bar wave even when
  the tempo was wrong, and weakened the answer to a kick. Detail and Drift moved
  behind advanced.
- **Kick's default went up**, from 0.15 to 0.4. At 0.3 a kick added 14%
  movement, at 0.4 24%, and the check wants 20%.
- Fast check, before and after:

  | Scene | Frame used | Song against silence | After a kick | Lightness | Flashes/s | Verdict |
  |---|---|---|---|---|---|---|
  | before | 18% | 9.0x | +11% | 1% | 0 | uses 18% of the frame, wants 60%; a kick adds 11% movement, wants 20%; black for 8.0 s |
  | after | 60% | 5.8x | +25% | 22% | 0 | pass |

- Real song against silence (`tools/tune-real.mjs echoes`, a 121 bpm song from 8 s
  for 20 s, default settings): change median 9.52 / p95 13.79 on the song, 2.17
  / 2.73 in silence, 5.0×; before, 1.93 / 3.09 and 0.37 / 0.60, 5.2×. No hits in
  silence.
- `scripts/reaction.mjs` travel, all wires, Size 0.6, that song: Circle 58.9 →
  57.6, Cube 37.7 → 42.1, Tesseract 28.7 → 34.6. The three are closer than
  before, but at this Size a circle still moves most; no gain was added for it.
- Building the trail on the main thread, median of 300 frames on a busy machine,
  before → after: Tesseract 1.0–1.6 → 1.1–1.8 ms at the default Echoes, 25–28 →
  11–16 ms at the slider's top; 24-cell 2.4–2.9 → 0.7–0.9 ms at the default.
- `tools/gpu-bench.mjs` at 1920×1080, two rounds: Tesseract 4.5 and 5.8 ms → 6.3
  and 5.2 ms; Circle 5.7 and 5.2 → 2.8 and 4.6 ms. The rounds differ more than
  the versions. Mirror 8 with Echoes 24, the worst case, 15 and 22 ms.
- **Tried and taken out:** the same count of copies along every direction (the
  knot); a ring that lifts every copy to full; the newest line at the palette's
  very end, where most palettes are nearly white and Colours changed nothing
  past a third; the ground rising with the square of Colours, which bunched the
  slider's change near its end.
- 2026-12-23 (#906), two blind judges chose the new look (82% and 88% sure); a third
  scored it 25 of 32 on the bar, against 15. Their one complaint: every ten
  seconds it was much the same figure with a tail to the left. So the row now
  turns like a compass needle seen from the side (`rowCourse`): it crosses the
  frame from one end, becomes a tunnel in the middle with the figure now as its
  mouth, and crosses again from the other end, once around in about a minute at
  the default Spin. Tried and taken out: the figure circling the frame, which
  cut it off at the top with an empty frame beside it. With Mirror on the row
  stays across the frame, since its arms need a figure off the centre. Judged
  again: both chose the new look, 80% and 92% sure, 25 of 32 against 18.
- 2026-12-23 (#906), after a review: a kick now grows the figure as much in the tunnel as
  across the frame, about 40% (it was 8%), so at rest the tunnel's mouth is smaller.
  At the frame's edge the figure grows inward, and strong wires level off
  (`heldReading`, `poppedRadius`). Flow goes down to 0 again, the Master's Scale
  leaves Mirror alone, and a room's slices share one frame. Fast check unchanged.

## Tuning notes

- The reference's bare circle (17–20 s) is Flow 0; its busy square stretch (37–46 s) is about Shape Square, Flow 0.9,
  Echoes 14, Colours 0 and Age tint 0.
- Detail is the reference's `noise.scale`: right gives busier, smaller bends.
- The palette sets how colourful the trail is: Age tint walks its ramp from
  `NEW_AT` to `OLD_AT`, so look at more than one palette when moving those.
- Judge it on real music: synthetic audio's mid level is low, so Flow reads
  short fans there.
- The 24-cell and the icosahedron stay the densest figures; Echoes at its left
  end reads cleanest there.

## Known issues and next steps

- Where the flow stalls on a flat shape, echoes can still pool into a soft
  coloured patch; rare, and softer than the lines around it.
- With Mirror at 8 and Echoes at the top a dense figure costs several times the
  default (numbers in the 2026-12-22 entry); not measured on a phone.
- The reference's dense sheet fills (10–12 s) are rare at the defaults.
- In a room, each device runs its own loop: an echo that crosses a tile edge
  isn't carried to the neighbouring device (it's sampled as black), the same
  limit Coil has. A figure's trail has no loop and is laid out in the whole room's
  frame, so it crosses. But each device counts Spin and Drift from when it opened
  the scene: devices that opened it at different times show the figure at another
  turn and the row on another course, and the slices don't meet.
- No `auto` weight tables yet.

## Materials

- `echoes/livecode-wall/` — our half of the `/ref` bundle (report, data, our
  shots), saved with `tools/ref-keep.py`.
- `echoes/scripts/` — `circle_fit.py` and `measure_lines.py` (the stroke,
  gap and colour numbers above), `radius_burst.mjs` (the reaction check),
  `variants.mjs` + `tile.py` (headless settings variants, tiled),
  `reaction.mjs` (how much the music alone moves each shape, per wire, on a real
  song), `clip.mjs` (a shape's clip from a fixed song moment, to set two
  builds side by side) and `exposure.py` (a long exposure of those clips: the
  wider the smear, the further the music moved the lines).
- The reference media (the video, its audio, the wall crop, frames, bursts)
  is in the local `/ref` cache and the private archive (`tools/ref-archive.py`),
  never in this repo.

## Resume here

- `npm run scene-check -- echoes`, then look at `moments.jpg` and the strips; it
  only draws the default shape, so look at Circle and Mirror separately.
- `npm run dev`, then `/?audio=synthetic&bpm=112#/v/echoes`.
- Compare with the reference at the same beats (Shape Circle, Size 0.35, Colours
  and Age tint 0):
  `node tools/ref-shoot.mjs tools/.cache/refs/livecode-wall --scene echoes --port <port> --size 600x600`
  (square, like the crop). The crop is tighter than the projection: the
  reference's circle is about 0.47 crop half-heights, ours sits at Size.
- Gotchas: Homebrew ffmpeg on this machine died on a missing
  `libx265.216.dylib` (2026-10-05); `DYLD_LIBRARY_PATH` pointed at the
  unlinked x265 4.2 keg in the Cellar made it run without touching the
  install. yt-dlp's Reddit download came as separate video and audio streams
  that its failed ffmpeg merge left unjoined. A setting key that collides
  with a common uniform fails the shader silently into another scene; check
  the probe's `scene`.

## History

- #369 — first draft from `/ref` on the live-coding reference (closed
  unmerged, replaced by #376).
- #376 — the same rebased onto main, plus 3D and 4D wireframe figures as
  more Shape chips and their trails in depth (closed unmerged after it
  conflicted with main's In development section, replaced by #400).
- #400 — the same rebased onto main again.
- #817 — each dimension adds a direction the echoes multiply in, which levels the reaction across dimensions.
