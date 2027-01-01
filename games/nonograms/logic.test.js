const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('./logic.js');

const heart = { id: 'easy-1', name: 'Heart', level: 'easy', rows: ['.#.#.', '#####', '#####', '.###.', '..#..'] };
const plus = { id: 't', name: 'Plus', level: 'easy', rows: ['.#.', '###', '.#.'] };

const cellsOf = (...rc) => rc.map(([r, c]) => ({ r, c }));

test('cluesFor gives row and column clues', () => {
  assert.deepEqual(L.cluesFor(plus), { rows: [[1], [3], [1]], cols: [[1], [3], [1]] });
  assert.deepEqual(L.cluesFor(heart).rows[0], [1, 1]);
  assert.deepEqual(L.cluesFor({ rows: ['...'] }).rows, [[]]);
});

test('createGame starts empty with the right size', () => {
  const s = L.createGame(plus);
  assert.equal(s.h, 3);
  assert.equal(s.w, 3);
  assert.ok(s.cells.every((row) => row.every((v) => v === 'empty')));
});

test('applyTool paints cells without mutating the old state', () => {
  const s = L.createGame(plus);
  const t = L.applyTool(s, cellsOf([0, 1], [1, 1]), 'fill');
  assert.equal(s.cells[0][1], 'empty');
  assert.equal(t.cells[0][1], 'filled');
  assert.equal(t.cells[1][1], 'filled');
  const u = L.applyTool(t, cellsOf([0, 1]), 'cross');
  assert.equal(u.cells[0][1], 'cross');
  const v = L.applyTool(u, cellsOf([0, 1], [9, 9]), 'clear');
  assert.equal(v.cells[0][1], 'empty');
});

test('applyTool rejects an unknown tool', () => {
  assert.throws(() => L.applyTool(L.createGame(plus), cellsOf([0, 0]), 'zap'));
});

test('dragAction toggles on the same tool and otherwise sets it', () => {
  assert.equal(L.dragAction('empty', 'fill'), 'fill');
  assert.equal(L.dragAction('filled', 'fill'), 'clear');
  assert.equal(L.dragAction('cross', 'fill'), 'fill');
  assert.equal(L.dragAction('empty', 'cross'), 'cross');
  assert.equal(L.dragAction('cross', 'cross'), 'clear');
  assert.equal(L.dragAction('filled', 'cross'), 'cross');
});

test('lineCells snaps to the dominant axis', () => {
  assert.deepEqual(L.lineCells({ r: 2, c: 1 }, { r: 2, c: 4 }), cellsOf([2, 1], [2, 2], [2, 3], [2, 4]));
  assert.deepEqual(L.lineCells({ r: 1, c: 3 }, { r: 3, c: 3 }), cellsOf([1, 3], [2, 3], [3, 3]));
  assert.deepEqual(L.lineCells({ r: 1, c: 1 }, { r: 2, c: 4 }), cellsOf([1, 1], [1, 2], [1, 3], [1, 4]));
  assert.deepEqual(L.lineCells({ r: 1, c: 1 }, { r: 4, c: 2 }), cellsOf([1, 1], [2, 1], [3, 1], [4, 1]));
  assert.deepEqual(L.lineCells({ r: 3, c: 3 }, { r: 3, c: 1 }), cellsOf([3, 3], [3, 2], [3, 1]));
  assert.deepEqual(L.lineCells({ r: 3, c: 3 }, { r: 3, c: 3 }), cellsOf([3, 3]));
});

test('rowComplete and colComplete compare filled runs with the clue', () => {
  let s = L.createGame(plus);
  assert.equal(L.rowComplete(s, 0), false);
  s = L.applyTool(s, cellsOf([0, 1]), 'fill');
  assert.equal(L.rowComplete(s, 0), true);
  assert.equal(L.colComplete(s, 1), false);
  s = L.applyTool(s, cellsOf([1, 1]), 'fill');
  assert.equal(L.colComplete(s, 1), false);
  s = L.applyTool(s, cellsOf([2, 1]), 'fill');
  assert.equal(L.colComplete(s, 1), true);
  s = L.applyTool(s, cellsOf([1, 1]), 'cross');
  assert.equal(L.colComplete(s, 1), false);
  assert.equal(L.rowComplete(L.createGame({ rows: ['..'] }), 0), true);
});

