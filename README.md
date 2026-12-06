# Rubik's Cube Solver

A two-phase (Kociemba) Rubik's Cube solver, written from scratch in
dependency-free TypeScript (Node 22, erasable syntax only).

## What it does

Reads `/input/<id>/cube.txt` (a 54-letter facelet string in Kociemba order,
faces U, R, F, D, L, B) for each instance `i001`–`i010` and writes
`/output/<id>/solution.txt` (moves separated by spaces, half-turn metric:
`U`, `U2`, `U'` each count as one move). Every solution is verified by
replaying it on the cube before it is written.

## Algorithm

Kociemba's two-phase search, implemented from first principles:

- **Coordinates:** corner twist (3^7), edge flip (2^11), UD-slice edge
  positions (C(12,4)), corner permutation (8!), U/D edge permutation (8!),
  slice-edge permutation (4!).
- **Pruning tables:** exact BFS depths for (flip, slice), (twist, slice),
  (corner perm, slice perm) and (edge perm, slice perm). Built at load
  (about half a second); nothing is downloaded or read from disk.
- **Search:** IDA* in both phases, with canonical move ordering (no two
  consecutive moves on the same face; of an opposite-face pair only the
  lower-numbered face comes first) and children ordered by heuristic.
  Phase 1 reaches the subgroup G1 = <U, D, R2, L2, F2, B2>; phase 2 solves
  inside G1.
- **Three axes:** the cube is solved with U/D, F/B and R/L as the phase-1
  axis (whole-cube rotations) and the shortest solution is kept.
- **Budgets are node counts, never wall-clock time**, so the program is
  fully deterministic: two runs write byte-identical outputs. A solution
  is always secured first (generous target, small budget) before any
  nodes are spent trying to shorten it, so no cube is ever left unanswered.

## Running

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## License

MIT. See LICENSE.
