# Tangle (`tangle`)

A ball of light threads that a noise field folds, within a second or two,
into long chords and triangles meeting in flaring knots: near threads in one
colour, far ones in a darker second, white left to the knots. A much larger, dim
tangle of the same threads stands behind it and fills the frame. A kick wrings
the ball and pulls its threads part of the way back out; a drop brings back the
whole ball, throws a shell outward and moves to the next pair of colours; the
mids speed up how the shape drifts; in silence the threads hang in curves. Released.

## Where the code is

- `src/render/scenes/tangle/card.ts` — the scene's card, loaded with the page: id, name,
  `SETTINGS` (the `settings` array), the `gallery` record and `loadBody`. The body
  takes its id, name and settings from the card.
- `src/render/scenes/tangle/index.ts` — the body, loaded after first paint: the drive
  reads (`drives.fired`/`drives.value` for Re-inflate and Reset on drop,
  `drives.value` for Drift), the fixed-step warp loop (`STEP_DT`,
  `MAX_STEPS_PER_FRAME`), the crinkle envelope (`CRINKLE_TAU`,
  `CRINKLE_PER_PULL`), and the passes in order: sim, segments into the
  history ring (`RING_SLOTS`; the outer tangle, then the ball), line glow,
  flares, composite. The ball and the outer tangle are two `Positions`, stepped
  by one `warp`. Its header says the model and the sync mapping.
- `src/render/scenes/tangle/glsl.ts` holds the programs: `SIM_FRAG` (one
  warp step: a hand-made bilinear tap of the position texture at uv + noise,
  continued across the poles, then the pull home), `SEG_VERT`/`SEG_FRAG`
  (one capsule per pair of neighbouring texels), `KNOT_VERT`/`KNOT_FRAG`
  (the flare density), `GLOW_SRC_FRAG`, `BLUR_FRAG` (with a knee),
  `COMPOSITE_FRAG`.
- `src/render/scenes/tangle/core.ts` is pure: `SIDE_BY_PRESET`, `pickSlot`
  (which history frame a delayed colour channel reads), the `Glide` that
  spreads a pull home over several steps, the `Pluck` spring a kick strikes,
  the colours (`TINT_PAIRS`, `TintFade`), `cameraRotation`.
  `tests/tangle.test.ts` covers it.
- Plugs into: drives (`src/render/drives.ts`), the integer noise hash and
  `wrapFlow` (`src/render/noiseHash.ts`) for the drifting noise, the
  quality preset for the texture side (`src/render/quality.ts`). Position
  state is 16 bits an axis in RGBA8 pairs, packed as powder.ts packs its own.

## References

- "3D noise feedback", r/creativecoding, by u/codex992 —
  <https://www.reddit.com/r/creativecoding/comments/1m1dnck/3d_noise_feedback/>
  (video `v.redd.it/kkzfb00xu8df1`, 720×720, 30 fps, 15.1 s, **no audio
  track**). Studied as inspiration: the look (a sphere of fine light lines
  collapsing into straight chords, white knots with flares, chromatic
  fringes on motion) and its timing. The author's comments name the tool and
  the idea — TouchDesigner, "noise and displace connected to feedback, then
  all to geo instancing", and an RGB delay for the colour. No project file
  or code was published or used; the mechanism here (a texture of sphere
  positions resampled through a noise offset, drawn as segments between
  neighbouring texels) was worked out from the frames and checked in our own
  numpy prototype (`tangle/scripts/proto.py`) before any GL was written.
- Measured in the `/ref` bundle `tools/.cache/refs/noise-feedback/` (whole
  clip, 0–15.1 s). Silent, so the beat grid in that report is a uniform
  placeholder and no sync was measured.

## Measurements

2026-10-05, reference (bundle `noise-feedback`, `report.md` and frames read
at full size) beside ours (headless Metal shots at 720×720 with
`tangle/scripts/shot.mjs`, `?audio=synthetic&bpm=124`, Re-inflate and Reset
on drop at 0 so it collapses undisturbed, as the silent reference does):

