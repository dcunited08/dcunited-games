const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('./logic.js');

test('rng is deterministic per seed and stays in [0,1)', () => {
  const a = { seed: 5 }, b = { seed: 5 };
  for (let i = 0; i < 20; i++) {
    const x = L.nextRandom(a);
    assert.equal(x, L.nextRandom(b));
    assert.ok(x >= 0 && x < 1);
  }
  assert.notEqual(L.nextRandom({ seed: 1 }), L.nextRandom({ seed: 2 }));
});

test('layout has rows worth 100/200/300/400, farther rows worth more', () => {
  const men = L.layoutSnowmen();
  const values = [...new Set(men.map(m => m.value))];
  assert.deepEqual(values, [100, 200, 300, 400]);
  const byValue = v => men.filter(m => m.value === v);
  assert.ok(byValue(400)[0].y > byValue(300)[0].y);
  assert.ok(byValue(300)[0].y > byValue(200)[0].y);
  assert.ok(byValue(200)[0].y > byValue(100)[0].y);
  men.forEach((m, i) => {
    assert.equal(m.id, i);
    assert.ok(m.standing);
    assert.ok(m.x > 0.05 && m.x < 0.95);
  });
  for (const v of values) {
    const xs = byValue(v).map(m => m.x);
    assert.deepEqual(xs, [...xs].sort((p, q) => p - q));
    assert.equal(new Set(xs).size, xs.length);
  }
});

test('sweep is a triangle wave between 0 and 1', () => {
  assert.equal(L.sweep(0, 1000), 0);
  assert.equal(L.sweep(500, 1000), 0.5);
  assert.equal(L.sweep(1000, 1000), 1);
  assert.equal(L.sweep(1500, 1000), 0.5);
  assert.equal(L.sweep(2000, 1000), 0);
  assert.equal(L.sweep(-500, 1000), 0.5);
});

test('createGame starts with 10 rolls, zero score and a full rack', () => {
  const g = L.createGame(1);
  assert.equal(g.rollsLeft, 10);
  assert.equal(g.score, 0);
  assert.equal(g.over, false);
  assert.ok(g.snowmen.every(m => m.standing));
});

test('planBonus picks a standing golden snowman with a x2 or x3 multiplier, or none', () => {
  let seen = { none: false, x2: false, x3: false };
  for (let s = 1; s < 200; s++) {
    const g = L.createGame(s);
    if (!g.bonus) { seen.none = true; continue; }
    assert.ok(g.bonus.mult === 2 || g.bonus.mult === 3);
    assert.ok(g.snowmen[g.bonus.id].standing);
    seen['x' + g.bonus.mult] = true;
  }
  assert.deepEqual(seen, { none: true, x2: true, x3: true });
});

function game(bonus = null) {
  const g = L.createGame(1);
  g.bonus = bonus;
  return g;
}
const man = (g, value, i = 0) => g.snowmen.filter(m => m.value === value)[i];

test('a ball rolled at a snowman with enough power knocks it down and scores its zone', () => {
  const g = game();
  const t = man(g, 100, 0);
  const r = L.roll(g, t.x, 1);
  assert.ok(r.fallen.includes(t.id));
  assert.equal(t.standing, false);
  assert.ok(r.points >= 100);
  assert.equal(g.score, r.points);
  assert.equal(g.rollsLeft, 9);
});

test('a ball down an empty gap misses everything', () => {
  const g = game();
  g.snowmen.forEach(m => { if (m.x > 0.45 && m.x < 0.55) m.standing = false; });
  const gutter = L.roll(game(), 0.0, 1);
  assert.equal(gutter.points, 0);
  assert.deepEqual(gutter.fallen, []);
  const g2 = game();
  g2.snowmen = [{ id: 0, x: 0.2, y: 0.5, value: 100, standing: true }];
  g2.bonus = null;
  const r = L.roll(g2, 0.8, 1);
  assert.equal(r.points, 0);
  assert.equal(g2.rollsLeft, 9);
});

