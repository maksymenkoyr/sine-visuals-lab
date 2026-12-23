export const meta = {
  name: 'scene-deep-check',
  description: 'Per scene: what must stay (record and code), what the pictures show (without having read the record), then one weighed list of changes',
  whenToUse: 'Run through /scene-factory, after `npm run scene-check -- <ids> --before` has written its reports.',
  phases: [
    { title: 'Keep', detail: 'what the owner asked for, and what each control does in the code' },
    { title: 'Look', detail: 'what the strips and song sheets show, scored against the bar' },
    { title: 'Weigh', detail: 'numbers, eyes and record into one list of changes' },
  ],
}

// The half of the scene check that has eyes. The fast check (tools/scene-check.mjs)
// measures; this reads its numbers and pictures together. Three agents a scene,
// and what each one is not told matters as much as its task:
//
// - Keep reads the scene's record and code and never sees the numbers, so it
//   reports what the owner asked for without arguing for or against a finding.
// - Look sees only pictures, numbers and the bar (docs/scene-bar.md). It
//   doesn't know which control someone fought for, so "I can't see this do
//   anything" is an observation.
// - Weigh has both, and must say which of the three (numbers, eyes, record)
//   each change rests on. A control the owner asked for by name is repaired or
//   put to the owner, never quietly deleted.
//
// Nothing here edits a file. /scene-factory builds what comes out, measures it
// again and has it judged blind (scene-judge.js).
//
// Agents that only read run as Explore: it loads neither CLAUDE.md nor the
// memory index, which lists the owner's past picks.
//
// args: { scenes: ['caustics', 'sky'], reports: '<cache>/scene-check/before',
//         repo: '<checkout to read>', steer: { sky: 'the owner\'s words, if any' },
//         guide: '<checkout whose bar and scene-factory.md count, when repo is an older one>',
//         notes: { sky: 'ideas from whoever runs the line, for Weigh alone' } }

const { scenes, reports, repo, guide = repo, steer = {}, notes = {} } = args
if (!/\/before\/?$/.test(reports)) throw new Error('reports has to be the before/ folder, which `npm run scene-check -- <ids> --before` writes: any other changes while the plan is made')
const BAR = `${guide}/docs/scene-bar.md`
const LESSONS = `${guide}/docs/scene-factory.md`

const KEEP = {
  type: 'object',
  required: ['what', 'keeps', 'controls', 'known_faults'],
  properties: {
    what: { type: 'string', description: 'What the scene shows, two sentences' },
    keeps: {
      type: 'array',
      description: 'Everything the owner asked for, approved or turned down, that a polish pass could undo',
      items: {
        type: 'object',
        required: ['what', 'source', 'strength'],
        properties: {
          what: { type: 'string' },
          source: { type: 'string', description: 'date and the record\'s own words, short' },
          strength: { type: 'string', enum: ['asked for', 'approved', 'turned down the opposite', 'builder\'s choice'] },
        },
      },
    },
    controls: {
      type: 'array',
      items: {
        type: 'object',
        required: ['key', 'does', 'owner_asked', 'note'],
        properties: {
          key: { type: 'string' },
          does: { type: 'string', description: 'What the code does with it, one sentence, with the file and line that reads it' },
          owner_asked: { type: 'boolean', description: 'true only if the record says the owner asked for this control' },
          note: { type: 'string', description: 'When it can have no effect, what caps it, which other control it repeats; empty if nothing' },
        },
      },
    },
    known_faults: { type: 'array', items: { type: 'string' } },
  },
}

const LOOK = {
  type: 'object',
  required: ['controls', 'bar', 'gaps', 'first_impression'],
  properties: {
    first_impression: { type: 'string', description: 'What the defaults look like to someone who has never seen the app, and what is weakest about them' },
    controls: {
      type: 'array',
      items: {
        type: 'object',
        required: ['key', 'seen', 'verdict', 'why', 'sure'],
        properties: {
          key: { type: 'string' },
          seen: { type: 'string', description: 'What visibly changes from the top row to the bottom row; "nothing" is an answer' },
          verdict: { type: 'string', enum: ['good', 'does nothing', 'too weak', 'range too narrow', 'range too wide', 'better default', 'repeats another', 'unclear name'] },
          to: { type: 'string', description: 'The new range, default or partner, when the verdict needs one' },
          why: { type: 'string' },
          sure: { type: 'integer', minimum: 0, maximum: 100 },
        },
      },
    },
    bar: {
      type: 'array',
      description: 'One entry per numbered property of the bar',
      items: {
        type: 'object',
        required: ['n', 'score', 'evidence'],
        properties: { n: { type: 'integer' }, score: { type: 'integer', minimum: 0, maximum: 2, description: '0 missing, 1 partly, 2 there' }, evidence: { type: 'string' } },
      },
    },
    gaps: {
      type: 'array',
      description: 'The three to five changes to the picture that would raise it most, best first',
      items: {
        type: 'object',
        required: ['what', 'how', 'raises', 'sure'],
        properties: {
          what: { type: 'string' },
          how: { type: 'string', description: 'Concrete enough to build: what is drawn, how bright, what moves it' },
          raises: { type: 'string', description: 'Which numbered properties it raises' },
          sure: { type: 'integer', minimum: 0, maximum: 100 },
        },
      },
    },
  },
}

