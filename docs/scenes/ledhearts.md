# LED Hearts (`ledhearts`)

Released. Glowing hearts on a wall of round LEDs, zooming out
forever from a point that wanders: many small, dim, violet ones far off, a few big hot
pink ones near, which cover what is behind them, then empty from the middle to
a red rim and fade. Most hearts face the viewer and rock; a few keep turning,
narrowing and leaning violet but never thinning to a line. The music speeds the
zoom and lifts the light with its level. A kick throws the hearts outward, lights
them for a moment, makes the near ones beat and runs a heart-shaped ring of light
through the wall, a chord hit swings the hearts, and a drop sends a bigger wave of
light out. Over a song the field travels between a few giant hearts close by and a
deep, violet field of small ones. Layout can set the hearts in rings instead, or
let the song take turns.

## Where the code is

- `src/render/scenes/ledhearts/card.ts`: the card, loaded with the page.
  `SETTINGS` holds the dials, grouped Form / Motion / Look, and the `gallery`
  record; `loadBody` imports the body.
- `src/render/scenes/ledhearts/index.ts`: the scene module, the body, loaded
  after first paint. `extraUniforms` reads the three hit
  drivers, Level rush and Level brightness every frame, adds up the zoom
  (`zoomLog`) and the spin clock, and hands each layer's scale, seed and fades to the
  shader. `onInit` starts it all over on a mount.
- `src/render/scenes/ledhearts/motion.ts`: the pure part. `layerAt` turns the
  zoom into the layers (how they wrap and fade, in its header), `farthestLayer`
  says where the far-to-near order starts, `wrapSpin`
  keeps the spin clock small without a visible jump, `advanceTravel`, `nearOf` and
  `pointOf` are the two slow paths over a song, `advanceLayout` and `layoutIsOver`
  change the arrangement, `startRing` and
  `advanceRings` run the kick's rings, `decay` the envelopes, and `levelOff`
  holds a strong wire back.
- `src/render/scenes/ledhearts/glsl.ts`: `FRAG`. `layerLight` draws one
  lattice of hearts (`heart`, the 2×2 lookup, spin, light and colour by
  depth); `main` lays the layers far to near and adds the kick's ring and the
  drop's wave. It samples them at each LED's centre for the dots and at the pixel
  for the haze.
- `tests/ledheartsMotion.test.ts`: no pop at a layer wrap, a new seed per
  wrap, the layer spacing, seed range, the spin wrap, rings that outlive the
  next hit, a strong wire levelling off, the travel and its stop in silence, and
  the change of layout.
- Plugs into: the drive engine (`src/render/drives.ts`; Kick, Spin
  and Drop wave are hit drivers, so `tests/hitDrivers.test.ts` covers them),
  and `src/render/noiseHash.ts` (`hash2Cell` on integer cells, with the
  layer seed wrapped in `motion.ts`).

## References

"Flying Black and Purple Y2k Neon LED Lights Heart Background || 1 Hour
Looped HD" by the YouTube channel Gradient and Colour,
https://youtu.be/-TaRL--y9Xc, studied 2026-10-21 at 30–60 s with `/ref` as
bundle `-TaRL--y9Xc` (kept here as `yt-TaRL--y9Xc`, see Materials). Studied
as inspiration for the look: the LED dot wall, the heart field, the flat
zoom, the spin, the fading near hearts. The scene is an independent design,
and the video's audio is silent, so every reaction is ours. The media stays
in the local cache and the private archive and never enters this repo.

## Measurements

Dated 2026-10-21. The scan's lit-object numbers count single LED dots on
this picture (thousands of tiny "blobs", a flat size law, flow near 0), so
the heart numbers come from the purpose-built `hearts.py` and `chains.py`
(Materials), at 60 fps full resolution.

Reference:

- Audio silent (−91 dB flat). The video is an exact 6.000 s loop: frame 360
  differs from frame 0 by 1.76 against a 32.7 median.
- No hard cuts at 30 fps. The scan's 20 "transitions" fall off the beat with
  no onset, four per loop: near hearts fading. A timer.
- LED grid fixed to the screen: pitch 6.67 px at 720 px tall (108 rows);
  lit dots fill 31% of a lit heart (a round dot of 0.63 pitch); gap 0.25 vs
  dot 0.76; glow e-fold 12–14 px.
