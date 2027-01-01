# Shards (`shards`)

A close cluster of solid, extruded triangular plates — big panels, thin
blades, chunky fragments — on a star field, hard-cutting to a new arrangement
on each bar. Inside a shot every kick drives the plates out along their own
axes and lights them, and the loudness turns the view. Released.

## Where the code is

- `src/render/scenes/shards/layout.ts` — the pure side, tested by
  `tests/shards.test.ts`: `buildCluster`/`makeShard` (seeded cluster from a
  `ClusterOptions`), `randomCamera`/`cameraBasis`, the cut chooser (`CUT`,
  `pickCut`), `settle` and what it calls (how a shot is framed and coloured:
  `clearCamera`, `fillFrame`, `coverage`, `balanceColours`), `advanceShards`
  (applies a cut, eases the push, turns the view), and the prism index
  arithmetic (`faceOf`/`cornerOf`) mirrored in the shader so a test can pin it.
- `src/render/scenes/shards/glsl.ts` — the material: one attribute-less
  instanced triangular prism (corner from `gl_VertexID`, shard from
  `gl_InstanceID` via `uShardA`–`uShardD`), a graded face, lit sides, depth
  fade, a pixel-measured rim, and the star-field ground.
- `src/render/scenes/shards/card.ts` — the scene's card, loaded with the page: id,
  name, `SETTINGS` (exported for the body; its cut-mode options come from
  `layout.ts`), the `gallery` record and `loadBody`. The body spreads the card,
  so the registered settings are the body's own objects.
- `src/render/scenes/shards/index.ts` — the body, loaded after first paint: the
  `Scene`, the multisampled target and its resolve into the canvas,
  `CUT_LISTENER` wiring, `options()` building an `AdvanceOptions` from resolved
  settings each frame.
- Plugs into `src/render/beatListener.ts` for its cut trigger (`CUT_LISTENER`,
  `cutSource`) — the shared trigger+hold+refractory module, of which Shards
  was the first migration — and into `src/render/autoTune.ts`
  (`resolveSceneSetting`) for Density/Push/Spin's `auto` weights. Its
  empty-VAO instancing follows `ambience.ts`; Tessera's lattice/camera code later followed
  Shards' own idioms in turn.

## References

Studied from a 4.5 s YouTube short (`AcUcijyvpVc`), measured with `/ref`
rather than eyeballed. `/ref` bundle:
`tools/.cache/refs/AcUcijyvpVc/`. What was taken: the measured object mix
(panel/blade/fragment shapes and proportions), the palette (yellow-dominant,
with rose/violet/blue/green and pale spikes), the cut cadence and its three
flavours (new cluster + camera, camera jump, recolour in place), and the
between-cut motion (axis-extension tracking the low band, slow clockwise
roll).

## Measurements

From `report.md` in the bundle above (2026-09-09, 4.5 s clip, tempo 161.5
bpm, 13 beats):

- No beat-rank preference in the reference: activity reacts about the same
  on every beat (z -1.02..+1.29 across ranks).
- 11 hard cuts in the 4 s window measured at 30 fps, holds 33–1433 ms
  (median 167 ms); the 1.47–4.47 s burst counted 7 cuts at 33–567 ms
  (median 233 ms).
- Activity follows the low band with no lag (r +0.36); brightness moves
  against low at +400 ms (r -0.60); rot moves against onset at +333 ms
  (r -0.32); camera roll measured at -2.4 to -2.7°/s (clockwise on screen)
  in both picture regimes.
- No reaction at the 0/1 audio section boundary; `section` in our analysis
  showed no rise near it either.
- Regime 1 (69% of the clip): 22 lit objects (9 bar, 7 blob, 6 panel), hues
  yellow 64% / violet 20% / rose 12%. Regime 2 (31%, the backdrop regime):
  16 objects including 1 ring, hues shift toward orange 88%, ground
  brightens from near-black to `#500d23`.
- Our onset detector landed within 60 ms of 93% of the reference's onsets
  (92% of ours matched one of theirs), but the track carries roughly twice
  as many onsets as beats (hi-hats between beats) — the reason a raw
  per-onset cut read as too busy. Tempo lock never held the reference's
  161.5 bpm across the shoot/hear runs used to build the scene (111–176 bpm
  observed).
