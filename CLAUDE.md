A browser-based, real-time WebGL2 audio visualizer.

- Before starting, grep `origin/main` for the change, read any related open
  issue (`gh issue list --search`; it may hold what the work needs), and read
  the description of any related open PR (its diff only if the overlap is
  still unclear). The PR closes or refers to the issue.
- Explain code in a comment at the top of its file. Write a doc in `docs/`
  only for an explanation that spans several files.
- Inside a file, comment only a non-obvious why: a constraint, a trap, a
  measured or tuned value, a link to another file. Never narrate what the
  code does or how it got there; git keeps the history.
- In comments and docs, don't copy numbers or lists from the code: name the
  variable that holds them ("the dials in `MUSIC_DIALS`", not "the seven
  dials"). Dated notes (`docs/status.md`, a scene record's measurements and
  dated decisions) are the exception.
- Keep answers short: at most five plain lines, deeper only into the part I
  pick. When I ask why or what something means, answer and stop: no edits,
  plans or artifacts unless I ask.
- Never sign off how a scene reacts on synthetic audio alone: run
  `tools/tune-real.mjs` (a real song, then silence) and report its table.
- The repo is AGPL-3.0-or-later. New dependencies must be permissively
  licensed (MIT, BSD, Apache-2.0, ISC, OFL or similar), never GPL, LGPL or
  AGPL; `CONTRIBUTING.md` says why. Any third-party code bundled into the
  client gets an entry in `THIRD-PARTY-NOTICES.md`.
- Don't port third-party implementations into a scene; write it as
  independent work.
- Every free scene has a record, `docs/scenes/<id>.md`, started from
  `docs/scenes/_template.md`. Read it before touching the scene, update it in
  the same PR as any change to the scene, and keep what the scene was built
  with as its "Materials" section says. Records are public: credit references
  as inspiration or study, and never put downloaded reference media in this
  repo.
- Paid scenes are closed. Their code, record and materials live in the
  private scenes repo, checked out at the gitignored
  `src/render/scenes/private/` (the contract: the
  `src/render/scenes/privateScenes.ts` header). Nothing about them — code,
  record, references, screenshots — goes into this repo, a public branch or a
  public PR.
- Every issue you file gets a difficulty label (`high dif`, `mid dif`,
  `low dif`), a token label (`<100K tok` to `>10M tok`) and, when a person is
  needed at some point or likely (over 30%), `human`.
  `docs/issue-labels.md` has the rules; a hook refuses a new issue without a
  difficulty and a token label, and `/finish-changes` records the difficulty the work
  actually had and the tokens it took.
- An agent is one subagent this session starts and reads back, like
  `builder`. A workflow is a script in `.claude/workflows/` that runs
  several agents, like `/plan-code-review`. Start a workflow only when I type
  its command or say "workflow"; never on your own.
- `/handoff` here: issues on this repo are public, so paid-scene work and
  anything I say isn't public goes in issues on the private scenes repo
  (`gh ... -R <owner/repo>` from `git -C src/render/scenes/private remote
  get-url origin`; if it lacks the labels, `gh label clone <this owner/repo>
  -R <private>` once). A public issue never names or links a private one.
  Besides the labels above, a part with written steps gets `plan`, a research
  part `research`, and a parent with sub-issues a topic label they all share.
  An issue's Read first names the headers listed here and scene records.
- Hand work on with `/handoff`: issues for a later session. Once a change is
  settled (I asked for it, straight away or after we discussed or researched
  it), build it with `/plan-build` (you plan, a `builder` agent builds on the
  model and effort `~/projects/agent-models.md` gives the build, its
  difficulty rated by `docs/issue-labels.md`) when I name
  it ("plan-build", "plan build"; "haiku coder" means plan-build on Haiku),
  or unasked when it's plainly large and mechanical (new modules with tests,
  one edit across many files). If it might fit but isn't obvious, suggest
  it; don't weigh it.
- Finish every change with `/finish-changes`, and close a session with `/wrap`.
