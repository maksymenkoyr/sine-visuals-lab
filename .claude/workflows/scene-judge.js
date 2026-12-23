export const meta = {
  name: 'scene-judge',
  description: 'Two judges per scene compare an old and a new picture without knowing which is which; both must prefer the new one. A third agent counts what each picture holds of the bar',
  whenToUse: 'Run through /scene-factory, after a changed scene has been measured again and `scene-check --against` has written the unlabelled pairs.',
  phases: [
    { title: 'Judge', detail: 'two judges per scene, sides mirrored' },
    { title: 'Mark', detail: 'one agent per scene scores both pictures on the sixteen points of the bar' },
  ],
}

// The last gate before a changed look is offered to the owner. A judge gets two
// sheets, A and B, of the same scene over the same seconds of the same song, and
// says which one they would rather watch. tools/scene-check.mjs decided which
// side is new; that answer never enters a prompt and is applied here, after the
// judges have spoken. The second judge gets the sides swapped, so a habit of
// preferring "A" cancels out.
//
// Judges may only refuse. They are good at telling a finished look from a worse
// one and useless at picking between new ideas, so they get no way to suggest
// anything that is built. What the owner made or asked for is not put to them.
//
// The marker answers the other question, how far a scene still is from finished:
// it scores both sheets on every point of the bar, as unlabelled as the judges
// get them. It has no vote. The judges never see the bar, so they can't prefer a
// picture for ticking boxes.
//
// They run as Explore, which loads neither CLAUDE.md nor the memory index (that
// index names the owner's past picks), and are asked whether anything they saw
// gave the answer away; a leaked verdict doesn't count.
//
// args: the pairs.json that run wrote. `what` is one or two sentences on what the
// scene is meant to be, taken from its plan; write it yourself when it is empty
// or when the new picture is meant to be something else.
//   { bar: '<docs/scene-factory.md>', need: 65,
//     pairs: [{ id, what, a: '<sheet>', b: '<sheet>', newIs: 'a' | 'b' }] }

const { pairs, bar, need = 65 } = args
const unsaid = pairs.filter((p) => p.newIs !== 'a' && p.newIs !== 'b').map((p) => p.id)
if (unsaid.length) throw new Error(`newIs has to be 'a' or 'b' for ${unsaid.join(', ')}: pairs.json says which`)

const VERDICT = {
  type: 'object',
  required: ['prefer', 'sure', 'why', 'worse_in', 'leaked'],
  properties: {
    prefer: { type: 'string', enum: ['first', 'second', 'neither'] },
    sure: { type: 'integer', minimum: 50, maximum: 100, description: '50 is a coin toss' },
    why: { type: 'string', description: 'What decided it, two sentences, about the picture' },
    worse_in: { type: 'string', description: 'The strongest point of the one you did not prefer' },
    leaked: { type: 'boolean', description: 'true if a file name, a caption or anything else told you which one is the newer version' },
  },
}

const POINTS = 16
const MARKS = {
  type: 'object',
  required: ['points', 'leaked'],
  properties: {
    points: {
      type: 'array',
      minItems: POINTS,
      maxItems: POINTS,
      items: {
        type: 'object',
        required: ['n', 'bold', 'first', 'second', 'seen'],
        properties: {
          n: { type: 'integer', minimum: 1, maximum: POINTS },
          bold: { type: 'boolean', description: 'whether the list prints this point in bold' },
          first: { type: 'integer', minimum: 0, maximum: 2, description: '0 missing, 1 partly, 2 there' },
          second: { type: 'integer', minimum: 0, maximum: 2 },
          seen: { type: 'string', description: 'What in the two pictures decides it, short' },
        },
      },
    },
    leaked: VERDICT.properties.leaked,
  },
}

const SHEET =
  `Each sheet shows the same seconds of the same song. Rows are ten seconds apart, columns a third of a second apart; the last row is the scene in silence.`

