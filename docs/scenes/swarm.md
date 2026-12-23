# Entropic Collapse (`swarm`)

A few hundred particles, each with a position and a phase, drawn as a graph of
thin additive lines between near neighbours on pure black. Quiet music leaves
them an open orange and lime net across the whole frame; loud music pulls them
into one body, a magenta mesh of in-step particles with a white heart, while a
few free particles web the space around it out to the edges. Colour follows
crowding. Each particle has a depth: near ones are larger, brighter and drift
against the far ones. A kick swells the swarm, sends a wave of light out from
the centre and throws a few particles clear of the rim; a drop throws the whole
net apart, and it falls together again. Released.

## Where the code is

- `src/render/scenes/swarm/swarmSim.ts` is the whole simulation, pure (no GL,
  no DOM): `createSwarm`, `stepSwarm`, `scatterPhases` (a hit), `rescatter` (a
  drop), `collapseTrap` (the collapse ramp), `trapForEllipse` (the trap that
  holds the net at a given size), `project` (depth), `collectEdges` (what the
  draw reads: edges plus each particle's crowd colour coordinate) and
  `swarmMetrics`. Its header says the model; `DEFAULT_SWARM_PARAMS` holds the
  tuned constants, `SCATTER_MAX_SHARE` and `SCATTER_THROW` the
  hit rules, `LINK_NEIGHBOURS`, `PACKED_REACH` and `CORE_PUSH` what keeps the
  core a mesh.
- `src/render/scenes/swarm/card.ts` — the scene's card, loaded with the page: id,
  name, `SETTINGS` (exported for the body), the `gallery` record and `loadBody`.
  The body spreads the card, so the registered settings are the body's own objects.
- `src/render/scenes/swarm/index.ts` is the body, loaded after first paint: the
  scene, the drive reads, the body's size (`gatheredBody`, `GATHER_TAU`), the
  drawn hit reactions (`THUMP_SCALE`, `FLASH_GAIN`, `FLASH_SPEED`), the
  fixed-step loop, framing (`FRAME_SCALE`), `TIER_PARTICLES`.
- `src/render/scenes/swarm/glsl.ts` is the two programs (instanced edge quads,
  instanced node sprites) and the crowd ramp (`RAMP_GLSL`).
- `tests/swarmSim.test.ts` pins the look's invariants (a locked share, the rim
  radius, the core contracting on the beat) and the determinism, momentum and
  hit behaviour.
