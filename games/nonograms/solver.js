// Nonogram line solver, free of DOM. Loaded as a plain <script> (window.NonogramSolver)
// and via require() in Node tests. Proves puzzles can be solved by line logic alone.
//
// Solver cells: 0 unknown, 1 filled, 2 empty. A line with no filled cells has
// the clue [].
(function (root) {
  const UNKNOWN = 0;
  const FILLED = 1;
  const EMPTY = 2;

  // Run lengths of the truthy cells in a line.
  function clues(lineCells) {
    const out = [];
    let run = 0;
    for (const c of lineCells) {
      if (c) run++;
      else if (run) { out.push(run); run = 0; }
    }
    if (run) out.push(run);
    return out;
  }

  // Given a clue and a line of UNKNOWN/FILLED/EMPTY, returns the line with every
  // forced cell set, or null if no placement fits. Uses O(clues * length) DP so
  // 25- and 30-wide lines with many runs solve in under a millisecond.
  function solveLine(clue, line) {
    const n = line.length;
    const m = clue.length;

    const emptyPref = new Int32Array(n + 1);
    const filledPref = new Int32Array(n + 1);
    for (let i = 0; i < n; i++) {
      emptyPref[i + 1] = emptyPref[i] + (line[i] === EMPTY ? 1 : 0);
      filledPref[i + 1] = filledPref[i] + (line[i] === FILLED ? 1 : 0);
    }
    const noEmpty = (l, r) => emptyPref[r] === emptyPref[l];
    const noFilled = (l, r) => filledPref[r] === filledPref[l];

    // fwd[k][i]: clue[0..k-1] can be placed inside line[0..i-1].
    const fwd = Array.from({ length: m + 1 }, () => new Uint8Array(n + 1));
    for (let i = 0; i <= n; i++) fwd[0][i] = noFilled(0, i) ? 1 : 0;
    for (let k = 1; k <= m; k++) {
      const len = clue[k - 1];
      for (let i = 1; i <= n; i++) {
        if (line[i - 1] !== FILLED && fwd[k][i - 1]) {
          fwd[k][i] = 1;
        } else if (i >= len && noEmpty(i - len, i)) {
          const prevOk = k === 1
            ? noFilled(0, i - len)
            : (i - len >= 1 && line[i - len - 1] !== FILLED && fwd[k - 1][i - len - 1]);
          if (prevOk) fwd[k][i] = 1;
        }
      }
    }
    if (!fwd[m][n]) return null;

    // bwd[k][i]: clue[k..m-1] can be placed inside line[i..n-1].
    const bwd = Array.from({ length: m + 1 }, () => new Uint8Array(n + 1));
    for (let i = 0; i <= n; i++) bwd[m][i] = noFilled(i, n) ? 1 : 0;
    for (let k = m - 1; k >= 0; k--) {
      const len = clue[k];
      for (let i = n - 1; i >= 0; i--) {
        if (line[i] !== FILLED && bwd[k][i + 1]) {
          bwd[k][i] = 1;
        } else if (i + len <= n && noEmpty(i, i + len)) {
          const nextOk = k === m - 1
            ? noFilled(i + len, n)
            : (i + len < n && line[i + len] !== FILLED && bwd[k + 1][i + len + 1]);
          if (nextOk) bwd[k][i] = 1;
        }
      }
    }

    const canEmpty = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      if (line[i] === FILLED) continue;
      for (let k = 0; k <= m; k++) {
        if (fwd[k][i] && bwd[k][i + 1]) { canEmpty[i] = 1; break; }
      }
    }

    const fillDiff = new Int32Array(n + 1);
    for (let k = 0; k < m; k++) {
      const len = clue[k];
      for (let s = 0; s + len <= n; s++) {
        if (!noEmpty(s, s + len)) continue;
        const leftOk = k === 0
          ? noFilled(0, s)
          : (s >= 1 && line[s - 1] !== FILLED && fwd[k][s - 1]);
        if (!leftOk) continue;
        const rightOk = k === m - 1
          ? noFilled(s + len, n)
          : (s + len < n && line[s + len] !== FILLED && bwd[k + 1][s + len + 1]);
        if (!rightOk) continue;
        fillDiff[s]++;
        fillDiff[s + len]--;
      }
    }

    const out = new Array(n);
    let active = 0;
    for (let i = 0; i < n; i++) {
      active += fillDiff[i];
      const cf = active > 0;
      const ce = canEmpty[i] === 1;
      out[i] = cf && !ce ? FILLED : ce && !cf ? EMPTY : line[i];
    }
    return out;
  }

  // Row and column clues for a picture given as strings of '#' and '.'.
  function picture(rows) {
    const grid = rows.map((r) => [...r].map((ch) => (ch === '#' ? 1 : 0)));
    const cols = grid[0].map((_, c) => clues(grid.map((row) => row[c])));
    return { rows: grid.map(clues), cols };
  }

  // Repeats line solving over rows and columns until nothing changes.
  function solvePuzzle(rowClues, colClues) {
    const h = rowClues.length;
    const w = colClues.length;
    const grid = Array.from({ length: h }, () => new Array(w).fill(UNKNOWN));
    let changed = true;
    while (changed) {
      changed = false;
      for (let r = 0; r < h; r++) {
        const res = solveLine(rowClues[r], grid[r]);
        if (!res) return { solved: false, grid: toPlain(grid), contradiction: true };
        for (let c = 0; c < w; c++) if (res[c] !== grid[r][c]) { grid[r][c] = res[c]; changed = true; }
      }
      for (let c = 0; c < w; c++) {
        const res = solveLine(colClues[c], grid.map((row) => row[c]));
        if (!res) return { solved: false, grid: toPlain(grid), contradiction: true };
        for (let r = 0; r < h; r++) if (res[r] !== grid[r][c]) { grid[r][c] = res[r]; changed = true; }
      }
    }
    const solved = grid.every((row) => row.every((v) => v !== UNKNOWN));
    return { solved, grid: toPlain(grid), contradiction: false };
  }

  // 1 for filled, 0 for empty, null for unknown.
  const toPlain = (grid) => grid.map((row) => row.map((v) => (v === FILLED ? 1 : v === EMPTY ? 0 : null)));

  const api = { UNKNOWN, FILLED, EMPTY, clues, solveLine, picture, solvePuzzle };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NonogramSolver = api;
})(this);
