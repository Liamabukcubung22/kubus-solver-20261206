// main.ts — Rubik's Cube solver: Kociemba two-phase search, written from scratch.
// Node 22, no dependencies. Reads /input/<id>/cube.txt, writes /output/<id>/solution.txt.
// Half-turn metric. Deterministic: every budget is a node count, never wall-clock.
// The move definitions and facelet order follow the kit's subject definition
// (generator/subject/cube.mjs): faces U,R,F,D,L,B, 54 facelets in Kociemba order.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';
const MOVE_NAME = ['U', 'U2', "U'", 'R', 'R2', "R'", 'F', 'F2', "F'", 'D', 'D2', "D'", 'L', 'L2', "L'", 'B', 'B2', "B'"];

// The six face turns as cubie permutations / orientation changes.
// move m = face*3 + power (0 quarter, 1 half, 2 counter-quarter).
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

type Cubies = { cp: number[]; co: number[]; ep: number[]; eo: number[] };

function solvedCubies(): Cubies {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}

function cloneCubies(c: Cubies): Cubies {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}

// Apply one quarter turn of `face` to c (same composition as the kit's Cube.multiply).
function applyFace(c: Cubies, face: number): void {
  const B = BASIC[face];
  const cp = new Array<number>(8);
  const co = new Array<number>(8);
  for (let to = 0; to < 8; to++) { const from = B.cp[to]; cp[to] = c.cp[from]; co[to] = (c.co[from] + B.co[to]) % 3; }
  const ep = new Array<number>(12);
  const eo = new Array<number>(12);
  for (let to = 0; to < 12; to++) { const from = B.ep[to]; ep[to] = c.ep[from]; eo[to] = (c.eo[from] + B.eo[to]) % 2; }
  c.cp = cp; c.co = co; c.ep = ep; c.eo = eo;
}

function applyMove(c: Cubies, m: number): void {
  const times = (m % 3) + 1;
  const face = (m / 3) | 0;
  for (let k = 0; k < times; k++) applyFace(c, face);
}

function isSolved(c: Cubies): boolean {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// ---- facelet <-> cubie conversion (Kociemba order, as in the kit's subject) ----
const F = (face: string, n: number): number => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [F('U', 9), F('R', 1), F('F', 3)], [F('U', 7), F('F', 1), F('L', 3)],
  [F('U', 1), F('L', 1), F('B', 3)], [F('U', 3), F('B', 1), F('R', 3)],
  [F('D', 3), F('F', 9), F('R', 7)], [F('D', 1), F('L', 9), F('F', 7)],
  [F('D', 7), F('B', 9), F('L', 7)], [F('D', 9), F('R', 9), F('B', 7)],
];
const EDGE_FACELET = [
  [F('U', 6), F('R', 2)], [F('U', 8), F('F', 2)], [F('U', 4), F('L', 2)], [F('U', 2), F('B', 2)],
  [F('D', 6), F('R', 8)], [F('D', 2), F('F', 8)], [F('D', 4), F('L', 8)], [F('D', 8), F('B', 8)],
  [F('F', 6), F('R', 4)], [F('F', 4), F('L', 6)], [F('B', 6), F('L', 4)], [F('B', 4), F('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function toFacelets(c: Cubies): string {
  const out = new Array<string>(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  return out.join('');
}

function fromFacelets(s: string): Cubies | null {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = solvedCubies();
  const seenC = new Set<number>();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j; c.co[i] = ori;
  }
  const seenE = new Set<number>();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j; c.eo[i] = o;
  }
  if (toFacelets(c) !== s) return null;
  return c;
}

// ---- Kociemba coordinates ----
// twist: corner orientations co[0..6] as a base-3 number (2187).
// flip: edge orientations eo[0..10] as bits (2048).
// slice: positions of the 4 UD-slice edges (FR,FL,BL,BR) among the 12 edge
// slots, ranked in the colexicographic combination order (495).
// corner perm: Lehmer rank of cp (40320). U/D edge perm: Lehmer rank of the
// 8 U/D edges in slots 0..7 (40320). slice perm: Lehmer rank of the 4 slice
// edges in slots 8..11 (24).
const CNK: number[][] = [];
for (let n = 0; n <= 12; n++) { const row = new Array<number>(13).fill(0); row[0] = 1; if (n > 0) row[n] = 1; CNK.push(row); }
for (let n = 2; n <= 12; n++) for (let k = 1; k < n; k++) CNK[n][k] = CNK[n - 1][k - 1] + CNK[n - 1][k];
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];

