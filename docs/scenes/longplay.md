# Long Play (`longplay`)

One long scene made of many "views", after a VJ set: each view is a looped
neon look on black (a lit square tunnel, a metal gear in an eight-sided shaft, a
night sea, …), and Auto change mixes from one to the next every Hold on a
phrase start. Hits launch squares, rings or bands of light toward the viewer
and flash the picture; a glitch layer dips parts of it dark on its own timer.
Some views are Pro content and locked outside a dev build. Released.

## Where the code is

- `src/render/scenes/longplay/card.ts` — the scene's card, loaded with the page: id,
  name, `VIEW_CHIPS` (the view list, in tour order, with each view's `pro` flag),
  `LONGPLAY_SETTINGS`, the `gallery` record and `loadBody`. The body spreads the card,
  so the registered settings are the body's own objects.
- `src/render/scenes/longplay/index.ts` — the body: the rest of the scene, loaded after
  first paint. `VIEWS` (each card chip with its shader), the per-frame shared state (launch pool, phrase count, flicker mask, strobe),
  and the render that draws one child program per view and blends the next
  one over it during a mix. The header has the sync mapping.
- `src/render/scenes/longplay/tour.ts` — which view shows and when it mixes:
  a pure state machine (`stepTour`, `nextOpenView`, `mixWeight`).
- `src/render/scenes/longplay/launches.ts` — what each hit sends out: how far it
  has flown, and its share of the light (only the newest runs at full).
- `src/render/scenes/longplay/glsl.ts` — what every view shares: the uniforms
  index.ts uploads, `stroke`/`glow`/`halo` in pixels of a 1080-line frame, `layerOn`
  for the flicker mask, `flashHit` (Flash's reading, levelling off on a strong wire),
  `phrasePick` (a value per phrase, gliding), `inFrame`, `fbm`, and `viewFragBody`, which wraps a view in a `main()` applying
  the onset flash and strobe by the view's own `FLASH_W`/`STROBE_W`.
- `src/render/scenes/longplay/views/*.ts` — one file per view, each exporting
  `vec3 viewColor(vec2 p)` in half-height units, with its measured numbers in
  its header.
- `src/render/pro.ts` — the one Pro switch (`proUnlocked`,
  `setProUnlocked`); `SceneSetting.proOptions` and `isProLocked` in
  `src/render/sceneSettings.ts` are the lock, and `createPickerRow`'s
  `pro`/`locked` (`src/ui/controlsKit.ts`) draw it.
- `tests/longplay.test.ts` — the tour, the launches' light and the Pro lock.
- Drives: Launch and Flash both default to the onset (`feature.onset`).

## References

- **Altum, "Techno Mix (2022) with 4K Visuals ft. Emily Compton [Altum
  006]"** — https://youtu.be/kMJVNerOtRI, a 90-minute techno set with
  continuous VJ visuals (no uploader chapters). Studied as inspiration for the
  idea of one long scene of many looped views, and measured for each view's
  geometry, palette, stroke and timing. The filmed-footage views (crowd
  silhouettes, a robot face, statues) and the channel's logo were not used.
  Bundles, one per window, in `tools/.cache/refs/`:
  - `alt-tunnel` 6:20 +40 s — the red square tunnel (Tunnel);
  - `alt-hud` 74:30 +40 s and `alt-hudblue` 84:00 — the reactor HUD (Reactor);
  - `alt-ocean` 36:30 — the edge-lit sea (Ocean);
  - `alt-bloom` 32:05 — the red-core paint bloom (Bloom);
  - `alt-ink` 9:20, `alt-wings` 35:00, `alt-terrain` 41:20, `alt-kaleido`
    44:00, `alt-chip` 51:10, `alt-circuit` 54:30, `alt-earth` 57:20,
    `alt-rings` 62:00 — candidate Pro views, measured but not built yet;
  - `alt-x-kaleido` 43:20 +50 s — across a view change (terrain → kaleido).
  A 15-second contact survey of the whole set and a whole-set cadence
  measurement (`scripts/survey.py`, `scripts/cadence.py`) chose the windows.

## Measurements

2026-10-03, `/ref` on kMJVNerOtRI (reference at 129.2 bpm throughout):

- **View changes vs track changes (whole set, `cadence.py`)**: 30 picture
  regime changes vs 40 audio novelty peaks; median distance from a view
  change to the nearest track change 43.5 s, chance 34 s; within 20 s: 9/30,
  chance 31%. Views hold 1.5–10 min.
- **View change shape (`alt-x-kaleido`)**: a mix over ~4–8 s, not a cut.
- **Phrase starts**: brightness / colour / zoom speed react most at rank-16
  beats in 9 of 14 windows (z +0.26 … +1.51).
- **Tunnel (`alt-tunnel`)**: red 0° 96–100%, black ground; strokes 6.7 px,
  glow e-fold 1.5–8.9 px; squares at r 0.17/0.47/0.75–0.84; zoom-in +1.908
  log/s; 60 hard cuts in 40 s, holds 67–5533 ms (median 300); strobe every
  0.96 beat; brightness flashes on onsets z +0.40; reference frames at −80 ms
  and +160 ms around a beat are black. Ours: onset within 60 ms of 90% of
  theirs, tempo ×1 95%.
- **Reactor (`alt-hud`)**: red 0° / rose 330°; 8-fold 0.70–0.80; rings at
  r 0.19/0.42/0.75/0.95; strokes 1.9 px (2.8 px outer); 95 hard cuts in 40 s
  (median hold 67 ms); brightness flashes on onsets z +0.32 within a frame.
  Ours: onset 89%, tempo ×1 73%.
- **Ocean (`alt-ocean`)**: blue 240° 71–81%, violet, azure; strokes 1.9 px,
  glow e-fold 2.1–2.4 px; 533 of 580 lit objects bars; 2-fold 0.74–0.87;
  flow 0.07 half-heights/s, mixed; no hard cuts, no onset flash; zoom speed
  z +0.88 and colour z +1.35 at phrase starts. Ours: onset 99%, tempo ×1 98%.
- **Bloom (`alt-bloom`)**: magenta 300° / rose 330° with a red core; strokes
  1.9 and 6.7 px; glow e-fold ~12 px; 63 hard cuts in 40 s (median 333 ms);
  activity flashes on onsets z +0.47; paint ring grows centre → edge in ~5 s
  (slit-scan). Ours: onset 88%, tempo ×1 82%.
- **Wings (`alt-wings`)**: magenta 300° 76–90% / violet 270°; a mirrored
  mass like two wings or a ribcage (2-fold 0.96–0.99), ≈1 100–1 800 lit
  objects, mostly short vertical bars and dots; glow e-fold 12–30 px; no
  hard cuts, no onset flash; brightness and colour change at phrase starts
  (z +0.47, +0.80); zoom mixed, averaging near zero (|zoom| 0.08 log/s).
  Full frame, close up (2026-10-05): the "dots" are moiré of parallel wires
  2–3 px apart that bunch into bright fibres — a wire mesh, not points.
  Colour by brightness band (max channel, `framestats.py`): dim
  (0.08, 0.02, 0.10), mid (0.20, 0.10, 0.22), bright (0.35, 0.24, 0.37) up
  to pink-white (0.77, 0.66, 0.79); mean max channel 0.13–0.19; fine detail
  runs vertical (x/y gradient ratio 1.25–1.31). The composition swings
  between phrases: full wings, small wings high up, the centre column
  alone on black. Ours (2026-10-05, synthetic 129 bpm): mean 0.12–0.15,
  mid (0.18, 0.07, 0.21), x/y 1.7. Ours: onset 94%, tempo ×4/3.
- **Circuit (`alt-circuit`)**: blue 240° 86–99% (azure and cyan in its
  brightest stretch); 729–864 bars of ≈900–1 200 objects; 2-fold
  0.92–0.98; strokes 1.9 px, glow e-fold 9–11 px (halo/core only 0.05 at
  4 px); slow mixed drift 0.06–0.09 half-heights/s; no hard cuts; activity
  follows the high band (r +0.36), brightness too (r +0.27); zoom
  direction reverses on bar/phrase starts. Full frame (2026-10-05): it is
  filmed footage — a sports ground seen from above (a court with dashed
  markings, seat stands, a car park) through an edge filter and horizontal
  streaking. Frame statistics: almost half the pixels above 0.7, saturated
  blue (0.10, 0.09, 0.88); max-channel mean 0.55–0.59; detail runs
  horizontal (x/y 0.43–0.45). Ours (2026-10-05): mean 0.55, 38% above 0.7,
  x/y 0.2. Ours: onset 95%, tempo ×1 86%.
- **Chip (`alt-chip`)**: a CPU-die square tunnel — nested squares with
  pins round a white-hot core, red/rose/magenta in the bright phase (8-fold
  0.91, glow ≈30 px), small shapes on black between. Zooms in +1.6 log/s,
  118 hard cuts in 40 s (median hold 67 ms); brightness and colour jump at
  phrase starts (z +1.51, +1.06); no onset flash. The measured −97°/s
  rotation is 4-fold aliasing — every frame is square to the screen.
  Bright-phase frame: max-channel mean 0.27–0.47, 23–43% above 0.7, 34–59%
  near-black. At the same beats (`ref-shoot`, 2026-10-05) most frames show
  the chip small to middling, warm (red, pink, white) far more often than
  blue, with a bracket under it and red-and-yellow posts either side; the
  full red corridor shows in 2 of 12 beats, and many frames are black.
  Ours: onset 90%, tempo ×1 100%.
- **Views not built yet** — what each measured as, and how to build it.
  "Seen" means its `look.png` was checked by eye; the others have only
  their numbers and a 15-second survey thumbnail, so open their
  `look.png` (and `slitscan.png` if motion matters) before designing —
  Circuit's numbers read as a circuit board until the full frame showed a
  filmed sports ground.
  Every one is mirrored left/right unless noted, strokes ≈1.9 px, near-black
  ground.
  - **Acid** (`alt-rings`, seen): concentric neon rings (green 120–150°,
    magenta, blue, cyan) under a full-screen grid of scrolling digits with
    horizontal scanlines; a posterised white blob at the centre; 2-fold
    0.99. No hard cuts, no onset flash, nothing tracks a band. Build: thick
    concentric bands with a hue per band, a text-grid layer of digit glyphs
    (look for an existing glyph helper in the public scenes first), scanline mask. Our onsets fired 3× the reference's here and
    tempo locked only 20% — keep it timer-driven.
  - **Marble** (`alt-terrain`): azure 210° / cyan / spring-green 150°,
    with blue/violet; a colourful edge-lit terrain texture, 8-fold in parts
    (0.75–0.82) else 2-fold 0.95; glow 2–9 px; 227 hard cuts in 40 s
    (median 67 ms — very glitchy); brightness flashes on onsets (z +0.35,
    within a frame); activity follows loudness (r +0.43). Build: a domain-
    warped fbm coloured by a multi-stop ramp, edge-detected (contours),
    optional 8-fold kaleido fold toggled per phrase.
  - **Star** (`alt-kaleido` + `alt-x-kaleido`): blue 240° / azure 210°,
    white highlights; a radial kaleidoscope star/flower, 2-fold 0.91–0.97
    with 8-fold petals; zooms out continuously (−0.53 log/s, ×1.7/s;
    −0.40 in x-kaleido); no hard cuts; zoom reverses at bar/phrase starts.
    Build on `src/render/scenes/kaleido/` (its fold and infinite-zoom
    code) rather than a copy — extend, don't duplicate.
  - **Earth** (`alt-earth`): blue 240° / azure 210°, ground navy
    (`#03002f`); a planet's limb with city lights and a sun, behind dense
    horizontal scanlines; 2-fold 0.94–1.00. No hard cuts, no onset flash;
    picture regime changed at 4/4 audio section boundaries. Build: a lit
    sphere limb (rim glow), noise-placed city-light dots on the night side,
    a sun flare, a scanline mask. Our tempo read ×4/3 here.
  - **Ink** (`alt-ink`): red 0° / orange / yellow, ground dark red
    (`#2e0000`); red ink washes with the square tunnel over them; 70 hard
    cuts in 30 s; brightness pulsed on the beat (contrast 1.51σ) and
    flashing on onsets; activity follows the low band (r +0.44). Close to
    Tunnel + Bloom's ink — likely a Tunnel option (ink wash layer driven by
    `low`) rather than its own view.
  - **Reactor Blue** (`alt-hudblue`): Reactor in cyan 180° 64–78%, 144 hard
    cuts in 40 s, brightness on phrase starts (z +0.92) — a palette option
    on Reactor, not a new view.
