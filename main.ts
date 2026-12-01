// A short-solution Rubik's Cube solver, written for the make.fun bounty
// rubiks-cube-solver-01-run-20261129.
//
// Idea: Herbert Kociemba's two-phase method, built here from the cube's own
// geometry rather than from any existing solver. Phase one turns the cube
// until every corner and edge is oriented and the four middle-slice edges sit
// in the middle slice; phase two then finishes it using only U/D turns and
// half turns of the other faces. Both phases are depth-first searches guided
// by pruning tables that are grown by breadth-first search when the program
// starts, so the repository ships no tables at all.
//
// Every cube here comes from a 16-18 move scramble, so its shortest solution
// is at most 18 moves and par is 14-16. The search is therefore one anytime
// pass per cube: it walks the phase-one tree from shallow to deep, and at
// every oriented-and-sliced state it runs phase two with whatever the best
// solution so far leaves over. Each shorter solution tightens that ceiling
// for the rest of the pass, which is what lifts the score above a plain
// first-solution two-phase solver, which usually stops around 21 moves.
//
// Determinism: the work is budgeted by counting search nodes, never by
// reading the clock, so two runs of the program write identical bytes.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// The cube's geometry: faces, facelets, and the six quarter turns.
// ---------------------------------------------------------------------------

const FACE_LETTERS = 'URFDLB';

// The 18 moves in face order, three powers each: quarter, half, counter.
const MOVE_NAMES = [
  "U", "U2", "U'", "R", "R2", "R'", "F", "F2", "F'",
  "D", "D2", "D'", "L", "L2", "L'", "B", "B2", "B'",
];

// Corner slots URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB: the three facelet
// positions of each, U/D facelet first. Edge slots UR, UF, UL, UB, DR, DF,
// DL, DB, FR, FL, BL, BR: the two facelet positions of each.
const CORNER_SPOTS = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const CORNER_NAMES = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_SPOTS = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];
const EDGE_NAMES = [
  'UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB',
  'FR', 'FL', 'BL', 'BR',
];

// One clockwise quarter turn of each face, as cubie maps. For face f, a
// cubie sitting at slot i after the turn came from slot cp[i], and its
// orientation picked up co[i] (corners, mod 3) or eo[i] (edges, mod 2).
const TURN_CP = [
  [3, 0, 1, 2, 4, 5, 6, 7],
  [4, 1, 2, 0, 7, 5, 6, 3],
  [1, 5, 2, 3, 0, 4, 6, 7],
  [0, 1, 2, 3, 5, 6, 7, 4],
  [0, 2, 6, 3, 4, 1, 5, 7],
  [0, 1, 3, 7, 4, 5, 2, 6],
];
const TURN_CO = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const TURN_EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
];
const TURN_EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

// The 18 moves, each built by turning its face once, twice, three times.
const MOVE_CP: number[][] = [];
const MOVE_CO: number[][] = [];
const MOVE_EP: number[][] = [];
const MOVE_EO: number[][] = [];
{
  for (let f = 0; f < 6; f++) {
    let cp = [0, 1, 2, 3, 4, 5, 6, 7];
    let co = [0, 0, 0, 0, 0, 0, 0, 0];
    let ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    let eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let p = 0; p < 3; p++) {
      const ncp = new Array<number>(8);
      const nco = new Array<number>(8);
      const nep = new Array<number>(12);
      const neo = new Array<number>(12);
      for (let i = 0; i < 8; i++) {
        ncp[i] = cp[TURN_CP[f][i]];
        nco[i] = (co[TURN_CP[f][i]] + TURN_CO[f][i]) % 3;
      }
      for (let i = 0; i < 12; i++) {
        nep[i] = ep[TURN_EP[f][i]];
        neo[i] = (eo[TURN_EP[f][i]] + TURN_EO[f][i]) % 2;
      }
      cp = ncp; co = nco; ep = nep; eo = neo;
      MOVE_CP.push(cp.slice());
      MOVE_CO.push(co.slice());
      MOVE_EP.push(ep.slice());
      MOVE_EO.push(eo.slice());
    }
  }
}

// Where a move sends an edge sitting at each position (the inverse of the
// edge map above): needed to track the middle-slice coordinate.
const MOVE_POS: number[][] = MOVE_EP.map((ep) => {
  const img = new Array<number>(12);
  for (let to = 0; to < 12; to++) img[ep[to]] = to;
  return img;
});

