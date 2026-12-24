# Status

This file is expected to be rewritten wholesale each session — it's a snapshot,
not a history. Keep it short enough to read in one glance. Use `/wrap` to
regenerate it at session close.

_2026-12-23_

The order of everything is in #854, area by area.

## In flight

- **Release:** #911 takes 0.3.0 to the public site, 80 days behind (#892).
- **Scenes** (#630), all drafts:
  - #884 the scene factory (`docs/scene-factory.md`), then #887 one finish for
    every scene, then on top of it 21 scenes and a new one: #895, #896, #902,
    #903, #904, #906, #907, #908, #912, #913.
  - Second rounds, each on its scene's first: #924 Chrome, #925 Sky, #926 LED
    Hearts, #927 Physarum 2.
  - #886 (faster noise) stands alone.
- **First minute** (#632), drafts: #914 Autopilot, #919 song files with #921
  their count, #922 the phone, #915 PLAY on the open panel.
- **Photos and filters** (#856): #928, draft, on top of #887; #930, draft, on
  top of that, tries every filter before a deploy.
- **Panel**, drafts: #931 a shorter Song card with #932 on top, #933 names on the
  Master card's gauge.
- **Online and upkeep:** #920 the site alarm after each build, ready; #918 the
  video commands go, draft.

## Open questions

- The scenes wait for the owner's look: 21 questions on the private report
  page. Until then a pull request does the first answer of each.
- Do the other 18 scenes get a second round too? On average the four that had
  one now hold as many points on `docs/scene-bar.md` as finished scenes; the
  rest still swing their light about half as far.

## Next up

- Merge in this order: #911, #884, #887, the scenes, their second rounds. After
  #884, #887 and each scene with a second round press "Delete branch", or the
  next one merges into a branch nobody uses.
- Once the scenes and Autopilot are both in: #916 (energies measured again),
  then #917 (a travelling scene shows the same layout on every screen) and #923
  (one flash limit).
- #929: the doc check can't judge a branch as large as #884.
- The next new scenes, through `/scene-factory new`: #834, #835, #837, #838.