function twistOf(co: number[]): number { let t = 0; for (let i = 6; i >= 0; i--) t = t * 3 + co[i]; return t; }
function twistToCo(t: number, co: number[]): void {
  let s = 0;
  for (let i = 0; i < 7; i++) { co[i] = t % 3; s += co[i]; t = (t / 3) | 0; }
  co[7] = (3 - (s % 3)) % 3;
}
function flipOf(eo: number[]): number { let f = 0; for (let i = 10; i >= 0; i--) f = f * 2 + eo[i]; return f; }
function flipToEo(f: number, eo: number[]): void {
  let s = 0;
  for (let i = 0; i < 11; i++) { eo[i] = f & 1; s += eo[i]; f >>= 1; }
  eo[11] = s % 2;
}
function sliceOf(ep: number[]): number {
  // Positions of the 4 slice edges, mirrored (q_k = 11 - p_{3-k}) so that the
  // solved state (slice edges in slots 8..11) ranks 0.
  const p = [0, 0, 0, 0];
  let j = 0;
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) { p[j] = i; j++; }
  let r = 0;
  for (let k = 0; k < 4; k++) r += CNK[11 - p[3 - k]][k + 1];
  return r;
}
function sliceToEp(s: number, ep: number[]): void {
  const q = [0, 0, 0, 0];
  let rem = s;
  for (let j = 3; j >= 0; j--) {
    let p = j;
    while (p + 1 <= 11 && CNK[p + 1][j + 1] <= rem) p++;
    q[j] = p; rem -= CNK[p][j + 1];
  }
  const pos = [11 - q[3], 11 - q[2], 11 - q[1], 11 - q[0]];
  let si = 0; let oi = 0;
  for (let i = 0; i < 12; i++) {
    if (si < 4 && pos[si] === i) { ep[i] = 8 + si; si++; } else { ep[i] = oi; oi++; }
  }
}
function permRank(p: number[], n: number): number {
  let r = 0;
  for (let i = 0; i < n; i++) { let c = 0; for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++; r = r * (n - i) + c; }
  return r;
}
function permUnrank(r: number, n: number, out: number[]): void {
  const used = new Array<boolean>(n).fill(false);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const d = (r / f) | 0; r %= f;
    let k = -1;
    for (let j = 0; j < n; j++) if (!used[j]) { k++; if (k === d) { out[i] = j; used[j] = true; break; } }
  }
}

// The 18 moves as composed cubie transforms (built once from BASIC).
const MOVE18: Cubies[] = [];
for (let m = 0; m < 18; m++) { const c = solvedCubies(); applyMove(c, m); MOVE18.push(c); }

// Phase-2 moves (the subgroup G1 generators): U,U2,U',D,D2,D',R2,L2,F2,B2.
const P2MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
const P2FACE = P2MOVES.map((m) => (m / 3) | 0);

// Move tables: TWIST_MOVE[t*18+m], FLIP_MOVE[f*18+m], SLICE_MOVE[s*18+m],
// CP_MOVE[c*10+k], EP_MOVE[e*10+k], SP_MOVE[s*10+k] (k indexes P2MOVES).
const TWIST_MOVE = new Uint16Array(2187 * 18);
const FLIP_MOVE = new Uint16Array(2048 * 18);
const SLICE_MOVE = new Uint16Array(495 * 18);
const CP_MOVE = new Uint16Array(40320 * 10);
const EP_MOVE = new Uint16Array(40320 * 10);
const SP_MOVE = new Uint8Array(24 * 10);