- Hearts: about 59 per frame; size in half-heights p10 0.07, p50 0.16,
  p90 0.44, largest about 1.0. Bigger is brighter (0.20 → 0.31) and softer.
- Colour: magenta about 304° for nearly all lit area, rose about 9%, violet
  on edge-on hearts; ground `#0f030e`.
- Motion: a flat zoom out from the centre, radial speed / r ≈ 0.30/s for
  every size band (the scan: +0.335 log-scale/s); no global rotation.
  Hearts turn about their vertical axis, mostly near face-on (width / height
  0.82–0.97).

Reference vs ours, at the same moments (`ref-shoot`, silent, the
`tools/.cache/refs/<bundle>/` compare plus a blur-and-label pass on both at
960×540), final pass:

| | ref | ours |
|---|---|---|
| mean brightness | 0.158 | 0.146 |
| p95 brightness | 0.505 | 0.480 |
| lit share | 0.345 | 0.342 |
| dark share | 0.25 | 0.29 |
| dot contrast | 0.36 | 0.43 |
| heart size p50 / p90 (half-heights) | 0.146 / 0.51 | 0.139 / 0.43 |
| hearts per frame | 53 | 71 |
| zoom (log-scale/s, at rest) | 0.30–0.335 | 0.32 (`BASE_ZOOM`) |

`tools/tune-real.mjs` (Levitating, then silence; 30 s from 4 s):

| source | change med | change p95 | hits/min | energy |
|---|---|---|---|---|
| song | 19.57 | 23.14 | 352 | 0.66 |
| silence | 7.92 | 9.19 | 0 | 0.00 |

Song p95 is 2.5× silence; the silence row is the zoom and spin the scene
has by design.

## Decisions and pivots

- 2026-10-21, sync hypotheses from the silent reference: zoom, spin and the
  near-heart fades run on a timer (no onset under any transition), and
  nothing cuts. So there was nothing to copy for sync; the owner accepted the proposed
  reactions: zoom speed rides the level, a kick pushes the zoom, hits spin
  the hearts, the level lifts the glow, a drop sends a wave out.
- 2026-10-21, drawn as a field of light sampled through a screen-fixed LED
  grid rather than hearts built from dots: the reference's dots stay put
  while hearts slide under them.
- 2026-10-21, a flat zoom of stacked lattices (`motion.ts`), not a 3D fly-
  through: the reference's radial speed per distance is the same for small
  and big hearts, which parallax would not give.
- 2026-10-21, first comparison had no black (dark share 0.02 vs 0.25), too
  many hearts, and every heart spinning (long violet streaks). Fixed by a
  darker ground, fewer hearts, softer edges with a brighter centre, and
  making most hearts rock while only a share (`SPIN_SHARE`) turn fully.
