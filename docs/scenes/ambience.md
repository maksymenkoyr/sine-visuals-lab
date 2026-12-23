# Ambience (`ambience`)

An homage to the visualizers that shipped with the old Windows Media Player.
One great sheet of fine glowing dots rolls like a sea at night: dark
blue-violet in the troughs, hot at the crests, a faint light behind its far
edge. It bends, tilts and now and then turns right over, seen from a camera
that sweeps between poses on bar boundaries. It is really a set of dots free
to take any formation (dot, line, sheet, tube, cube, tesseract). A kick sends
a thin ring of light and lift out across the sheet. Released.

## Where the code is

- `src/render/scenes/ambience.card.ts` — the scene's card, loaded with the page: id, name, `SETTINGS`, the `gallery` record and `loadBody`. The body spreads the card, so the registered settings are the body's own objects.

`src/render/scenes/ambience.ts` — the body, loaded after first paint; its header
explains how it is built. Dots are instanced quads drawn from an empty VAO
(`gl_VertexID` for the corner, `gl_InstanceID` for the lattice cell). They
composite with premultiplied "over" blending, so crowded dots don't bloom white.
There is no depth test: dots differ in colour by height, so `drawOrder` has
them drawn far to near, in an order per formation (close, not exact, for the
tesseract).

`formation(id)` blends two formations by a transition progress with a
per-dot stagger, then `flip4` turns the sheet's plane into a fourth axis and
projects with w-perspective (so the sheet passes through a line and
re-expands mirrored), then a 3D tumble about the current look target. The
tesseract formation is a genuine 4D lattice, `latticeDims` factoring the dot
count into four sides. Motion streaks come from evaluating each dot at this
frame's and the previous frame's animation state (`uAnim`/`uAnimPrev`) and
stretching the sprite into a capsule along its screen-space velocity — not a
post pass. `createChoreographer` owns everything animated on the JS side:
the camera/curvature/tumble/stretch pose, the flips, and the journeys
(`JOURNEYS`, `OPENING_LEGS`) — sequences of formation legs timed in bars,
started every few bars and on a section drop, and once at the start as the
opening unfold. Rings are a small pool (`createRingPool`), each
a radius and a strength, fired from anim's latched edges (see
`renderLatch.ts`) rather than `FeatureFrame.onset` directly, since a
render-capped tick can drop the raw flag. Colour is the palette's ramp by the
dot's height, and the ground is the palette's own. `dt`
comes from `anim.timeSec` deltas rather than `anim.dtSec`, same reasoning as
`storm.ts` and `meshGrid.ts`. Tests: `tests/ambience.test.ts`.

## Direction

- 2026-12-22, the owner about all their scenes: "even thos i 'release' they are
  quite unfinished. some controls are unneded. some have bad range either to
  narrow or to wide and default setup is behind"; "delete useles controls". The
  level to reach is a finished scene in commercial VJ software.
- From the build days: dynamic sheet motion (flipping, stretching), more
  transitions connected through a dot or a line, a 4D transition, and the
  lattice as the whole scene.

## References

Studied from a short WMP-style visualizer clip
(youtube.com/shorts/bLAImDIOIIE, "Drake — Not You Too (Windows Media Player
Visualizer)", channel Daniel Lepua): pale magenta on indigo, a lattice of
glowing dots. This scene predates the `/ref` bundle workflow — reference
frames were pulled directly with `yt-dlp` and `ffmpeg` rather than through a
`tools/.cache/refs/<id>/` bundle, so there's no bundle for it.

## Decisions and pivots

- Initial build: paired a comet "sunburst" for quiet sections with the
  dot-lattice sheet for loud ones, crossfaded by section intensity with
  hysteresis and pinnable via a Mode setting — a two-look scene matching the
  reference's quiet/loud alternation.
- Second pass, same day: after a closer look at the reference from later in
  the clip, the request was for more dynamic sheet motion — flipping,
  stretching, and a few more transitions connected through a dot or a line,
  including a 4D transition. This added the formation system (`FORM`:
  dot/line/sheet/tube/cube/tesseract), the choreographer running `JOURNEYS`
  on bar boundaries, the 4D `flip4` turn, the real 4D tesseract lattice, and
  motion streaks.
- Third pass, same day: on request, the comet/sunburst path was removed
  entirely — its programs, the Mode picker, the crossfade and its threshold
  are gone. The lattice now opens through `OPENING_LEGS` (dot to line to
  sheet) and is the whole scene; a quiet-section-specific look, if wanted
  again, would need to be rebuilt from scratch (the removed comet shaders
  exist only in pre-removal branch history, not in any file on main).
- A scene-local uniform once collided with a setting's auto-generated
  `u<Key>` uniform name, causing a silent GLSL redefinition and a fallback
  to a different scene entirely — resolved by renaming the scene-local
  uniform; any new scene-local uniform needs to avoid every setting key's
  generated name.