- **Our analyser over all 14 windows**: onsets within 60 ms of 87–99% of the
  reference's; tempo held ×1 in most windows but ≈173 bpm (×4/3) on wings,
  earth and rings; `section` showed no rise near any audio section boundary.

## Decisions and pivots

- 2026-10-03 — The user asked for "one long scene with multiple views", 2–3
  free and the rest Pro. Decisions (asked before building): name Long Play;
  free views Tunnel, Reactor, Ocean; Pro views **locked now** — not
  selectable outside a dev build until a subscription exists; Auto change =
  timer + phrase-aligned mix.
- Sync hypotheses, and how they held:
  1. View changes are a timer (cadence above), mixed over two bars from our
     16-beat count — built as Hold + `tour.ts`. Our count has no downbeat, so
     the phrase phase is arbitrary (to-do in `beatClock.ts`).
  2. Within-view changes on phrase starts — `uPhrase`/`uPhraseN`/`uPhraseAge`
     from the same 16-beat count (Ocean surges and turns hue, Bloom's ring
     blooms once per phrase).
  3. The glitch layer is a timer (median holds 67–333 ms) — Flicker's random
     holds; strobe runs one flash per beat for a bar after a phrase start.
  4. Onset flashes only where measured — per-view `FLASH_W`.
- Pivot (same day, from `ref-shoot` at the same beats): Tunnel first drew a
  steady picture; the reference exists only in a ~one-frame flash per beat,
  so Tunnel became flash-gated — each hit lights every square in flight at
  its current size.
