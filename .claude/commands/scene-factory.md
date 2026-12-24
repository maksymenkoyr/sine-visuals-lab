---
description: Bring a scene to a finished state — measure it, find what's wrong with it and its controls, fix it, prove it blind — or build a new one from an idea
argument-hint: <sceneId>[,<sceneId>] [your direction in words] | new <idea>
---

Take $ARGUMENTS through the line in `docs/scene-factory.md`. Read that file
first: it holds the steps and the rules for controls. The bar is
`docs/scene-bar.md`.

**Direction.** Words after the scene id are the owner's direction. Write them,
dated and in their own words, under "## Direction" in `docs/scenes/<id>.md` (add
the section after "Decisions and pivots" if it isn't there) and read what is
already under it: older directions still hold unless a newer one replaces them.

**An existing scene**

1. `npm run scene-check -- <ids> --before`: a scene takes a minute or two. Look at
   `moments.jpg` and at the strip of every control with a finding, yourself,
   before any agent does.
2. Run the workflow `scene-deep-check` with
   `{ scenes, reports: "<cache>/scene-check/before", repo: "<this checkout>", steer,
   notes }`. The script prints the folder, and only `--before` writes there, so
   the builder compares with what the plan was made from. `steer` maps a scene id
   to its directions, `notes` to what you saw yourself and where you would take
   it, which only the weighing agent reads. On a second round `notes` opens with
   what the last plan (`plans/<id>.json`) put off as "Next round:". At most
   three scenes a run: each takes three agents.
3. `npm run scene-check -- --plans <the run's result file>` keeps each plan as
   `plans/<id>.json`. Check the plan against the strips, and edit the file where
   you can see it is wrong. Show the owner the list in a few lines and go on; they
   can stop you. Only what is under `ask` waits for them, and the rest doesn't
   wait for that.
4. Run the workflow `scene-build` with `{ scenes: [{ id, steer, notes }], base,
   reports: "<cache>/scene-check" }`; `base` is a branch that has this check.
   Each scene gets a builder in its own worktree and branch (`scene-<id>`), which
   measures and looks after every change. Look at its sheet yourself, and at
   full size with `--stills 2,12,22`: teeth on edges, steps in a gradient, speckle
   and a first second of noise don't show on a sheet.
5. `npm run scene-check -- <id> --only scene --at <branch> --against origin/main`,
   `<branch>` being the one the builder returned.
   Nothing may get worse that the plan didn't mean to change. A default you doubt
   needs no edit to try: `--set <key>=<value>,<key>=<value>` draws the scene with
   other values, on its own sheet. Then the real-song table of
   `tools/tune-real.mjs`, which CLAUDE.md asks for.
6. Pass the `pairs.json` that run wrote to the workflow `scene-judge`, at most
   three pairs a run, with `what` true of both pictures: it must not say which
   one is new. A scene the judges refuse goes back to step 4
   once, with their reasons as `notes` and `from: "scene-<id>"`, which puts the
   second round on `scene-<id>-2`; so does one that still misses a bold point
   of the bar. Refused twice, the picture goes back to what it was and the control
   fixes stay. To raise a scene that passed, run steps 1 to 3 on it again, as it is
   on its branch and not in this checkout: `--at <branch>` in step 1, and in step 2
   the `worktree` its builder returned as `repo`, with this checkout as `guide`:
   the bar and the lessons there may be newer. Then step 4 with `from` that
   branch and `replanned: true`.
7. The record: what changed, what was cut and why, the numbers before and after,
   what was refused. Then `/finish-changes`, one draft per scene, with the
   before and after sheets in it.

**A new scene** (`new <idea>`)

1. The idea is the owner's, or the next open issue that has one. Say back in two
   sentences what will be on screen and what moves it, with the drawing the bar
   asks for: the subject, the plane behind it, where the light comes from, two or
   three families of hue, what a kick does and what thirty seconds do.
2. If it follows a video, `/ref` measures it first.
3. `/new-scene <id>` for the wiring. One sketch, eight controls at most, drawn
   well enough to pass the fast check; not several to choose from.
4. Then steps 1 to 7 above, until it holds the bar. It starts In development.

Agents: rows and prompts as `~/projects/agent-models.md` says. Two builders at
once each need their own worktree.
