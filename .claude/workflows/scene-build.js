export const meta = {
  name: 'scene-build',
  description: 'One builder per scene, each in its own worktree: applies the weighed plan, measures and looks after every change, keeps only what worked',
  whenToUse: 'Run through /scene-factory with the plans scene-deep-check returned, once they have been checked against the strips.',
  phases: [{ title: 'Build', detail: 'one agent a scene, in its own worktree' }],
}

// The step of the line that changes code. A builder gets one scene, the plan
// the deep check weighed, what must stay, and the bar (docs/scene-bar.md).
// It works the way the plan can't: it sees its own result. After every change it
// runs the fast check and looks at the sheet, and a change that didn't do what
// its `check` promised comes out again.
//
// It commits to its own branch and pushes nothing. /scene-factory reads the
// sheets, runs scene-check --against and the judges, and ships.
//
// args: { base: '<branch or sha that holds tools/scene-check.mjs>',
//         reports: '<cache>/scene-check',      // holds plans/<id>.json (scene-check --plans)
//         scenes: [{ id, steer, notes, from, replanned }] }
// steer: the owner's own words; notes: whoever runs the line; from: for a second
// round, the branch the first one ended on. The builder goes on from there, on
// `<from>-2`, because the first branch is still checked out in its worktree, and
// takes in `base` again for a newer scene-check. replanned: the deep check ran
// again since, so plans/<id>.json is new; without it the notes are the work.

const { scenes, base, reports } = args

const RESULT = {
  type: 'object',
  required: ['branch', 'sha', 'worktree', 'done', 'taken_out', 'controls_before', 'controls_after', 'before', 'after', 'looks', 'open'],
  properties: {
    branch: { type: 'string' },
    sha: { type: 'string' },
    worktree: { type: 'string', description: 'Absolute path' },
    done: { type: 'array', items: { type: 'object', required: ['what', 'effect'], properties: { what: { type: 'string' }, effect: { type: 'string', description: 'What the check or your eyes showed' } } } },
    taken_out: { type: 'array', items: { type: 'object', required: ['what', 'why'], properties: { what: { type: 'string' }, why: { type: 'string' } } }, description: 'Tried and removed, or not tried' },
    controls_before: { type: 'integer' },
    controls_after: { type: 'integer', description: 'Controls in plain view; say how many more are advanced in `looks`' },
    before: { type: 'string', description: 'The scene line of the fast check before' },
    after: { type: 'string', description: 'The same line after' },
    looks: { type: 'string', description: 'What the scene looks like now against before, honestly, and which points of the bar it still misses' },
    open: { type: 'array', items: { type: 'string' }, description: 'What the owner or a later session has to decide or do' },
  },
}

