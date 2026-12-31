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

  test(`${name}: links the shared apple-touch-icon and favicon`, () => {
    assert.match(html, /<link rel="icon" type="image\/svg\+xml" href="\.\.\/\.\.\/icons\/favicon\.svg">/);
    assert.match(html, /<link rel="apple-touch-icon" sizes="180x180" href="\.\.\/\.\.\/icons\/apple-touch-icon\.png">/);
  });
}

function pngDimensions(relPath) {
  const buf = fs.readFileSync(path.join(root, relPath));
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${relPath} is a valid PNG`);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

test('Mosaic icon assets and web manifest exist with expected dimensions', () => {
  const svg = read('icons', 'favicon.svg');
  assert.match(svg, /<svg\b/);
  assert.match(svg, /#00443E/i);
  assert.deepEqual(pngDimensions('icons/apple-touch-icon.png'), { width: 180, height: 180 });
  assert.deepEqual(pngDimensions('icons/icon-192.png'), { width: 192, height: 192 });
  assert.deepEqual(pngDimensions('icons/icon-512.png'), { width: 512, height: 512 });

  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.name, 'DC United 08 Games');
  assert.equal(manifest.short_name, 'DC United 08 Games');
  assert.equal(manifest.theme_color.toLowerCase(), '#005c55');
  assert.equal(manifest.background_color.toLowerCase(), '#f4fbf8');
  assert.ok(manifest.icons.some((i) => i.src === 'icons/icon-192.png' && i.sizes === '192x192'));
  assert.ok(manifest.icons.some((i) => i.src === 'icons/icon-512.png' && i.sizes === '512x512'));
});

test('home page wires Mosaic favicon, iOS apple-touch-icon, theme-color, and web manifest', () => {
  assert.match(home, /<title>DC United 08 Games<\/title>/);
  assert.match(home, /<link rel="icon" type="image\/svg\+xml" href="icons\/favicon\.svg">/);
  assert.match(home, /<link rel="apple-touch-icon" sizes="180x180" href="icons\/apple-touch-icon\.png">/);
  assert.match(home, /<link rel="manifest" href="manifest\.webmanifest">/);
  assert.match(home, /<meta name="theme-color" content="#005c55">/);
  assert.match(home, /<meta name="apple-mobile-web-app-title" content="DC United 08 Games">/);
});

const logicDir = path.join(gamesDir, 'logic');
const logicPuzzles = fs.readdirSync(logicDir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && fs.existsSync(path.join(logicDir, d.name, 'index.html')))
  .map((d) => d.name);

for (const name of logicPuzzles) {
  const html = read('games', 'logic', name, 'index.html');
  test(`logic/${name}: links the shared apple-touch-icon and favicon`, () => {
    assert.match(html, /<link rel="icon" type="image\/svg\+xml" href="\.\.\/\.\.\/\.\.\/icons\/favicon\.svg">/);
    assert.match(html, /<link rel="apple-touch-icon" sizes="180x180" href="\.\.\/\.\.\/\.\.\/icons\/apple-touch-icon\.png">/);
  });
}
