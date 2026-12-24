# Your Photo (`photo`)

A picture of the visitor's own fills the screen and moves with the music: the
near parts stand out from the far ones, it sways with the bar and steps closer
on a kick. Until there is a photo, a lake in the evening hangs in its place.
In development.

## Where the code is

- `src/render/scenes/photo/`: `card.ts` (settings), `index.ts` (what the music
  moves, how a photo fits the screen), `glsl.ts` (the picture: a sheet that
  bulges where the photo is near, seen by an eye that moves), `postcard.ts`
  (the lake).
- `src/render/photoRelief.ts`: the guess at what is near in a photo.
- `src/render/userPhotos.ts`: where the photos are kept.
  `src/render/photoFile.ts` reads a file, `src/render/photoTexture.ts` puts
  photos on the graphics card and steps through them.
- `src/ui/photoDesk.ts`: picking photos, and the invitation while there are
  none. `src/ui/widgets/photos.ts`: the Photos rows in the panel. Dropping and
  pasting are `src/ui/songBar.ts`'s, for songs and photos alike;
  `hangPhotos` in `src/app.ts` then opens this scene.
- Tests: `tests/userPhotos.test.ts`, `tests/photoScene.test.ts`.

A photo never leaves the visitor's browser. It isn't part of a room's look or
of a saved look: a TV, or another device with the same look, shows the lake.

## References

None: original design. The idea of a photo as a scene comes from issue #872.

## Measurements

2026-12-24, a real song into the microphone, then silence, at the defaults.
"Moves" is how much the picture changes in 0.1 s, as `tools/tune-real.mjs`
reports it; "flashes" is the most in any one second on a quarter of any
window a third of the picture wide and high (WCAG 2.3.1 allows three).

| Picture | Song: moves, median / p95 | Silence: median / p95 | Flashes a second |
|---|---|---|---|
| The lake | 1.4–1.8 / 4.4–4.9% | 0.17 / 0.20% | 2–2.5 |
| A landscape | 1.9–2.1 / 4.3–4.6% | 0.17 / 0.20% | 2 |
| A zebra (hard stripes) | 2.0–3.0 / 6.7–7.9% | 0.14 / 0.17% | 3–3.5 |

Two songs each, four for the zebra. It is the hard case, since stripes that
sweep past a place make it flash: with every setting at its highest it reaches
8.5. Light and Colour split alone never flash, however high.

## Decisions and pivots

- 2026-12-23: a sheet with a height for every place, not a photo cut into
  layers. Layers need the hole behind each one painted in, and a cut-out done
  badly is the first thing one sees.
- 2026-12-23: the depth is guessed from the picture alone. A model that
  estimates it would be tens of megabytes to load for a few percent of
  movement.
- 2026-12-23: something thin and near must not be a height of its own: seen
  from the side it tears. So the relief is soft, and the lake's trees stand on
  one slope.
- 2026-12-23: a photo keeps its own colours (`tint` rests at 0), because people
  want to see their picture. The lake has none, so it takes the palette's.
- 2026-12-23: a photo that would lose too much (`MOST_CUT`) is shown whole, in
  front of its own soft copy.
- 2026-12-24: Sway swings round where its reading has been lately
  (`createSwing`), not round the middle of the scale. The bar's wave reads 0
  when there is no beat, and the photo hung turned to one side all through a
  silence.

## Tuning notes

- Judge it with several pictures: a landscape, a face close up, something
  tall on a wide screen, hard stripes.
- Sway at the defaults is one swing a bar; Drift goes on in silence, so the
  picture never stands still.

## Known issues and next steps

- A TV in the room can't get the photos yet.
- Clips and the camera, and a photo laid over another scene, are the next
  parts of #872.
- Each window steps through the photos for itself, so this page and the
  pop-out can drift apart until one is picked by hand.

## Materials

Nothing outside this repo: the lake is drawn by `postcard.ts`.

## Resume here

`npm run dev`, then `/?audio=synthetic&bpm=120#/v/photo`. Drop a picture on
the page. To add one from a script, import `/src/render/photoFile.ts` and
`/src/render/userPhotos.ts` from the dev server in the page.

## History

- The pull request that closes the first part of #872: the scene.