// ---------------------------------------------------------------------------
// Reading a facelet string into cubies.
// ---------------------------------------------------------------------------

type Cubies = { cp: number[]; co: number[]; ep: number[]; eo: number[] };

function parseFacelets(s: string): Cubies | null {
  if (s.length !== 54) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACE_LETTERS[i]) return null;
  const cp = new Array<number>(8);
  const co = new Array<number>(8);
  const ep = new Array<number>(12);
  const eo = new Array<number>(12);
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (
      ori < 3 &&
      s[CORNER_SPOTS[i][ori]] !== 'U' &&
      s[CORNER_SPOTS[i][ori]] !== 'D'
    ) ori++;
    if (ori === 3) return null;
    const key =
      s[CORNER_SPOTS[i][ori]] +
      s[CORNER_SPOTS[i][(ori + 1) % 3]] +
      s[CORNER_SPOTS[i][(ori + 2) % 3]];
    const j = CORNER_NAMES.indexOf(key);
    if (j < 0) return null;
    cp[i] = j;
    co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_SPOTS[i][0]];
    const b = s[EDGE_SPOTS[i][1]];
    let j = EDGE_NAMES.indexOf(a + b);
    let o = 0;
    if (j < 0) {
      j = EDGE_NAMES.indexOf(b + a);
      o = 1;
    }
    if (j < 0) return null;
    ep[i] = j;
    eo[i] = o;
  }
  return { cp, co, ep, eo };
}

// ---------------------------------------------------------------------------
// Coordinates: small numbers that summarise a cube for the search.
// ---------------------------------------------------------------------------

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040];
const CNK: number[][] = [];
for (let n = 0; n <= 12; n++) {
  CNK.push([]);
  for (let k = 0; k <= 4; k++) {
    if (k === 0) CNK[n].push(1);
    else if (k > n) CNK[n].push(0);
    else CNK[n].push((CNK[n - 1][k - 1] ?? 0) + (CNK[n - 1][k] ?? 0));
  }
}

// Corner orientation as a base-3 number over the first seven corners
// (the eighth is fixed by the orientation sum). Edge orientation likewise
// in base 2 over the first eleven edges.
function twistOf(co: number[]): number {
  let t = 0;
  for (let i = 6; i >= 0; i--) t = t * 3 + co[i];
  return t;
}
function flipOf(eo: number[]): number {
  let f = 0;
  for (let i = 10; i >= 0; i--) f = f * 2 + eo[i];
  return f;
}

// Which four slots hold the middle-slice edges (FR, FL, BL, BR), ranked as
// a combination of 4 out of 12. Solved is 494 (slots 8, 9, 10, 11).
const SLICE_SOLVED = 494;
function sliceOf(ep: number[]): number {
  const pos: number[] = [];
  for (let p = 0; p < 12; p++) if (ep[p] >= 8) pos.push(p);
  return CNK[pos[0]][1] + CNK[pos[1]][2] + CNK[pos[2]][3] + CNK[pos[3]][4];
}
function sliceDecode(s: number): number[] {
  const pos = [0, 0, 0, 0];
  let rem = s;
  for (let k = 4; k >= 1; k--) {
    let p = k - 1;
    while (CNK[p + 1][k] <= rem) p++;
    pos[k - 1] = p;
    rem -= CNK[p][k];
  }
  return pos;
}

// A permutation as its Lehmer code, and back.
function permIndex(a: number[]): number {
  const n = a.length;
  let idx = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (a[j] < a[i]) c++;
    idx += c * FACT[n - 1 - i];
  }
  return idx;
}
function permFromIndex(idx: number, n: number): number[] {
  const pool = [0, 1, 2, 3, 4, 5, 6, 7].slice(0, n);
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const d = (idx / f) | 0;
    idx -= d * f;
    out[i] = pool.splice(d, 1)[0];
  }
  return out;
}

// Corner permutation (all 8 corners), upper/lower edge permutation (the 8
// edges outside the middle slice, over slots 0..7), and middle-slice
// permutation (the 4 slice edges over slots 8..11).
function cornerPermOf(cp: number[]): number {
  return permIndex(cp);
}
function edgePermOf(ep: number[]): number {
  return permIndex(ep.slice(0, 8));
}
function slicePermOf(ep: number[]): number {
  return permIndex([ep[8] - 8, ep[9] - 8, ep[10] - 8, ep[11] - 8]);
}