test('low power runs out of steam before reaching far rows', () => {
  const g = game();
  const far = man(g, 400, 0);
  const r = L.roll(g, far.x, 0.1);
  assert.ok(!r.fallen.includes(far.id));
  assert.ok(L.reach(0.1) < L.reach(1));
  assert.ok(L.reach(1) <= 1);
});

test('a ball stops at the first row but knock-on topples close neighbours', () => {
  const g = game();
  g.snowmen = [
    { id: 0, x: 0.5, y: 0.3, value: 100, standing: true },
    { id: 1, x: 0.5 + L.KNOCK_DIST * 0.8, y: 0.3, value: 100, standing: true },
    { id: 2, x: 0.5 + L.KNOCK_DIST * 3, y: 0.3, value: 100, standing: true },
  ];
  const r = L.roll(g, 0.5, 1);
  assert.deepEqual(r.fallen.sort(), [0, 1]);
  assert.equal(g.snowmen[2].standing, true);
  assert.equal(r.points, 200);
});

test('knocking down the golden snowman multiplies the roll score', () => {
  const g = game();
  const t = man(g, 200, 0);
  g.snowmen = [t];
  g.bonus = { id: t.id, mult: 3 };
  const r = L.roll(g, t.x, 1);
  assert.equal(r.bonusHit, true);
  assert.equal(r.multiplier, 3);
  assert.equal(r.points, 600);
  assert.equal(g.score, 600);
});

test('missing the golden snowman gives no multiplier', () => {
  const g = game();
  g.snowmen = [
    { id: 0, x: 0.1, y: 0.3, value: 100, standing: true },
    { id: 1, x: 0.9, y: 0.3, value: 100, standing: true },
  ];
  g.bonus = { id: 1, mult: 2 };
  const r = L.roll(g, 0.1, 1);
  assert.equal(r.bonusHit, false);
  assert.equal(r.multiplier, 1);
  assert.equal(r.points, 100);
});

test('fallen snowmen stay down and a new bonus is planned for the next roll', () => {
  const g = L.createGame(3);
  const t = man(g, 100, 0);
  L.roll(g, t.x, 1);
  assert.equal(t.standing, false);
  if (g.bonus) assert.ok(g.snowmen[g.bonus.id].standing);
});

test('clearing every snowman puts up a fresh rack', () => {
  const g = game();
  g.snowmen = [{ id: 0, x: 0.5, y: 0.3, value: 100, standing: true }];
  const r = L.roll(g, 0.5, 1);
  assert.equal(r.cleared, true);
  assert.equal(g.snowmen.length, L.layoutSnowmen().length);
  assert.ok(g.snowmen.every(m => m.standing));
});

test('the game ends after 10 rolls and refuses further rolls', () => {
  const g = L.createGame(7);
  for (let i = 0; i < 10; i++) {
    assert.equal(g.over, false);
    L.roll(g, 0.0, 0.5);
  }
  assert.equal(g.over, true);
  assert.equal(g.rollsLeft, 0);
  assert.equal(L.roll(g, 0.5, 1), null);
  assert.equal(g.rollsLeft, 0);
});

test('best score helpers', () => {
  assert.equal(L.parseBest('1200'), 1200);
  assert.equal(L.parseBest(null), 0);
  assert.equal(L.parseBest('abc'), 0);
  assert.equal(L.parseBest('-5'), 0);
  assert.deepEqual(L.updateBest(100, 300), { best: 300, isNew: true });
  assert.deepEqual(L.updateBest(500, 300), { best: 500, isNew: false });
  assert.deepEqual(L.updateBest(0, 0), { best: 0, isNew: false });
  assert.equal(L.BEST_KEY, 'dcunited-games.snowball-bowling.best');
});

test('roll reports where the ball stopped', () => {
  const g = game();
  const t = man(g, 200, 0);
  g.snowmen = [t];
  assert.equal(L.roll(g, t.x, 1).stopY, t.y);
  const g2 = game();
  assert.equal(L.roll(g2, 0, 0.5).stopY, L.reach(0.5));
});