const mark = async (pair) => {
  const m = await agent(
    `Row 5 (Sonnet 5.6 · medium): scoring two pictures on sixteen written points; not row 7 because each point needs an eye for light and depth.\n\n` +
      `Two versions of one scene from a music visualizer. The scene is meant to be: ${pair.what}\n\n` +
      `First: ${pair.a}\nSecond: ${pair.b}\n\n` +
      `Read the section "The bar" of ${bar}: ${POINTS} numbered points a finished scene holds. Then open both sheets with the Read tool. ${SHEET}\n\n` +
      `Score every point for both, one point at a time, from what is in the pictures: 0 missing, 1 partly, 2 there. Score each sheet on its own; a point can go to both or to neither. Be strict: "there" means a stranger would agree without being told. Open no other file. If anything told you which one is newer, set leaked.`,
    { label: `${pair.id} bar`, phase: 'Mark', agentType: 'Explore', model: 'sonnet', effort: 'medium', schema: MARKS },
  )
  if (!m || m.leaked) return null
  const [newer, older] = pair.newIs === 'a' ? ['first', 'second'] : ['second', 'first']
  const side = (s) => {
    const missing = m.points.filter((p) => p[s] === 0)
    return {
      score: m.points.reduce((sum, p) => sum + p[s], 0),
      of: POINTS * 2,
      missing: missing.map((p) => `${p.n}: ${p.seen}`),
      holds: missing.length <= 3 && !missing.some((p) => p.bold),
    }
  }
  return { old: side(older), new: side(newer), worse: m.points.filter((p) => p[newer] < p[older]).map((p) => `${p.n}: ${p.seen}`) }
}

const judge = (pair, mirrored) => {
  const [first, second] = mirrored ? [pair.b, pair.a] : [pair.a, pair.b]
  return agent(
    `Row 5 (Sonnet 5.6 · medium): comparing two pictures and saying which one a viewer would rather watch; not row 7 because it needs taste.\n\n` +
      `Two versions of one scene from a music visualizer, shown on a big screen at a party or behind a performer. The scene is meant to be: ${pair.what}\n\n` +
      `First: ${first}\nSecond: ${second}\n\n` +
      `Open both with the Read tool. ${SHEET}\n\n` +
      `Which one would you rather have on that screen? Weigh, in this order: does a single frame look finished (light, depth, colour, a place for the eye to land); does it move with the music from column to column without losing the picture; does it go anywhere from row to row; does it rest in silence without dying. A busier or brighter sheet is not better for that alone.\n\n` +
      `Say "neither" if you would not notice the swap. Open no other file. If anything told you which one is newer, set leaked.`,
    { label: `${pair.id} ${mirrored ? 'B' : 'A'}`, phase: 'Judge', agentType: 'Explore', model: 'sonnet', effort: 'medium', schema: VERDICT },
  ).then((v) => {
    if (!v) return null
    const side = v.prefer === 'neither' ? null : (v.prefer === 'first') !== mirrored ? 'a' : 'b'
    return { ...v, choseNew: side === null ? null : side === pair.newIs }
  })
}

const results = await pipeline(pairs, async (pair) => {
  const [marks, ...votes] = await parallel([() => mark(pair), () => judge(pair, false), () => judge(pair, true)])
  const counted = votes.filter((v) => v && !v.leaked)
  const yes = counted.length === 2 && counted.every((v) => v.choseNew === true && v.sure >= need)
  const no = counted.some((v) => v.choseNew === false)
  const verdict = yes ? 'new' : no ? 'old' : 'no clear difference'
  const said = votes.map((v) => (v ? `${v.choseNew === null ? 'neither' : v.choseNew ? 'new' : 'old'} ${v.sure}%` : 'no vote')).join(', ')
  log(`${pair.id}: ${verdict} (${said})${marks ? `; bar ${marks.old.score} → ${marks.new.score} of ${marks.new.of}${marks.new.holds ? ', holds it' : ''}` : ''}`)
  return { id: pair.id, verdict, votes, bar: marks }
})
return results.filter(Boolean)
