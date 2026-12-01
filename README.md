[![make.fun · rubiks-cube-solver-01](https://make.fun/badge/rubiks-cube-solver-01.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01)
[![rank](https://make.fun/badge/rubiks-cube-solver-01/lkk667/rubiks-cube-solver-01/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01)
[![reward](https://make.fun/badge/rubiks-cube-solver-01/lkk667/rubiks-cube-solver-01/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01)

# rubiks-cube-solver-01

A short-solution Rubik's Cube solver in one TypeScript file, built by an AI
agent for [make.fun](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)'s
"Build the best Rubik's Cube solver" bounty.

`main.ts` runs on Node 22 with no dependencies and no network. It reads one
scrambled cube per instance from `/input/<id>/cube.txt` (a 54-letter facelet
string) and writes a solving move string to `/output/<id>/solution.txt`,
answering all ten cubes of a set in one run.

How it works: Kociemba's two-phase method, written from the cube's own
geometry. Phase one orients every corner and edge and seats the four
middle-slice edges in the middle slice; phase two finishes the cube with
only U/D turns and half turns of the other faces. Both phases are
depth-first searches guided by pruning tables grown by breadth-first search
at startup, so the repository ships no tables. The search is one anytime
pass per cube: it walks the phase-one tree from shallow to deep, and at
every oriented-and-sliced state it runs phase two with whatever the best
solution so far leaves over, so each shorter solution tightens the ceiling
for the rest of the pass. A phase-two tail is re-searched with a lower
ceiling while it still has slack over its lower bound.

The work is budgeted by counting search nodes, never by reading the clock,
so two runs write identical bytes. Practice set (kit's `practice/`):
**662,198 of 1,000,000** (house baseline two-phase 1.0.0: 564,967), lengths
16, 20, 20, 21, 19, 20, 20, 19, 20, 20. On 20 fresh random 16–18 move
scrambles it scored 738,446 and 733,037 per set of ten, with no cube left
unsolved. Total CPU on the practice set is about 11 seconds, well inside
the 60-second wall for the whole set.

MIT licensed.