- 2026-10-24: Id, name, settings and gallery record moved to `src/render/scenes/ledhearts/card.ts`, so the scene's code loads after the page's first paint. Nothing visible changed. (#536)
- 2026-10-24 (#682) — The Bass and Treble lanes also fire on jumps in the
  audio engine's band levels (`src/render/bandEnergy.ts`). No code in this
  scene changed. Since #677 they had fired only on the hits the engine named
  kicks and hats: on Billie Jean about half the old lanes' Bass hits and a
  fifteenth of their Treble hits. `tools/tune-real.mjs ledhearts` on Billie Jean,
  30 s from 4 s, change in % of full scale per 100 ms:

  | build | song med | song p95 | silence med | silence p95 |
  |---|---:|---:|---:|---:|
  | before #677 | 19.32 | 22.83 | 7.99 | 9.24 |
  | #683 | 15.62 | 21.41 | 7.99 | 9.23 |
  | #682 | 19.17 | 22.83 | 7.95 | 9.27 |

  Back to the old lanes' motion. No hit fired on silence.
- 2026-10-30, #802: Push moved from the bass hit to the Kick and Spin from
  the mid hit to the Chord.
  - tune-real on a real song (around-the-world) then silence, main → this
    change: song change median 17.87 → 16.57, p95 21.61 → 21.26; silence
    median 7.97 → 7.95, p95 9.19 → 9.21; hits a minute on the song 426 →
    416, in silence 0 → 0; main's bass / mid / treble lanes 142 / 138 /
    242 a minute against kick / clap / hats / chord 106 / 48 / 282 / 124.
- 2026-10-30, #803: the scene's drop reaction now fires when audio v6's
  drop level crosses its mark (`DROP_MARK`, `src/render/animClock.ts`), not
  on the Section trend's old drop detector.
  - tune-real on a real song (around-the-world, 60 s) then silence, the
    commit before → this change, one run each: song change median
    16.18 → 16.33, p95 21.45 → 21.91; silence median
    8.00 → 8.01, p95 9.24 → 9.20; hits a minute on the song
    358 → 365, in silence 0 → 0; drops a minute on the song
    0 → 2, in silence 0 → 0.
- 2026-10-30, #804: Level rush's drive on the zoom speed moves with Level,
  which now reads audio v6's Loudness (the song's loudness on a fixed
  decibel scale), not the band mean.
  - tune-real on a real song (around-the-world) then silence, before →
    after: at full level change median 16.7 → 18.32, p95 22.01 → 23.89 on
    the song, median 7.96 → 7.93, p95 9.3 → 9.16 in silence; hits a minute
    406 → 412 on the song, 0 → 0 in silence; with the song 20 dB down change
    median 16.88 → 16.31, p95 21.71 → 21.52 on the song, median 7.95 → 7.93,
    p95 9.19 → 9.22 in silence; hits a minute 392 → 402 on the song, 0 → 0
    in silence.
- 2026-11-04, the owner: "I just don't like current LED hearts at all … why
  can't it be the same as the original but without the lines." Three things
  read as lines. The old heart (a diamond with two discs) had a distance
  field that was wrong outside the shape, so every heart's haze trailed a
  point below its tip. Haze and soft edges reached past what the lattice's
  2×2 lookup reads, so the lookup's cell edges cut them off in straight
  seams. A heart turning edge-on became a one-LED violet streak; the
  reference has these too, but the owner wants them gone. Now
  the heart is each lobe disc joined to a small tip disc along their
  tangents, with an exact distance field and only the tip rounded (rounding
  the whole outline filled the cleft, and small hearts read as blobs). Every
  heart's light fades out by `LOOKUP_REACH`. A turning heart stops at
  `MIN_WIDTH`. `EDGE` went under one LED, so a heart a few LEDs tall keeps
  its cleft and tip. `tools/tune-real.mjs ledhearts` on Levitating, 30 s
  from 4 s, change in % of full scale per 100 ms:

  | build | song med | song p95 | silence med | silence p95 |
  |---|---:|---:|---:|---:|
  | before (main) | 14.81 | 22.89 | 7.96 | 9.19 |
  | true heart | 16.09 | 23.10 | 8.19 | 9.49 |

  Reactions unchanged; no hit fired on silence.
- 2026-11-06, the owner: "make them less blurry. lets mb try to expose blur to
  signals." A new Blur setting sets edge softness, how far the haze reaches and
  how soft near hearts get, all from one value. Its default sits low, so the
  picture is now well sharper than the reference on purpose. Blur starts with
  nothing plugged in, because the music should not soften a picture the owner
  asked to sharpen until someone wires it; a wire lifts the slider toward full
  blur. `tools/tune-real.mjs ledhearts` on Levitating, 30 s from 4 s, no wire,
  change in % of full scale per 100 ms:

  | source | change med | change p95 | hits/min | energy |
  |---|---:|---:|---:|---:|
  | song | 18.85 | 24.12 | 316 | 0.66 |
  | silence | 8.46 | 9.74 | 0 | 0.00 |

  The same song with Blur wired, 20 s from 4 s, reading the picture's edge
  contrast each frame (a 160×90 copy's mean neighbour difference, higher is
  sharper, one run each; it counts LED dots too, so it moves less than the
  eye sees):

  | wire | song p5 | song med | song p95 | silence med |
  |---|---:|---:|---:|---:|
  | none | 29.46 | 32.25 | 35.92 | 25.47 |
  | Kick hit | 27.83 | 30.51 | 33.93 | 25.49 |
  | Level | 27.08 | 28.99 | 30.89 | 25.48 |

  Silence does not move with a wire in. At full wire weight Kick hit pumps from
  sharp to fully soft on each kick; Level sits soft on a loud song, so it wants
  a lower weight.

- 2026-12-23 (#908), the scene finished against the bar in `docs/scene-factory.md`, on
  the owner's word of 2026-12-22 about every scene: delete the controls that do
  nothing, repair the ranges, bring the defaults up.
  - What was wrong: near and far differed only in size, all one pink, and the
    biggest hearts were dim maroon behind the small ones, since overlapping
    light took the brighter value. A kick could hardly be seen.
  - Depth: far hearts are dim and violet, near ones hot pink with a white
    middle. Layers are drawn far to near and a near heart covers what is behind
    it, with a little shade past its outline (`SHADE`). They stay hot longer
    (`FADE_OUT`) and grow bigger (`LAYER_STEP`) before they fade.
  - Kick: a ring of light runs out to the edge of a 16:9 wall, dimming on the
    way, and the near hearts beat (`BEAT_SWELL`, held under `LOOKUP_REACH` by
    the test). `RINGS` can be out at once; when hits come too fast for that, the
    dimmest gives way. The ring also wakes
    the unlit LEDs it crosses, dots only: there are too few hearts to draw a
    circle by themselves, and the gaps stay black. The drop's wave does the same.
  - Controls, 12 to 9 in plain view and 2 advanced. Spin and Hit spin are one
    Spin (key `turning`; a saved `spin` or `flip` is dropped), and a hit now widens the rock.
    Level glow is Level brightness: silence is dim, every step shows. Haze is LED
    glow and moves light from the dots to the gaps. Kick push is Kick. Hearts,
    Zoom speed, Level rush, LED rows and Blur lost the part of their range that
    was mush or changed nothing. Level rush now adds to Zoom speed instead of
    multiplying it, so it works at Zoom speed 0.
  - Defaults: Hearts 0.3 to 0.2, Drop wave 1 to 1.4.
  - Tried and taken out: Finish at 0.3 and 0.5 (paler pink, light in the gaps
    between LEDs, no gain); a Level brightness that pivots on a middling level
    (the slider did nothing on a steady song); a kick ring that lit only the
    hearts (it didn't read as a ring); a long tail behind the ring (a filled disc).
  - The fast check:

    | | Frame used | Song against silence | After a kick | Lightness | Energy | Flashes/s | Verdict |
    |---|---|---|---|---|---|---|---|
    | before | 97% | 2.3x | +11% | 27% | 0.82 | 0 | a kick adds 11% movement, wants 20% |
    | after | 80% | 4.9x | +22% | 20% | 0.69 | 0 | pass |

  - Two blind judges, shown both versions unlabelled, chose the new look (82 %
    and 90 % sure); a third scored it 24 of 32 on the bar, against 17, short
    only of a second form. What the old one did better: it was fuller and
    brighter, had more red and violet, and stayed bright in silence.
  - `tools/tune-real.mjs` on a real song at 121 BPM, then silence, 40 s from 4 s,
    change in % of full scale per 100 ms (run before the drop's hearts were
    kept pinker and LED glow was changed off its default):

    | build | song med | song p95 | silence med | silence p95 | hits/min | drops/min |
    |---|---:|---:|---:|---:|---:|---:|
    | before | 18.25 | 23.86 | 8.44 | 9.81 | 419 | 2 |
    | after | 15.67 | 23.05 | 2.87 | 3.58 | 395 | 2 |

    No hit fired on silence. Two real drops were seen in the captures; one was
    looked at frame by frame from start to end.
  - The review: a kick no longer cuts off the ring before it; strong wires on Level
    brightness and Level rush level off; the LEDs' white bulbs are evener on small
    tiles; LED glow and Blur past the slider no longer turn inside out. New keys
    `levelRush`, `turning`, `levelLight`; a look saved before may open as a different
    picture. Fast check unchanged.
    The 121 BPM song again, 20 s with that code: median 14.92, p95 24.01, 429 hits a
    minute; silence 2.59, 3.15 and none. One frame at 1920x1080 takes 7.0 ms, 7.7
    before the round (`tools/gpu-bench.mjs`, five runs each, old and new in turn).

- 2026-12-23 (#926), second round. Blind agents had called a whole song one field of flat
  pink hearts: nothing new after half a minute, no other layout, a light that
  stands still.
  - Travel: two slow paths, moved on by beats (by time without a tempo) and still
    in silence. One goes between a few giant hearts and a thick flock of violet ones,
    fullest at a size that still reads as hearts (`denseOf`), with the near ones
    pink all the way; the Hearts slider is its middle.
    The other moves the point the zoom comes out of. Hearts keep their place and
    stream away from where the point is now, because moving whole layers with it
    slides the wall sideways. A heart comes and goes by light (`COMES_IN`). A break
    draws the field deeper. No control of its own.
  - A break is the kicks stopping: none for `KICKS_GONE_SEC` in a song that had them.
    Two earlier rules read Section and failed. A low Section came after a minute of
    most songs and stayed, though they were as loud. A fall of it below where it had
    just stood missed the breaks: of 29 in 13 whole songs, as an analysis of the
    finished files marks them, it noticed 1. The kicks stopping noticed 21, and leans
    hardly at all in the steady parts (0.05 of 1 on average).
  - Light: a kick lights the hearts and their glow at once and falls within
    `LIGHT_TAU_SEC`, near hearts most, and the rest went down to make room; the
    farthest keep more of it (`REST_FAR`). It is on the Kick wire; Level brightness
    sets how strong it is on a loud song. Without kicks, with Kick at 0 or its wire
    out, the level lights the wall alone, as before this round.
  - Blind judges sent it back twice. First: silence nearly died, giants were cut off
    by the frame, and between two kicks many frames were dim. So the giants grow
    less, the point stays nearer the middle, both ends keep hearts of every size, and
    the resting light went up again. Then: a kick blew the near hearts into one mass,
    and the deep end was specks. So a kick throws less haze, and the deep end is the
    flock. The kick's ring also got brighter, slower and thinner: they had missed it.
    Since then both chose the new picture in each of three rounds, 60 to 72 sure; what
    they still hold against it is the crowd of small hearts at the deep end.
  - Near hearts are lit from the upper left, with a glint that slides as they turn.
  - The kick's ring and the drop's wave are hearts (`heartR`).
  - Layout: Scatter, Rings, or Song, which takes turns by bars and on a drop. Scatter
    is the default because the owner asked for the original, which has nothing else;
    whether to open on Song is theirs to say.
  - Spin now sets how many hearts turn and how far the rest rock. Blur puts the near
    hearts out of focus and keeps the small ones sharp. LED rows run 30 to 116
    (40 to 130 before): the top end was blotchy, a saved 130 opens as 116.
  - Tried and taken out: a faster pair of paths (64 and 44 beats, 72 and 50), which
    changed less in ten seconds; a Level brightness that moved mostly the resting
    light, whose upper half then did nothing; near rings hanging back all the way,
    which piled up on one side.
  - The review also found that picking Song changed the arrangement at once, that a
    drop did so only through Drop wave's wire, that a weak kick put out the light of
    a strong one right after it, that the field ran back when the music stopped, and
    that at a high Spin a chord turned the rocking hearts violet. All fixed. The
    kick's ring adds no flash even with a kick every 0.2 s. A steady 172 to 180 BPM
    lost some of its lights to the rounding of frames; it keeps them now. A last look
    found that breaks went unnoticed (above), that weak kicks kept the level from
    lighting the wall while they gave none back, and that the gap kept between two
    lights let four into a second at a fast frame rate. `limitFlashes`
    (`src/render/flashLimit.ts`) watches the light itself instead, and a kick it holds
    down starts no ring and no beat of the near hearts either.
  - The fast check:

    | | Frame used | Song against silence | After a kick | Light swings | Change in 10 s | Lightness | Energy | Flashes/s | Verdict |
    |---|---|---|---|---|---|---|---|---|---|
    | before | 80% | 4.9x | +22% | 1.3x | 2.0 | 20% | 0.69 | 0.5 | pass |
    | after | 78% | 4.9x | +49% | 2.0x | 3.4 | 21% | 0.73 | 1 | pass |
    | after, Layout on Song | 78% | 4.9x | +49% | 2.0x | 4.1 | 21% | 0.73 | 1 | pass |
    | after, Layout on Rings | 96% | 4.5x | +35% | 2.0x | 2.6 | 29% | 0.84 | 3 | pass |

    It calls Song and Scatter the same: its five seconds end before Song's first change.
  - A frame at 1920x1080 takes 3.7 ms, 4.4 before (`tools/gpu-bench.mjs`, the middle
    of five runs each, old and new in turn), and 5.0 with Rings on screen. The first
    build was well over a fifth dearer; it was earned back by drawing near to far,
    leaving out hearts that can't show at a point and dots in the gaps, and keeping
    Rings out of the scatter's path (`field`). Rings took 7.5 until a heart was
    hashed only where it shows; the picture is the same pixel for pixel.
  - `tools/tune-real.mjs` on a real song at 121 BPM, then silence, 20 s from 4 s,
    change in % of full scale per 100 ms:

    | source | change med | change p95 | hits/min | kicks/min |
    |---|---:|---:|---:|---:|
    | song | 19.31 | 29.57 | 441 | 102 |
    | silence | 2.61 | 3.45 | 0 | 0 |

## Tuning notes

- Hearts, LED glow and the ground decide the dark share, half of the look: check
  it when changing any of them. Blur is sharper than the reference's glow at its
  default, on the owner's ask.
- The kick's ring has to be gone quickly (`RING_TAU_SEC`): the fast check
  compares the first moment after a kick with the moment after that, and a
  lingering ring also reads as a filled disc.
- Near hearts sit close to the tone curve's top. Light added to them flattens to
  pastel, so the ring and the drop's wave give them less than the far ones.
- The light swings only if the wall is dim between two kicks. More resting
  light (`LEVEL_QUIET`, `LEVEL_SWING`) takes the swing away faster than more kick
  light brings it back.
- Flashes: a kick at the near end lights the most of the wall. `limitFlashes` lets
  three a second through and holds down the fourth. Check the flashes a second when
  raising `KICK_LIGHT` or `NEAR_GROW`, on a phone's frame too; Rings have
  `RINGS_LIGHT` for it.
- Spin is wired to the Chord hit so it alternates with the kick instead of
  landing on the same beat.

## Known issues and next steps

- Open for the owner: should one large heart stay in the middle and beat with the
  kick, the others streaming out from behind it? Not built. The reference has no
  centre heart.
- Open for the owner: should Layout open on Song? With it, about half of a song shows
  rings, which the original doesn't have.
- The travel has no control: nobody can hold the field at one end.
- With both Hearts and Kick at the top, the glow between two ring hearts has a soft
  dark spoke in it.
- Only one drop wave runs at a time: with Drop wave wired to a fast hit, each
  hit starts it over from the centre.
- No auto weight tables yet: every setting is manual.

## Materials

- `ledhearts/yt-TaRL--y9Xc/`: our half of the `/ref` bundle, saved with
  `tools/ref-keep.py` — `report.md`, `audio.json`, `series.tsv`, our shots
  (`ours-ledhearts/`), and `hearts-measured.md` with the scripts behind it
  (`hearts.py`, `chains.py`; run on frames pulled with ffmpeg). The scan's
  `look.json` was left out: 6 MB of single-LED detections that describe the
  dots, not the hearts.
- The reference media (video, frames, bursts, sheets, comparison images):
  the local cache `tools/.cache/refs/-TaRL--y9Xc/` and the private archive
  (`tools/ref-archive.py`), never this repo.

## Resume here

- `node tools/scene-check.mjs ledhearts --pages 1`, then look at `moments.jpg`; `--stills 13.6,13.9,14.2` is a drop, `--stills 12.12,12.18,12.24,12.3` a kick's ring. `--set layout=0` is Song, `--set layout=2` Rings.
- `npm run dev`, then `https://localhost:<port>/?audio=synthetic&bpm=120#/v/ledhearts`.
- Compare: `node tools/ref-shoot.mjs tools/.cache/refs/-TaRL--y9Xc --scene ledhearts --port <port> --max-beats 6`.
- Real audio: `node tools/tune-real.mjs ledhearts --wav tools/.cache/tempo-tracks/levitating/audio.wav --port <port>`.
- Gotchas: Homebrew ffmpeg needs `DYLD_LIBRARY_PATH` pointed at the old x265
  keg, and yt-dlp left the streams unmerged (join them with `ffmpeg -c copy`).
  The bundle name starts with `-`, so pass `--` before it to `ref-keep.py`.

## History

- #654: first pass (draft).
- 2026-10-24 (#682) — Bass and Treble hits also fire on the engine's band-level jumps; no code in this scene changed (see Decisions)
- 2026-11-04 — a true heart shape; no haze seams, tip stems or edge-on streaks (see Decisions)
- 2026-11-06 — sharper by default; a Blur setting that takes wires (see Decisions)
- 2026-12-23 — lit by depth, a kick ring through the wall, 9 controls and 2 advanced (see Decisions)
- 2026-12-23 — second round: the field travels over a song, a kick lights the hearts, Layout with rings (see Decisions)