const build = ({ id, steer, notes, from, replanned }) =>
  agent(
    `Row 3 (Opus 5.6 · medium): a build that needs an eye for the picture at every step; not row 4 because each change has to be looked at and judged, not only applied.\n\n` +
      `You finish one scene of a browser music visualizer: "${id}". You are in a fresh git worktree of the repo.\n\n` +
      `SET UP\n` +
      `1. \`pwd\` and remember it; work only there. \`git checkout -b ${from ? `${from}-2 ${from}` : `scene-${id} ${base}`}\`${from ? `, then \`git merge --no-edit ${base}\` (in a conflict outside the scene's own files take ${base}'s side)` : ''}. If node_modules is missing, symlink the main checkout's (\`git worktree list\`, first line).\n` +
      `2. Read docs/scene-bar.md, docs/scene-factory.md (the rules for controls, and where light and change come from) and the header of tools/scene-check.mjs.\n` +
      `3. ${reports}/before/${id}/ holds the scene as the plan was made from it. If it is missing, \`node tools/scene-check.mjs ${id} --before\` before you change anything. Look at before/${id}/moments.jpg.\n` +
      `4. Read ${reports}/plans/${id}.json. \`plan\` is the list of changes three agents weighed, in the order to build them, with what each rests on and the check that proves it; a control it adds is meant, any other isn't. \`keep\` is what the owner asked for, approved, or turned down the opposite of: a control named there may change its range, default or place, and must still do its job.\n` +
      `5. Read the scene's card and body in src/render/scenes/, and in docs/scenes/${id}.md the sections "Resume here", "Direction" and the newest decisions.\n\n` +
      (from && replanned ? `THIS SCENE HAS BEEN THROUGH THE LINE ONCE. The newest entry in its record says what was done. The plan is a new one, made from the scene as it is now: work through it.\n\n` : '') +
      (from && !replanned ? `THIS IS THE SECOND ROUND. A first builder already worked through the plan; its entry in the record says what it did. What was still wrong is in the notes at the end: do that, and of A to C below only what it takes.\n\n` : '') +
      `BUILD, in this order\n` +
      `A. Controls: what the plan deletes, merges, repairs, re-ranges, renames or tucks behind \`advanced\`. A deleted control goes with everything only it used: uniform, code path, tests, doc comment. Fold its default in as a named constant if the picture needs it. When a range changes, the slider's old default must keep drawing the same picture unless the plan changes the default too. Then \`node tools/scene-check.mjs ${id} --only controls --controls <the ones you touched>\` and look at their strips in ${reports}/now/${id}/controls/.\n` +
      `B. Defaults, together: \`node tools/scene-check.mjs ${id} --only scene\` and LOOK at ${reports}/now/${id}/moments.jpg with the Read tool beside before/${id}/moments.jpg. Where the plan gives "Light swings" or "Change in 10 s" a value, that number in the scene line decides beside your eyes, here and in C: tune until it is there, or say in looks by how much it misses and what stops it.\n` +
      `C. Picture changes, one at a time, each followed by the same run and the same look. Judge like someone who will stand in front of the big screen, not like someone who wrote the code. Tune until it is right, up to four rounds a change; one that still isn't better comes out and goes under taken_out.\n` +
      `D. The house finish, last: \`finish\` on the card is where the shared Finish slider (src/render/pictureStage.ts: a soft glow, fine grain, darker edges, highlights that roll off) rests for this scene. Try it without editing, \`--set finish=0.3\`, and keep the lowest value that makes the picture look better, or none if it only softens it.\n` +
      `You may go beyond the plan where the sheet shows you a plain way to raise the scene against the bar, as long as it stays the same scene and nothing under \`keep\` is undone. Never add a control unless it replaces two.\n\n` +
      `Then look at it full size: \`node tools/scene-check.mjs ${id} --stills 2,12,22 --pages 1\`, every file in ${reports}/now/${id}/stills/. open.jpg is one second after the scene is picked: it has to be a picture already, not noise or black. silence.jpg has to look calmer than the others and still alive. Teeth on edges, steps in gradients and speckle show only here; fix them. Judges who saw earlier scenes blind marked these down again and again: a silence as busy and as bright as the song, the same composition ten seconds later, one flat plane, a hit that only brightens the whole frame.\n` +
      `Then the whole check once more: \`node tools/scene-check.mjs ${id}\`. No control may be dead or faint, no fault may be new. And once with \`--played 120\`, two minutes into a song: it has to pass there too, and its sheet in ${reports}/tried/${id}/ has to look as good. After it: \`npm run typecheck\`, \`npx biome check\` on the files you touched, \`npx vitest run\` on the tests that name this scene or its files, plus tests/settingGroups.test.ts, tests/drives.test.ts, tests/hitDrivers.test.ts, tests/deadSettings.test.ts, tests/signals.test.ts, tests/sceneCards.test.ts and tests/autoTune.test.ts.\n\n` +
      `THE RECORD, docs/scenes/${id}.md: one entry with today's date (\`date +%F\`) under "Decisions and pivots" with what changed, what was cut and why, the two scene lines, and what was tried and taken out; correct what is now stale in "Tuning notes", "Known issues and next steps" and "Resume here". Name songs by tempo only.\n\n` +
      `RULES\n` +
      `- If you add passes, octaves or loops, measure the frame before and after with tools/gpu-bench.mjs (its header says how, and what the figure is worth) and give both in looks. A scene that gets more than a fifth dearer has to earn it back elsewhere.\n` +
      `- Code comments: a constraint, a trap or a tuned value, nothing that narrates the change. A setting's \`description\` is one plain sentence a visitor reads.\n` +
      `- Every setting that is an amount of reaction to the music keeps a real wire by default; an unplugged one must leave the scene where the slider puts it. A setting with \`auto\` must still give its plain default at neutral dials.\n` +
      `- No third-party code. No new dependency. Nothing under src/render/scenes/private.\n` +
      `- The machine is shared: use --pages 1, one scene-check at a time, and stop what you started. Scratch files go in a folder \`mktemp -d\` made for you, never under a plain name in /tmp: others write there too.\n` +
      `- Commit with git (a normal message, ending with the line "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"). Don't push, don't open a pull request, never use git stash.\n\n` +
      (steer ? `THE OWNER'S DIRECTION, which outranks the plan: ${steer}\n\n` : '') +
      (notes ? `NOTES FROM WHOEVER RUNS THE LINE, who has looked at the sheets and the plan: ${notes}` : ''),
    { label: `build ${id}`, phase: 'Build', agentType: 'worker', model: 'opus', effort: 'medium', isolation: 'worktree', schema: RESULT },
  ).then((r) => (r ? { id, ...r } : { id, failed: true }))

return await parallel(scenes.map((s) => () => build(s)))