| What | Reference | Ours |
|---|---|---|
| Audio | none (no audio stream) | — |
| Hard cuts | none at 30 fps in 15 s | none |
| Opening sphere radius | ≈0.93 half-heights (frame 0) | 0.93 at Size 1 |
| Sphere → long straight chords | ≈1.4 s | ≈1.4 s |
| After ~3 s | near-still (11–12 s max- and mean-projection almost equal) | slow slide from Drift |
| Vertices at 11 s | ≈15–20 | ≈20 at Detail 14 |
| Stroke | 1.9 px | 1.9 px at 720 tall |
| Glow e-fold | 13.6 px | line glow sigma from it |
| Biggest flare | ≈130 px across, core about a third of that (read off frames) | core sigma 8 px, halo 30 px; every big knot flares |
| Ground | `#060607`, lum 0.027 | `#060607` |
| Saturation | 0.03 overall; colour only as fringes on motion | white; fringe only on motion |
| Rotation | mean −0.5°/s, \|rot\| 1.5°/s | Spin 0.25 ≈ 5°/s orbit |

2026-10-05, on real music (the audio of bundle `CL-893hKSzI` as the mic,
defaults, frames at 3–30 s in `tangle/noise-feedback/ours-tangle/music-*`):
bass hits keep re-crinkling it, so it stays a living, half-folded tangle
with flaring knots; long chords re-form between hits. It never settles to
the reference's sparse still state while the music plays, by design.

## Decisions and pivots

2026-10-05 (all on branch `worktree-tangle-scene`):

- **Sync hypotheses.** The reference is silent, so none could be measured;
  every trigger is ours. Its one transition (0.27 s, the sphere starting to
  fold) is the recording's own reset — off any grid, no audio — and its two
  zoom-direction flips (4 s, 12 s, +1.2σ/+1.3σ) are weak drift, ignored. The
  user picked "hits re-inflate" (bass hits pull the lines home, a drop
  resets, the mids speed the drift) over "a new tangle each bar" and "both".
  The runtime sees all three triggers (`anim.lowOnset`, `anim.dropOnset`,
  `anim.mid`); on real music they held up.
- **Mechanism first, in numpy.** The prototype showed that resampling a
  sphere's position texture at uv + noise gives exactly the reference's
  topology: patches copy one point (knots), borders hold blends that lie on
  the chord between knots, triple junctions make triangles.
- **Segments, not points.** The prototype's splatted points read grainy; a
  capsule between every pair of neighbouring texels draws a border pair as
  the whole chord, so lines are continuous and crisp at any texture side.
- **Collapse speed.** A first cut stepped at 30 Hz and took ~3 s to reach
  what the reference shows at ~1 s; 60 Hz steps match its ≈1.4 s.
- **Re-inflate default and glide.** At 0.5, a bass hit every beat of the
  synthetic feed kept it a sphere forever → 0.15. A pull applied in one step
  teleported the lines and the fringe doubled the whole picture red/cyan →
  spread over `INFLATE_STEPS`.
- **Poles.** Clamping the warp at the poles left a dark hole round the north
  pole for the first half-second → a row past a pole continues half a turn
  round on the far side.
- **Flares.** An 8-bit target clips a knot at the same white as a line. Tried
  in order: a second, scaled-down channel in the history (no visible
  flares), faint points at half and eighth res (too faint, then fog over the
  whole opening sphere), a knee before the blur (localised but soft blobs);
  kept: quarter-res points, knee, then a tight blur for the core and a wide
  blur of that for the halo.
- **Fine octave as a crinkle.** Held on, its small cells outnumbered the
  coarse ones and the tangle became a dense geodesic mesh by 11 s → the fine
  octave is an envelope set by a reset or a hit and fading over
  `CRINKLE_TAU`, so the coarse cells take over as in the reference.