// ---------------------------------------------------------------------------
// Move tables for the coordinates, then pruning tables by BFS.
// ---------------------------------------------------------------------------

function buildTwistMove(): Int32Array {
  const tab = new Int32Array(2187 * 18);
  const co = new Array<number>(8);
  for (let t = 0; t < 2187; t++) {
    let x = t;
    let sum = 0;
    for (let i = 0; i < 7; i++) {
      co[i] = x % 3;
      sum += co[i];
      x = (x / 3) | 0;
    }
    co[7] = (3 - (sum % 3)) % 3;
    for (let m = 0; m < 18; m++) {
      const mp = MOVE_CP[m];
      const md = MOVE_CO[m];
      let nt = 0;
      for (let i = 6; i >= 0; i--) nt = nt * 3 + ((co[mp[i]] + md[i]) % 3);
      tab[t * 18 + m] = nt;
    }
  }
  return tab;
}

function buildFlipMove(): Int32Array {
  const tab = new Int32Array(2048 * 18);
  const eo = new Array<number>(12);
  for (let f = 0; f < 2048; f++) {
    let x = f;
    let sum = 0;
    for (let i = 0; i < 11; i++) {
      eo[i] = x % 2;
      sum += eo[i];
      x = (x / 2) | 0;
    }
    eo[11] = sum % 2;
    for (let m = 0; m < 18; m++) {
      const mp = MOVE_EP[m];
      const md = MOVE_EO[m];
      let nf = 0;
      for (let i = 10; i >= 0; i--) nf = nf * 2 + ((eo[mp[i]] + md[i]) % 2);
      tab[f * 18 + m] = nf;
    }
  }
  return tab;
}

function buildSliceMove(): Int32Array {
  const tab = new Int32Array(495 * 18);
  for (let s = 0; s < 495; s++) {
    const pos = sliceDecode(s);
    for (let m = 0; m < 18; m++) {
      const img = MOVE_POS[m];
      const np = [img[pos[0]], img[pos[1]], img[pos[2]], img[pos[3]]].sort(
        (a, b) => a - b,
      );
      tab[s * 18 + m] =
        CNK[np[0]][1] + CNK[np[1]][2] + CNK[np[2]][3] + CNK[np[3]][4];
    }
  }
  return tab;
}

// Phase two moves only: U, U2, U', D, D2, D', R2, L2, F2, B2.
const PHASE2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];

function buildCornerPermMove(): Int32Array {
  const tab = new Int32Array(40320 * 10);
  for (let c = 0; c < 40320; c++) {
    const cp = permFromIndex(c, 8);
    for (let j = 0; j < 10; j++) {
      const mp = MOVE_CP[PHASE2_MOVES[j]];
      const ncp = new Array<number>(8);
      for (let i = 0; i < 8; i++) ncp[i] = cp[mp[i]];
      tab[c * 10 + j] = permIndex(ncp);
    }
  }
  return tab;
}

function buildEdgePermMove(): Int32Array {
  const tab = new Int32Array(40320 * 10);
  for (let e = 0; e < 40320; e++) {
    const top = permFromIndex(e, 8);
    const ep = top.concat([8, 9, 10, 11]);
    for (let j = 0; j < 10; j++) {
      const mp = MOVE_EP[PHASE2_MOVES[j]];
      const nep = new Array<number>(12);
      for (let i = 0; i < 12; i++) nep[i] = ep[mp[i]];
      tab[e * 10 + j] = permIndex(nep.slice(0, 8));
    }
  }
  return tab;
}

function buildSlicePermMove(): Int32Array {
  const tab = new Int32Array(24 * 10);
  for (let s = 0; s < 24; s++) {
    const mid = permFromIndex(s, 4);
    const ep = [0, 1, 2, 3, 4, 5, 6, 7].concat(mid.map((v) => v + 8));
    for (let j = 0; j < 10; j++) {
      const mp = MOVE_EP[PHASE2_MOVES[j]];
      const nep = new Array<number>(12);
      for (let i = 0; i < 12; i++) nep[i] = ep[mp[i]];
      tab[s * 10 + j] = permIndex([
        nep[8] - 8, nep[9] - 8, nep[10] - 8, nep[11] - 8,
      ]);
    }
  }
  return tab;
}

