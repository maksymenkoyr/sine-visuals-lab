# Your Photo (`photo`)

A picture of the visitor's own fills the screen and moves with the music: the
near parts stand out from the far ones, it sways with the bar and steps closer
on a kick. It can be a photo, a clip that plays silently, or the camera. Until
there is one, a lake in the evening hangs in its place. In development.

## Where the code is

- `src/render/scenes/photo/`: `card.ts` (settings), `index.ts` (what the music
  moves, how a photo fits the screen), `glsl.ts` (the picture: a sheet that
  bulges where the photo is near, seen by an eye that moves), `postcard.ts`
  (the lake).
- `src/render/photoRelief.ts`: the guess at what is near in a photo.
- `src/render/userPhotos.ts`: where the photos and clips are kept, and which
  camera is on. `src/render/photoFile.ts` reads a file,
  `src/render/clipIndex.ts` readies a clip for keeping,
  `src/render/photoTexture.ts` puts a picture on the graphics card, and
  `src/render/photoRoll.ts` steps through them.
- `src/render/livePicture.ts`: clips and cameras as pictures that move, from
  `src/render/film.ts` (a video) and `src/render/camera.ts` (this device's
  cameras).
- `src/ui/photoDesk.ts`: picking photos and clips, turning a camera on, and the
  invitation while there are none. `src/ui/widgets/photos.ts`: their rows in
  the panel. Dropping and
  pasting are `src/ui/songBar.ts`'s, for songs and photos alike;
  `hangPhotos` in `src/app.ts` then opens this scene.
- Tests: `tests/userPhotos.test.ts`, `tests/photoDesk.test.ts`,
  `tests/photoScene.test.ts`, `tests/camera.test.ts`, `tests/clipIndex.test.ts`.

None of them ever leaves the visitor's browser. They aren't part of a room's
look or of a saved look: a TV, or another device with the same look, shows the
lake.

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
- 2026-12-24: the depth of a clip and of the camera is one fixed relief, the
  middle and the ground, not a guess from their frames: a guess would jump
  about with them, and reading each frame back stops the page for up to 20 ms.
- 2026-12-24: no page opens a camera by itself. Only the page that turned it on
  knows of it, so it stays off after a reload and in another tab. It comes to
  the pop-out with Play, like everything, but goes off there at once: whoever
  presses × means the audience's screen too.
- 2026-12-24: one camera at a time. A phone opens no second one beside a first,
  and the row of tiles stays short.
- 2026-12-24: a clip is kept with its index in front of its pictures. A phone
  writes it last, and Firefox plays no such file out of memory: the clip was
  black in the pop-out and after a reload. The copy is what plays from then on,
  so the stick the clip came from can be pulled out.
- 2026-12-24: a clip has no sound here. The music comes from the source the
  visitor picked.

## Tuning notes

- Judge it with several pictures: a landscape, a face close up, something
  tall on a wide screen, hard stripes.
- Sway at the defaults is one swing a bar; Drift goes on in silence, so the
  picture never stands still.

## Known issues and next steps

- A TV in the room can't get the pictures yet.
- A photo laid over another scene is the next part of #872.
- Each window steps through them for itself, so this page and the pop-out can
  drift apart until one is picked by hand.
- Firefox and Safari ask for the camera once more in the pop-out.
- Never tried on a real phone's cameras or on Windows; tried with made-up
  cameras in Chromium, Firefox and WebKit. With one on in the page and in the
  pop-out, the WebKit of the tests sometimes stopped answering, so a real
  Safari comes first.

## Materials

Nothing outside this repo: the lake is drawn by `postcard.ts`. In `photo/scripts/`:

- `try.mjs`: the clip and the camera in a page, the pop-out and a second tab,
  in Chromium or Firefox. Run it after any change to `userPhotos.ts`,
  `livePicture.ts` or `photoDesk.ts`.
- `upload-cost.mjs`: what a frame of a clip costs on the main thread. Reading one
  back is what makes the depth of a moving picture a fixed relief.
- `camera-cost.mjs`: the same for a camera at three sizes.

## Resume here

`npm run dev`, then `/?audio=synthetic&bpm=120#/v/photo`. Drop a picture or a
video on the page. To add one from a script, import `/src/render/photoFile.ts`
and `/src/render/userPhotos.ts` from the dev server in the page. Chromium has a
made-up camera with `--use-fake-device-for-media-stream`.

## History

- The pull request that closes the first part of #872: the scene.
- The second part of #872: clips and the camera.
