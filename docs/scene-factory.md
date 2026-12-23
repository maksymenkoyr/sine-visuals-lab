# Scene factory

How a scene gets from an idea, or from "it draws something", to finished. Run it
with `/scene-factory <id>` for a scene that exists, or `/scene-factory new <idea>`.

## The line

| Step | Who | What comes out |
|---|---|---|
| 1. Direction | the owner, or nobody | a line under "Direction" in the scene's record |
| 2. Fast check | `npm run scene-check -- <id>`, no judgement | numbers for the scene, one verdict and one picture strip per control |
| 3. Deep check | `.claude/workflows/scene-deep-check.js`, three agents | one list of changes, each with what it rests on and how to test it |
| 4. Build | a builder, from that list | the scene, its card and its record changed |
| 5. Fast check again | `npm run scene-check -- <id> --at scene-<id> --against origin/main` | the same table, before and after |
| 6. Blind judges | `.claude/workflows/scene-judge.js`, three agents | yes or no to the new look, and how much of the bar each picture holds |
| 7. Pull request | `/finish-changes` | one draft per scene, with both tables and both pictures |

The line runs to the end on its own. The owner can step in anywhere, by saying
it: a direction before step 3, a change to the list after it, a no at the end.
What they say goes under "Direction" in the record in their own words, dated, and
outranks everything below: the list, the bar and the judges.

A new scene starts at step 4 with one sketch of the idea, never a choice of
several: judging a finished scene works, picking among rough ones doesn't. From
there it goes round steps 2 to 6 like any other until it holds the bar.

## What each check is for

The fast check is right about size and blind to beauty. It plays real songs and
silence to the real scene on a virtual clock, so the same code gives the same
numbers twice, on any machine under any load. It finds an empty frame, a scene
that ignores the kick, a control that changes nothing, a range that runs out,
two controls that do one thing, an end or a second wire that breaks the picture.
It also measures how far the light swings and how different the scene looks ten
seconds later, and notes a scene that is below every finished one it was measured
beside.
The header of `tools/sceneCheckLib.mjs` defines every fault and holds every
threshold. It also gives each scene an energy from 0 (calm) to 1 (intense), so
something that picks scenes for the music can sort them without anyone's
opinion.

The deep check has eyes and the scene's history. It exists because each source
alone is wrong in its own way: the numbers call a control strong that nobody
would reach for, the eyes don't know the owner asked for it, and the record
defends everything in it. So one agent reads the record and never sees a finding,
one looks at the pictures and never sees the record, and a third weighs the two
against the numbers.

The judges see two unlabelled pictures of the same scene, old and new, sides
shuffled, and may only refuse. They can't invent a change, and they can't overrule
what the owner made or asked for. A third agent, just as blind, scores both
pictures on the bar below. It has no vote; it says how far the scene still is.

## Rules for controls

- About eight controls in plain view, never more than twelve. What is worth
  keeping but rarely touched is `advanced`.
- Delete a control nobody can see working. Merge two that tell one story. A saved
  look that still names a deleted control loads without it
  (`src/render/sceneLooks.ts`).
- Both ends of a slider are worth visiting, and every step on the way shows. If
  the last third is ugly, the range is too wide; if the picture past the end is
  better, it is too narrow.
- A default is somewhere inside the range, so a person can turn it both ways.
- A control that only works while another one is up is folded into that one, or
  shown only with it.
- The label says what the value does, not what it is hoped to look like.

## The bar

What finished scenes in commercial VJ software have in common, from studying
public footage of fourteen of them. A scene that holds the bar misses no more
than three of these, and never one in bold.

1. A shape, axis or horizon the eye lands on, still there in a thumbnail.
2. Depth: at least two planes, told apart by size, blur, haze or overlap.
3. **Real darks.** The empty part is black or a graded tone, never mid-grey.
4. **A highlight against them.** Something glows or glints.
5. The frame is used on purpose: filled, or one subject in deliberate black.
6. Surfaces are lit. A form has a gradient, a glint or a rim, so it reads as a
   material and not as a flat fill.
7. Detail at three sizes: a big shape, structure inside it, fine texture on that.
8. A chosen palette: two or three families of hue and the dark.
9. Any frozen frame could be a poster.
10. **Two things that move on their own terms**, not one layer moving as a block.
11. **A second later it is the same world, clearly moved**, not only brighter.
12. The light swings widely over a few seconds of music.
13. A hit lands on the shapes, and the dark stays dark.
14. Half a minute later something has changed: colour, layout or form.
15. More than one layout can be reached.
16. The music moves two or more separate things, one fast and one slow.

What a weak scene does instead: a flat empty backdrop, flat fills, one layer, a
whole frame that only gets brighter, every hue at once, nothing new over a song,
one size of detail, no focus, washed-out or muddy light, a bare diagram of the
sound with no world around it, a first second of noise or black, a silence as busy
as the song, the same composition ten seconds later.

A scene that is calm on purpose says so in its record, on a line starting "Calm
on purpose". It is then held to the loudness of the song instead of the kick.

### How close the first run came

Measured on 2026-12-23. Blind agents scored each scene on the bar beside its old
version and one of eight finished scenes, and once more beside another one. Of 32
points the scenes held 16.5 before, 24.5 after; the finished ones hold 26.6. Two
marks of the same picture are 1.6 points apart on average, so one scene's mark
says little and the mean of a point over all scenes says a lot:

| Point | Before | After | Finished scenes |
|---|---|---|---|
| 15. Another layout | 43% | 46% | 96% |
| 12. The light swings | 18% | 37% | 76% |
| 14. Changed after half a minute | 64% | 69% | 100% |
| 6. Surfaces are lit | 32% | 81% | 96% |
| 9. Any frame a poster | 31% | 82% | 54% |
| 8. A chosen palette | 70% | 98% | 64% |

The footage shows someone turning the knobs and ours ran untouched, so part of
the gap in layouts is the footage. The rest came from the line itself. The agent
with eyes asked for change over the song in twelve scenes, and nine plans put it
off, because the surer picture changes came first and nobody came back. The deep
check now keeps one place for it. What a plan still puts off starts with "Next
round:" under `leave`; a second round begins there.

Chrome went round again with that place kept. Both judges preferred the new
picture and its mark rose by one point: the light still stood still and the
arrangement still never changed. The plan had named no value for either, and had
wired the change to a signal that doesn't change. Since then the fast check
measures both and a plan names the value to reach.

### Where light and change come from

Six songs, 14 to 45 seconds in, on 2026-12-23:

- What swings is the beat. Bass, mids and level run through most of their range
  inside one, while loudness eased over seconds moves by a fifth. A light eased
  over a second or more stands still. What glows rises at once and falls within
  half a second, and the dark stays dark.
- No signal takes a scene anywhere in half a minute. Averaged over four seconds
  the liveliest moves a quarter of its range, and Section stays near the top until
  a break. Another arrangement needs the scene's own slow path through its
  arrangements, moved on by the beats, and a signal only leans on it.