- Pivot: Reactor first kept rings in flight all the time; the reference
  swings between sparse (gear only) and bursts, so about one hit in three is
  a burst (rings + salmon band + arrows), the rest one thin ring.
- Pivot: Ocean was first a strong-perspective wireframe — wrong kind of
  picture (an edge-filtered sea of horizontal strands); it became anisotropic
  contour strokes over wide bright patches, mild perspective, not mirrored.
- "View" is not a `variant`: Auto change plays a view with the settings on
  screen, and a variant would hand it another view's tuning profile; the
  settings are shared instead.
- Bloom shipped in the first PR as the first Pro view so the lock can be seen
  working (dim PRO chip on a build, selectable in dev).
- 2026-10-05 — Wings, Circuit and Chip built as Pro views, in the record's
  suggested order. The pivots, each from a full frame or a `ref-shoot`:
  - Wings was first drawn as a displaced wire grid with large folds; the
    wires curled into fingerprint swirls. Gentle folds plus a fine field
    stretched ~20:1 along y gave fibres, but read as a woven curtain; the
    reference is a crumpled lit surface, so a rough ridged relief now
    lights the mesh, darkens its hollows and shifts the wires by height.
    The silhouette came from the frames (centre column, dark dome from the
    bottom, channel, lobe with spiky tips), and from the `ref-shoot` each
    phrase picks its own composition (`wPick`), because the reference
    swings from full wings to the centre column alone.
  - Circuit: the record's sketch said "circuit-board grid"; the full frame
    is filmed footage of a sports ground. Built as a drawn site in the same
    edge filter — court, seat banks, rounded rectangles, torn rows over
    saturated blue — not the footage. Its one audio link (the high band)
    became a new shared setting, Lift, wired by default to the Treble level
    (a real wire, not a built-in).
  - Flicker on views the reference never cuts: the Circuit `ref-shoot` showed
    whole seat banks blinking between frames 80 ms apart — a hard cut the
    reference never makes. Circuit and Wings now blink only a minor layer
    (Circuit's rounded rectangles, Wings's faint background bands).
  - Chip was first hot for a third of each phrase with a large core and a
    blue cool phase; the `ref-shoot` at the same beats showed the full
    corridor rarely, a warm small chip most of the time, and many black
    frames. Now: a 1.2 s hot hold, warm cool phase on most phrases (blue on
    some), a bracket and posts, and Flicker's layer 2 blacks out the whole
    picture.
