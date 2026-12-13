<!-- This repo's additions to the global finish-changes skill, by its step
names. Only what differs from that skill goes here. -->

- **Checks:** `npm run check` (the `tools/check.mjs` header lists its steps
  and fixes). CI and deploys run the same command; the pre-push hook runs
  only its `--changed` form, so run the whole command here.
- **Screenshots:** headless Playwright, a couple in the PR body via
  `npm run pr-shots -- before.png after.png`. Never for a paid scene. For a
  visualization change, also run `npm run dev` and give the scene link it
  prints, not the gallery root.
- **Before the rebase:** if a coder agent made part of this change, run
  `node tools/workflow-stats.mjs handoff-ship` first: a rebase before it
  would count main's changes as yours in the handoff stats.
- **PR:** in the body, keep the screenshots that still hold; `/release`
  writes the release notes from PR bodies, so it must describe the whole
  branch.
- **After the PR:** record the difficulty and tokens of each issue it closes,
  also when the labels held: `npm run difficulty -- record <issue> --actual …
  --human … --tokens session --pr <pr> --why "…"`, adding earlier sessions'
  tokens. `docs/issue-labels.md` says how to judge it. Skip it when the PR
  closes no issue.