const PLAN = {
  type: 'object',
  required: ['summary', 'changes', 'leave', 'ask'],
  properties: {
    summary: { type: 'string', description: 'What is wrong with the scene and what the plan does about it, three sentences' },
    changes: {
      type: 'array',
      description: 'In the order to build them',
      items: {
        type: 'object',
        required: ['kind', 'key', 'to', 'why', 'rests_on', 'check', 'sure'],
        properties: {
          kind: { type: 'string', enum: ['delete', 'merge', 'repair', 'range', 'default', 'rename', 'wire', 'picture'] },
          key: { type: 'string', description: 'The setting key, or a short name for a picture change' },
          to: { type: 'string', description: 'Exact: the new min/max, the new default, the partner and how values map, the new label, or what to draw' },
          why: { type: 'string' },
          rests_on: { type: 'string', enum: ['numbers', 'eyes', 'numbers and eyes', 'record', 'all three'] },
          check: { type: 'string', description: 'What the next scene-check run must show if this worked' },
          sure: { type: 'integer', minimum: 0, maximum: 100 },
        },
      },
    },
    leave: { type: 'array', items: { type: 'object', required: ['what', 'why'], properties: { what: { type: 'string' }, why: { type: 'string' } } }, description: 'Findings not acted on, and why' },
    ask: {
      type: 'array',
      description: 'Only what the owner alone can settle: a change that undoes something they asked for',
      items: { type: 'object', required: ['question', 'recommend', 'why'], properties: { question: { type: 'string' }, recommend: { type: 'string' }, why: { type: 'string' } } },
    },
  },
}

const keep = (id) =>
  agent(
    `Row 5 (Sonnet 5.6 · medium): reading a long record and its code and judging which sentences are the owner's; not row 7 because telling a wish from a builder's note needs judgement.\n\n` +
      `Scene "${id}" of a browser music visualizer. Repo: ${repo}. Someone is about to polish this scene: cut controls, change ranges and defaults, improve the picture. Find what they must not undo.\n\n` +
      `Read ${repo}/docs/scenes/${id}.md (all of it, it is long; the newest entries win over older ones), then the scene's card and body: ${repo}/src/render/scenes/${id}.card.ts and ${id}.ts, or ${repo}/src/render/scenes/${id}/card.ts and index.ts.\n\n` +
      `"The owner", "the user", "asked for", "approved", "turned down" mark the owner's words. A measured or tuned value with no such word is a builder's choice: list it only when undoing it would bring back a bug.\n` +
      `For every setting in the card without \`dev: true\`: what the code does with it, whether the owner asked for this control by name, and when it can have no effect (another setting at zero, a mode not picked, a clamp).\n` +
      `known_faults: what the record's "Known issues and next steps" still lists as open.\n\n` +
      `Report facts. Don't propose changes. Don't open other folders.`,
    { label: `keep ${id}`, phase: 'Keep', agentType: 'Explore', model: 'sonnet', effort: 'medium', schema: KEEP },
  )

const look = async (id) => {
  const first = await lookOnce(id, '')
  if (!first || first.controls.length) return first
  log(`${id}: the pictures were not found, looking again`)
  return lookOnce(id, `An agent before you found no pictures because it looked in the checkout it was started in. They are in ${reports}/${id}/, which is another folder: begin with \`ls ${reports}/${id} ${reports}/${id}/controls\`.\n\n`)
}