// Breadth-first distances from the solved pair of coordinates, over the
// given moves. A table entry is a lower bound on the moves still needed.
function buildPrune(
  nA: number,
  nB: number,
  rootA: number,
  rootB: number,
  moveA: Int32Array,
  moveB: Int32Array,
  nMoves: number,
): Uint8Array {
  const total = nA * nB;
  const dist = new Uint8Array(total).fill(255);
  const queue = new Int32Array(total);
  const root = rootA * nB + rootB;
  dist[root] = 0;
  queue[0] = root;
  let head = 0;
  let tail = 1;
  while (head < tail) {
    const cur = queue[head++];
    const a = (cur / nB) | 0;
    const b = cur - a * nB;
    const d = dist[cur] + 1;
    const baseA = a * nMoves;
    const baseB = b * nMoves;
    for (let m = 0; m < nMoves; m++) {
      const ni = moveA[baseA + m] * nB + moveB[baseB + m];
      if (dist[ni] === 255) {
        dist[ni] = d;
        queue[tail++] = ni;
      }
    }
  }
  return dist;
}

// Tables, built once at startup.
const TWIST_MOVE = buildTwistMove();
const FLIP_MOVE = buildFlipMove();
const SLICE_MOVE = buildSliceMove();
const CORNER_PERM_MOVE = buildCornerPermMove();
const EDGE_PERM_MOVE = buildEdgePermMove();
const SLICE_PERM_MOVE = buildSlicePermMove();
// Phase one: (twist, slice) and (flip, slice). Phase two: (corner perm,
// slice perm) and (edge perm, slice perm).
const PRUNE_TWIST_SLICE = buildPrune(2187, 495, 0, SLICE_SOLVED, TWIST_MOVE, SLICE_MOVE, 18);
const PRUNE_FLIP_SLICE = buildPrune(2048, 495, 0, SLICE_SOLVED, FLIP_MOVE, SLICE_MOVE, 18);
const PRUNE_CORNER_SLICE = buildPrune(40320, 24, 0, 0, CORNER_PERM_MOVE, SLICE_PERM_MOVE, 10);
const PRUNE_EDGE_SLICE = buildPrune(40320, 24, 0, 0, EDGE_PERM_MOVE, SLICE_PERM_MOVE, 10);

// ---------------------------------------------------------------------------
// Search. Work is budgeted in nodes, never in seconds, so the program is
// deterministic: the same input always gives the same answer.
//
// One memory keeps phase two from redoing work: it records, for a phase-two
// state reached with a given last face, the largest remaining depth it was
// fully explored with. A later visit with no more depth left than that
// cannot find anything the first visit missed. This is sound here because
// a phase-two state (corner perm, edge perm, slice perm) fully determines
// the cube that is left to solve. Phase one has no such memory: its
// coordinates (twist, flip, slice) are only a projection of the cube, so
// two visits to the same coordinates can hold different permutations and
// different finishes, and remembering one would hide the other's solution.
// A phase-two visit cut short by the node budget is never recorded.
// ---------------------------------------------------------------------------

const CUBE_NODE_BUDGET = 30000000; // nodes per cube, first pass and polish alike
const BEST_FLOOR = 14; // stop polishing a cube once its solution is this short
const MEMO_CAP = 1000000; // entries per memory; past that, stop recording
const P2_PASS_CAP = 20000; // nodes allowed to one phase-two pass; a pass cut
// short by it keeps the best tail it already found and records nothing

let nodeCount = 0;
let nodeLimit = 0;
let searchDead = false;
let p2CallStart = 0;
let p2Cut = false;
let bestLen = 0; // one more than the best total found so far (23: none yet)
let bestMoves: number[] | null = null;
let foundPhase2Len = 0;
let stopOnFirst = false; // safety net only: halt at the first solution
const memoPhase2 = new Map<number, number>();

function opposite(face: number): number {
  return (face + 3) % 6;
}

function phase1Bound(t: number, f: number, s: number): number {
  let h = PRUNE_TWIST_SLICE[t * 495 + s];
  if (h === 255) h = 0;
  const h2 = PRUNE_FLIP_SLICE[f * 495 + s];
  if (h2 !== 255 && h2 > h) h = h2;
  return h;
}