test('isSolved needs every row and column right; crosses are ignored', () => {
  let s = L.createGame(plus);
  s = L.applyTool(s, cellsOf([0, 1], [1, 0], [1, 1], [1, 2], [2, 1]), 'fill');
  assert.equal(L.isSolved(s), true);
  s = L.applyTool(s, cellsOf([0, 0]), 'cross');
  assert.equal(L.isSolved(s), true);
  s = L.applyTool(s, cellsOf([0, 0]), 'fill');
  assert.equal(L.isSolved(s), false);
  assert.equal(L.isSolved(L.createGame(plus)), false);
});

test('wrongCells lists stray fills and crosses on picture cells', () => {
  let s = L.createGame(plus);
  s = L.applyTool(s, cellsOf([0, 0]), 'fill');
  s = L.applyTool(s, cellsOf([1, 1]), 'cross');
  s = L.applyTool(s, cellsOf([0, 1]), 'fill');
  s = L.applyTool(s, cellsOf([2, 0]), 'cross');
  assert.deepEqual(L.wrongCells(s), cellsOf([0, 0], [1, 1]));
});

test('serialize and deserialize round trip', () => {
  let s = L.createGame(plus);
  s = L.applyTool(s, cellsOf([0, 1], [1, 1]), 'fill');
  s = L.applyTool(s, cellsOf([2, 2]), 'cross');
  const str = L.serialize(s);
  assert.equal(str, '.#.|.#.|..x'.replace(/\|/g, ''));
  const back = L.deserialize(plus, str);
  assert.deepEqual(back.cells, s.cells);
});

test('deserialize returns null for bad input', () => {
  assert.equal(L.deserialize(plus, null), null);
  assert.equal(L.deserialize(plus, 42), null);
  assert.equal(L.deserialize(plus, '.#.'), null);
  assert.equal(L.deserialize(plus, '.#..#..#?'), null);
  assert.equal(L.deserialize(null, '.........'), null);
});

test('hintCell corrects a wrong cell first', () => {
  let s = L.createGame(plus);
  s = L.applyTool(s, cellsOf([0, 0]), 'fill');
  assert.deepEqual(L.hintCell(s), { r: 0, c: 0, value: 'empty' });
  s = L.applyTool(L.createGame(plus), cellsOf([1, 1]), 'cross');
  assert.deepEqual(L.hintCell(s), { r: 1, c: 1, value: 'filled' });
});

test('hintCell fills a missing picture cell, deterministic by default and random with rng', () => {
  const s = L.createGame(plus);
  assert.deepEqual(L.hintCell(s), { r: 0, c: 1, value: 'filled' });
  assert.deepEqual(L.hintCell(s, () => 0.999), { r: 2, c: 1, value: 'filled' });
  assert.deepEqual(L.hintCell(s, () => 0), { r: 0, c: 1, value: 'filled' });
});

test('hintCell is null when solved and a hint applies cleanly', () => {
  let s = L.createGame(plus);
  for (let i = 0; i < 5; i++) {
    const h = L.hintCell(s);
    assert.ok(h);
    s = L.applyTool(s, [h], h.value === 'filled' ? 'fill' : 'clear');
  }
  assert.equal(L.isSolved(s), true);
  assert.equal(L.hintCell(s), null);
});

test('dragPaint only changes cells that started like the first cell', () => {
  let s = L.createGame(heart);
  s = L.applyTool(s, cellsOf([1, 1]), 'cross');
  s = L.applyTool(s, cellsOf([1, 3]), 'fill');
  const line = L.lineCells({ r: 1, c: 0 }, { r: 1, c: 4 });
  // Filling from an empty cell keeps the X and the existing fill.
  const filled = L.dragPaint(s, line, 'fill');
  assert.deepEqual(filled.cells[1], ['filled', 'cross', 'filled', 'filled', 'filled']);
  // Clearing from a filled cell leaves the X alone.
  const cleared = L.dragPaint(filled, line, 'clear');
  assert.deepEqual(cleared.cells[1], ['empty', 'cross', 'empty', 'empty', 'empty']);
  // The first cell always takes the action, even if it held something else.
  const over = L.dragPaint(s, cellsOf([1, 1], [1, 2]), 'fill');
  assert.deepEqual(over.cells[1].slice(0, 3), ['empty', 'filled', 'empty']);
  assert.equal(L.dragPaint(s, [], 'fill'), s);
});