function buildMoveTables(): void {
  const co = new Array<number>(8);
  const eo = new Array<number>(12);
  const ep = new Array<number>(12);
  const cp = new Array<number>(8);
  const tmp = new Array<number>(12);
  for (let t = 0; t < 2187; t++) {
    twistToCo(t, co);
    for (let m = 0; m < 18; m++) {
      const M = MOVE18[m];
      let nco = 0;
      for (let i = 6; i >= 0; i--) { const to = i; nco = nco * 3 + ((co[M.cp[to]] + M.co[to]) % 3); }
      TWIST_MOVE[t * 18 + m] = nco;
    }
  }
  for (let f = 0; f < 2048; f++) {
    flipToEo(f, eo);
    for (let m = 0; m < 18; m++) {
      const M = MOVE18[m];
      let nf = 0;
      for (let i = 10; i >= 0; i--) nf = nf * 2 + ((eo[M.ep[i]] + M.eo[i]) % 2);
      FLIP_MOVE[f * 18 + m] = nf;
    }
  }
  for (let s = 0; s < 495; s++) {
    sliceToEp(s, ep);
    for (let m = 0; m < 18; m++) {
      const M = MOVE18[m];
      for (let to = 0; to < 12; to++) tmp[to] = ep[M.ep[to]];
      SLICE_MOVE[s * 18 + m] = sliceOf(tmp);
    }
  }
  for (let c = 0; c < 40320; c++) {
    permUnrank(c, 8, cp);
    for (let k = 0; k < 10; k++) {
      const M = MOVE18[P2MOVES[k]];
      let r = 0;
      for (let i = 0; i < 8; i++) { let cc = 0; for (let j = i + 1; j < 8; j++) if (cp[M.cp[j]] < cp[M.cp[i]]) cc++; r = r * (8 - i) + cc; }
      CP_MOVE[c * 10 + k] = r;
    }
  }
  for (let e = 0; e < 40320; e++) {
    permUnrank(e, 8, tmp);
    for (let k = 0; k < 10; k++) {
      const M = MOVE18[P2MOVES[k]];
      let r = 0;
      for (let i = 0; i < 8; i++) { let cc = 0; for (let j = i + 1; j < 8; j++) if (tmp[M.ep[j]] < tmp[M.ep[i]]) cc++; r = r * (8 - i) + cc; }
      EP_MOVE[e * 10 + k] = r;
    }
  }
  for (let s = 0; s < 24; s++) {
    permUnrank(s, 4, tmp);
    for (let k = 0; k < 10; k++) {
      const M = MOVE18[P2MOVES[k]];
      let r = 0;
      for (let i = 0; i < 4; i++) { let cc = 0; for (let j = i + 1; j < 4; j++) if (tmp[M.ep[8 + j] - 8] < tmp[M.ep[8 + i] - 8]) cc++; r = r * (4 - i) + cc; }
      SP_MOVE[s * 10 + k] = r;
    }
  }
}

// ---- pruning tables (BFS over coordinate pairs, exact depths) ----
// Phase 1: (flip,slice) and (twist,slice). Phase 2: (cornerPerm,slicePerm)
// and (edgePerm,slicePerm) over the 10 G1 moves.
let PRUNE_FS: Int8Array;
let PRUNE_TS: Int8Array;
let PRUNE_CP: Int8Array;
let PRUNE_EP: Int8Array;

function buildPrune(nA: number, nB: number, tabA: Uint16Array | Uint8Array, tabB: Uint16Array | Uint8Array, stride: number, moves: number[]): Int8Array {
  const size = nA * nB;
  const t = new Int8Array(size).fill(-1);
  const q = new Int32Array(size);
  t[0] = 0; q[0] = 0;
  let head = 0; let tail = 1;
  while (head < tail) {
    const s = q[head++];
    const d = t[s] + 1;
    const a = (s / nB) | 0;
    const b = s - a * nB;
    for (let mi = 0; mi < moves.length; mi++) {
      const m = moves[mi];
      const ns = tabA[a * stride + m] * nB + tabB[b * stride + m];
      if (t[ns] < 0) { t[ns] = d; q[tail++] = ns; }
    }
  }
  return t;
}