- 2026-10-02, review fixes: every non-final journey leg boundary drew one
  frame of the next leg's finished picture (the dot, or the sheet), because
  `finishLeg` swapped the forms but left `ANIM.PROGRESS` at 1; it now restarts
  at 0 there, and `render()` restarts the previous-frame progress too so the
  streak pass doesn't read the old leg's progress against the new forms. The
  ripple clock was `flowPhase * Wave speed`, which teleports the ripples
  whenever Wave speed (or its Auto drift) moves; it is now accumulated with
  `createScaledPhase`, so Wave speed only changes the ripple rate.
- 2026-10-08 — Beat swell became a hit driver (the Reaction row, Flat or
  Sized; drives.ts's header, "Hit drivers"). Sized scales the strength of the
  swell a hit spawns by how far the hit stood out; Flat, the default, is
  unchanged.
- 2026-10-24 — Id, name, settings and gallery record moved to `src/render/scenes/ambience.card.ts`, so the scene's code loads after the page's first paint. Nothing visible changed. (#536)
- 2026-10-24 (#682) — The Bass and Treble lanes also fire on jumps in the
  audio engine's band levels (`src/render/bandEnergy.ts`). No code in this
  scene changed. Since #677 they had fired only on the hits the engine named
  kicks and hats: on Billie Jean about half the old lanes' Bass hits and a
  fifteenth of their Treble hits. `tools/tune-real.mjs ambience` on Billie Jean,
  30 s from 4 s, change in % of full scale per 100 ms:

  | build | song med | song p95 | silence med | silence p95 |
  |---|---:|---:|---:|---:|
  | before #677 | 9.04 | 13.09 | 2.39 | 6.72 |
  | #683 | 8.21 | 14.08 | 2.44 | 5.71 |
  | #682 | 9.28 | 12.33 | 3.28 | 9.07 |

  Little changed. The silence rows are the scene's own drift: no hit fires on silence in any build, so their spread isn't this change. No hit fired on silence.
- 2026-10-30, #802: The swell's wire moved from the bass hit (or the beat
  hit) to the Kick (or the beat hit).
  - tune-real on a real song (around-the-world) then silence, main → this
    change: song change median 9.09 → 10.54, p95 13.56 → 18.10; silence
    median 2.52 → 2.47, p95 6.32 → 6.15; hits a minute on the song 410 →
    406, in silence 0 → 0; main's bass / mid / treble lanes 144 / 138 /
    242 a minute against kick / clap / hats / chord 110 / 40 / 278 / 130.
- 2026-10-30, #803: the scene's drop reaction now fires when audio v6's
  drop level crosses its mark (`DROP_MARK`, `src/render/animClock.ts`), not
  on the Section trend's old drop detector.
  - tune-real on a real song (around-the-world, 60 s) then silence, the
    commit before → this change, one run each: song change median
    8.99 → 8.23, p95 14.10 → 15.56; silence median
    2.92 → 2.48, p95 7.61 → 6.10; hits a minute on the song
    366 → 356, in silence 0 → 0; drops a minute on the song
    0 → 1, in silence 0 → 0.
- 2026-10-30, #804: The glow of the ground and of the flame move with Level, which now reads
  audio v6's Loudness (the song's loudness on a fixed decibel scale), not the
  band mean.
  - tune-real on a real song (around-the-world) then silence, before →
    after: at full level change median 8.73 → 8.78, p95 15.65 → 16.64 on the
    song, median 3.32 → 2.54, p95 8.7 → 5.55 in silence; hits a minute 420 →
    404 on the song, 0 → 0 in silence; with the song 20 dB down change
    median 9.92 → 8.57, p95 14.96 → 17.42 on the song, median 2.69 → 2.89,
    p95 6.97 → 7.63 in silence; hits a minute 402 → 396 on the song, 0 → 0
    in silence.

- 2026-12-23 (#908), the scene factory round. The scene was one flat pink on one flat
  purple, hits swelled dots into blobs that hid the wave, and some poses were
  edge-on. `npm run scene-check`, before and after:

  | Scene | Frame used | Song against silence | After a kick | Lightness | Energy | Flashes/s | Verdict |
  |---|---|---|---|---|---|---|---|
  | before | 65% | 3.5x | +14% | 28% | 0.76 | 0 | a kick adds 14% movement, wants 20% |
  | after | 80% | 4.0x | +27% | 26% | 0.73 | 0.5 | pass |

  - Cut: Breathe and Motion streaks (nobody could see them move; today's values
    are constants in the shader), Swell speed (the hit is a ring now) and Camera
    drift (folded into Camera range, now Camera movement). 14 controls became
    10, two of them advanced.
  - Beat swell became Kick ring, on the kick alone, under a new key, `kickRing`.
    Old looks are not converted and open as a different picture. The range ends
    at 1.7 because at 2 a fast song made it flash 3.5
    times a second.
  - Colour goes by height, so the music heats the picture by raising the waves.
    Wave height is wired to Level instead of a bass-and-mid mix of its own:
    on the bass, the whole sheet pumped with the kick and hid the ring.
  - The sheet is larger than the frame and has about sixteen times the dots.
    Sheet density still multiplies the same base lattice, and a value under the
    slider's low end draws as the low end. Its square root also sets
    the dots' share of the gap, or the middle of the slider looks all alike.
  - The light behind the far edge stands in for the row of far hills that was
    planned: the scene keeps to one sheet and one idea.
  - Flip counts instead of rolling dice; Transitions at 0 means never; no pose
    rests closer than `MIN_FACING` to edge-on; the cube and the tesseract fit in
    the frame, on a phone too, at the default Camera movement. In silence no
    flip and no journey begins, and the view wanders at
    half speed. The first view comes with the opened sheet, and the opening is
    twice as quick, so the first second is already a picture.
  - Auto weights were rescaled wherever a range changed.
  - Tried and taken out: a wave on the bass wire; Finish at 0.4, which lifted the
    blacks (it rests at 0.2); a shorter ring, which was no clearer; Wave speed at
    1, where the roll covered the kick (0.8).
  - `tools/tune-real.mjs ambience`, a 121 BPM song for 30 s, then silence,
    change in % of full scale per 100 ms, same machine and minute:

    | build | song med | song p95 | silence med | silence p95 | hits in silence |
    |---|---:|---:|---:|---:|---:|
    | before | 9.10 | 15.66 | 3.77 | 8.96 | 0 |
    | after | 9.79 | 17.06 | 3.23 | 4.82 | 0 |
  - Two blind judges, shown both versions unlabelled, chose the new look (83 %
    and 88 % sure); a third scored it 26 of 32 on the bar, against 21. What the
    old one did better, both said: its hits were easier to see across a room,
    and its silence was brighter; the new one fades to nearly black there.
  - After a review: the sheet is pressed down around the camera, so a loud wave
    can't swallow it; a drop is one flash and two weak echoes (it was four bright
    peaks in 0.65 s at Kick ring 1.7, now two); a shut silence gate counts as
    silence; the tube and the solids are drawn far to near; a ring's lift blends
    with the shape. `npm run scene-check` reads the same as the "after" row. The
    121 BPM song again, 20 s with that code: median 11.01, p95 16.62; silence 3.75
    and 6.08, no hits.

## Tuning notes

Premultiplied "over" blending needs colour and alpha scaled together for fog,
the row window and the pixel floor: scaling alpha alone leaves dark rings, and a
halo that doesn't reach zero at the quad edge shows as a faint box around each
dot. Dot size is a share of the lattice spacing, projected, between a pixel
floor and a share of the frame's height, so quality tiers
(`gridDimsForQuality`) and the governor's render scale can't blow the dots up or
lose them. A dot held up by the floor is dimmed to the light its true size would
give, or the far rows fuse into a bright band. Dots never grow past touching.
`SETTING_GROUPS` ordering (Form/Motion/Look/Camera/Post) is enforced
contiguous by `tests/settingGroups.test.ts`, same constraint noted in the
Kaleidoscope scene's record.

## Known issues and next steps

- It costs about twice the GPU time it did: 0.47 to 0.92 ms a frame at 1080p on
  an M1 Pro (`tools/gpu-bench.mjs`, five runs each, old and new in turn). The
  dots are the cost, measured while the whole was at 0.44 ms: 0.38 ms at Sheet
  density 3, 0.25 at 1.5, and nothing measurable for the background. Writing the
  position code out per frame state, so the compiler could lift the camera
  maths, saved nothing.
- The far slope of a fold shows through the near one, because the sheet is only
  dots. It reads as gauze; hiding it would need a depth pass.
- The gallery picture is still the old look: `npm run gallery-stills` at release.

## Materials

- Artifact: [Ambience Clip](https://claude.ai/artifact/YE9cjVLLo4A9PF1pFJ9XHq). Link only (not saved here).

## Resume here

`npm run dev`, then `/?audio=synthetic&bpm=120#/v/ambience`. `__viz.setParams`
ignores `settings` unless `scene` is also passed. If the dev tuning bus
re-applies `autoPin:true` shortly after load, apply `autoPin:false` a couple
of seconds after page load to keep a manual override from being overwritten.
Device-menu range inputs are found by `aria-label` matching the setting's
label. For another instanced-sprite scene, `ambience.ts`'s instanced-quad +
premultiplied-halo pattern is the one to start from.

## History

- `#80` (2026-09-04, merged) — Ambience added: a WMP-style dot-lattice sheet
  with formation journeys and 4D turns, built and tuned same-day through the
  comet-sunburst-then-removed sequence described above.
- 2026-10-24 (#682) — Bass and Treble hits also fire on the engine's band-level jumps; no code in this scene changed (see Decisions)
