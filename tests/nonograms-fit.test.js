const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'games', 'nonograms', 'index.html'), 'utf8');

test('nonograms fits the viewport with dvh and container-sized cells', () => {
  assert.match(html, /height:\s*100vh;/);
  assert.match(html, /height:\s*100dvh;/);
  assert.match(html, /container-type:\s*size/);
  assert.match(html, /100cqw/);
  assert.match(html, /100cqh/);
});

test('nonograms puts the controls beside the board in landscape', () => {
  assert.match(html, /@media \(min-aspect-ratio: 11\/10\)/);
  assert.match(html, /<div class="board-area">/);
  assert.match(html, /<div class="panel">/);
});

test('nonograms clue tracks size to content so 25x25 and 30x30 double-digit clues never clip', () => {
  assert.match(html, /grid-template-columns:\s*max-content repeat\(var\(--n\), var\(--cell\)\)/);
  assert.match(html, /grid-template-rows:\s*max-content repeat\(var\(--n\), var\(--cell\)\)/);
});

test('nonograms offers Easy / Medium / Hard difficulty sequence without forcing a puzzle picker wall', () => {
  for (const level of ['easy', 'medium', 'hard']) {
    assert.match(html, new RegExp(`data-level="${level}"`), `has ${level} difficulty button`);
  }
  assert.doesNotMatch(html, /<details class="chooser"/, 'does not force a chooser drawer');
  assert.match(html, /state\.w \+ '×' \+ state\.h/, 'status displays grid dimensions');
});