function phase2Bound(c: number, e: number, sp: number): number {
  let h = PRUNE_CORNER_SLICE[c * 24 + sp];
  if (h === 255) h = 0;
  const h2 = PRUNE_EDGE_SLICE[e * 24 + sp];
  if (h2 !== 255 && h2 > h) h = h2;
  return h;
}

// Phase two: finish a cube that phase one has already oriented and sliced.
// On success foundPhase2Len is the length of the tail in path.
function searchPhase2(
  c: number,
  e: number,
  sp: number,
  depth: number,
  limit: number,
  path: number[],
  lastFace: number,
): boolean {
  if (searchDead || p2Cut) return false;
  nodeCount++;
  if (nodeCount > nodeLimit) {
    searchDead = true;
    return false;
  }
  if (nodeCount - p2CallStart > P2_PASS_CAP) {
    p2Cut = true;
    return false;
  }
  const rem = limit - depth;
  const key = ((c * 40320 + e) * 24 + sp) * 6 + (lastFace + 1);
  const seen = memoPhase2.get(key);
  if (seen !== undefined && seen >= rem) return false;
  if (depth + phase2Bound(c, e, sp) > limit) return false;
  if (c === 0 && e === 0 && sp === 0) {
    foundPhase2Len = depth;
    return true;
  }
  for (let j = 0; j < 10; j++) {
    const m = PHASE2_MOVES[j];
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    if (lastFace >= 0 && opposite(face) === lastFace && face < lastFace) continue;
    path[depth] = m;
    if (
      searchPhase2(
        CORNER_PERM_MOVE[c * 10 + j],
        EDGE_PERM_MOVE[e * 10 + j],
        SLICE_PERM_MOVE[sp * 10 + j],
        depth + 1,
        limit,
        path,
        face,
      )
    ) return true;
    if (searchDead || p2Cut) return false;
  }
  if (!searchDead && !p2Cut && memoPhase2.size < MEMO_CAP) {
    memoPhase2.set(key, seen === undefined ? rem : Math.max(seen, rem));
  }
  return false;
}

// The cube after a phase-one move list, as phase-two coordinates.
function phase2Coords(start: Cubies, path: number[], len: number) {
  let cp = start.cp.slice();
  let co = start.co.slice();
  let ep = start.ep.slice();
  let eo = start.eo.slice();
  for (let k = 0; k < len; k++) {
    const m = path[k];
    const ncp = new Array<number>(8);
    const nco = new Array<number>(8);
    const nep = new Array<number>(12);
    const neo = new Array<number>(12);
    for (let i = 0; i < 8; i++) {
      ncp[i] = cp[MOVE_CP[m][i]];
      nco[i] = (co[MOVE_CP[m][i]] + MOVE_CO[m][i]) % 3;
    }
    for (let i = 0; i < 12; i++) {
      nep[i] = ep[MOVE_EP[m][i]];
      neo[i] = (eo[MOVE_EP[m][i]] + MOVE_EO[m][i]) % 2;
    }
    cp = ncp; co = nco; ep = nep; eo = neo;
  }
  return { c: cornerPermOf(cp), e: edgePermOf(ep), sp: slicePermOf(ep) };
}

