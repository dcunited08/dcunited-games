const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('./logic.js');

test('rng is deterministic per seed and stays in [0, 1)', () => {
  const a = { seed: 42 }, b = { seed: 42 };
  for (let i = 0; i < 20; i++) {
    const x = L.nextRandom(a);
    assert.equal(x, L.nextRandom(b));
    assert.ok(x >= 0 && x < 1);
  }
  assert.notEqual(L.nextRandom({ seed: 1 }), L.nextRandom({ seed: 2 }));
});

test('layoutPins builds a classic 10-pin 1-2-3-4 triangle pointed toward the player', () => {
  const pins = L.layoutPins();
  assert.equal(pins.length, 10);
  assert.deepEqual(pins.map(p => p.id), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.ok(pins.every(p => p.standing));

  // Pin 1 (headpin) is centered and closest to the foul line.
  assert.equal(pins[0].x, 0.5);
  assert.ok(pins[0].y < pins[1].y);
  assert.equal(pins[1].y, pins[2].y);
  assert.ok(pins[2].y < pins[3].y);
  assert.equal(pins[3].y, pins[4].y);
  assert.equal(pins[4].y, pins[5].y);
  assert.ok(pins[5].y < pins[6].y);
  assert.equal(pins[6].y, pins[9].y);

  // Symmetric around x = 0.5 and well inside the gutters.
  for (const p of pins) {
    assert.ok(p.x > L.GUTTER_X && p.x < 1 - L.GUTTER_X);
  }
  assert.ok(Math.abs((pins[1].x + pins[2].x) - 1) < 1e-9);
  assert.ok(Math.abs((pins[6].x + pins[9].x) - 1) < 1e-9);
});

test('sweep and sweepSigned produce triangle waves', () => {
  assert.equal(L.sweep(0, 1000), 0);
  assert.equal(L.sweep(500, 1000), 0.5);
  assert.equal(L.sweep(1000, 1000), 1);
  assert.equal(L.sweep(1500, 1000), 0.5);
  assert.equal(L.sweep(2000, 1000), 0);
  assert.equal(L.sweep(-500, 1000), 0.5);

  assert.equal(L.sweepSigned(0, 1000), -1);
  assert.equal(L.sweepSigned(500, 1000), 0);
  assert.equal(L.sweepSigned(1000, 1000), 1);
  assert.equal(L.sweepSigned(1500, 1000), 0);
});

test('createGame starts at frame 1, roll 1 with 10 standing pins and no critter', () => {
  const g = L.createGame(7);
  assert.equal(g.frame, 1);
  assert.equal(g.rollInFrame, 1);
  assert.equal(g.over, false);
  assert.equal(g.strikeStreak, 0);
  assert.equal(g.critter, null);
  assert.equal(g.pins.length, 10);
  assert.ok(g.pins.every(p => p.standing));
});

test('simulateRoll: pocket hook and center hits produce strikes while off-center hits leave spares', () => {
  const pocket = L.simulateRoll(L.layoutPins(), 0.58, -0.25);
  assert.equal(pocket.gutter, false);
  assert.equal(pocket.fallen.length, 10);
  assert.equal(pocket.impacts.length, 10);
  assert.equal(pocket.path.length, L.STEPS + 1);

  // Off-center shot knocks down only the left side, leaving standing pins for a spare.
  const left = L.simulateRoll(L.layoutPins(), 0.38, 0);
  assert.equal(left.gutter, false);
  assert.ok(left.fallen.length >= 4 && left.fallen.length <= 8);
  assert.ok(!left.fallen.includes(10));

  // Corner shot hits just pin 7 without wiping the rack.
  const corner = L.simulateRoll(L.layoutPins(), 0.28, 0);
  assert.deepEqual(corner.fallen, [7]);
});

test('simulateRoll: gutter aim or excessive hook drops into the gutter with zero pins', () => {
  const leftGutter = L.simulateRoll(L.layoutPins(), 0.05, 0);
  assert.equal(leftGutter.gutter, true);
  assert.deepEqual(leftGutter.fallen, []);

  const rightGutter = L.simulateRoll(L.layoutPins(), 0.95, 0);
  assert.equal(rightGutter.gutter, true);
  assert.deepEqual(rightGutter.fallen, []);

  // Starts well inside the lane but hooks hard into the right snowbank.
  const hookedOut = L.simulateRoll(L.layoutPins(), 0.82, 0.8);
  assert.equal(hookedOut.gutter, true);
  assert.deepEqual(hookedOut.fallen, []);
});

test('simulateRoll: can pick up a single remaining spare pin', () => {
  const pins = L.layoutPins();
  pins.forEach(p => { if (p.id !== 10) p.standing = false; });
  const pin10 = pins.find(p => p.id === 10);
  const hit = L.simulateRoll(pins, pin10.x, 0);
  assert.deepEqual(hit.fallen, [10]);
  const miss = L.simulateRoll(pins, 0.25, 0);
  assert.deepEqual(miss.fallen, []);
});

test('simulateRoll: sliding penguin deflects the snowball when struck', () => {
  // Position penguin so it meets the ball right around (0.5, CRITTER_Y).
  const tCritter = L.CRITTER_Y / 1.05;
  const critter = { x: 0.5 - L.CRITTER_SPEED * tCritter + 0.015, dir: 1 };
  const deflected = L.simulateRoll(L.layoutPins(), 0.5, 0, critter);
  assert.equal(deflected.critterHit, true);
  assert.ok(deflected.critterHitAt > 0 && deflected.critterHitAt < 1);
  // Ball path ends shifted away from x = 0.5.
  const last = deflected.path[deflected.path.length - 1];
  assert.ok(Math.abs(last.x - 0.5) > 0.05);

  // Penguin far on the other side is untouched.
  const safe = L.simulateRoll(L.layoutPins(), 0.5, 0, { x: 0.15, dir: -1 });
  assert.equal(safe.critterHit, false);
  assert.equal(safe.critterHitAt, null);
});

test('isSplit detects classic bowling splits', () => {
  const pinsWith = ids => L.layoutPins().map(p => ({ ...p, standing: ids.includes(p.id) }));
  assert.equal(L.isSplit(pinsWith([7, 10])), true);
  assert.equal(L.isSplit(pinsWith([4, 6])), true);
  assert.equal(L.isSplit(pinsWith([1, 7, 10])), false); // headpin standing is not a split
  assert.equal(L.isSplit(pinsWith([7])), false); // single pin is not a split
  assert.equal(L.isSplit(pinsWith([7, 8])), false); // adjacent pins are not a split
  assert.equal(L.isSplit(pinsWith([])), false);
});

test('scoreFrames calculates standard 10-frame bowling scores accurately', () => {
  // Perfect 300 game: 12 strikes.
  const perfect = L.scoreFrames(Array(12).fill(10));
  assert.equal(perfect.total, 300);
  assert.equal(perfect.frames[9].cumulative, 300);
  assert.deepEqual(perfect.frames[9].symbols, ['X', 'X', 'X']);

  // All gutters: 20 zeros.
  const zeros = L.scoreFrames(Array(20).fill(0));
  assert.equal(zeros.total, 0);
  assert.deepEqual(zeros.frames[0].symbols, ['-', '-']);

  // All spares (5, 5) + final 5 = 150.
  const spares = L.scoreFrames(Array(21).fill(5));
  assert.equal(spares.total, 150);
  assert.deepEqual(spares.frames[0].symbols, ['5', '/']);
  assert.deepEqual(spares.frames[9].symbols, ['5', '/', '5']);

  // Mixed game with strike, spare, open, and 10th-frame strike + spare.
  const mixed = L.scoreFrames([10, 7, 3, 9, 0, 10, 0, 8, 8, 2, 0, 6, 10, 10, 10, 8, 1]);
  assert.equal(mixed.total, 167);
  assert.equal(mixed.frames[0].cumulative, 20);
  assert.equal(mixed.frames[1].cumulative, 39);
  assert.equal(mixed.frames[2].cumulative, 48);

  // Incomplete strike stays pending (cumulative null) until bonus rolls arrive.
  const pending = L.scoreFrames([10, 5]);
  assert.equal(pending.frames[0].cumulative, null);
  assert.equal(pending.total, 0);

  // 10th frame: strike, then 4, then 6 (spare on bonus rolls).
  const tenthSpare = L.scoreFrames([...Array(18).fill(0), 10, 4, 6]);
  assert.equal(tenthSpare.total, 20);
  assert.deepEqual(tenthSpare.frames[9].symbols, ['X', '4', '/']);

  // 10th frame: strike, 0, 0.
  const tenthMiss = L.scoreFrames([...Array(18).fill(0), 10, 0, 0]);
  assert.equal(tenthMiss.total, 10);
  assert.deepEqual(tenthMiss.frames[9].symbols, ['X', '-', '-']);
});

test('roll progresses frames, tracks strike streaks, spares, and ends after frame 10', () => {
  const g = L.createGame(1);

  // Strike -> Double -> Turkey!
  const r1 = L.roll(g, 0.5, 0);
  assert.equal(r1.event, 'strike');
  assert.equal(r1.rackReset, true);
  assert.equal(g.frame, 2);
  assert.equal(g.rollInFrame, 1);

  const r2 = L.roll(g, 0.5, 0, null);
  assert.equal(r2.event, 'double');
  assert.equal(g.frame, 3);

  const r3 = L.roll(g, 0.5, 0, null);
  assert.equal(r3.event, 'turkey');
  assert.equal(g.strikeStreak, 3);

  // Gutter resets streak and moves to roll 2 of frame 4.
  const r4 = L.roll(g, 0.05, 0, null);
  assert.equal(r4.event, 'gutter');
  assert.equal(g.strikeStreak, 0);
  assert.equal(g.frame, 4);
  assert.equal(g.rollInFrame, 2);

  // Spare on roll 2 of frame 4 (all 10 pins knocked on roll 2).
  const r5 = L.roll(g, 0.5, 0, null);
  assert.equal(r5.event, 'spare');
  assert.equal(r5.rackReset, true);
  assert.equal(g.frame, 5);
  assert.equal(g.rollInFrame, 1);

  // Finish remaining frames with gutters (frames 5..10 = 12 rolls).
  for (let i = 0; i < 12; i++) {
    assert.equal(g.over, false);
    L.roll(g, 0.05, 0, null);
  }
  assert.equal(g.over, true);
  assert.equal(L.roll(g, 0.5, 0, null), null);
});

test('10th frame grants bonus rolls on strike or spare', () => {
  // Play 9 gutter frames, then strike + strike + strike = 30.
  const g = L.createGame(2);
  for (let i = 0; i < 18; i++) L.roll(g, 0.05, 0, null);
  assert.equal(g.frame, 10);
  assert.equal(g.over, false);

  const b1 = L.roll(g, 0.5, 0, null);
  assert.equal(b1.event, 'strike');
  assert.equal(b1.rackReset, true);
  assert.equal(g.over, false);
  assert.equal(g.rollInFrame, 2);

  const b2 = L.roll(g, 0.5, 0, null);
  assert.equal(b2.rackReset, true);
  assert.equal(g.over, false);
  assert.equal(g.rollInFrame, 3);

  const b3 = L.roll(g, 0.5, 0, null);
  assert.equal(g.over, true);
  assert.equal(b3.score, 30);

  // 10th frame spare grants 1 bonus roll (roll 3).
  const g2 = L.createGame(3);
  for (let i = 0; i < 18; i++) L.roll(g2, 0.05, 0, null);
  L.roll(g2, 0.05, 0, null); // 0
  const sp = L.roll(g2, 0.5, 0, null); // 10 -> spare!
  assert.equal(sp.event, 'spare');
  assert.equal(sp.rackReset, true);
  assert.equal(g2.over, false);
  assert.equal(g2.rollInFrame, 3);
  const bonus = L.roll(g2, 0.28, 0, null); // 1 pin
  assert.equal(g2.over, true);
  assert.equal(bonus.score, 11);

  // 10th frame strike then non-strike keeps remaining pins for roll 3.
  const g3 = L.createGame(4);
  for (let i = 0; i < 18; i++) L.roll(g3, 0.05, 0, null);
  L.roll(g3, 0.5, 0, null); // X
  const open2 = L.roll(g3, 0.28, 0, null); // 1 pin (pin 7)
  assert.equal(open2.rackReset, false);
  assert.equal(g3.over, false);
  assert.equal(g3.pins.filter(p => p.standing).length, 9);
  L.roll(g3, 0.05, 0, null); // gutter on roll 3
  assert.equal(g3.over, true);

  // 10th frame strike, gutter, then clearing all 10 on roll 3 is a spare, not a strike.
  const g4 = L.createGame(8);
  for (let i = 0; i < 18; i++) L.roll(g4, 0.05, 0, null);
  L.roll(g4, 0.5, 0, null); // X
  L.roll(g4, 0.05, 0, null); // gutter
  const sp3 = L.roll(g4, 0.5, 0, null); // 10 pins on roll 3 -> spare!
  assert.equal(sp3.event, 'spare');
  assert.equal(sp3.score, 20);
  assert.deepEqual(sp3.frames[9].symbols, ['X', '-', '/']);
});

test('roll reports miss and split events appropriately', () => {
  const g = L.createGame(5);
  // Miss inside the lane (not a gutter, just misses all pins).
  const m = L.roll(g, 0.16, 0, null);
  assert.equal(m.gutter, false);
  assert.equal(m.pinsDown, 0);
  assert.equal(m.event, 'miss');

  // Set up a split outcome on roll 1.
  const g2 = L.createGame(6);
  g2.pins.forEach(p => { if (![1, 7, 10].includes(p.id)) p.standing = false; });
  const sp = L.roll(g2, 0.5, 0, null);
  assert.equal(sp.event, 'split');
});

test('planCritter occasionally spawns a sliding penguin on frames 2+', () => {
  let seen = { none: false, left: false, right: false };
  for (let s = 1; s < 100; s++) {
    const g = L.createGame(s);
    g.frame = 2;
    g.rollInFrame = 1;
    L.planCritter(g);
    if (!g.critter) seen.none = true;
    else if (g.critter.dir === 1) seen.right = true;
    else seen.left = true;
  }
  assert.deepEqual(seen, { none: true, left: true, right: true });
});

test('best score helpers', () => {
  assert.equal(L.parseBest('240'), 240);
  assert.equal(L.parseBest(null), 0);
  assert.equal(L.parseBest('abc'), 0);
  assert.equal(L.parseBest('-5'), 0);
  assert.deepEqual(L.updateBest(100, 180), { best: 180, isNew: true });
  assert.deepEqual(L.updateBest(250, 180), { best: 250, isNew: false });
  assert.deepEqual(L.updateBest(0, 0), { best: 0, isNew: false });
  assert.equal(L.BEST_KEY, 'dcunited-games.snowball-bowling.best');
});
