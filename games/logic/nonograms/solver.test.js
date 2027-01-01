const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('./solver.js');

const { UNKNOWN: U, FILLED: F, EMPTY: E } = S;

test('clues gives run lengths and [] for an empty line', () => {
  assert.deepEqual(S.clues([1, 1, 0, 1, 0, 0, 1, 1, 1]), [2, 1, 3]);
  assert.deepEqual(S.clues([0, 0, 0]), []);
  assert.deepEqual(S.clues([true, false, true]), [1, 1]);
});

test('solveLine finds forced cells by overlap', () => {
  assert.deepEqual(S.solveLine([4], [U, U, U, U, U]), [U, F, F, F, U]);
  assert.deepEqual(S.solveLine([5], [U, U, U, U, U]), [F, F, F, F, F]);
  assert.deepEqual(S.solveLine([], [U, U, U]), [E, E, E]);
  assert.deepEqual(S.solveLine([1, 1, 1], [U, U, U, U, U]), [F, E, F, E, F]);
});

test('solveLine uses known cells', () => {
  assert.deepEqual(S.solveLine([2], [F, U, U, U, U]), [F, F, E, E, E]);
  assert.deepEqual(S.solveLine([1, 1], [U, U, E, U, F]), [U, U, E, E, F]);
});

test('solveLine returns null on contradiction', () => {
  assert.equal(S.solveLine([3], [E, U, U]), null);
  assert.equal(S.solveLine([], [F, U]), null);
});

test('solveLine is quick on 15-, 25-, and 30-wide lines with many runs', () => {
  const r15 = S.solveLine([2, 2, 2, 2], new Array(15).fill(U));
  assert.equal(r15.length, 15);

  const t0 = Date.now();
  const r30 = S.solveLine([1, 1, 1, 1, 1, 1, 1, 1, 1], new Array(30).fill(U));
  const dt = Date.now() - t0;
  assert.equal(r30.length, 30);
  assert.ok(r30.every((v) => v === U));
  assert.ok(dt < 20, `expected 30-wide 9-run line to solve in <20ms, took ${dt}ms`);

  const forced25 = S.solveLine([10, 10], new Array(25).fill(U));
  assert.equal(forced25[3], U);
  assert.equal(forced25[4], F);
  assert.equal(forced25[9], F);
  assert.equal(forced25[10], U);
  assert.equal(forced25[14], U);
  assert.equal(forced25[15], F);
  assert.equal(forced25[20], F);
  assert.equal(forced25[21], U);
});

test('solveLine matches brute-force enumeration across partial lines and clues', () => {
  function brute(clue, line) {
    const n = line.length;
    const canFill = new Array(n).fill(false);
    const canEmpty = new Array(n).fill(false);
    let found = false;
    for (let mask = 0; mask < (1 << n); mask++) {
      let ok = true;
      const bits = [];
      for (let i = 0; i < n; i++) {
        const b = (mask >> i) & 1;
        if ((b && line[i] === E) || (!b && line[i] === F)) { ok = false; break; }
        bits.push(b);
      }
      if (!ok) continue;
      const c = S.clues(bits);
      if (c.length !== clue.length || c.some((v, i) => v !== clue[i])) continue;
      found = true;
      for (let i = 0; i < n; i++) (bits[i] ? canFill : canEmpty)[i] = true;
    }
    if (!found) return null;
    return line.map((v, i) => (canFill[i] && !canEmpty[i] ? F : canEmpty[i] && !canFill[i] ? E : v));
  }

  const clueCases = [[], [1], [3], [1, 1], [2, 1], [1, 2], [2, 2], [1, 1, 1], [6]];
  const lineCases = [
    [U, U, U, U, U, U],
    [F, U, U, U, U, U],
    [U, U, E, U, U, F],
    [E, U, F, U, E, U],
    [U, F, F, U, U, E],
    [E, E, E, E, E, E],
    [F, F, F, F, F, F],
  ];
  for (const clue of clueCases) {
    for (const line of lineCases) {
      assert.deepEqual(S.solveLine(clue, line), brute(clue, line), `clue=${clue} line=${line}`);
    }
  }
});

test('solvePuzzle solves a line-logic puzzle', () => {
  const rows = ['.#.', '###', '.#.'];
  const res = S.solvePuzzle(S.picture(rows).rows, S.picture(rows).cols);
  assert.equal(res.solved, true);
  assert.equal(res.contradiction, false);
  assert.deepEqual(res.grid, [[0, 1, 0], [1, 1, 1], [0, 1, 0]]);
});

test('solvePuzzle reports unsolved when guessing is needed', () => {
  const p = S.picture(['#.', '.#']);
  const res = S.solvePuzzle(p.rows, p.cols);
  assert.equal(res.solved, false);
  assert.equal(res.contradiction, false);
});

test('solvePuzzle reports a contradiction', () => {
  const res = S.solvePuzzle([[2], [2]], [[1], [1], [1]]);
  assert.equal(res.contradiction, true);
  assert.equal(res.solved, false);
});

test('solvePuzzle contradiction found in columns', () => {
  const res = S.solvePuzzle([[1], [1]], [[2], [2]]);
  assert.equal(res.contradiction, true);
});