test('autoCrossCompleted puts crosses in remaining empty spaces of completed rows and columns', () => {
  // Completing row 0 of Plus ([1]) crosses [0, 0] and [0, 2], leaving [0, 1] filled.
  const prev = L.createGame(plus);
  const afterRow = L.applyTool(prev, cellsOf([0, 1]), 'fill');
  const crossedRow = L.autoCrossCompleted(afterRow, prev);
  assert.deepEqual(crossedRow.cells[0], ['cross', 'filled', 'cross']);
  assert.deepEqual(crossedRow.cells[1], ['empty', 'empty', 'empty']);
  // Input state is not mutated.
  assert.equal(afterRow.cells[0][0], 'empty');

  // Completing column 0 of Plus ([1]) crosses [0, 0] and [2, 0].
  const afterCol = L.applyTool(prev, cellsOf([1, 0]), 'fill');
  const crossedCol = L.autoCrossCompleted(afterCol, prev);
  assert.deepEqual(crossedCol.cells.map((row) => row[0]), ['cross', 'filled', 'cross']);
  assert.equal(crossedCol.cells[1][1], 'empty');

  // Completing both a row and a column at once crosses remaining spaces in both.
  const corner = { id: 'c', name: 'Corner', level: 'easy', rows: ['#..', '.##', '.##'] };
  const c0 = L.createGame(corner);
  const c1 = L.applyTool(c0, cellsOf([0, 0]), 'fill');
  const c2 = L.autoCrossCompleted(c1, c0);
  assert.deepEqual(c2.cells[0], ['filled', 'cross', 'cross']);
  assert.deepEqual(c2.cells.map((row) => row[0]), ['filled', 'cross', 'cross']);
  assert.equal(c2.cells[1][1], 'empty');
});

test('autoCrossCompleted respects manually cleared crosses on already-complete lines', () => {
  let s = L.createGame(plus);
  s = L.applyTool(s, cellsOf([0, 1]), 'fill');
  s = L.autoCrossCompleted(s, L.createGame(plus));
  assert.deepEqual(s.cells[0], ['cross', 'filled', 'cross']);

  // Clearing an X on an already-complete row should not re-add the X.
  const clearedX = L.applyTool(s, cellsOf([0, 0]), 'clear');
  const kept = L.autoCrossCompleted(clearedX, s);
  assert.deepEqual(kept.cells[0], ['empty', 'filled', 'cross']);

  // Same for an already-complete column.
  let c = L.createGame(plus);
  c = L.applyTool(c, cellsOf([1, 0]), 'fill');
  c = L.autoCrossCompleted(c, L.createGame(plus));
  const clearedColX = L.applyTool(c, cellsOf([2, 0]), 'clear');
  const keptCol = L.autoCrossCompleted(clearedColX, c);
  assert.deepEqual(keptCol.cells.map((row) => row[0]), ['cross', 'filled', 'empty']);

  // Without `prev`, all currently complete rows and columns get remaining empty spaces crossed.
  const crossedAll = L.autoCrossCompleted(clearedX);
  assert.deepEqual(crossedAll.cells[0], ['cross', 'filled', 'cross']);
});

test('autoCrossCompleted crosses newly completed lines after fixing an overfill and no-ops otherwise', () => {
  // Over-filled row 0 ([2] vs clue [1]) becomes complete when extra fill is cleared.
  const overfilled = L.applyTool(L.createGame(plus), cellsOf([0, 0], [0, 1]), 'fill');
  assert.equal(L.rowComplete(overfilled, 0), false);
  const fixed = L.applyTool(overfilled, cellsOf([0, 0]), 'clear');
  const crossed = L.autoCrossCompleted(fixed, overfilled);
  assert.deepEqual(crossed.cells[0], ['cross', 'filled', 'cross']);

  // No-op when nothing is complete or when a completed row has no empty spaces left.
  const empty = L.createGame(heart);
  assert.equal(L.autoCrossCompleted(empty, empty), empty);
  const fullRow = L.applyTool(empty, cellsOf([1, 0], [1, 1], [1, 2], [1, 3], [1, 4]), 'fill');
  assert.equal(L.autoCrossCompleted(fullRow, empty), fullRow);
});

const SAMPLE_LIST = [
  { id: 'easy-1', level: 'easy' },
  { id: 'easy-2', level: 'easy' },
  { id: 'easy-3', level: 'easy' },
  { id: 'medium-1', level: 'medium' },
  { id: 'hard-1', level: 'hard' },
  { id: 'hard-2', level: 'hard' },
];