- `ref-shoot` compare at the reference's rank-1 beats: arrangements held
  across the −80/0/+160 ms window and changed on the beats; look matched on
  colour mix and material (yellow/rose/blue plates, pale spikes, dark sides,
  rims) at PR #105's sign-off.

## Decisions and pivots

- **2026-09-09 (design, PR #97, closed without merging):** first build —
  one triangular-prism primitive, attribute-less instancing, seeded cluster
  with panels/blades/fragments, a per-onset cut under a hand-rolled
  `minHoldSec()`/`FREE_RUN_SEC` (0.7 beat once tempo-locked, 0.25 s
  fallback, plus a free-run fallback cut after a few seconds of silence).
  The compare sheet from `ref-shoot` forced four fixes before landing:
  Density's auto-tuned creep was rebuilding the cluster every frame, so
  `FORM_REBUILD_STEP` was added — only a drag past that threshold rebuilds
  in place, an auto-tuned drift waits for the next cut; plates seen edge-on
  read as black bars, fixed with `faceCamera()` (`FACE_MIX`); bloom of the
  whole frame onto itself washed the palette toward lemon, fixed with
  `BLOOM_THRESHOLD` plus a `(1 − lum)` halo weighting; a backdrop plate
  placed at the cluster origin sliced through it, fixed by `placeBackdrop()`
  moving it behind the origin, square to the camera. Blade side faces were
  also found reading as dark poles and given the face colour instead of navy.
- **2026-09-12 (PR #105, merged):** the same design re-landed clean as the
  scene's actual first commit on main (`#97`'s branch had diverged; closed
  separately once `#105` shipped the same work). Registered first among the
  draft scenes.
- **2026-09-19 (PR #118, merged):** `beatListener.ts` introduced as the one
  shared trigger+hold+refractory module, with Shards as its first migration.
  `shouldCut`, `minHoldSec`, `FREE_RUN_SEC`, `holdT` and `sinceArrange` were
  removed; `CUT_LISTENER` + `cutSource(mode)` replace them, and the free-run
  fallback cut was dropped by design — a listener with no trigger simply
  never fires again, so silence now freezes the picture instead of cutting
  on a timer. Net behaviour change: a fired recolour now also starts the
  hold, so arrangements land very slightly less often. Cut mode's signal
  pills (`feature.onset` / `anim.lowOnset`) were added on the same PR so the
  Cut on row shows which trigger the current choice rides.
- **2026-10-02 (review fixes):** (1) The room aspect had the slice's width
  and height inverted (`roomAspect` in `layout.ts` now owns the formula),
  the prism vertex shader now crops the room-wide projection to this
  device's slice the way `meshGrid.ts` does, and the star size in pixels
  divides by the slice's height share instead of multiplying — all three
  only matter in a Panorama slice (the full viewport is the identity).
  (2) "Silence freezes the picture" was only half true: plate growth and
  the camera recede ran on between cuts without limit, so a long cut-free
  stretch shrank the cluster to a speck. `GROW_MAX` and `DOLLY_MAX_FACTOR`
  (with `Camera.dist0`) now cap them, sized so a normal gap between cuts
  never reaches them; the drift eases to a hold. (3) The bloom path's
  depth renderbuffer is 24-bit (it was 16-bit with a far plane of 80 —
  the same near-coplanar z-fight Tessera hit).
- 2026-10-11 — Sampler units now go through `GLProgram.setI`; the file's own location cache and its clears are gone. Nothing visible changed: headless before/after shots look the same. (#349)
- 2026-10-24 — Id, name, settings and gallery record moved to `src/render/scenes/shards/card.ts`, so the scene's code loads after the page's first paint. Nothing visible changed. (#536)
- 2026-10-30, #802: Cut on's "Bass hit" option now follows the Kick and is
  named "Kick"; its index is unchanged.
  - tune-real on a real song (around-the-world) then silence, main → this
    change: song change median 1.44 → 1.35, p95 28.14 → 31.50; silence
    median 1.45 → 1.43, p95 1.91 → 1.88; hits a minute on the song 408 →
    422, in silence 0 → 0; main's bass / mid / treble lanes 140 / 138 /
    242 a minute against kick / clap / hats / chord 110 / 44 / 276 / 116.

- **2026-12-23 (scene factory, #913):** the scene was a strong poster that ignored
  the song between cuts, often one yellow sheet, with five controls nobody
  could see working. The owner, 2026-12-22, about all their scenes: "some
  controls are unneded. some have bad range either to narrow or to wide and
  default setup is behind"; "delete useles controls".
  - Controls, 13 to 9 (8 in plain view, Thickness under advanced). Cut: Bloom
    (2% change; its three passes went too, the shared Finish glows instead),
    Stars (1%), Recolour (it only reshuffled the random sequence; recolour cuts
    stay at the old default share) and Dolly (Distance is the one distance
    control; the recede is built in and follows the loudness). Extend is now
    Push, on the Kick wire. Spin got a Level wire. Ranges of Density, Distance,
    Rim and Thickness cover only what is worth visiting.
  - Cut on starts at Bars: a push can only be seen in a shot that is held.
    Every beat is one click away and its cuts hold up as pictures too.
  - Every shot is composed at the cut (`settle`): no piece reaches the eye at
    any Distance, Push or turn, no plate hides the others, the cluster fills
    about a third of the frame, and yellow, rose and blue/violet are all there.
    This replaces the reference's yellow share. Green is gone. A plate whose
    axis pointed at the camera drew as a bar across the frame, which no turn of
    its normal could fix, so its axis is tilted (`POINTS_AT_EYE`).
  - Plates are lit as solids: a deep end of their own hue at the base (`DEEP`),
    lit sides, depth fade, a rim that flares with the push. Without kicks they
    dim to dark plates with coloured outlines (`warmth`), so silence looks
    different from the song.
  - Edges had teeth, because the canvas has no antialiasing: the scene draws
    into a multisampled target now.
  - Tried and taken out: moving the camera back whenever a plate came too near
    (the cluster became a toy in a dark room; the piece moves back instead);
    near-black deep colours (muddy, yellow went brown); dimming silence by
    plain darkening (olive); spikes placed anywhere (hidden among the plates,
    Blades changed little; they start at the middle now); Finish at 0.2 (not
    visible) and 0.5 (no better than 0.35).
  - Fast check, song against silence 0.7x to 19.1x. Before, then after:

    | Scene | Frame used | Song against silence | After a kick | Lightness | Energy | Flashes/s | Verdict |
    |---|---|---|---|---|---|---|---|
    | shards | 77% | 0.7x | +113% | 30% | 0.31 | 2 | moves 0.7 times as much with a song as in silence, wants 2 |
    | shards | 78% | 19.1x | +76% | 26% | 0.55 | 0 | pass |

  - Two blind judges, shown both versions unlabelled, chose the new look (88 %
    and 92 % sure); a third scored it 27 of 32 on the bar, against 22. What the
    old one did better: bolder jumps of camera and scale, and a silence that
    stayed bright and visibly turned.
  - tune-real, a 117 bpm song then silence: change median 3.08 against 0.55,
    p95 9.42 against 0.67 (14.1x); hits a minute 390 against 0, kicks 99
    against 0.
  - GPU, `gpu-bench` at 3024x1890, nine interleaved rounds on a busy machine,
    median of the ratios to the old version: 1.0 with two samples (what a
    canvas this tall gets), 1.17 with four, 0.44 with none. The Finish is not in
    these figures.
  - Review: shots are composed from the pieces as built, for the frame's own shape:
    camera jumps don't wear a cluster down, portrait gets no single-colour sheet.
    Spikes pointing at the eye stop creeping in time, Density on Auto waits for a
    cut, wires count to 1, a typed Distance or Push can't put the eye in a plate.
    A look saved before this entry opens as another picture.

## Tuning notes

- Cut on (`cutMode`) has three positions: Every beat and Bars both read the
  broadband beat edge (Bars only cuts once a bar once tempo lock holds,
  otherwise it falls back to the raw beat — see `beatListener.ts`'s
  `sourceEdge`); Kick reads the kick, for a track whose broadband onset is too
  busy. The reference cuts on every beat.
  `CUT_LISTENER`'s hold is a beat-fraction hold once `lockMin` is cleared,
  falling back to a flat seconds-based hold otherwise, floored by
  `CUT_REFRACTORY_SEC`. `FORM_REBUILD_STEP` is the threshold past which a
  Form slider (Density/Spread/Blades) drag rebuilds the cluster immediately
  rather than waiting for the next cut. Density on Auto always waits.
  Density's `auto` weight is deliberately the only heavy one (see
  `SETTINGS`), which is exactly what forced the `FORM_REBUILD_STEP` fix.
- Judge the look on twenty cuts in a row, not on one: each is a new picture and
  the worst is what people remember. `npm run scene-check -- shards --stills
  1,3,5,…` draws them. Each should show one sharp cluster of solid plates in
  three colour families on a dark ground, some with the dark-magenta plate
  behind.
- `PLATE_MAX_LIT` and `LIT_WANTED` (`layout.ts`) decide most of a shot: the
  first keeps one plate from hiding the rest, the second how near the camera
  stands.
- At floor quality (`ctx.quality.bloomPasses === 0`) the scene draws straight to
  the canvas: no antialiasing, and the shared Finish is off there too.

## Known issues and next steps

- About one shot in four hundred has only a trace of the third colour family: every
  piece that could take it is hidden or too small.
- Named layouts (fan, ring, tunnel) would give a longer song more variety than
  a new pile each bar. Not started.
- The antialiased path relies on the browser resolving RGB samples into the
  canvas. Checked in Chromium only; where it is refused, one frame is lost and
  the scene goes on without antialiasing (`present` in `index.ts`).

## Materials

- `shards/AcUcijyvpVc/` — measurements kept from the `/ref` bundle `AcUcijyvpVc`: report, data, and our own shots.
The reference media for these bundles (video, frames, audio, the images built from them) stays out of this repo: in the local `tools/.cache/refs/<bundle>/` cache and the private archive (`tools/ref-archive.py`).

## Resume here

- Dev link: `npm run dev`, then `/?audio=synthetic&bpm=120#/v/shards` (add
  `&bpm=161` to sit closer to the reference's tempo).
- Re-run the reference comparison with `/ref`'s shoot step
  (`tools/ref-shoot.mjs`) against the `AcUcijyvpVc` bundle to re-check the
  compare sheet the four PR #105 fixes were built from. Colour shares, framing
  and lighting are our own since 2026-12-23 and won't match it.
- Gotcha carried from the design log: a raw per-frame read of a Form
  setting must go through `resolveSceneSetting`, never a direct getter — a
  raw read re-stomps an auto-tuned slider back to manual (see
  `index.ts`'s `options()` comment and `autoTune.ts`).
- Gotcha: `anim.onset` reaching a scene is already gridded once the user
  picks a Beat-grid stop (`gridPulse.ts`) — Shards never reads the beat
  clock itself, it only reacts to whatever edge `beatListener.ts` hands it.

## History

- `#97` (closed, not merged) — first build and the four `ref-shoot`-driven
  fixes (`FORM_REBUILD_STEP`, `faceCamera`, `BLOOM_THRESHOLD`,
  `placeBackdrop`); superseded by `#105` before merging.
- `#105` (`40bc5f0`, merged 2026-09-12) — Shards scene lands on main:
  extruded flat-colour prisms hard-cutting on every beat, from `/ref` on
  `AcUcijyvpVc`. Registered first among the draft scenes.
- `#118` (`75f6fd1`, merged 2026-09-19) — introduces `beatListener.ts` as
  the shared trigger+hold+refractory module; migrates Shards' cut onto it
  (`CUT_LISTENER`, `cutSource`), removing the free-run fallback so the scene
  stops cutting in silence; adds Cut-on signal pills.
- 2026-10-22 — Labels only (#656): the Cut on option reads "Bass hit", the same name as its input; the setting stores the position, so saved looks keep it.