- Plugs into: drives (`src/render/drives.ts`), the shared Finish
  (`src/render/pictureStage.ts`, resting at the card's `finish`), the quality preset for the default particle count (`src/render/quality.ts`). No
  float target, no bloom: the tone curve lives in the blend (glsl.ts header).

## References

- "Entropic collapse", r/creativecoding, posted 2025-08 —
  <https://www.reddit.com/r/creativecoding/comments/1mzbbgy/entropic_collapse/>
  (video `v.redd.it/dv8ddycbt1lf1`, 870×720, 30 fps, 86 s, **no audio track**).
  Studied as inspiration: the look (a proximity graph of a few hundred
  particles, white core, coloured rim, black ground) and the motion (a
  scattered net collapsing, then a core breathing inside a rim that holds
  still). The post's text describes the idea — each particle has a phase that
  shapes how it attracts and repels, and nearby phases pull into sync. It
  also links the author's source code; **that code was never opened**: this
  scene is independent work, its physics designed from scratch in our own
  prototype (below), swarmalator-flavoured in the sense of the published
  model by O'Keeffe, Ha & Strogatz (2017).
- Measured in the `/ref` bundle `tools/.cache/refs/entropic-collapse/`
  (whole clip, 0–86.4 s). The author's on-screen sliders are legible in the
  frames: Min Distance 150 and Max Distance 400 never move; "Temperature Drag"
  is moved through the clip.

## Measurements

2026-10-03, reference (bundle `entropic-collapse`, plus the bundle's
`scripts/measure_breath.py` per frame at 30 fps) beside ours (headless Metal
shots at 1280×720, `?audio=synthetic&bpm=128`, measured with the same metric
by `scripts/measure_pngs.py`; r in half-heights from the lit centroid):

| What | Reference | Ours |
|---|---|---|
| Audio | none (no audio stream) | — |
| Hard cuts | none in 86 s | none |
| Breath period | 0.77 s (15–30 s), 0.70 s (30–45 s), 0.88–1.0 s (50–70 s), 0.80 s (70–75 s) | 2 beats = 0.94 s at 128 bpm |
| Pulse stops | 35–40 s and 75 s on, when Drag is raised to ≈0.7–0.95 | when the metronome fades (quiet) and hits stop |
| White core r90 | 0.21 contracted → 0.30–0.35 expanded | 0.21 → 0.32 |
| Coloured rim r50 | 0.46, steady from ~10 s | 0.41 in the sim, × `FRAME_SCALE` → 0.46 |
| Opening collapse | scattered net → blob over ~12–15 s (core r90 0.56 → 0.21) | clumps 0–4 s, one body by 8 s, rim + core by 12 s |
| Particles | ≈256 nodes counted at 8 s (spread state) | 256 default (mid tier) |
| Hues (lit area) | rose/magenta 300–330° 83–94 %, ground #000 | white core, magenta → rose → ember rim |
| Stroke / glow | 1.9–3.7 px, glow e-fold 1.3–6 px | 1.6 px at 720 px tall, 1 px feather |

The reference's breath period follows its Drag slider: ≈0.5 → 0.77 s;
≈0.21–0.35 → 0.88–1.0 s; ≥0.71 → no pulse.

2026-10-03, reaction on real music (the user: "it doesn't react to music
much"). Track: the cached `/ref` bundle `alt-kaleido`'s audio.wav (a 129 bpm
DJ-set clip) as the fake mic, 10–26 s, shots back to back at ~27–35/s,
scored by `swarm/scripts/react_score.py` against that bundle's librosa
onsets (106 in the window, ≈6.6/s):

| | Before | After |
|---|---|---|
| Picture | uniform grey disc, no core | core + gap + rim |
| Brightness p10→p90 swing | 2 % | 75 % |
| Change per 100 ms, 200 ms after an onset vs elsewhere | 1.04× | 1.98× |
| Per kick (trace) | — | +40 % brightness, +6.5 % radius, decaying over the beat |

## Decisions and pivots

- **Sync hypotheses (2026-10-03), from a silent reference:** nothing in it is
  audio-driven, so each was chosen for our runtime:
  1. The breath is a timer in the reference (an underdamped oscillation the
     Drag slider kills) → ours rides the metronome. Held: the metronome locks
     in ~2 s on the synthetic feed.
  2. The pauses are a state (high drag) → ours settles when the beat wave
     fades and hits stop. Held: with no hits the core packs tight and still.
  3. The opening collapse is a one-shot → ours on scene start, and on a drop
     via Re-collapse. Not yet seen on a real track (the synthetic feed rarely
     drops).
  4. No cuts → everything moves by envelopes and travel.
- **Physics, prototyped in numpy before any code** (bundle
  `scripts/proto.py`, ~25 runs; contact sheets kept locally):
  - Rest-length springs set by phase difference (in step → Min Distance,
    anti → Max) collapsed the net but gave no rim.
  - Second-harmonic coupling (two stable phase clusters) split the swarm
    into two blobs that drifted apart.
  - A constant-magnitude pull to the centroid crushed everything to a dot.
  - **What works:** a harmonic trap plus all-pairs 1/r repulsion sets the
    rim's radius by Gauss's law (√(repulsion/trap)), whatever the core does;
    a short-range attraction between *locked* particles packs the core, and
    the packed core's extra charge expels the drifters into a thin annulus —
    the gap and the rim come out of the physics. A heavy-tailed (Cauchy)
    spread of natural rates keeps a lasting drifter population.
- Ported to TypeScript by a Sonnet agent from a written plan; pair forces made
  equal and opposite (i < j). The trap ramps in (`collapseTrap`) — the
  prototype's instant trap collapsed in 2 s.
- No float render target in this repo (RGBA8 only, `chladni.ts` header):
  lines draw straight to the screen with a screen blend on
  `1 - exp(-TONE * c)`, which accumulates like a soft tone curve.
- **Tuning against the reference (2026-10-03), each pivot from a side-by-side
  with the reference's own frames:**
  - The first port's core was a tiny star (≈0.08): the core radius goes as
    repulsion / (0.6 · attraction), so the prototype's attraction was ~5×
    too strong for the reference's 0.21. Attraction lowered, line reach
    shortened (long rim→core spokes), edges brighter.
  - Hits: kicking *every* phase a little dissolved the core at one hit per
    beat (a uniform disc — the Sonnet build had lowered Scatter to 0.12 to
    hide it). Now a hit flings a small share (`SCATTER_MAX_SHARE`) half to a
    whole turn out; they fly to the rim and fall back in. A share too large
    did the same as before: per-hit share × hit rate × re-sync time must stay
    well under 1.
  - Sync was fragile: the phase coupling sat barely above the Cauchy spread's
    critical value, so 4 % flung per beat halved the locked share. Coupling
    raised until the locked share holds near two thirds with hits, and the
    spread widened for a fuller rim.
  - Colour: phase offset gave every hue an equal share (the reference is
    mostly rose/magenta), and the reference's own colours follow crowding —
    white core, magenta-rose rim, orange-red outer tips, a magenta-centred,
    green-edged sheet while it is spread out. Now crowd-based, from neighbour
    counts normalised to a reference count and reach. Crowded ends dim their
    edges (`CROWD_DIMMING`) so the core shows its lines instead of flat white.
  - Breath: one swing a beat (0.47 s at 128 bpm) was too fast for the swarm's
    inertia — measured, the core did not move. Breath's default is now a Scene
    source, the Beat wave slowed to one swing every two beats
    (`DriveSource.every` can't be set from a setting's default).
  - The lock was measured against the swarm's mean phase, so with random
    starting phases nothing attracted until the whole swarm synced, and the
    net shrank as one box under the trap. It is now measured against each
    particle's own neighbourhood mean phase (inside the attraction's reach),
    so in-step clumps form first and merge, and the trap eases in (cubic).
    (Local *agreement* — mean cos of phase differences — was tried first and
    never crossed the lock threshold: it behaves like local order squared.)

