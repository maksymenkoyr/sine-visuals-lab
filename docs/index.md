# Documentation map

This folder is a vault: each note here owns a piece of project knowledge that has
no single owning file in the codebase. The working rules that decide what earns a
note — and what belongs in a code comment instead — live in
[`CLAUDE.md`](../CLAUDE.md) at the repo root, outside this vault. Read those
rules before adding a note here; this file doesn't restate them.

- [Architecture](architecture.md) — the cross-file map: how a sound in the room
  becomes a pixel on screen, and how that pixel reaches a second device.
- [Audio engine](audio-engine.md) — the engine behind the levels, hits, tempo and
  beat: where each stage's idea came from, what the app added, how a reading
  reaches a TV, and what it measured.
- [Feature map](feature-map.md) — every feature a visitor can meet, as a tree
  by where they meet it, each marked by how much it matters, with what the
  usage counts measured.
- [Adding a scene](adding-a-scene.md) — the mechanical steps, plus the one
  auto-tune invariant that isn't owned by any single scene file.
- [Tuning](tuning.md) — the live-tuning loop: param bus, mark, numeric probe,
  contact sheet, A/B.
- [Scene factory](scene-factory.md) — how a scene is brought to a finished
  state: the fast check that sweeps every control, the agents that read it, the
  rules for controls, and how close it got. Run by `/scene-factory`.
- [Scene bar](scene-bar.md) — sixteen points finished scenes have in common, as
  the factory's agents score a picture on them.
- [Performance](performance.md) — `npm run perf`: the dated snapshots of what
  the app costs (download, GPU per scene, frame pacing and main thread), how
  far to trust each number, and what was found.
- [Vocabulary](vocabulary.md) — the words the panel uses for wiring the sound
  into a scene (input node, jack, wire, port, animation node), mapped to the
  code's own names.
- [Video house style](video-house-style.md) — the three promo videos (release,
  hook, explainer) and the taste calls every one of them follows.
- [Issue labels](issue-labels.md) — the difficulty labels (which model builds an
  issue), the `human` label (a person is needed), the hook that enforces them,
  and the correction loop that records each issue's actual difficulty after the work.
- [Status](status.md) — what's in flight right now. The one note here that's
  expected to be rewritten wholesale each session.
- [Scene records](scenes/) — one note per scene, `scenes/<id>.md`: what it
  is, what inspired it, what was measured, every decision and pivot, what's
  still off, and how to pick it back up. New ones start from
  [the template](scenes/_template.md).
- Public scene pages, `/scenes/<id>/`: a record's `## Page` copy plus the
  media `tools/scene-page-media.mjs` films become a static page in the build
  and an entry in `sitemap.xml` (`tools/scenePagesLib.mjs` header).

The session rituals that walk these notes live in `.claude/commands/` — run `/`
in Claude Code to see them. Work handed on to later build sessions lives in
GitHub issues, written and picked up with `/handoff`; `plans/<topic>.md` holds
older plans and the ones `/exec-cheap` runs.