test('puzzlesForLevel and levelProgress summarize a difficulty sequence', () => {
  assert.deepEqual(L.puzzlesForLevel(SAMPLE_LIST, 'easy').map((p) => p.id), ['easy-1', 'easy-2', 'easy-3']);
  assert.deepEqual(L.puzzlesForLevel(SAMPLE_LIST, 'unknown'), []);

  const solved = new Set(['easy-1', 'easy-3']);
  assert.deepEqual(L.levelProgress(SAMPLE_LIST, 'easy', (id) => solved.has(id)), {
    solved: 2, total: 3, allSolved: false,
  });
  assert.deepEqual(L.levelProgress(SAMPLE_LIST, 'medium', (id) => id === 'medium-1'), {
    solved: 1, total: 1, allSolved: true,
  });
  assert.deepEqual(L.levelProgress(SAMPLE_LIST, 'unknown', () => false), {
    solved: 0, total: 0, allSolved: false,
  });
});

test('pickLevelPuzzle resumes an unsolved preferred puzzle or picks the first unsolved in sequence', () => {
  const solved = new Set(['easy-1']);
  const isSolved = (id) => solved.has(id);

  // First unsolved when no preference
  assert.equal(L.pickLevelPuzzle(SAMPLE_LIST, 'easy', isSolved), 'easy-2');
  // Resumes preferred if it belongs to the level and is unsolved
  assert.equal(L.pickLevelPuzzle(SAMPLE_LIST, 'easy', isSolved, 'easy-3'), 'easy-3');
  // Advances to first unsolved if preferred was already solved
  assert.equal(L.pickLevelPuzzle(SAMPLE_LIST, 'easy', isSolved, 'easy-1'), 'easy-2');
  // Ignores preferred from another difficulty
  assert.equal(L.pickLevelPuzzle(SAMPLE_LIST, 'easy', isSolved, 'hard-1'), 'easy-2');

  // When every puzzle in the level is solved, falls back to preferred (if in level) or first
  const allEasy = new Set(['easy-1', 'easy-2', 'easy-3']);
  assert.equal(L.pickLevelPuzzle(SAMPLE_LIST, 'easy', (id) => allEasy.has(id), 'easy-2'), 'easy-2');
  assert.equal(L.pickLevelPuzzle(SAMPLE_LIST, 'easy', (id) => allEasy.has(id)), 'easy-1');

  // Unknown level returns null
  assert.equal(L.pickLevelPuzzle(SAMPLE_LIST, 'nope', () => false), null);
});

test('nextInSequence advances to the next unsolved puzzle in the same difficulty and wraps cleanly', () => {
  const solved = new Set(['easy-1']);
  const isSolved = (id) => solved.has(id);

  assert.equal(L.nextInSequence(SAMPLE_LIST, 'easy-1', isSolved), 'easy-2');
  assert.equal(L.nextInSequence(SAMPLE_LIST, 'easy-2', isSolved), 'easy-3');

  // Skips solved puzzles ahead and wraps to an earlier unsolved puzzle
  const solvedTwo = new Set(['easy-3']);
  assert.equal(L.nextInSequence(SAMPLE_LIST, 'easy-2', (id) => solvedTwo.has(id)), 'easy-1');

  // When all puzzles in the level are solved, cycles sequentially to the next one
  const allEasy = new Set(['easy-1', 'easy-2', 'easy-3']);
  assert.equal(L.nextInSequence(SAMPLE_LIST, 'easy-2', (id) => allEasy.has(id)), 'easy-3');
  assert.equal(L.nextInSequence(SAMPLE_LIST, 'easy-3', (id) => allEasy.has(id)), 'easy-1');

  // Unknown id returns null
  assert.equal(L.nextInSequence(SAMPLE_LIST, 'missing', () => false), null);
});

test('stepInSequence moves forward or backward within the current difficulty with wrap-around', () => {
  assert.equal(L.stepInSequence(SAMPLE_LIST, 'easy-1', 1), 'easy-2');
  assert.equal(L.stepInSequence(SAMPLE_LIST, 'easy-3', 1), 'easy-1');
  assert.equal(L.stepInSequence(SAMPLE_LIST, 'easy-1', -1), 'easy-3');
  assert.equal(L.stepInSequence(SAMPLE_LIST, 'hard-2', -1), 'hard-1');
  assert.equal(L.stepInSequence(SAMPLE_LIST, 'missing', 1), null);
});