- **2026-10-03, "it doesn't react to music much":** measured, it didn't —
  on a real DJ track the picture's change after an onset was the same as
  anywhere else, and the core never formed: onsets fire several times a
  beat there (vs about once on the synthetic feed), and Scatter on every
  onset kept the swarm a uniform grey disc, which also hid the breath.
  - Scatter now defaults to bass hits.
  - The physics can't answer a single hit: a velocity kick on the core
    (`punchCore`, tried and removed) inflated the swarm for good at every
    strength that showed; releasing the core's attraction on the hit widened
    it on average but barely moved it inside a beat
    (`swarm/scripts/bench_punch.ts`).
  - So the per-hit snap is drawn: **Thump** (the swarm swells on screen,
    `THUMP_SCALE`) and **Beat flash** (lines and dots lift, `FLASH_GAIN`),
    both on bass hits. Beat flash on Any hit was tried first: at several
    onsets a beat it blurred into flicker.
- 2026-10-08 — Scatter and Re-collapse became hit drivers (the Reaction row,
  Flat or Sized; drives.ts's header, "Hit drivers"). Sized scales the share
  `scatterPhases` knocks out of step by how far the hit stood out; Flat, the
  default, is unchanged. Re-collapse is flat-only: a re-collapse either
  starts or it doesn't.
- 2026-10-24 — Id, name, settings and gallery record moved to `src/render/scenes/swarm/card.ts`, so the scene's code loads after the page's first paint. Nothing visible changed. (#536)
- 2026-10-30, #802: Scatter, Beat flash and Thump moved from the bass hit to
  the Kick.
  - tune-real on a real song (around-the-world) then silence, main → this
    change: song change median 1.69 → 1.46, p95 3.61 → 3.56; silence
    median 0.25 → 0.24, p95 1.77 → 1.73; hits a minute on the song 406 →
    396, in silence 0 → 0; main's bass / mid / treble lanes 146 / 126 /
    242 a minute against kick / clap / hats / chord 118 / 48 / 270 / 118.
- 2026-10-30, #803: the scene's drop reaction now fires when audio v6's
  drop level crosses its mark (`DROP_MARK`, `src/render/animClock.ts`), not
  on the Section trend's old drop detector.
  - tune-real on a real song (around-the-world, 60 s) then silence, the
    commit before → this change, one run each: song change median
    1.34 → 1.53, p95 3.10 → 4.06; silence median
    0.11 → 0.11, p95 1.28 → 1.23; hits a minute on the song
    368 → 368, in silence 0 → 0; drops a minute on the song
    0 → 2, in silence 0 → 0.
- 2026-10-30, #804: Heat's drive moves with Level, which now reads audio
  v6's Loudness (the song's loudness on a fixed decibel scale), not the band
  mean.
  - tune-real on a real song (around-the-world) then silence, before →
    after: at full level change median 1.66 → 1.57, p95 3.95 → 3.98 on the
    song, median 0.25 → 0.24, p95 1.72 → 1.8 in silence; hits a minute 420 →
    420 on the song, 0 → 0 in silence; with the song 20 dB down change
    median 1.47 → 1.7, p95 3.39 → 3.92 on the song, median 0.24 → 0.24, p95
    1.75 → 1.74 in silence; hits a minute 414 → 416 on the song, 0 → 0 in
    silence.

- 2026-12-23, finishing pass. The owner, 2026-12-22, about all their scenes:
  "even thos i 'release' they are quite unfinished. some controls are unneded.
  some have bad range either to narrow or to wide and default setup is behind".
  Before, every song and silence alike ended in one small white ball.
  - Picture: each particle keeps lines to about `LINK_NEIGHBOURS` others, so
    the core is a mesh and not a pile (it used to overflow the edge buffer);
    locked particles keep a smallest distance (`CORE_SPACING`), and packed lines
    dim (`PACKED_REACH`). The level sets the body's size, down from an ellipse
    that fills the frame. Free particles feel only part of the body's push
    (`FREE_PUSH`); at full push it swept them into two clumps at the sides.
    Depth, the light wave on a kick, thrown particles and the light of a drop
    are new. Lines and dots are brighter and `finish` is on; a lower finish
    than first tried looked the same.
  - Controls, 14 to 13, 3 of them advanced. Cut: Breath (0 % visible, slider and
    wire) and Heat (one story with Scatter). New: Gather, in their place.
    Re-collapse became Drop burst: how far a drop throws the net, not how fast
    it resets. Drifters now counts the free particles. Sync also sets the
    core's pull and, at its low end, the body's width, because phase coupling
    alone changed nothing visible. Scatter throws its particles, because
    knocking their phase alone changed nothing visible. Ranges of Particles,
    Size, Reach, Lines, Damping and Sync were cut to where every part shows.
  - Fast check, before then after:

    | Scene | Frame used | Song against silence | After a kick | Lightness | Verdict |
    |---|---|---|---|---|---|
    | swarm | 64% | 2.3x | +35% | 6% | black for 2.4 s |
    | swarm | 93% | 5.7x | +21% | 19% | pass |
  - tune-real, a 121 bpm song then silence, 20 s each, run just before the last
    speed-up of the pair loop: change median 7.67 against
    1.83, p95 11.27 against 2.26; hits a minute 453 against 0, kicks 117
    against 0; no drop fell in that stretch.
  - The gathered body was one flat white from edge to edge at full size, because
    every particle in it has more neighbours than the ramp's dense end. The
    ramp's white end is stretched (`WHITE_NEIGHBOURS`), so white is a heart that
    melts into magenta, nearer the reference's 83 to 94 % rose and magenta.
  - Cost, gpu-bench at 1920x1080 over 900 frames, two runs each: 1.14 and 1.03 ms
    before, 0.61 and 0.66 ms after. A simulation step at the high tier's count:
    1.65 ms at 320 particles before, 1.23 ms at 480 now.
  - Tried and taken out: a flash wave with no part landing at once (the kick
    read as late and fell to +18 %); Sync up to 2 (the core clogs white);
    stronger pull without a smallest distance (a white blob).
  - Two blind judges, shown both versions unlabelled, chose the new look (97 %
    and 93 % sure); a third scored it 25 of 32 on the bar in
    `docs/scene-factory.md`, against 19. What the old one did better: from net to
    ball it was a bigger event. Still missing: it reads as one flat plane.
  - The review: in a portrait frame the gathered body was wider than the screen,
    so there it stands tall (`BODY_SHARE`); round and small went flat white.
    Colour is counted within its own `CROWD_REACH`: right on Reach took the white
    heart away. Sync typed to 0 no longer breaks the net. Drifters' key is now
    `free`. A look saved before this version may open as a different picture.

## Tuning notes

- The settings that shape the picture: Gather (how small loud music makes the
  body), Sync (how tight the core sits in its ring), Drifters (how much webs
  the rest of the frame), Reach and Size.
- Thump, Beat flash and Scatter answer the single kick; Gather answers phrases.
- The hit rate matters for Scatter: wired to Any hit on busy music, the core
  never forms.
- If the core goes flat white again, look at `WHITE_NEIGHBOURS`, `CORE_SPACING`
  and `PACKED_REACH` before the line brightness.
- Judge reactions on real music, not the synthetic feed (it fires about one
  hit a beat, far fewer than a real track).
- Particles follows the quality preset until moved (`TIER_PARTICLES`); the
  sim cost grows with the square of the count (0.87 ms a step at the mid
  tier's count, measured 2026-12-23 in node).
- Judge the collapse from a fresh load. Judge Sync and Scatter on a steady
  beat after 12 s, on Metal (SwiftShader runs too slow for the sim's
  steps-per-frame cap and shows a slow-motion collapse).

## Known issues and next steps

- At the right end of Sync the core still has solid white patches.
- Drop burst has been seen in the fast check's songs, not on a long real track.
- The open net is close to one hue, orange with lime at the edges; named
  palettes were left for later.
- In a gathered body the kick reads mostly as light and swell; the thrown
  particles are few at the default Scatter.

## Materials

- `swarm/entropic-collapse/` — our half of the `/ref` bundle, kept with
  `tools/ref-keep.py`: report, data (`audio.json`, `look.json`,
  `series.tsv`) and the scripts:
  - `scripts/measure_breath.py` (per-frame core/rim radius and breath period
    of the reference), `count_nodes.py` (particle count), `slider_crops.py`
    (the author's on-screen slider values over time), `breath.json` (the
    per-frame output);
  - `scripts/proto.py` — the numpy physics prototype (`MODE=3` is the model
    that shipped);
  - `scripts/bench.ts` — runs the scene's own sim headless (`node
    bench.ts scatter=0.4 attract=600 …`) and prints locked share, radii and
    the core/rim neighbour counts;
  - `scripts/shot.mjs` (headless shots of the live scene), `probe.mjs`
    (metronome lock on the synthetic feed), `measure_pngs.py` (the
    reference's radius metric on our shots), `tile.py` (side-by-side strips).
- `swarm/scripts/` — the real-music reaction check: `react_shots.mjs`
  (plays a `/ref` bundle's audio.wav into the scene as the mic and shoots
  back to back), `react_score.py` (reaction ratio and brightness swing
  against the bundle's onsets), `react_trace.py` (per-shot brightness and
  radius with the onsets marked), `bench_punch.ts` (can the physics answer
  one hit).
- The reference video, frames and comparison strips: the local `/ref` cache
  (`tools/.cache/refs/entropic-collapse/`, video under `_downloads/`) and the
  private archive (`tools/ref-archive.py`).

## Resume here

- Next: the owner's look at the 2026-12-23 version, then the points above.
  `npm run scene-check -- swarm --only scene` gives a picture in under a minute.
- `npm run dev`, then `https://localhost:<port>/#/v/swarm` (headless checks:
  `/?audio=synthetic&bpm=128#/v/swarm`).
- Fetching the reference again: reddit blocks scripts, but the post's
  `.rss` (browser UA) names the `v.redd.it` id; the video is
  `v.redd.it/dv8ddycbt1lf1/DASH_720.mp4` (no audio representation exists).
- Physics questions: try it in `bench.ts` (seconds) or `proto.py` (contact
  sheets) before touching the scene; judge the look only on a side-by-side
  with the reference's frames (`look_1.jpg` contracted, `look_2.jpg` expanded
  in the bundle's `frames/`).

## History

- Draft added on branch `worktree-swarm-scene` (sim, scene, tests), then tuned
  against the reference the same day.
