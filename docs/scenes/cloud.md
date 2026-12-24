# Cosmic Cloud (`cloud`)

A night storm lit from inside: blue cloud with fine curling threads, boiling in
place with no pan, zoom, spin or cut, around one bright heart that wanders
slowly. White-blue at the heart, then blue, violet and black. With no music it
keeps churning, dimmer, at its resting pace. Loud music speeds the churn and
swells the heart; each kick sends a wave of light from the heart out along the
threads. Released.

## Where the code is

`src/render/scenes/cloud.card.ts` has the card (settings, gallery);
`src/render/scenes/cloud.ts` the body, built on `createFullscreenScene`. The picture is
a noise field (`fbmBoil`) read through two nested domain warps, plus a ridged
noise layer for the threads, weighted toward the cloud's edges. Two kinds of
motion, both computed in JS so the shader never sees a growing coordinate
(`src/render/noiseHash.ts`'s header):

- `churnOffsets`: each warp's and the threads' offset runs on a closed
  Lissajous path (`CHURN_PATHS`), bounded by its radius.
- `boilDepths`: the cloud field itself has time as a third lattice axis
  (`vnoise3`/`hash3Cell`, periodic like the other two). Each octave's depth
  is wrapped into `NOISE_PERIOD` and staggered (`BOIL_STAGGER`) so the octaves
  don't lose contrast together. `BOIL_RATE` and `BOIL_OCTAVE_GROWTH` set the
  pace.

Light: `heartAt` moves the heart on a slow path, on a phase of its own that
follows the churn only up to `HEART_RATE_MAX`, and brightness falls off
with the distance from it, bent by the outer warp so no disc shows. The body has
a soft shoulder that ends short of white, which is left to the threads.
`advanceWaves` keeps the light waves (a few slots, each with an age and a size)
and `advanceHeart` the slow swell. The far haze is one more noise read, seen
only through the holes near the heart.

Colour: the cloud value in standard units (`CLOUD_SPREAD`) goes through a tone
curve first fitted to the reference, then through `cloudRamp`: black, violet,
blue, electric blue, ice. `CLOUD_GAIN` is the cloud fbm's octave gain. The pure
helpers are tested in `tests/cloud.test.ts`.

Settings: Form `scale`, `warp` (Curl), `filaments`; Motion `churn`, `surge`;
Look `light` (Brightness), `wave` (Light wave), `colours`. Drives (drives.ts):
`surge` ← All level (`frame.energy`), `wave` ← Kick, a hit driver
(`drives.fired` + `hitSize`). `colours` blends toward the room palette's ramp,
thin cloud falling to the palette's ground so the darks stay.

## References

- "Cosmic Cloud Blue Background Screensaver 4K | No Sound", ALIVE SCREENS on
  YouTube, https://youtu.be/bo8_Igv-Lyg. Studied 2:00–2:40 for the look and
  the motion: colour, feature size, how fast it changes, and that it changes
  in place. `/ref` bundle `tools/.cache/refs/bo8_Igv-Lyg/`. The video is
  silent by design (its title says so), so nothing about audio sync was
  taken from it. Every reaction here is our own mapping.

## Measurements

Before the light and the ramp of 2026-12-23, so history now: 2026-10-21,
reference 2:00–2:40 vs ours at rest (silence), frames at
640×360 (scripts in `cloud/scripts/`):

| | reference | ours |
|---|---|---|
| R, G channels | 0 | 0 |
| blue percentiles 5/25/50/75/95 | 0.224 / 0.338 / 0.476 / 0.654 / 0.852 | 0.202 / 0.337 / 0.492 / 0.654 / 0.844 |
| share of pixels below 0.15 blue | 0.3 % | 0 % |
| spatial autocorrelation at 8 / 32 / 64 px | 0.79 / 0.38 / 0.15 | 0.83 / 0.44 / 0.12 |
| frame-to-frame correlation at 0.5 / 1 / 2 / 3 s | 0.86 / 0.61 / 0.15 / −0.17 | 0.77 / 0.50 / 0.15 / 0.05 |
| frame-mean blue over time | 0.502 ± 0.019 | 0.502 ± 0.029 |
| frame contrast (std) over time | 0.198 ± 0.006 | 0.197 ± 0.013 |
| global shift (phase correlation, 0.5 s) | none | none by construction |

Reference only: one 8.00 s clip on repeat (self-correlation 0.98 at 240
frames; not a palindrome, 0.72), the file's seam every 16 s. Its negative
correlation at 3 s comes from that loop; ours doesn't loop. The scan's
"dark frames 100 %" is a luma artefact: pure blue carries only ~7 % of luma.

2026-10-21, `tools/tune-real.mjs cloud` (a 103 BPM song, then silence, 30 s from
4 s; change = % of full scale per 100 ms):

| source | change med | change p95 | hits/min | energy |
|---|---|---|---|---|
| song | 2.55 | 3.66 | 354 | 0.66 |
| silence | 1.28 | 1.65 | 0 | 0.00 |

Song p95 / silence p95 = 2.2×. Silence change is the designed churn. Song
frame median blue 0.58 vs 0.48 in silence.

2026-12-22, after Glow moved to Kick, on main's v6 signals: the same tool and
song, 20 s from 4 s:

| source | change med | change p95 | hits/min | kick/min | energy | fps |
|---|---|---|---|---|---|---|
| song | 2.75 | 4.31 | 342 | 78 | 0.65 | 117 |
| silence | 1.26 | 1.59 | 0 | 0 | 0.00 | 119 |

Song p95 / silence p95 = 2.7×.

2026-12-23, after the scene factory round and its review, the same song, 20 s:

| source | change med | change p95 | hits/min | kick/min | energy | fps |
|---|---|---|---|---|---|---|
| song | 5.39 | 11.76 | 342 | 93 | 0.65 | 120 |
| silence | 1.73 | 2.26 | 0 | 0 | 0.00 | 120 |

Song p95 / silence p95 = 5.2×. GPU per frame at 1920×1080 on an M1 Pro, old
and new in turn (`tools/gpu-bench.mjs`): 4.6 against 4.9 ms and 4.2 against
4.9 ms; a third pair (7.6 against 5.9 ms) was other load on the machine.

## Decisions and pivots

- 2026-10-21: `/ref` showed a silent loop with no sync to measure, so
  reactions were the owner's to pick. Asked "build it, new or a look in an
  existing scene, what reacts?" and got "new". The reactions are my guess:
  churn speed, glow, thread flare.
- 2026-10-21: first build (strong domain warp, plain fbm) read as liquid
  marble: 29 % of pixels below 0.15 blue, features 1.4× too large, folded
  ribbon edges. Fixed by fitting the tone curve to the reference's
  percentiles, a slower-falling octave gain for the cloud, and half the
  warp (Curl 0.5 judged closest side by side, then baked in as Curl 1).
- 2026-10-21: moving only the warps left the large shapes in place
  (correlation stuck near 0.6 after 3 s). Gave the cloud field a time axis.
  Scaling that axis per octave made fine detail flicker away early, so all
  octaves now boil at one rate. Octaves crossing the half-slice point together
  made the contrast breathe (±0.018), so their depths are staggered (±0.013).
- 2026-10-21: on a real song, Glow on the bass *level* and a slow flare kept
  the whole picture lifted and clipped to flat blue. Glow now follows Bass hit
  pulses, the flare decays faster, and a soft shoulder replaces the clip.
- 2026-12-23: the noise reads its lattice from a table instead of hashing it
  (`src/render/noiseCells.ts`; the reason is in caustics.md, same date). At
  3024x1890 on an M1 Pro, old and new in turn, median of six runs: 14.6 → 8.3 ms.
  Frames 30, 75 and 140 at 1920x1080 differ in at most 4 pixels, by 1 of 255.

- 2026-12-23 (#908), scene factory round. The scene was one pure blue at one
  brightness from edge to edge. Blue stays the largest colour area, as in the
  reference; light, violet and ice are added, so it no longer aims to match the
  reference's colour numbers.
  - Picture: the wandering heart; `cloudRamp`; a far violet haze behind the
    holes; `finish` 0.3 (a thin halo, and grain that hides steps in the violet).
  - Glow became Light wave: a hit used to lift the whole frame, which read as
    "brighter". Flare is deleted and folded into it (its widening of the
    threads lives on); at some 340 hits a minute it was nearly always on. A
    saved Flare value is dropped, and so is a saved Glow with its wire: an old
    look can open as a different picture.
  - Surge also swells the heart, since its speed-up alone looked like Churn.
  - Ranges: Cloud size 0.6–3 at 1.4 (was 0.4–2.5 at 1), Curl 0–3 (was 0–2),
    Churn 0–2.5 at 0.8 (was 0–3 at 1), Surge 0–2.5 (was 0–3), Brightness
    0.5–1.4 (was 0.3–1.6). Filaments keeps 0–2 and rests at 0.8, not 1. Auto
    weights are rescaled to move the picture as far as before.
  - Colours: thin cloud now falls to the palette's ground. Before, the upper
    half of the slider filled every dark hole with a saturated colour.
  - Tried and taken out: a ramp of smoothsteps (flat at each stop, so the cloud
    looked like plates with contours); the wave at full strength on the heart (a
    white sheet on each kick); a narrow wave (+9 % movement after a kick); a
    brighter, redder haze (magenta, and it ate the blacks); Filaments ending at
    1.5 (the threads no longer fill in, and the top is the best storm).
  - `npm run scene-check`, before and after:

| | Frame used | Song against silence | After a kick | Lightness | Energy | Flashes/s | Verdict |
|---|---|---|---|---|---|---|---|
| before | 97% | 2.4x | +24% | 31% | 0.63 | 0 | pass |
| after | 98% | 3.8x | +22% | 36% | 0.74 | 1 | pass |

  - After a review: Light wave has its own key (`wave`). Churn goes down to 0, so
    the cloud can stand still. A strong Surge wire no longer races the heart and
    drags the waves with it, and the churn has a ceiling (`CHURN_RATE_MAX`). Fast
    hits no longer cut a visible wave off. The default picture stayed the same;
    the scene check read 3.8x song against silence and +22% after a kick.
  - Two blind judges, shown both versions unlabelled, chose the new look (93 %
    and 97 % sure); a third scored it 25 of 32 on the bar, against 10, with no
    point missing. What the old one did better: an even, calm blue that would sit
    behind a performer without pulling the eye.

## Tuning notes

- Judge the look on `moments.jpg` and the full-size stills, over a song and in
  silence. `cloud/scripts/measure.py` still tells whether the cloud's structure
  matches the reference, but its colour numbers no longer apply.
- Above about 1.5 Curl turns from cloud into marble, on purpose at that end.
- The wave needs the body lift held back near the heart (`fall` in `lift`), or
  the heart goes white on every kick.
- Keep green in every lit stop of `cloudRamp`: pure display blue is the darkest
  colour a projector has.

## Known issues and next steps

- The reference has a little more crisp, crunchy fine detail in its dark
  areas; ours is softer there.
- Ours loses its likeness to itself a bit faster in the first half-second
  (0.77 vs 0.86), then matches by 2 s.
- A kick adds about as much movement as before by the scene check: the wave is
  much plainer to the eye, but the song's faster churn is counted against it.
- Churn and heart start from the same place on every page load, so each visit
  opens on the same picture.
- The look and the reactions are not confirmed by the owner. The scene has no
  gallery picture yet (`npm run gallery-stills`).

## Materials

- `cloud/bo8_Igv-Lyg/`: our half of the `/ref` bundle (report, data, our
  shots at the reference's beats, the half-second motion series
  `ours-cloud-t/`), saved with `tools/ref-keep.py`.
- `cloud/scripts/`: `measure.py` (blue percentiles, spatial
  autocorrelation), `tcorr.py` (frame correlation at half-second lags),
  `pulse.py` (brightness and contrast over time), `modes.mjs` (probe modes
  with Auto off and on, two BPMs).
- The reference video, frames and audio: the local `/ref` cache and the
  private archive (`tools/ref-archive.py`), never this repo.

## Resume here

- Waiting for the owner's look at the 2026-12-23 round (heart, ramp, light wave,
  haze). `npm run scene-check -- cloud` gives the pictures and numbers.
- `npm run dev`, then `/#/v/cloud` (`/?audio=synthetic&bpm=120#/v/cloud` for
  a headless check).
- Side by side: `node tools/ref-shoot.mjs tools/.cache/refs/bo8_Igv-Lyg
  --scene cloud --port <p>`; motion series: add `--min-rank 1 --max-beats 24
  --out <bundle>/ours-cloud-t`, then `tcorr.py ref <bundle>/frames ours
  <bundle>/ours-cloud-t`.
- From a worktree, pass the bundle by its main-checkout path: the cache is
  per checkout.
- Homebrew ffmpeg was broken again on 2026-10-21 (libx265). The scan ran with
  static-ffmpeg binaries on PATH (`uvx --from static-ffmpeg
  static_ffmpeg_paths`), after merging yt-dlp's separate video and audio
  downloads by hand.

## History

- #653 (2026-10-21): first version, built from `/ref` on `bo8_Igv-Lyg`;
  closed unmerged and replaced by #666 after a rebase.
- #666 (2026-10-22): the same scene, moved from Draft to In development on
  the owner's ask.
- #666, before merging (2026-12-22): split into a card and a lazy body, and
  Glow moved from the retired Bass hit to Kick, its successor in
  `RETIRED_SIGNALS`.
