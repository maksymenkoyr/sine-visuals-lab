---
description: Walk the checklist for adding a new scene, including the auto-tune invariant
argument-hint: <sceneId>
---

Walk `docs/adding-a-scene.md` end to end for a new scene `$1`:

1. Implement `Scene` (`src/render/scene.ts`), normally via `createFullscreenScene`
   (`src/render/fullscreenScene.ts`). Look at an existing scene in
   `src/render/scenes/` close in spirit before writing from scratch.
2. Declare `settings: SceneSetting[]` — each key becomes a `uniform float
   u<Key>` and a device-menu control. Every setting that is an *amount of
   reaction to the music* gets a `drive` (see `src/render/drives.ts`'s
   header): read it through the generated `<key>Drive(signal)` in GLSL or
   `drives.value`/`drives.fired` in JS, never the signal directly, so the
   user can pick what it reacts to. Default it to the one signal it reads,
   or, when it sums several, to an `add` patch with one weighted source per
   signal, so it starts on real wires. Keep `"scene"` with a `sceneLabel`
   for a mix no patch can write; the panel shows it as dimmed ghost wires.
3. Register it as two files (`src/render/scenes/sceneModules.ts` has the
   contract): a card, `src/render/scenes/<unit>.card.ts` or
   `src/render/scenes/<unit>/card.ts`, exporting `card` (a `SceneCard`: id,
   name, settings), `loadBody` (a dynamic `import()` of the body) and
   `export const gallery = { stage: "development", added: "<today, YYYY-MM-DD>" } as const;`;
   and the body, `<unit>.ts` or `<unit>/index.ts`, exporting the scene built
   from `...card`. The card imports no body or GLSL (`tests/sceneCards.test.ts`
   checks it; `src/render/scenes/storm.card.ts` is an example). A new scene
   starts In development unless the user says otherwise. Don't edit
   `src/render/scenes/index.ts`: it finds the scene on its own.
4. Set `minQuality` on the card if the scene should degrade or disable below
   some hardware quality preset (`src/render/quality.ts`). Set `energy` there
   too: Autopilot picks scenes by it (`docs/adding-a-scene.md` says how to find
   the number).
5. **Check the invariant before calling it done** — see `docs/adding-a-scene.md`
   for the full statement: every setting with an `auto` weight table must
   reproduce its plain `default` when all dials sit at `NEUTRAL`
   (`musicProfile.ts`), and the weight table itself should follow the magnitude
   convention in `autoTune.ts`'s header comment (worked examples in
   `caustics.ts`/`meshGrid.ts`).
6. Run `npm run typecheck` — catches a mismatched uniform name or a missing
   `Scene` method.
7. Start `npm run dev` and give the user the direct link it prints for `$1` —
   not the gallery root (see the standing rule in `CLAUDE.md` for the URL form).
8. Run the tuning loop (`/tune $1`) at a couple of BPMs with `?audio=synthetic`
   and confirm the probe shows every setting's `mode` as `"manual"` until you
   switch it to auto in the device menu, `"auto"` after. Finish with the
   loop's real-audio check (`tools/tune-real.mjs`): the scene must react to
   a real song and stay still in silence, apart from motion it has by design.
9. `npm run scene-check -- $1`: the scene has to fill the frame, follow the
   music and rest in silence, and no control may be dead. `docs/scene-bar.md` is the
   bar it should reach, and `/scene-factory` takes it there.
10. Start the scene's record: copy `docs/scenes/_template.md` to
   `docs/scenes/$1.md` and fill in what's known — references (if `/ref` was
   run, its links, timestamps and bundle name), the first entries of
    "Decisions and pivots", and "Resume here". It ships in the same PR as the
    scene (standing rule in `CLAUDE.md`).

Report which steps are done and flag anything skipped.