function buildPruningTables(): void {
  // Phase-1 tables MUST use all 18 moves: U/D moves permute the flip/twist
  // bits (they move oriented edges around) even though they flip nothing, so
  // a 12-move BFS overestimates depths and the heuristic stops being
  // admissible. Phase-2 tables use exactly the 10 G1 moves.
  const ALL18 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
  PRUNE_FS = buildPrune(2048, 495, FLIP_MOVE, SLICE_MOVE, 18, ALL18);
  PRUNE_TS = buildPrune(2187, 495, TWIST_MOVE, SLICE_MOVE, 18, ALL18);
  PRUNE_CP = buildPrune(40320, 24, CP_MOVE, SP_MOVE, 10, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  PRUNE_EP = buildPrune(40320, 24, EP_MOVE, SP_MOVE, 10, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
}

function h1(tw: number, fl: number, sl: number): number {
  const a = PRUNE_FS[fl * 495 + sl];
  const b = PRUNE_TS[tw * 495 + sl];
  // A -1 entry means "unreached by the BFS" (flip and slice are not
  // independent); a real cube state is always reached, so this is only a
  // defensive clamp — 0 is an admissible (weak) lower bound.
  const av = a < 0 ? 0 : a;
  const bv = b < 0 ? 0 : b;
  return av > bv ? av : bv;
}
function h2(cp: number, ep: number, sp: number): number {
  const a = PRUNE_CP[cp * 24 + sp];
  const b = PRUNE_EP[ep * 24 + sp];
  const av = a < 0 ? 0 : a;
  const bv = b < 0 ? 0 : b;
  return av > bv ? av : bv;
}

// ---- two-phase IDA* search ----
// Budgets are node counts only (deterministic across runs and machines).
// Search order is canonicalised: no two consecutive moves on the same face,
// and of an opposite-face pair only the lower-numbered face may come first
// (opposite faces commute, so a shortest solution always has this form).
const CUBE_NODE_BUDGET = 3000000;
const P2_CALL_NODE_CAP = 200000;

let gNodes = 0;
let gLimit = 0;
let gAbort = false;
let gCallStart = 0;
let gCallAbort = false;
let gBest: number[] | null = null;
let gBestLen = 1e9;
let gTarget = 20;
let gP1Tried = 0;
let gP1Skip = 0;
let gP1Cap = 80;
let gStopEnum = false;

function oppFace(f: number): number { return (f + 3) % 6; }

// Candidate lists, one scratch row per search depth and per phase.
// (A single shared row is wrong: a recursive call — or a phase-2 call made
// from inside phase 1 — overwrites the parent's candidates.)
const MAXD = 32;
function makeRows(n: number): number[][] {
  const rows: number[][] = [];
  for (let d = 0; d < MAXD; d++) rows.push(new Array<number>(n).fill(0));
  return rows;
}
const c1H = makeRows(18); const c1Mi = makeRows(18); const c1A = makeRows(18); const c1B = makeRows(18); const c1C = makeRows(18);
const c2H = makeRows(10); const c2Mi = makeRows(10); const c2A = makeRows(10); const c2B = makeRows(10); const c2C = makeRows(10);

function sortCand(H: number[], Mi: number[], A: number[], B: number[], C: number[], n: number): void {
  for (let i = 1; i < n; i++) {
    const h = H[i]; const mi = Mi[i]; const a = A[i]; const b = B[i]; const c = C[i];
    let j = i - 1;
    while (j >= 0 && H[j] > h) { H[j + 1] = H[j]; Mi[j + 1] = Mi[j]; A[j + 1] = A[j]; B[j + 1] = B[j]; C[j + 1] = C[j]; j--; }
    H[j + 1] = h; Mi[j + 1] = mi; A[j + 1] = a; B[j + 1] = b; C[j + 1] = c;
  }
}

// Phase-2 DFS over the 10 G1 moves. Returns true when the cube is in G1-solved
// state (path holds the moves, as move numbers).
function dfs2(cp: number, ep: number, sp: number, depth: number, maxDepth: number, lastFace: number, path: number[]): boolean {
  if (gAbort || gCallAbort) return false;
  if (++gNodes > gLimit || gNodes - gCallStart > P2_CALL_NODE_CAP) {
    if (gNodes > gLimit) gAbort = true; else gCallAbort = true;
    return false;
  }
  const h = h2(cp, ep, sp);
  if (h === 0) return true;
  if (depth + h > maxDepth) return false;
  const H = c2H[depth]; const Mi = c2Mi[depth]; const A = c2A[depth]; const B = c2B[depth]; const C = c2C[depth];
  let n = 0;
  for (let mi = 0; mi < 10; mi++) {
    const f = P2FACE[mi];
    if (f === lastFace) continue;
    if (lastFace >= 0 && oppFace(lastFace) === f && f > lastFace) continue;
    const ncp = CP_MOVE[cp * 10 + mi];
    const nep = EP_MOVE[ep * 10 + mi];
    const nsp = SP_MOVE[sp * 10 + mi];
    const nh = h2(ncp, nep, nsp);
    if (depth + 1 + nh > maxDepth) continue;
    H[n] = nh; Mi[n] = mi; A[n] = ncp; B[n] = nep; C[n] = nsp; n++;
  }
  sortCand(H, Mi, A, B, C, n);
  for (let i = 0; i < n; i++) {
    path.push(P2MOVES[Mi[i]]);
    if (dfs2(A[i], B[i], C[i], depth + 1, maxDepth, P2FACE[Mi[i]], path)) return true;
    path.pop();
    if (gAbort || gCallAbort) return false;
  }
  return false;
}

// Run phase 2 on the cube reached by the phase-1 moves `p1` (from `cube0`).
function tryPhase2(p1: number[], cube0: Cubies): void {
  const d1 = p1.length;
  const limit2 = (gBest ? gBestLen - 1 - d1 : gTarget - d1);
  if (limit2 < 0) return;
  const c = cloneCubies(cube0);
  for (const m of p1) applyMove(c, m);
  const cp = permRank(c.cp, 8);
  const ep = permRank(c.ep.slice(0, 8), 8);
  const sp = permRank(c.ep.slice(8).map((v) => v - 8), 4);
  const h = h2(cp, ep, sp);
  if (h > limit2) return;
  gCallStart = gNodes;
  gCallAbort = false;
  const path2: number[] = [];
  for (let d2 = h; d2 <= limit2; d2++) {
    if (dfs2(cp, ep, sp, 0, d2, -1, path2)) {
      const total = p1.concat(path2);
      if (total.length < gBestLen) { gBest = total; gBestLen = total.length; }
      return;
    }
    if (gAbort || gCallAbort) return;
  }
}

// Phase-1 DFS over all 18 moves. On reaching G1, tries phase 2 immediately.
function dfs1(tw: number, fl: number, sl: number, depth: number, maxDepth: number, lastFace: number, path: number[], cube0: Cubies): void {
  if (gAbort || gStopEnum) return;
  if (++gNodes > gLimit) { gAbort = true; return; }
  if (h1(tw, fl, sl) === 0) {
    gP1Tried++;
    if (gP1Tried > gP1Skip) tryPhase2(path, cube0);
    if (gP1Tried >= gP1Skip + gP1Cap) gStopEnum = true;
    return;
  }
  if (depth + h1(tw, fl, sl) > maxDepth) return;
  const H = c1H[depth]; const Mi = c1Mi[depth]; const A = c1A[depth]; const B = c1B[depth]; const C = c1C[depth];
  let n = 0;
  for (let m = 0; m < 18; m++) {
    const f = (m / 3) | 0;
    if (f === lastFace) continue;
    if (lastFace >= 0 && oppFace(lastFace) === f && f > lastFace) continue;
    const ntw = TWIST_MOVE[tw * 18 + m];
    const nfl = FLIP_MOVE[fl * 18 + m];
    const nsl = SLICE_MOVE[sl * 18 + m];
    const nh = h1(ntw, nfl, nsl);
    if (depth + 1 + nh > maxDepth) continue;
    H[n] = nh; Mi[n] = m; A[n] = ntw; B[n] = nfl; C[n] = nsl; n++;
  }
  sortCand(H, Mi, A, B, C, n);
  for (let i = 0; i < n; i++) {
    path.push(Mi[i]);
    dfs1(A[i], B[i], C[i], depth + 1, maxDepth, (Mi[i] / 3) | 0, path, cube0);
    path.pop();
    if (gAbort || gStopEnum) return;
  }
}

function runD1Loop(tw0: number, fl0: number, sl0: number, cube0: Cubies, target: number, d1Max: number): void {
  gTarget = target;
  const h0 = h1(tw0, fl0, sl0);
  for (let d1 = h0; d1 <= d1Max && !gAbort; d1++) {
    gP1Tried = 0;
    gStopEnum = false;
    dfs1(tw0, fl0, sl0, 0, d1, -1, [], cube0);
    if (gBest && gBestLen <= 16) break;
  }
}

// ---- whole-cube rotations (try all 3 phase-1 axes: UD, FB, RL) ----
// A facelet is (cubie position, face normal). A rotation moves the position
// and the normal, and relabels colours so the centres match the standard
// orientation again. faceMap[newFace] = oldFace: a turn of the new face is a
// turn of that old face (same power).
const FACE_NORM = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
const FL_POS: number[][] = [];
const FL_NRM: number[][] = [];
for (let f = 0; f < 6; f++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
  let x = 0; let y = 0; let z = 0;
  if (f === 0) { x = c - 1; y = 1; z = r - 1; }
  else if (f === 1) { x = 1; y = 1 - r; z = 1 - c; }
  else if (f === 2) { x = c - 1; y = 1 - r; z = 1; }
  else if (f === 3) { x = c - 1; y = -1; z = 1 - r; }
  else if (f === 4) { x = -1; y = 1 - r; z = c - 1; }
  else { x = 1 - c; y = 1 - r; z = -1; }
  FL_POS.push([x, y, z]); FL_NRM.push(FACE_NORM[f]);
}
function rotPoint(p: number[], kind: number): number[] {
  // kind 1: (x,y,z)->(x,z,-y), F becomes U. kind 2: (x,y,z)->(-y,x,z), R becomes U.
  return kind === 1 ? [p[0], p[2], -p[1]] : [-p[1], p[0], p[2]];
}
function normalFace(n: number[]): number {
  for (let f = 0; f < 6; f++) if (FACE_NORM[f][0] === n[0] && FACE_NORM[f][1] === n[1] && FACE_NORM[f][2] === n[2]) return f;
  return -1;
}
type Axis = { perm: number[]; relabel: number[]; faceMap: number[] };
const AXES: Axis[] = (() => {
  const out: Axis[] = [{ perm: Array.from({ length: 54 }, (_, i) => i), relabel: [0, 1, 2, 3, 4, 5], faceMap: [0, 1, 2, 3, 4, 5] }];
  const idx = new Map<string, number>();
  FL_POS.forEach((p, i) => idx.set(p.join(',') + '|' + FL_NRM[i].join(','), i));
  for (const kind of [1, 2]) {
    const perm = new Array<number>(54);
    const relabel = new Array<number>(6);
    for (let f = 0; f < 6; f++) relabel[f] = normalFace(rotPoint(FACE_NORM[f], kind));
    for (let i = 0; i < 54; i++) {
      const q = rotPoint(FL_POS[i], kind);
      const n = rotPoint(FL_NRM[i], kind);
      perm[i] = idx.get(q.join(',') + '|' + n.join(','))!;
    }
    const faceMap = new Array<number>(6);
    for (let f = 0; f < 6; f++) {
      for (let o = 0; o < 6; o++) {
        const q = rotPoint(FACE_NORM[o], kind);
        if (q[0] === FACE_NORM[f][0] && q[1] === FACE_NORM[f][1] && q[2] === FACE_NORM[f][2]) { faceMap[f] = o; break; }
      }
    }
    out.push({ perm, relabel, faceMap });
  }
  return out;
})();

function rotateFacelets(s: string, ax: Axis): string {
  const out = new Array<string>(54);
  for (let i = 0; i < 54; i++) out[ax.perm[i]] = FACES[ax.relabel[FACES.indexOf(s[i])]];
  return out.join('');
}

function solveAxis(facelets: string, budget: number): number[] {
  const cube0 = fromFacelets(facelets);
  if (!cube0) return [];
  const tw0 = twistOf(cube0.co);
  const fl0 = flipOf(cube0.eo);
  const sl0 = sliceOf(cube0.ep);
  gBest = null;
  gBestLen = 1e9;
  gAbort = false;
  gNodes = 0;
  // Find pass first: secure ANY solution (target 24, small cap, 30% of the
  // budget) before spending anything on improvement, so a cube is never left
  // unanswered because the improvement search ate the budget.
  gLimit = Math.floor(budget * 0.3);
  gP1Skip = 0; gP1Cap = 80;
  runD1Loop(tw0, fl0, sl0, cube0, 24, 12);
  if (!gBest) {
    // Desperate pass: more budget, target 30, phase-1 depth 13.
    gAbort = false;
    gLimit = budget + Math.floor(budget * 0.5);
    gP1Skip = 0; gP1Cap = 300;
    runD1Loop(tw0, fl0, sl0, cube0, 30, 13);
  }
  if (gBest && gBestLen > 17) {
    // Improve pass: remaining budget, many more phase-1 states (skipping the
    // ones the find pass already tried), only accepting shorter totals.
    gAbort = false;
    gLimit = budget;
    gP1Skip = 80; gP1Cap = 6000;
    runD1Loop(tw0, fl0, sl0, cube0, gBestLen - 1, 12);
  }
  if (!gBest) return [];
  // Verify by replay before trusting the search.
  const check = cloneCubies(cube0);
  for (const m of gBest) applyMove(check, m);
  if (!isSolved(check)) return [];
  return gBest;
}

function solveCube(facelets: string): number[] {
  const cube0 = fromFacelets(facelets);
  if (!cube0) return [];
  let best: number[] | null = null;
  let bestLen = 1e9;
  const perAxis = Math.floor(CUBE_NODE_BUDGET / AXES.length);
  for (const ax of AXES) {
    const rot = rotateFacelets(facelets, ax);
    const sol = solveAxis(rot, perAxis);
    if (sol.length === 0) continue;
    const mapped = sol.map((m) => ax.faceMap[(m / 3) | 0] * 3 + (m % 3));
    const check = cloneCubies(cube0);
    for (const m of mapped) applyMove(check, m);
    if (!isSolved(check)) continue;
    if (mapped.length < bestLen) { best = mapped; bestLen = mapped.length; }
    if (bestLen <= 17) break;
  }
  return best ?? [];
}

function main(): void {
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  buildMoveTables();
  buildPruningTables();
  const ids = readdirSync(I).sort();
  for (const id of ids) {
    try {
      const s = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
      const sol = solveCube(s);
      mkdirSync(join(O, id), { recursive: true });
      writeFileSync(join(O, id, 'solution.txt'), sol.length ? sol.map((m) => MOVE_NAME[m]).join(' ') + '\n' : '\n');
    } catch {
      try {
        mkdirSync(join(O, id), { recursive: true });
        writeFileSync(join(O, id, 'solution.txt'), '\n');
      } catch { /* leave the instance unanswered rather than crashing the set */ }
    }
  }
}

main();

