# Liquid Chrome (`chrome`)

A mirror of liquid metal: tight ribbons wrap into eddies around one big smooth
dome, and between them the surface opens into calm pools. All of it reflects a
dark room with two slowly swinging lamps; the green and cyan are only their tint.
Loudness speeds the flow and raises the light, bass winds the ribbons around the
dome, a loud section splits the dome in two and pulls the view back, and a kick
sends a bright ripple out from it. Released.

## Where the code is

- `src/render/scenes/chrome.card.ts` — the scene's card, loaded with the page: id, name,
  `settings` (the `SETTINGS` array), the `gallery` record and `loadBody`. The body
  takes its id, name and settings from the card.
- `src/render/scenes/chrome.ts` — the body, loaded after first paint: one fragment shader on
  `createFullscreenScene`. Its header says how the picture is built.
  `cellField` is the ribbons' height field (a smoothed distance to orbiting
  cell points, warped by two `fbm` sites), `bandProfile` turns it into rounded
  ridges, the dome loop in `main` heaves one or two domes out of it, `swells`
  curves the whole surface, `lamp` is the room it mirrors.
  Every slope is analytic; `vnoise` says why.
- The JS side, tested in `tests/chrome.test.ts`: `chromeFlows` and
  `chromeSwells` (wrapped drift), `advanceChromePhase` (Flow times its
  loudness drive), `advanceLoud`, `lampLight` and `advanceBeat` (the light, and
  how much of it is the kicks'), `chromeLampTurns` (its swing), `chromeDomes` and
  `advanceSplit` (where the domes are),
  `advanceSwell` (the smoothed bass), `chromeTwist` (Swirl times that bass,
  limited) and `advanceRings` (the kicks' ripples).
- Shared systems: `noiseHash.ts` (`NOISE_HASH_GLSL` and `wrapFlow`; the
  shader never sees a growing phase, and the orbit angle is wrapped to one
  turn), the drives (`flow`, `swirl`, `spread`, and `shine` as a hit driver), and the
  room palette when Colour is Room.

## References

- "LoopVibe 4K – Green & Blue Liquid Waves in 4K (2 Hours) – (No Audio)",
  LoopVibe 4K, https://youtu.be/Qj80Mie5N0c — studied for its look and
  motion: a liquid-chrome contour surface. The 60–120 s stretch of the video
  was measured in the `/ref` bundle `liquid-waves-Qj80` (scan from 0 s of
  that cut, 40 s long). The video has no audio by design (title and
  description), so it gave no sync to study; the music mapping here is our
  own.

## Measurements

2026-10-21, reference (`liquid-waves-Qj80` and the scripts in
`chrome/scripts/`) beside ours (default settings, 1280×720):

| what | reference | ours |
|---|---|---|
| loop | one 16.667 s loop repeated for 2 h (frame correlation 0.999 at that lag) | no loop; it runs on |
| hard cuts | none in 40 s at 30 fps; colour change ≈ 0.018/frame (cut ≥ 0.2) | none |
| global drift / zoom / spin | ≈ 1 px/s, zoom ≈ 0, spin +0.7°/s | none by construction |
| frame correlation vs time | 0.48 at 0.5 s, 0.08 at 1 s | ≈ 0.33 per ≈ 0.35 s, 0.12 at ≈ 0.7 s (124 bpm synthetic; Rush adds speed) |
| palette share (centre crop, `palette_share.py`): dark / teal / green / bright | 0.06–0.08 / 0.48 / 0.22 / 0.21–0.24 | 0.06 / 0.44 / 0.35 / 0.15 |
| mean luminance | 0.36–0.38 | 0.35–0.38 |
| symmetry | none (rotational r 0.13, mirror r 0.20) | none |

`tools/tune-real.mjs chrome` on around-the-world, then silence (30 s from
4 s, change in % of full scale per 100 ms):

| source | change med | change p95 | hits/min | energy |
|---|---|---|---|---|
| song | 16.74 | 19.69 | 284 | 0.61 |
| silence | 6.49 | 7.34 | 0 | 0.00 |

The silence row's change is the boil the scene has by design.

## Decisions and pivots

- 2026-10-21: chosen by the owner as a new free scene, not a look for Ink,
  with my proposed mapping: loudness → flow speed (Rush, `anim.energy`),
  bass → swirl depth (Swirl, `anim.low`), hits → glint flash (Shine,
  `feature.onset` hit driver).
- 2026-10-21, sync hypotheses: none; the reference is silent. Its 21
  "transitions" and 5 "regimes" in the report are noise and phases of one
  loop, not structure.
- 2026-10-21: plain fbm contours were rejected. Their spacing bunches into
  dense stripes wherever the field is steep, while the reference's ribbons
  keep an even width. Contours of a smoothed distance to cell points
  (`cellField`) have that even width: rings around each point that merge
  into parallel stripes between points.
- 2026-10-21: lighting moved from "brightness by how square the surface
  faces" to a one-sided key light, so each ribbon has a lit flank and a
  teal one. That brought the teal share from 0.22 to the reference's
  ≈ 0.48 range.
- 2026-10-21: the first real-song run showed the Shine flash barely above
  the boil (p95 14.6 vs median 13.2), so a hit now also widens the glints
  (`flash` in FRAG). After that, p95 rose to 19.7 against a median of 16.7.
- 2026-10-24: Id, name, settings and gallery record moved to `src/render/scenes/chrome.card.ts`, so the scene's code loads after the page's first paint. Nothing visible changed. (#536)
- 2026-10-30, #804: Rush's drive on the flow speed moves with Level, which
  now reads audio v6's Loudness (the song's loudness on a fixed decibel
  scale), not the band mean.
  - tune-real on a real song (around-the-world) then silence, before →
    after: at full level change median 17.97 → 18.24, p95 21.32 → 21.38 on
    the song, median 6.5 → 6.53, p95 7.35 → 7.34 in silence; hits a minute
    410 → 432 on the song, 0 → 0 in silence; with the song 20 dB down change
    median 17.78 → 17.83, p95 21.1 → 21.12 on the song, median 6.51 → 6.51,
    p95 7.38 → 7.37 in silence; hits a minute 402 → 406 on the song, 0 → 0
    in silence.
- 2026-12-22 (#904), finished against the bar in `docs/scene-factory.md`. The frame
  was one even field of same-sized rings in flat green, and every hit
  brightened all of it at once.
  - Picture: calm pools beside tight ribbons, one big pool always circling the
    middle; a near-black room with two lamps in place of the green fill; a
    travelling ripple per kick in place of the whole-frame flash.
  - Controls, eight to seven. Rush is cut: it and Flow set one speed, so Flow
    now carries the loudness wire. Size is now Eddies, 0.2 to 1 (above that it
    was static). Lines ends at 14 (moire above), Flow at 1 (nothing new above),
    Swirl at 1.2 (shredded above) and hears smoothed bass. Shine is now Hit
    ripple, on the kick instead of any hit. Gloss goes from satin to mirror and
    is no longer brightness. Colour gains Silver.
  - Defaults: Eddies 0.4, Lines 8, Flow 0.4, Swirl 0.4, Gloss 0.7. At Eddies 0.4,
    Lines 5 left blobs instead of ribbons, 10 and 12 dulled the tight parts.
  - Fast check, before then after:

    | Frame used | Song against silence | After a kick | Lightness | Flashes/s |
    |---|---|---|---|---|
    | 100% | 2.4x | +9% | 57% | 4.5 |
    | 94% | 11.9x | +36% | 27% | 0 |

  - tune-real, a 121 bpm song then silence, 20 s from 4 s:
    change median 7.66 and p95 13.36 on the song, 0.66 and 0.75 in silence;
    111 kicks a minute on the song, none in silence.
  - Cost at 1920x1080 (`tools/gpu-bench.mjs`, seven alternating runs on a busy
    machine, so only roughly): median 4.0 ms before, 2.4 ms after, both ranging
    from about 2 to 7 ms. The first build was dearer; skipping the
    cell search inside pools, two warp octaves for three and no trigonometry
    per cell paid it back.
  - Light (2026-12-23): both blind judges found the silent picture nearly as busy
    as the loud one. The lamps now come up with Flow's loudness and rest at
    `LAMP_REST`; with no wire they stay fully lit.
  - Shown it again with those lamps, both judges chose the new look (93% and 97%
    sure); a third scored it 25 of 32 on the bar, against 7. Their one worry: in
    silence it may look black on a washed-out projector.
  - Finish rests at 0.5. Two blind judges didn't see it there and split at 0.9.
    It stays for its grain: without it a fifth of the smooth dark green lies in
    flat colour steps 12 pixels or wider, which a projector shows.
  - Tried and taken out: value-noise swells (their lattice showed as boxes in a
    bare mirror; sines replaced them); normals from `dFdx` (a 2x2 mesh in the
    reflections); a broad key lamp (flat mint patches in the pools); ripples
    that grow from a point (they moved most after the kick was over).
  - Review (2026-12-23): a wire stronger than full now levels off in Flow and
    Swirl (`FLOW_ROOM`, `TWIST_ROOM`). Typed or old values past a slider's end no
    longer invert the lamps (Gloss), fill the frame (Eddies 0) or shred the
    ribbons (Swirl; Lines with Eddies). Looks saved before this version are not
    converted: they open as a different picture.

- 2026-12-23 (#924), second round against the bar, built on the first (the entry above).
  Blind markers, twice, had given focus, depth, two things moving on their own,
  light swing, change after half a minute and another layout one point of two each.
  - Dome: the pool that circled the middle is now a raised dome of bare metal with
    a highlight always on it. The metal away from it is dimmer and out of focus.
  - Split, the one new control (`spread`, on the song's section): the dome parts
    into two, the view pulls back and the second colour spreads. With the wire out,
    0 is one dome and 1 is two facing ones, all song long. Eight controls now.
  - Light: the lamps are full only at full loudness, on a curve, and also widen
    slightly and fill the metal's body when loud. Each swings at its own pace.
  - Swirl: the bass winds the ribbons around the domes, where before it only
    shuffled the pattern. Hit ripple starts on the domes in turn, lasts longer and is
    brighter, and thins as it widens.
  - Ranges: Eddies 0.1 to 0.6 (was 0.2 to 1; from 0.75 up it was scribble), Lines 3
    to 10 (was 14), and the cap in FRAG is now on Eddies times Lines, so both at the
    top still show ribbons. Eddies rests at 0.25 (was 0.4). A saved look with a
    higher value than the new top is not converted.
  - Fast check, before then after:

    | Frame used | Song against silence | After a kick | Lightness | Energy | Flashes/s |
    |---|---|---|---|---|---|
    | 94% | 11.9x | +36% | 27% | 0.7 | 0 |
    | 94% | 13.7x | +42% | 29% | 0.71 | 0 |

    Lightness within a song now swings 7 to 12 points (6 to 7 before). The
    plan asked for 11 or more on every song; one of the six gets there. These
    windows are loud all through, so the lamps rarely get to sink.
  - tune-real, a 121 bpm song then silence, 20 s from 4 s: change median 7.25 and
    p95 14.91 on the song, 0.49 and 0.56 in silence; 114 kicks a minute on the
    song, no hit in silence.
  - Cost (`tools/gpu-bench.mjs`, alternating runs): at 1920x1080 median 2.06 ms before,
    2.09 ms after; at 3840x2160 8.15 and 8.35 ms. The build was dearer until
    `cellField` skipped cells too far off to matter and took the orbit's cosine
    and sine from JS.
  - Tried and taken out: a wider, flatter dome (0.44 screen heights) with the swells
    left on it, which lost its outline once split; lamps that took over a second to
    sink, which never sank between beats; a ripple bent by the swells, a narrower
    one, and one lit more by its own light than by the lamps (each weaker, or
    counted as a flash).

- 2026-12-23 (#924), third round, on the light and on another layout alone. Blind markers had
  given both nothing in the two rounds before.
  - Light: the lamps rest lower and, while kicks land, loudness lifts them only part
    of the way. The rest is the kick's (`advanceBeat`): up within its frame by its
    size times Hit ripple, down by e in `BEAT_FALL_SEC`, strongest near the domes.
    Without kicks, with Hit ripple at 0 or its wire out, loudness has nearly all of
    the light (`LAMP_ALONE`). No new control.
  - Layouts: the scene walks through `ARRANGEMENTS` by itself: one big dome off
    centre over a foot of ribbons, two small domes apart with tight ribbons, a few
    broad ribbons on a diagonal and no dome, then the same with the dome on the
    other side and the pair larger. One every 16 beats (9 s without a tempo), 3.5 s to
    pass, none in silence. Split says how far from `HOME` it goes, and 0 is always
    one dome. The song's section only leans on it (`SECTION_LEAN`): it stands near 1
    for the first 40 s of a song and then sinks for good on most, though they stay as
    loud, so on its own it held the domes parted and then together.
  - Ripple: only the side facing the big lamp is lit, so a strong kick is an arc on
    metal and no longer a lit rim around a black disc.
  - Fast check, before then after:

    | Frame used | Song against silence | After a kick | Light swings | Change in 10 s | Lightness | Energy | Flashes/s |
    |---|---|---|---|---|---|---|---|
    | 94% | 13.7x | +42% | 1.4x | 1.6 | 29% | 0.71 | 0 |
    | 84% | 22.7x | +66% | 1.9x | 4.2 | 25% | 0.65 | 0.5 |

  - tune-real, a 121 bpm song then silence, 20 s from 4 s: change median 5.46 and
    p95 14.63 on the song, 0.29 and 0.32 in silence; 111 kicks a minute on the
    song, no hit in silence.
  - Cost at 1920x1080 (`tools/gpu-bench.mjs`, medians of seven alternating runs on
    a GPU clocked down by other work, so only the comparison counts): 7.0 ms
    before; 6.7 with one dome, 6.7 and 6.9 with two, 5.9 with the broad ribbons.
  - Tried and taken out: fine grooves along the broad ribbons (they cut the
    highlights into zigzag combs); steeper broad ribbons (thin lines instead of
    round metal); a first arrangement equal to `HOME` (Split did nothing until the
    first passage).
  - The review: after a loud break the lamps stood at full, so the first kicks had no
    room to flare. Weak kicks took the light from loudness and gave none back. With
    Flow's wire out a silent room was brighter than a song (now `LAMP_UNPLUGGED`). And
    the gap kept between two flares let four into a second at a fast frame rate:
    `limitFlashes` (`src/render/flashLimit.ts`) watches the light itself instead.

## Tuning notes

- The two `lamp(...)` calls in FRAG set the look: a wider box gives flat pale
  patches in the pools, a narrower one thin streaks. `sky` is the green glow
  behind the big lamp; more of it reads as paint, not metal.
- `RING_START` and `RING_FADE_SEC` decide how sharply a kick lands. Much more light
  on the crest and the fast check counts flashes.
- The mask `m` sets how much of the frame is pool; on a dome, how far the ribbons
  run up its flank. The swells are calmed there, or they tear its highlight.
- The light's swing is the distance from `LAMP_LOUD` to the kick's flare: raise
  the first and the metal between kicks is no longer dark.
- `limitFlashes` holds down the fourth flare of a second: much of the frame flashing
  more often than three times can trigger seizures, and a 190 bpm song has more kicks
  than that.
- `ARRANGEMENTS` is drawn at Split's reach, about three quarters of the way from
  `HOME` by default, so its places lie further out than they look on screen. The
  kind of ribbons and the domes are not: half of the broad ribbons over half of the
  eddies is neither.
- `OPENS_AT` decides when the first passage comes after the scene is picked.
- `__viz.capture()` sheets (tune-real's `--sheet`) look flatter than
  `page.screenshot()`; judge the look from a screenshot.

## Known issues and next steps

- The reference's ribbons carry fine parallel grooves inside them; ours are
  smooth.
- The light swings at the low end of what finished scenes do. In a song without
  kicks it follows loudness, which hardly swings.
- The pop-out and a TV walk through the layouts on their own, so they may show
  another one than the laptop.
- In a passage between layouts the eddies fold into the broad ribbons for a second
  or two and neither layout reads.
- In silence the scene keeps the layout it is in, dim; it may look black on a
  washed-out projector.
- The new look waits for the owner's eye.

## Materials

- `chrome/liquid-waves-Qj80/`: our half of the `/ref` bundle (report,
  `audio.json`, `look.json`, `series.tsv`, and our default shot under
  `ours-chrome/`), saved with `tools/ref-keep.py`.
- `chrome/scripts/`: `loop_period.py` (loop length and drift of a VJ
  loop), `palette_share.py` (dark/teal/green/bright shares of a frame),
  `frame_corr.py` (frame-vs-frame correlation over a burst of shots).
- The reference video cut (60–120 s) is only in the local cache,
  `tools/.cache/refs/_downloads/Qj80Mie5N0c.mp4`, and the private archive.

## Resume here

- `npm run dev`, then `/?audio=synthetic&bpm=124#/v/chrome`.
- Fetching the reference: `ref-scan.py <url>` pulls the whole 2 h video.
  Cut a section instead with `yt-dlp -g` and `ffmpeg -ss … -t … -c copy`,
  then scan the file.
- Next: the owner's look at the three rounds (one on top of the other, from
  2026-12-22), then its stage.
- A `flow` setting already owns the `uFlow` uniform, which is why the
  drift array is `uDrift`.

## History

- #663 (2026-10-21): first version, built from the `/ref` measurements.