- 2026-10-08 — Launch became a hit driver (the Reaction row, Flat or Sized; drives.ts's header, "Hit drivers"). Sized scales the launched square or ring's brightness (launchAmp) by how far the hit stood out; Flat, the default, is unchanged.
- 2026-10-24 — Id, name, settings and gallery record moved to `src/render/scenes/longplay/card.ts`, so the scene's code loads after the page's first paint. Nothing visible changed. (#536)
- 2026-12-23 (#907) — Finished against `docs/scene-factory.md`'s bar. The view was
  black between hits and in silence, and drawn only in hairlines.
  - **Tunnel**: "black between flashes" (2026-10-03, a builder's reading of the
    reference) is dropped. It is now a corridor in perspective: standing ribs,
    thin and red far off, thick and gold near; panelled walls that catch their
    light; corner rails; haze at the far end. A hit throws a hot square out that
    lights the walls it passes. Phrase starts move the far end and turn floor
    and ceiling toward rose. The claws, top bars and pillars are cut: flat
    ornaments in front of a room with depth.
  - **Reactor**: the gear is a plate of dark brushed metal with a turning sheen,
    in front of an eight-sided shaft. A hit kicks the gear outward, flares the
    core and sends a ring whose light crosses the metal, then the shaft.
    Two dials turn at rest; phrase starts look from nearer or further. One hit
    in three is still the burst.
  - **Ocean**: still contour strands, now on a water plane with a horizon, a low
    moon, its path on the water and shaded swell. A hit runs a band of light in
    from the horizon (Launch did nothing here before). The phrase moves the moon
    and turns blue to violet. Strands and moon are not mirrored. It stays the
    calm view: a kick adds 8% movement, under the check's 20%.
  - **Pro views**: only what the shared changes needed: Circuit reads Flash,
    Chip keeps a floor of light, Flash and Glow weights set again.
  - **Controls**: Lift deleted (it worked in one locked view; saved looks load
    without it), Flash took its job there. Glow gained a wide falloff, Flicker
    dips a layer to a quarter and no longer removes it, Flash's gain is larger.
    Launch 0–1.5, default 1. Speed 0–2. Hold 0.25–5, default 1, advanced.
    The scene opens on Reactor: clearest centre and the calmest silence of the
    two red views. No resting Finish: at 0.3 two blind judges saw no difference,
    at 0.9 both preferred the picture without (deeper reds, crisper lines).
  - Fast check, before: frame used 49%, song against silence 99.0x, after a kick
    +39%, lightness 4%, 0 flashes/s, "uses 49% of the frame, wants 60%; black
    for 1.9 s". After: frame used 75%, song against
    silence 32.7x, after a kick +21%, lightness 28%, 1 flash/s, pass.
  - A 121 BPM song for 20 s, then silence (`tools/tune-real.mjs`, default
    settings): change median 6.74 / p95 11.32 on the song, 0.19 / 0.35 in
    silence. 444 hits a minute on the song, none in silence.
  - Frame cost at 3840x2160 (`tools/gpu-bench.mjs`, eight interleaved pairs on a
    busy machine, medians, before → after): Tunnel 2.6 → 11 ms (it drew nothing
    between hits before), Reactor 5.3 → 8.3 ms, Ocean 15.5 → 14.9 ms. The
    scene's dearest free view is no dearer, but Tunnel and Reactor are.
  - Two blind judges, shown both versions unlabelled, chose the new look (96 %
    and 97 % sure); a third scored it 27 of 32 on the bar, against 19. What the
    old one did better: its shapes and its light changed more sharply from
    moment to moment. Still missing: one room keeps one layout.
  - Tried and taken out: launches thrown fast then coasting in Reactor (a
    stack of equal rings filled the frame; Tunnel and Ocean keep it); every launch at full light (same fault in
    Tunnel); hard cloud bands across the moon (read as a striped planet); the
    plan's four drifting copies of the gear outline (the shaft does that job).
  - After a review: strokes, glows and Ocean's strands keep their 1080-line size
    on every quality tier and in small tiles (they grew as the frame shrank). A
    strong Flash wire levels off. Phrase glides and launch light run in real
    seconds, so Speed goes to 0. On a narrow screen the moon and Tunnel's far end
    stay in the frame. Chip dips dark in its own colour. Old saved looks may differ.
    Flicker and its strobe rest in silence (`flickerAt`), where a view that is
    now lit would blink: its darkest moments there read 0.13 of white against a
    mean of 0.18, and 0.18 after. Songs are unchanged.

## Tuning notes

- Flicker 0.5 is the reference's glitch density; 0 shows every layer. A dipped
  layer keeps a quarter of its light (`layerOn`).
- Launch drives everything that leaves the centre (Tunnel squares, Reactor
  rings and bursts, Ocean's bands of light, Bloom squares); turn it to 0 for a
  calm look.
- `FLASH_W` is kept low where a launch lights the scene itself: a bigger
  whole-frame flash hides the square or ring that carries the hit.
- `STEPPED_BACK` (`launches.ts`) keeps the hit readable on a fast song. Raise it and
  Tunnel and Reactor turn into a stack of equal outlines.
- `cast` is a reserved word in GLSL ES 3.0; the scene goes black if it is used.
- Above Ocean's horizon `below` is negative: clamp it before any division or
  exp, or a row of black pixels appears in the sky.
- Chip is meant to sit dark and small most of a phrase; judge it across a
  whole phrase (`shot.mjs --frames 10 --every 600`), not one frame.

## Known issues and next steps

- Pro views still to build — each one's measured picture and build sketch
  is under Measurements, "Views not built yet". Suggested order: Marble,
  Earth, Acid, Star (Star builds on Kaleidoscope's code). Ink and
  Reactor Blue are better as options on Tunnel and Reactor. Marble follows
  loudness (r +0.43), which needs its own setting.
- Wings: the reference's lobes read as thin bright contours with sparse
  insides; ours are filled lit lumps. Its fine detail runs more vertical
  than the reference's (x/y 1.7 vs 1.3).
- Circuit: the reference's ground is busier, with many more small vertical
  edges (x/y 0.44 vs our 0.2), and has black patches (trees, shadows).
- Chip: the reference's cool chip has ragged red bursts round it; ours is
  clean. Blue phrases came up more often than warm ones in one 24 s run —
  a chance run of `hash11`, but worth watching. Per view: add
  `views/<name>.ts` (`viewColor` + `FLASH_W`/`STROBE_W`), add it to `VIEWS`
  with `pro: true`, shoot with `scripts/shot.mjs`, compare with
  `tools/ref-shoot.mjs` against its bundle (`--settings '{"view":N,"auto":0}'`),
  keep our half with `tools/ref-keep.py <bundle> longplay`.
- Reactor's colour range is narrower than the reference's (no blue side
  blobs, weaker orange arrows); a blue Reactor (`alt-hudblue`) could be a
  palette option or its own Pro view.
- Ocean turns violet on some phrases, further than the reference's 240° blue.
- No phrase phase in the runtime (`beatClock.ts`), and the tempo tracker
  slips to ×4/3 on some tracks (`src/audio/`) — both shift when phrase
  reactions land.
- Picking the same View chip again while Auto change has moved on does
  nothing (the pick didn't change); pick another and back.
- When Pro exists, `setProUnlocked(true)` is the only switch to flip.

## Materials

- `longplay/alt-tunnel/`, `longplay/alt-hud/`, `longplay/alt-ocean/`,
  `longplay/alt-bloom/`, `longplay/alt-wings/`, `longplay/alt-circuit/`,
  `longplay/alt-chip/` — our half of each bundle (report, data, our shots),
  saved with `tools/ref-keep.py`.
- `longplay/scripts/` — `survey.py` (contact sheets of a long video every N
  seconds), `cadence.py` (view-change vs track-change cadence), `framestats.py` (a
  frame's colour by brightness band and detail direction, ours beside the
  reference's by number), `digest.py`
  (Findings + picture lines of many bundles at once), `shot.mjs` (headless
  shots per view), `tour.mjs` (Auto change check), `panel.mjs` (the View
  row's chips and the Pro lock).
- The reference media and the other bundles: the local `/ref` cache only.

## Resume here

- `npm run dev`, then the printed Long Play link (`/#/v/longplay`).
- `node docs/scenes/longplay/scripts/shot.mjs <outPrefix> --port P --views 0,1,2,3`
  for a sheet per view; `node tools/ref-shoot.mjs tools/.cache/refs/alt-hud
  --scene longplay --port P --settings '{"view":1,"auto":0}'` to compare.
- Gotchas: Homebrew ffmpeg on this machine needs the old x265 on
  `DYLD_FALLBACK_LIBRARY_PATH` (SIP strips it through `/bin/bash` — use
  wrapper scripts); run `ref-scan` one at a time (≈470 MB each, and parallel
  runs corrupted numba's cache — `NUMBA_CACHE_DIR`); close stdin for ffmpeg
  inside `while read` loops; from a worktree, `--report-only` and
  `ref-keep.py` need the cache reachable from the worktree.
- `node tools/scene-check.mjs longplay --only scene --set view=<index>,auto=0`
  shows one view over real songs and in silence; the plain check sees only the
  default view.
- Backticks inside a GLSL comment end the JS template string.

## History

- 2026-10-03 — first draft: tour, Pro lock, Tunnel, Reactor, Ocean, Bloom
  (PR #298).
- 2026-10-05 — Wings, Circuit, Chip (Pro), and the Lift setting (removed 2026-12-23).
- 2026-12-23 — Tunnel, Reactor and Ocean rebuilt; controls settled.
