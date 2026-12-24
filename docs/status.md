# Status

This file is expected to be rewritten wholesale each session — it's a snapshot,
not a history. Keep it short enough to read in one glance. Use `/wrap` to
regenerate it at session close.

_2026-12-24_

The order of everything is in #854, area by area; its "Where things stand" says
what merges after what.

## In flight

- **Release:** #911 takes 0.3.0 to the public site. Until the owner has merged
  it, nothing else goes into `main`.
- **Behind it, finished and free of conflicts:**
  - Panel and weight: #932 a monitor row opens tall, #933 names on the Master
    card's gauge, #937 and #938 a lighter first visit.
  - Photos and filters (#856): #928 eight filters, #936 seven sliders and
    Random, #939 your own photo, #942 a clip or the camera.
  - First minute (#632): #914 Autopilot, #919 song files, #922 the phone, #934
    the home screen.
- **Only the owner merges:** #920 the alarm after each build, #921 the count of
  song files, #930 the check of the filters, #941 new pictures for three scene
  pages.
- #918, the video commands go: draft, conflicts with `main`.

## Open questions

- #914 and #936 touch every scene, and Alien, still in development, fails the
  scene check with or without them. So they need the owner's yes.
- #939 and #942 wait for a look at the photo scene.
- The redrawn scenes ship with the first answer to each of the 21 questions on
  the private report page. The first asks whether the other 18 get a second
  round too.
- #862: the paid server plan, or an account of the app's own.

## Next up

- After the release: look at `version.json`, the home page, pairing and one
  scene page, then merge in the order of #854.
- #867, ready looks for every scene, is what round two still misses.
- Once Autopilot is in: #916 (energies measured again), then #917 (a travelling
  scene shows the same layout on every screen) and #923 (one flash limit).
- #929: the doc check can't judge a branch as large as #884.
- The next new scenes, through `/scene-factory new`: #834, #835, #837, #838.