- **3D drift of the positions — rejected.** Tried so knots could settle
  inside the sphere (the reference's late scribble has interior knots);
  it pulled the whole structure into one corner and shrank it.
- **Detail** went 6 → 8 → 10 → 14 to reach the reference's vertex count.
- 2026-10-08 — Re-inflate and Reset on drop became hit drivers (the Reaction row, Flat or Sized; drives.ts's header, "Hit drivers"). Sized scales the pull home and the reset amount by how far the hit stood out; Flat, the default, is unchanged.
- 2026-10-24 — Id, name, settings and gallery record moved to `src/render/scenes/tangle/card.ts`, so the scene's code loads after the page's first paint. Nothing visible changed. (#536)
- 2026-10-30, #802: Inflate moved from the bass hit to the Kick.
  - tune-real on a real song (around-the-world) then silence, main → this
    change: song change median 1.72 → 1.56, p95 2.45 → 2.53; silence
    median 0.90 → 0.89, p95 1.09 → 1.11; hits a minute on the song 428 →
    420, in silence 0 → 0; main's bass / mid / treble lanes 152 / 138 /
    242 a minute against kick / clap / hats / chord 108 / 46 / 278 / 122.
- 2026-10-30, #803: the scene's drop reaction now fires when audio v6's
  drop level crosses its mark (`DROP_MARK`, `src/render/animClock.ts`), not
  on the Section trend's old drop detector.
  - tune-real on a real song (around-the-world, 60 s) then silence, the
    commit before → this change, one run each: song change median
    1.60 → 1.64, p95 2.57 → 2.59; silence median
    0.80 → 0.80, p95 1.07 → 1.07; hits a minute on the song
    365 → 362, in silence 0 → 0; drops a minute on the song
    0 → 2, in silence 0 → 0.
- 2026-12-23, finishing pass (`docs/scene-factory.md`). Fast check, before and
  after:

  | Scene | Frame used | Song against silence | After a kick | Lightness | Flashes/s | Verdict |
  |---|---|---|---|---|---|---|
  | before | 43% | 2.2x | +49% | 17% | 0 | uses 43% of the frame, wants 60% |
  | after | 61% | 4.2x | +45% | 20% | 0 | pass |

  - **Cut: Wiggle** (from 0 to 2 the same ball with the same knots; the crinkle
    stays at its old default) and **Colour fringe** (17% at most, and nothing
    over most of its range; the split stays, at `FRINGE_SEC`).
  - **Ranges and defaults.** Detail 1 to 16, so its default is on its own
    slider; Pull to 1.5, default 0.65; Re-inflate to 0.5; Lines 0.6 to 3,
    default 1.5; Glow to 4, and it lights the threads too; Size 0.7 to 1.3,
    default 0.9. Lines and Reset on drop are advanced.
  - **Slack in silence** (`SLACK_RATE`): a steady pull home while no kick comes.
    0.25 a second still left a solid with straight edges; 0.7 hangs in curves.
  - **Colour by depth**: each history slot holds near and far threads in two
    channels. Three pairs of colours, a new one on each drop. New control
    Colour, 0 is the old white light.
  - **Outer tangle**, a new control: its own small position state, far half
    only, soft wide strokes. At first it folded over the ball's side of the
    frame, then showed as a wire grid; what fixed it was more cells, a much
    slower drift, and less light on stretched segments (`OUTER_FULL_LEN_PX`).
  - **A kick wrings the ball** (`Pluck`), scaled by Re-inflate, so the hit moves
    threads and doesn't only light the knots. A looser spring was still
    swinging in the lull after the kick and hid the hit (+22%).
  - `FRINGE_SEC` went from 0.03 to 0.014: with the ball moving more, the longer
    lag tore near threads into separate red and green lines.
  - **The flares' halo** showed its edge as a disc, and the squares of its small
    target on a large screen: 8 bits run out in a long faint tail. The flares are
    kept as square roots until the last pass (`uRoot`) and blurred twice.
  - **Drift** answers the mids more (`DRIFT_FLOOR`, `DRIFT_SPAN`): its wire
    moved the picture 11%, now 20%. The plan wanted 25%.
  - **Tried and taken out**: a resting Finish. At 0.3 it changed little, and its
    darker corners took light from the outer tangle.
  - GPU at 1920x1080, median of six alternating runs of `tools/gpu-bench.mjs`:
    3.4 ms before, 3.5 ms after. The outer tangle first cost about a fifth;
    clipping its unlit near half and drawing narrower quads paid for it.
  - tune-real on a real song (121 BPM, 20 s) then silence, before the last two
    speed changes: change median 3.22 and p95 4.61 against 1.23 and 1.42; hits a
    minute 444 against 0.
  - Two blind judges, shown both versions unlabelled, chose the new look (92 %
    and 88 % sure); a third scored it 26 of 32 on the bar, against 19. What the
    old one did better: its crisp white knots flared harder on a hit. Still
    missing: the light stays nearly level over a few seconds.
  - After the review: a kick that lands while the ball is still wrung, and a
    drop inside the last one's colour fade, no longer jump. The outer tangle's light
    at mid and low is within 6% of high (low had 22% less). Lines keeps its low
    end above 0, so the Master's Scale never empties the picture. Looks saved
    before this pass are not converted: they open as a different picture.

## Tuning notes

- Detail sets the knot count (cells round the sphere); Pull how fast the
  sphere folds. At Detail 1 the ball is a silk bubble.
- The outer tangle has to stay dimmer than the ball: judge `OUTER_GAIN` in the
  first row of the moments sheet, where a thick bundle passes behind the ball.
- Colours are light multipliers under a soft shoulder: a pale one turns white
  wherever threads overlap, so `TINT_PAIRS` is more saturated than it looks.
- Re-inflate is the balance between the reference's sparse look and a busy
  one: with a kick every beat, above ~0.3 it never gets to fold.
- Judge the collapse with hits off (`{"inflate":0,"reset":0}`), Pull at 1 and Colour and Outer tangle at 0, at the
  reference's sample times, side by side with its frames
  (`tangle/scripts/compare.py`); judge the music with a real wav, since the
  synthetic feed's bass hits are far more regular than a track's.
- Quality presets change only the texture side (`SIDE_BY_PRESET`); low and
  floor look the same, a little coarser, the outer tangle's mesh most of all.

## Known issues and next steps

- The reference opens with sharp sawtooth zigzags about 175 periods round
  the sphere — finer than a 256-texel texture resolves. Ours opens with
  smooth crinkles.
- The reference has one or two dominant flares; ours flare every big knot
  about evenly.
- The reference's late picture is a scribble with knots inside the sphere;
  ours keeps its knots on the sphere's skin.
- With Re-inflate at 0 and music playing, the ball still folds into straight
  edges: kicks hold the slack off, on purpose.
- The colours change only on a drop, so a song without one keeps its first pair.
- The outer tangle opens in the same shape every time, and where few of its
  threads meet it still shows some of its mesh.
- No `auto` weight tables: Auto has nothing to act on yet (all settings
  probe `manual`).
- Not yet seen by the user on a real screen.

## Materials

- `tangle/noise-feedback/` — our half of the `/ref` bundle, saved with
  `tools/ref-keep.py`: `report.md`, `audio.json`, `look.json`, `series.tsv`,
  and our own shots in `ours-tangle/` (`nohit-*` at the reference's sample
  times, `music-*` on real music).
- `tangle/scripts/proto.py` — the numpy mechanism prototype.
- `tangle/scripts/shot.mjs` — headless frames at chosen seconds (synthetic
  or a wav as the mic); used for every comparison above.
- `tangle/scripts/compare.py` — reference frames over ours at the same
  seconds; its output holds the reference's pixels and stays out of the repo.
- The reference media (video, frames, comparison sheets): the local `/ref`
  cache and the private archive (`tools/ref-archive.py`), never here.

## Resume here

- `npm run dev`, then `/?audio=synthetic&bpm=124#/v/tangle`.
- `node tools/scene-check.mjs tangle`, and look at the moments sheet; the table
  to compare with is under 2026-12-23 in "Decisions and pivots".
- Re-measure: `uv run tools/ref-scan.py noise-feedback --report-only`; the
  video is `tools/.cache/refs/_downloads/noise-feedback.mp4`.
- Compare: `node docs/scenes/tangle/scripts/shot.mjs <prefix> --port <p>
  --settings '{"inflate":0,"reset":0}'`, then
  `uv run docs/scenes/tangle/scripts/compare.py out.png
  tools/.cache/refs/_downloads/noise-feedback.mp4 <prefix>`.
- Gotchas: Reddit blocks scripts — the post's `.rss` gives the comments and
  the `v.redd.it` id, the video is `DASH_720.mp4` from its
  `DASHPlaylist.mpd`. Homebrew's ffmpeg was broken (missing libx265); `uvx
  --from static-ffmpeg static_ffmpeg_paths` prints a working one. A closure
  inside `render()` over the scene's `let` programs loses TypeScript's null
  narrowing — copy them to a `const` first.

## History

- `5ba77502` — first version (WIP).
- #371 — draft PR: two-scale knot flares, the crinkle envelope, tests and
  this record.
- 2026-10-11 — Sampler units now go through `GLProgram.setI` instead of the
  file's own location cache; that cache stays only for `uRot` and `uGround`.
  Nothing on screen changes. (#349)