const lookOnce = (id, again) =>
  agent(
    `Row 5 (Sonnet 5.6 · medium): looking at some thirty pictures and judging what a viewer sees; not row 7 because it needs taste and comparison, which a sweep does not.\n\n` +
      `You judge one scene of a browser music visualizer from pictures. You have not seen its history and should not look for it: read only the files named here, by the full paths as written (they are not in the folder you start in).\n\n` +
      again +
      `1. ${BAR}: sixteen numbered properties of a finished scene.\n` +
      `2. ${reports}/${id}/moments.jpg: the scene over half a minute of a song (rows are 10 s apart, columns a third of a second), and in silence in the last row. Look at it before anything else and write first_impression from it.\n` +
      `3. ${reports}/${id}/report.md: the measured numbers and what the fast check found.\n` +
      `4. Every picture in ${reports}/${id}/controls/: one strip per control. A row is one value, low to high; the yellow row is the default; "past the end" rows show what lies outside the slider; columns are the same three moments of the same song in every row. LOOK at every strip with the Read tool.\n\n` +
      `For each control say what visibly changes down the strip, in words a person at a party would use, then the verdict. Judge the range by the strip: too narrow when the last rows are still mild and the "past the end" row looks better or simply further; too wide when some rows are ugly, empty, washed out or identical. Judge the default by whether another row makes a better first picture. A control that changes the picture only in a way nobody would reach for is "too weak". When two strips tell the same story, say "repeats another" and name it.\n` +
      `Then score the sixteen properties on the default picture, and name the three to five changes to the picture that would raise it most.\n\n` +
      `The fast check's numbers are right about size and blind to beauty. Where your eyes and a number disagree, say so in "why". Don't guess at code.` +
      (steer[id] ? `\n\nThe owner's direction for this scene, which outranks the bar: ${steer[id]}` : ''),
    { label: `look ${id}${again && ' again'}`, phase: 'Look', agentType: 'Explore', model: 'sonnet', effort: 'medium', schema: LOOK },
  )

const weigh = (id, kept, seen) =>
  agent(
    `Row 3 (Opus 5.6 · medium): merging three sources that disagree into one plan a builder can follow; not row 5 because the call between them is the whole task.\n\n` +
      `Scene "${id}" of a browser music visualizer, repo ${repo}. The owner's words for this work: "some controls are unneeded, some have bad range either too narrow or too wide and default setup is behind", "delete useless controls", and to bring their scenes to the level of commercial VJ software.` +
      (steer[id] ? ` For this scene: ${steer[id]}` : '') +
      `\n\nYou have the numbers (${reports}/${id}/report.md, and report.json beside it for every value tried), and two agents' reports below. You may open the strips in ${reports}/${id}/controls/ and moments.jpg to settle a disagreement, and the scene's card and code in ${repo}/src/render/scenes/ to make a change exact.\n\n` +
      `Write the list of changes, in the order to build them.\n` +
      `- delete: a control nobody can see, or that only works in a corner nobody visits. merge: two controls telling one story; say which key survives and what it now does. repair: the owner asked for it and it doesn't do what its label says.\n` +
      `- A control the owner asked for by name is never deleted: repair it, or put it under ask.\n` +
      `- range: new min and max such that both ends are worth visiting and every step shows. Keep the default's picture where it is unless you also change the default.\n` +
      `- default: only where another value plainly makes a better first picture or a clearer answer to the music. Check the values together: two better defaults can be worse at once.\n` +
      `- picture: at most three, the ones that raise the scene most for the work. Concrete: what is drawn, where in the code, how bright, what moves it. Within the scene's own idea, never a new scene.\n` +
      `- If the scene's line in report.md has a note about its light or about looking alike ten seconds later, or the pictures report scores 12, 14 and 15 all below 2, one of the three goes to that, and its check names the value "Light swings" or "Change in 10 s" has to reach: halfway to the finished scenes is a good round. Read "Where light and change come from" in ${LESSONS} before you say what moves it. Taking the scene to a framing, a scale, an arrangement or a light it can already be brought to by hand is not a new scene.\n` +
      `- Aim for a scene a person can learn in a minute: about eight controls in plain view, never more than twelve; what is worth keeping but rarely touched goes behind \`advanced\`.\n` +
      `- Every change names what it rests on and what the next scene-check run must show if it worked.\n` +
      `- leave: findings you don't act on, with the reason. One put off for room and not for taste starts with "Next round:". ask: only what undoes something the owner asked for.\n\n` +
      (notes[id] ? `NOTES FROM WHOEVER RUNS THE LINE, not the owner's words; weigh them like any finding: ${notes[id]}\n\n` : '') +
      `Edit nothing.\n\nWHAT MUST STAY AND WHAT THE CODE DOES:\n${JSON.stringify(kept)}\n\nWHAT THE PICTURES SHOW (written without knowing the record):\n${JSON.stringify(seen)}`,
    { label: `weigh ${id}`, phase: 'Weigh', agentType: 'worker', model: 'opus', effort: 'medium', schema: PLAN },
  )

const plans = await pipeline(
  scenes,
  (id) => parallel([() => keep(id), () => look(id)]),
  async ([kept, seen], id) => {
    if (!kept || !seen) {
      log(`${id}: ${kept ? 'the pictures' : 'the record'} could not be read, no plan`)
      return { id, kept, seen, plan: null }
    }
    return { id, kept, seen, plan: await weigh(id, kept, seen) }
  },
)
return plans.filter(Boolean)