// Phase one: reach the oriented-and-sliced state within depthLimit moves.
// At every such state, try phase two with what the best solution so far
// leaves over; a shorter total replaces the best and tightens every later
// attempt. Skips a face twice in a row, and orders commuting opposite-face
// moves, so no cube state is searched twice through a longer spelling of
// the same turn. Keeps going after a find: a longer first phase can still
// hold a shorter finish.
//
// Returns whether this subtree improved the best. A node is only remembered
// as explored when its subtree improved nothing: phase two stops at the
// first solution it finds, so a subtree that yielded one may still hold a
// shorter one under a tighter ceiling, and remembering it would hide that.
function searchPhase1(
  t: number,
  f: number,
  s: number,
  depth: number,
  depthLimit: number,
  start: Cubies,
  path: number[],
  lastFace: number,
  tail: number[],
): boolean {
  if (searchDead) return false;
  nodeCount++;
  if (nodeCount > nodeLimit) {
    searchDead = true;
    return false;
  }
  const rem = depthLimit - depth;
  if (depth + phase1Bound(t, f, s) > depthLimit) return false;
  let improved = false;
  if (t === 0 && f === 0 && s === SLICE_SOLVED) {
    const st = phase2Coords(start, path, depth);
    const ceiling = bestLen - 1 - depth;
    const low2 = phase2Bound(st.c, st.e, st.sp);
    if (ceiling >= low2) {
      // First pass: any tail inside the ceiling. Then, while the tail still
      // has slack over its lower bound, pass again with a ceiling one lower:
      // the first tail a search finds is rarely the shortest one, and a
      // shorter tail here is a shorter total. A pass cut short by its node
      // cap keeps the best tail already found.
      p2CallStart = nodeCount;
      p2Cut = false;
      if (searchPhase2(st.c, st.e, st.sp, 0, ceiling, tail, -1)) {
        let tailLen = foundPhase2Len;
        let snap = tail.slice(0, tailLen);
        let total = depth + tailLen;
        if (total < bestLen) {
          bestLen = total;
          bestMoves = path.slice(0, depth).concat(snap);
          improved = true;
          if (stopOnFirst) {
            searchDead = true;
            return true;
          }
        }
        while (tailLen > low2) {
          const tighter = tailLen - 1;
          if (tighter < low2 || searchDead) break;
          p2CallStart = nodeCount;
          p2Cut = false;
          if (!searchPhase2(st.c, st.e, st.sp, 0, tighter, tail, -1)) break;
          tailLen = foundPhase2Len;
          snap = tail.slice(0, tailLen);
          total = depth + tailLen;
          if (total < bestLen) {
            bestLen = total;
            bestMoves = path.slice(0, depth).concat(snap);
            improved = true;
          }
        }
      }
      if (searchDead) return improved;
    }
  }
  if (depth === depthLimit) return improved;
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    if (lastFace >= 0 && opposite(face) === lastFace && face < lastFace) continue;
    path[depth] = m;
    if (
      searchPhase1(
        TWIST_MOVE[t * 18 + m],
        FLIP_MOVE[f * 18 + m],
        SLICE_MOVE[s * 18 + m],
        depth + 1,
        depthLimit,
        start,
        path,
        face,
        tail,
      )
    ) improved = true;
    if (searchDead) return improved;
  }
  return improved;
}

// One cube: an anytime pass over the phase-one tree, shallow first phases
// before deep ones, keeping the best total found inside the node budget.
function solveCube(facelets: string): number[] | null {
  const start = parseFacelets(facelets);
  if (start === null) return null;
  const t0 = twistOf(start.co);
  const f0 = flipOf(start.eo);
  const s0 = sliceOf(start.ep);
  bestLen = 23; // accept any total up to 22 at first
  bestMoves = null;
  stopOnFirst = false;
  memoPhase2.clear();
  nodeCount = 0;
  nodeLimit = CUBE_NODE_BUDGET;
  searchDead = false;
  const path = new Array<number>(13);
  const tail = new Array<number>(19);
  const low = phase1Bound(t0, f0, s0);
  for (let d1 = low; d1 <= 12; d1++) {
    searchPhase1(t0, f0, s0, 0, d1, start, path, -1, tail);
    if (searchDead) break;
    if (bestMoves !== null && bestLen <= BEST_FLOOR) break;
  }
  // Safety net: if the pass found nothing at all (it should not happen),
  // spend a second budget on a plain first-solution search up to 30 moves.
  if (bestMoves === null) {
    bestLen = 31;
    stopOnFirst = true;
    nodeCount = 0;
    nodeLimit = CUBE_NODE_BUDGET;
    searchDead = false;
    memoPhase2.clear();
    for (let d1 = low; d1 <= 12; d1++) {
      searchPhase1(t0, f0, s0, 0, d1, start, path, -1, tail);
      if (searchDead || bestMoves !== null) break;
    }
  }
  return bestMoves;
}

// ---------------------------------------------------------------------------
// Driver: one run answers every cube of the set.
// ---------------------------------------------------------------------------

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

for (const id of readdirSync(INPUT_DIR).sort()) {
  const facelets = readFileSync(join(INPUT_DIR, id, 'cube.txt'), 'utf8').trim();
  let moves: number[] | null = null;
  try {
    moves = solveCube(facelets);
  } catch {
    moves = null;
  }
  mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
  writeFileSync(
    join(OUTPUT_DIR, id, 'solution.txt'),
    (moves ?? []).map((m) => MOVE_NAMES[m]).join(' ') + '\n',
  );
}
