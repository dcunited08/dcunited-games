const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const gamesDir = path.join(root, 'games');
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');
const sharedCss = read('games', 'shared.css');
const home = read('index.html');
const games = fs.readdirSync(gamesDir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && fs.existsSync(path.join(gamesDir, d.name, 'index.html')))
  .map((d) => d.name);

test('shared.css defines the Mint Tabletop theme colors and tokens', () => {
  const rootBlock = sharedCss.match(/:root\s*\{([^}]*)\}/);
  assert.ok(rootBlock, 'shared.css has a :root block');
  for (const name of [
    '--bg', '--panel', '--surface-low', '--text', '--muted',
    '--accent', '--accent-hover', '--on-accent', '--line', '--highlight',
    '--font-display', '--font-body', '--font-mono',
  ]) {
    assert.match(rootBlock[1], new RegExp(`${name}\\s*:`), `${name} is defined`);
  }
  assert.match(rootBlock[1], /--bg:\s*#f4fbf8/i);
  assert.match(rootBlock[1], /--accent:\s*#005c55/i);
});

test('DESIGN.md documents the Mint Tabletop design system', () => {
  const design = read('DESIGN.md');
  assert.match(design, /Mint Tabletop/);
  assert.match(design, /#F4FBF8/i);
  assert.match(design, /#005C55/i);
});

test('the back button uses the theme accent', () => {
  const rule = sharedCss.match(/\.back-link\s*\{([^}]*)\}/)[1];
  assert.match(rule, /background:\s*var\(--accent\)/);
  assert.match(rule, /color:\s*var\(--on-accent\)/);
});

test('home page loads the shared theme, hub script, and keeps no colors of its own', () => {
  assert.match(home, /<link rel="stylesheet" href="games\/shared\.css">/);
  assert.match(home, /<script src="games\/hub\.js"><\/script>/);
  assert.doesNotMatch(home, /--bg\s*:/);
  assert.doesNotMatch(home, /#10141a/i);
  assert.doesNotMatch(home, /cdn\.tailwindcss\.com/);
});

test('home page provides category filter chips and a Jump back in section', () => {
  for (const filter of ['all', 'arcade', 'board', 'puzzles']) {
    assert.match(home, new RegExp(`data-filter="${filter}"`), `has ${filter} filter chip`);
  }
  assert.match(home, /id="jump-back-in"/);
  assert.match(home, /id="game-count"/);
});

for (const name of games) {
  const html = read('games', name, 'index.html');

  test(`${name}: takes its page colors from the shared theme`, () => {
    assert.doesNotMatch(html, /--bg\s*:/);
    assert.doesNotMatch(html, /#10141a/i);
  });

  test(`home page has a card for ${name} linking to its page`, () => {
    const card = new RegExp(`<a class="game-card" href="games/${name}/index\\.html"`);
    assert.match(home, card);
  });
}
