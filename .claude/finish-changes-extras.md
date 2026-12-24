<!-- This repo's additions to the global finish-changes skill, by its step
names. Only what differs from that skill goes here. -->

- **Screenshots:** headless Playwright, a couple in the PR body via
  `npm run pr-shots -- before.png after.png`. Never for a paid scene. For a
  visualization change, also run `npm run dev` and give the scene link it
  prints, not the gallery root.
- **A changed scene:** run `npm run scene-check -- <ids> --against origin/main`
  with the checks and put its last table in the PR. A scene that got worse
  than main on any figure the change didn't mean to move isn't ready. Its
  sheets are for looking at; the ones in the PR go through `pr-shots`.
- **Before the rebase:** if a coder agent made part of this change, run
  `node tools/workflow-stats.mjs handoff-ship` first: a rebase before it
  would count main's changes as yours in the handoff stats.
- **PR:** in the body, keep the screenshots that still hold; `/release`
  writes the release notes from PR bodies, so it must describe the whole
  branch.
- **After the PR:** leave the record that lets it be merged with nobody looking:
  `node tools/runner-gate.mjs record <pr> --review <found>/<fixed>/<rejected>/<deferred>`
  (or `--review skipped`), with `--scene <id>=pass/better` for each scene it
  changed and `--tempo pass` after `npm run eval:tempo`. The tool's header has
  the values. Do it again after a later push: a record is about one commit.
- **After the PR:** record the difficulty and tokens of each issue it closes,
  also when the labels held: `npm run difficulty -- record <issue> --actual …
  --human … --tokens session --pr <pr> --why "…"`, adding earlier sessions'
  tokens. `docs/issue-labels.md` says how to judge it. Skip it when the PR
  closes no issue.
