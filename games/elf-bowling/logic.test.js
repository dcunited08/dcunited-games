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

  assert.equal(pins[0].x, 0.5);
  assert.ok(pins[0].y < pins[1].y);
  assert.equal(pins[1].y, pins[2].y);
  assert.ok(pins[2].y < pins[3].y);
  assert.equal(pins[3].y, pins[4].y);
  assert.equal(pins[4].y, pins[5].y);
  assert.ok(pins[5].y < pins[6].y);
  assert.equal(pins[6].y, pins[9].y);

  for (const p of pins) {
    assert.ok(p.x > L.GUTTER_X && p.x < 1 - L.GUTTER_X);
  }
  assert.ok(Math.abs((pins[1].x + pins[2].x) - 1) < 1e-9);
  assert.ok(Math.abs((pins[6].x + pins[9].x) - 1) < 1e-9);
});

test('sweep produces a triangle wave in [0, 1]', () => {
  assert.equal(L.sweep(0, 1000), 0);
  assert.equal(L.sweep(500, 1000), 0.5);
  assert.equal(L.sweep(1000, 1000), 1);
  assert.equal(L.sweep(1500, 1000), 0.5);
  assert.equal(L.sweep(2000, 1000), 0);
  assert.equal(L.sweep(-500, 1000), 0.5);
});

test('aimFromSweep maps sweep [0,1] across gutters and the lane, and aimZone classifies zones', () => {
  assert.ok(L.aimFromSweep(0) < L.GUTTER_X);
  assert.equal(L.aimFromSweep(0.5), 0.5);
  assert.ok(L.aimFromSweep(1) > 1 - L.GUTTER_X);
  assert.equal(L.aimZone(0.08), 'gutter');
  assert.equal(L.aimZone(0.92), 'gutter');
  assert.equal(L.aimZone(0.16), 'edge');
  assert.equal(L.aimZone(0.84), 'edge');
  assert.equal(L.aimZone(0.50), 'lane');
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

test('simulateRoll: pocket shots strike while dead-center and off-center shots leave spares', () => {
  const leftPocket = L.simulateRoll(L.layoutPins(), 0.46, {});
  assert.equal(leftPocket.gutter, false);
  assert.equal(leftPocket.fallen.length, 10);
  assert.equal(leftPocket.impacts.length, 10);
  assert.equal(leftPocket.path.length, L.STEPS + 1);

  const rightPocket = L.simulateRoll(L.layoutPins(), 0.54, {});
  assert.equal(rightPocket.fallen.length, 10);

  // Authentic 1999 bowling: dead-center nose hit does NOT strike (leaves pins!).
  const deadCenter = L.simulateRoll(L.layoutPins(), 0.5, {});
  assert.equal(deadCenter.gutter, false);
  assert.ok(deadCenter.fallen.length >= 6 && deadCenter.fallen.length < 10);

  const left = L.simulateRoll(L.layoutPins(), 0.38, {});
  assert.equal(left.gutter, false);
  assert.ok(left.fallen.length >= 4 && left.fallen.length <= 8);
  assert.ok(!left.fallen.includes(10));

  const corner = L.simulateRoll(L.layoutPins(), 0.28, {});
  assert.deepEqual(corner.fallen, [7]);
});

test('simulateRoll: wide aim drops into left or right gutter with zero pins', () => {
  const leftGutter = L.simulateRoll(L.layoutPins(), 0.05, {});
  assert.equal(leftGutter.gutter, true);
  assert.deepEqual(leftGutter.fallen, []);

  const rightGutter = L.simulateRoll(L.layoutPins(), 0.95, {});
  assert.equal(rightGutter.gutter, true);
  assert.deepEqual(rightGutter.fallen, []);
});

test('simulateRoll: can pick up a single remaining spare pin', () => {
  const pins = L.layoutPins();
  pins.forEach(p => { if (p.id !== 10) p.standing = false; });
  const pin10 = pins.find(p => p.id === 10);
  assert.deepEqual(L.simulateRoll(pins, pin10.x, {}).fallen, [10]);
  assert.deepEqual(L.simulateRoll(pins, 0.25, {}).fallen, []);
});

test('simulateRoll: frog and bunny hop across lane and trigger Easter egg without hurting score', () => {
  const tCritter = L.CRITTER_Y / L.BALL_SPEED;
  const frog = { type: 'frog', x: 0.54 - L.CRITTER_SPEED * tCritter + 0.01, dir: 1 };
  const hitFrog = L.simulateRoll(L.layoutPins(), 0.54, { critter: frog });
  assert.equal(hitFrog.critterHit, true);
  assert.ok(hitFrog.critterHitAt > 0 && hitFrog.critterHitAt < 1);
  // Authentic 1999 behavior: bonking the frog/bunny does not ruin your strike!
  assert.equal(hitFrog.fallen.length, 10);

  const bunny = { type: 'bunny', x: 0.2, dir: -1 };
  const missedBunny = L.simulateRoll(L.layoutPins(), 0.54, { critter: bunny });
  assert.equal(missedBunny.critterHit, false);
  assert.equal(missedBunny.critterHitAt, null);
});

test('simulateRoll: extreme gutterball on the reindeer side bonks the reindeer Easter egg', () => {
  const rightDeer = { type: 'reindeer', side: 'right', x: 0.94, dir: -1 };
  const bonkRight = L.simulateRoll(L.layoutPins(), 0.96, { critter: rightDeer });
  assert.equal(bonkRight.gutter, true);
  assert.equal(bonkRight.critterHit, true);
  assert.deepEqual(bonkRight.fallen, []);

  // Rolling down the center does not hit the reindeer on the side.
  const safeCenter = L.simulateRoll(L.layoutPins(), 0.5, { critter: rightDeer });
  assert.equal(safeCenter.critterHit, false);

  // Left-side reindeer bonked by any left gutterball (not just extreme edge).
  const leftDeer = { type: 'reindeer', side: 'left', x: 0.06, dir: 1 };
  const bonkLeft = L.simulateRoll(L.layoutPins(), 0.04, { critter: leftDeer });
  assert.equal(bonkLeft.gutter, true);
  assert.equal(bonkLeft.critterHit, true);

  const bonkLeftInnerGutter = L.simulateRoll(L.layoutPins(), 0.10, { critter: leftDeer });
  assert.equal(bonkLeftInnerGutter.gutter, true);
  assert.equal(bonkLeftInnerGutter.critterHit, true);

  const bonkRightInnerGutter = L.simulateRoll(L.layoutPins(), 0.90, { critter: rightDeer });
  assert.equal(bonkRightInnerGutter.gutter, true);
  assert.equal(bonkRightInnerGutter.critterHit, true);
});

test('simulateRoll: impacts record initial collision velocity, not post-decay end velocity', () => {
  const strike = L.simulateRoll(L.layoutPins(), 0.46, {});
  const headpin = strike.impacts.find(im => im.id === 1);
  assert.ok(headpin, 'headpin should be in impacts');
  assert.ok(Math.hypot(headpin.vx, headpin.vy) >= 0.5,
    `headpin impact speed should reflect collision impulse, got ${Math.hypot(headpin.vx, headpin.vy)}`);
});

test('simulateRoll: dead-center nose hit leaves a genuine split and pockets strike smoothly', () => {
  const nose = L.simulateRoll(L.layoutPins(), 0.50, {});
  const after = L.layoutPins().map(p => ({ ...p, standing: !nose.fallen.includes(p.id) }));
  assert.equal(L.isSplit(after), true, `dead-center hit should leave a real split, left [${after.filter(p => p.standing).map(p => p.id)}]`);

  for (const a of [0.445, 0.455, 0.465, 0.475, 0.525, 0.535, 0.545, 0.555]) {
    const res = L.simulateRoll(L.layoutPins(), a, {});
    assert.equal(res.fallen.length, 10, `pocket aim ${a} should strike, got ${res.fallen.length}`);
  }
});

test('roll: organic headpin dodge never steals earned pocket strikes', () => {
  for (let s = 1; s < 200; s++) {
    const gLeft = L.createGame(s);
    gLeft.frame = 5;
    const rLeft = L.roll(gLeft, 0.46, { critter: null });
    assert.equal(rLeft.dodgedPin, null, `seed ${s} stole left pocket strike`);

    const gRight = L.createGame(s);
    gRight.frame = 5;
    const rRight = L.roll(gRight, 0.54, { critter: null });
    assert.equal(rRight.dodgedPin, null, `seed ${s} stole right pocket strike`);
  }
});

test('roll: 10th-frame roll 2 on a fresh rack detects splits', () => {
  const g = L.createGame(11);
  for (let i = 0; i < 18; i++) L.roll(g, 0.05, { critter: null, dodge: false });
  L.roll(g, 0.46, { critter: null, dodge: false }); // 10th frame strike -> fresh rack
  const r2 = L.roll(g, 0.50, { critter: null, dodge: false });
  assert.equal(r2.event, 'split');
});

test('simulateRoll: cheeky pin sidestep dodges the ball cleanly', () => {
  // Single headpin standing: with dodgePinId=1, it hops aside and survives!
  const pins = L.layoutPins().map(p => ({ ...p, standing: p.id === 1 }));
  const dodged = L.simulateRoll(pins, 0.5, { dodgePinId: 1, dodgeDir: 1 });
  assert.equal(dodged.dodgedPin.id, 1);
  assert.deepEqual(dodged.fallen, []);
});

test('advanceCritter bounces frog/bunny across the lane and keeps reindeer on its side', () => {
  const c1 = L.advanceCritter({ type: 'frog', x: 0.16, dir: -1 }, 0.2);
  assert.equal(c1.dir, 1);
  const c2 = L.advanceCritter({ type: 'bunny', x: 0.84, dir: 1 }, 0.2);
  assert.equal(c2.dir, -1);
  const deer = L.advanceCritter({ type: 'reindeer', side: 'right', x: 0.94, dir: -1 }, 0.2);
  assert.equal(deer.x, 0.94);
});

test('isSplit detects classic bowling splits', () => {
  const pinsWith = ids => L.layoutPins().map(p => ({ ...p, standing: ids.includes(p.id) }));
  assert.equal(L.isSplit(pinsWith([7, 10])), true);
  assert.equal(L.isSplit(pinsWith([4, 6])), true);
  assert.equal(L.isSplit(pinsWith([1, 7, 10])), false);
  assert.equal(L.isSplit(pinsWith([7])), false);
  assert.equal(L.isSplit(pinsWith([7, 8])), false);
  assert.equal(L.isSplit(pinsWith([])), false);
});

test('scoreFrames calculates standard 10-frame bowling scores accurately', () => {
  const perfect = L.scoreFrames(Array(12).fill(10));
  assert.equal(perfect.total, 300);
  assert.equal(perfect.frames[9].cumulative, 300);
  assert.deepEqual(perfect.frames[9].symbols, ['X', 'X', 'X']);

  const zeros = L.scoreFrames(Array(20).fill(0));
  assert.equal(zeros.total, 0);
  assert.deepEqual(zeros.frames[0].symbols, ['-', '-']);

  const spares = L.scoreFrames(Array(21).fill(5));
  assert.equal(spares.total, 150);
  assert.deepEqual(spares.frames[0].symbols, ['5', '/']);
  assert.deepEqual(spares.frames[9].symbols, ['5', '/', '5']);

  const mixed = L.scoreFrames([10, 7, 3, 9, 0, 10, 0, 8, 8, 2, 0, 6, 10, 10, 10, 8, 1]);
  assert.equal(mixed.total, 167);
  assert.equal(mixed.frames[0].cumulative, 20);
  assert.equal(mixed.frames[1].cumulative, 39);
  assert.equal(mixed.frames[2].cumulative, 48);

  const pending = L.scoreFrames([10, 5]);
  assert.equal(pending.frames[0].cumulative, null);
  assert.equal(pending.total, 0);

  const tenthSpare = L.scoreFrames([...Array(18).fill(0), 10, 4, 6]);
  assert.equal(tenthSpare.total, 20);
  assert.deepEqual(tenthSpare.frames[9].symbols, ['X', '4', '/']);

  const tenthMiss = L.scoreFrames([...Array(18).fill(0), 10, 0, 0]);
  assert.equal(tenthMiss.total, 10);
  assert.deepEqual(tenthMiss.frames[9].symbols, ['X', '-', '-']);
});

test('roll progresses frames, strike streaks, spares, dodges, and ends after frame 10', () => {
  const g = L.createGame(1);

  const r1 = L.roll(g, 0.46, { critter: null, dodge: false });
  assert.equal(r1.event, 'strike');
  assert.equal(r1.rackReset, true);
  assert.equal(g.frame, 2);
  assert.equal(g.rollInFrame, 1);

  const r2 = L.roll(g, 0.54, { critter: null, dodge: false });
  assert.equal(r2.event, 'double');
  assert.equal(g.frame, 3);

  const r3 = L.roll(g, 0.46, { critter: null, dodge: false });
  assert.equal(r3.event, 'turkey');
  assert.equal(g.strikeStreak, 3);

  const r4 = L.roll(g, 0.05, { critter: null, dodge: false });
  assert.equal(r4.event, 'gutter');
  assert.equal(g.strikeStreak, 0);
  assert.equal(g.frame, 4);
  assert.equal(g.rollInFrame, 2);

  const r5 = L.roll(g, 0.46, { critter: null, dodge: false });
  assert.equal(r5.event, 'spare');
  assert.equal(r5.rackReset, true);
  assert.equal(g.frame, 5);
  assert.equal(g.rollInFrame, 1);

  // Forced cheeky sidestep dodge event on roll 1.
  const rDodge = L.roll(g, 0.46, { critter: null, dodge: true });
  assert.ok(rDodge.dodgedPin);
  assert.equal(rDodge.event, 'dodge');
  assert.equal(g.frame, 5);
  assert.equal(g.rollInFrame, 2);
  L.roll(g, 0.05, { critter: null, dodge: false }); // finish frame 5

  // Finish frames 6..10 with gutters (10 rolls).
  for (let i = 0; i < 10; i++) {
    assert.equal(g.over, false);
    L.roll(g, 0.05, { critter: null, dodge: false });
  }
  assert.equal(g.over, true);
  assert.equal(L.roll(g, 0.46), null);
});

test('10th frame grants bonus rolls on strike or spare', () => {
  const g = L.createGame(2);
  for (let i = 0; i < 18; i++) L.roll(g, 0.05, { critter: null, dodge: false });
  assert.equal(g.frame, 10);

  const b1 = L.roll(g, 0.46, { critter: null, dodge: false });
  assert.equal(b1.event, 'strike');
  assert.equal(b1.rackReset, true);
  assert.equal(g.rollInFrame, 2);

  const b2 = L.roll(g, 0.54, { critter: null, dodge: false });
  assert.equal(b2.rackReset, true);
  assert.equal(g.rollInFrame, 3);

  const b3 = L.roll(g, 0.46, { critter: null, dodge: false });
  assert.equal(g.over, true);
  assert.equal(b3.score, 30);

  const g2 = L.createGame(3);
  for (let i = 0; i < 18; i++) L.roll(g2, 0.05, { critter: null, dodge: false });
  L.roll(g2, 0.05, { critter: null, dodge: false });
  const sp = L.roll(g2, 0.46, { critter: null, dodge: false });
  assert.equal(sp.event, 'spare');
  assert.equal(sp.rackReset, true);
  assert.equal(g2.rollInFrame, 3);
  const bonus = L.roll(g2, 0.28, { critter: null, dodge: false });
  assert.equal(g2.over, true);
  assert.equal(bonus.score, 11);

  const g3 = L.createGame(4);
  for (let i = 0; i < 18; i++) L.roll(g3, 0.05, { critter: null, dodge: false });
  L.roll(g3, 0.46, { critter: null, dodge: false });
  const open2 = L.roll(g3, 0.28, { critter: null, dodge: false });
  assert.equal(open2.rackReset, false);
  assert.equal(g3.pins.filter(p => p.standing).length, 9);
  L.roll(g3, 0.05, { critter: null, dodge: false });
  assert.equal(g3.over, true);

  // 10th frame strike, gutter, then clearing all 10 on roll 3 is a spare.
  const g4 = L.createGame(8);
  for (let i = 0; i < 18; i++) L.roll(g4, 0.05, { critter: null, dodge: false });
  L.roll(g4, 0.46, { critter: null, dodge: false });
  L.roll(g4, 0.05, { critter: null, dodge: false });
  const sp3 = L.roll(g4, 0.46, { critter: null, dodge: false });
  assert.equal(sp3.event, 'spare');
  assert.equal(sp3.score, 20);
  assert.deepEqual(sp3.frames[9].symbols, ['X', '-', '/']);
});

test('roll reports miss, split, and organic dodge events across seeds', () => {
  const g = L.createGame(5);
  const m = L.roll(g, 0.16, { critter: null, dodge: false });
  assert.equal(m.gutter, false);
  assert.equal(m.pinsDown, 0);
  assert.equal(m.event, 'miss');

  const g2 = L.createGame(6);
  g2.pins.forEach(p => { if (![1, 7, 10].includes(p.id)) p.standing = false; });
  const sp = L.roll(g2, 0.5, { critter: null, dodge: false });
  assert.equal(sp.event, 'split');

  // Verify organic random dodge triggers on some seeds in frames 3+.
  let sawDodge = false;
  for (let s = 1; s < 120; s++) {
    const g3 = L.createGame(s);
    g3.frame = 4;
    const res = L.roll(g3, 0.5, { critter: null });
    if (res.dodgedPin) { sawDodge = true; break; }
  }
  assert.equal(sawDodge, true);
});

test('planCritter spawns frog, bunny, reindeer, or none on frames 2+', () => {
  const seen = { none: false, frog: false, bunny: false, reindeer: false };
  for (let s = 1; s < 200; s++) {
    const g = L.createGame(s);
    g.frame = 2;
    g.rollInFrame = 1;
    L.planCritter(g);
    if (!g.critter) seen.none = true;
    else seen[g.critter.type] = true;
  }
  assert.deepEqual(seen, { none: true, frog: true, bunny: true, reindeer: true });
});

test('best score helpers', () => {
  assert.equal(L.parseBest('240'), 240);
  assert.equal(L.parseBest(null), 0);
  assert.equal(L.parseBest('abc'), 0);
  assert.equal(L.parseBest('-5'), 0);
  assert.deepEqual(L.updateBest(100, 180), { best: 180, isNew: true });
  assert.deepEqual(L.updateBest(250, 180), { best: 250, isNew: false });
  assert.deepEqual(L.updateBest(0, 0), { best: 0, isNew: false });
  assert.equal(L.BEST_KEY, 'dcunited-games.elf-bowling.best');
});

test('isRestartShortcut only fires for a bare R key', () => {
  assert.equal(L.isRestartShortcut({ code: 'KeyR' }), true);
  assert.equal(L.isRestartShortcut({ code: 'KeyR', ctrlKey: false, metaKey: false, altKey: false }), true);
  assert.equal(L.isRestartShortcut({ code: 'KeyR', ctrlKey: true }), false);
  assert.equal(L.isRestartShortcut({ code: 'KeyR', metaKey: true }), false);
  assert.equal(L.isRestartShortcut({ code: 'KeyR', altKey: true }), false);
  assert.equal(L.isRestartShortcut({ code: 'KeyM' }), false);
});

test('shortcut modifier guard also covers other shortcuts', () => {
  assert.equal(L.hasShortcutModifier({ ctrlKey: true }), true);
  assert.equal(L.hasShortcutModifier({ metaKey: true }), true);
  assert.equal(L.hasShortcutModifier({ altKey: true }), true);
  assert.equal(L.hasShortcutModifier({}), false);
});

test('needsRestartConfirm asks only when a game is underway', () => {
  const g = L.createGame(1);
  assert.equal(L.needsRestartConfirm(g, 'ready'), false);
  assert.equal(L.needsRestartConfirm(g, 'over'), false);
  assert.equal(L.needsRestartConfirm(g, 'aim'), true);
  assert.equal(L.needsRestartConfirm(g, 'rolling'), true);
  const scored = L.createGame(1);
  scored.rolls.push(3);
  assert.equal(L.needsRestartConfirm(scored, 'ready'), false);
  assert.equal(L.needsRestartConfirm(scored, 'weird'), true);
  assert.equal(L.needsRestartConfirm(scored, 'over'), false);
});

test('pocket aim zone matches simulated strike capability', () => {
  assert.equal(L.aimZone(0.5), 'lane');
  assert.equal(L.isPocketAim(0.5), false);
  assert.equal(L.aimZone(0.45), 'pocket');
  assert.equal(L.aimZone(0.55), 'pocket');
  assert.equal(L.aimZone(0.05), 'gutter');
  assert.equal(L.aimZone(0.2), 'edge');
  assert.equal(L.aimZone(0.35), 'lane');
  let pocketCount = 0;
  const strikeAims = [];
  for (let i = 0; i <= 1000; i++) {
    const aim = 0.3 + i * 0.0004;
    const strike = L.simulateRoll(L.layoutPins(), aim).fallen.length === 10;
    if (L.isPocketAim(aim)) {
      pocketCount++;
      assert.ok(strike, `pocket aim ${aim} should strike`);
      assert.equal(L.aimZone(aim), 'pocket');
    }
    // Wide strike bands must be in the pocket zone (ignore single-sample slivers).
    if (strike) strikeAims.push(aim);
  }
  assert.ok(pocketCount > 100);
  const sides = strikeAims.filter(a => !L.isPocketAim(a) && Math.abs(a - 0.5) > 0.01);
  assert.ok(sides.length < 0.2 * strikeAims.length, 'most strike-capable aims are pocket');
  // Both sides of the headpin have a pocket.
  assert.ok(L.isPocketAim(0.45) && L.isPocketAim(0.55));
});

test('hitReaction is deterministic and covers every reaction kind', () => {
  const kinds = new Set();
  for (let id = 1; id <= 10; id++) {
    for (let frame = 1; frame <= 10; frame++) {
      const k = L.hitReaction(id, frame, 7);
      assert.equal(k, L.hitReaction(id, frame, 7));
      assert.ok(L.HIT_REACTIONS.includes(k));
      kinds.add(k);
    }
  }
  assert.deepEqual([...kinds].sort(), ['fly', 'hat', 'spin', 'yelp']);
  assert.ok(L.YELP_WORDS.length >= 4);
  assert.ok(L.YELP_WORDS.includes(L.yelpWord(3, 2, 9)));
  assert.equal(L.yelpWord(3, 2, 9), L.yelpWord(3, 2, 9));
});

test('actionButtonState hides the secondary action button while start or game-over overlay is shown', () => {
  assert.deepEqual(L.actionButtonState('ready'), { visible: false, disabled: true, label: '' });
  assert.deepEqual(L.actionButtonState('over'), { visible: false, disabled: true, label: '' });
  assert.deepEqual(L.actionButtonState('aim'), { visible: true, disabled: false, label: 'Tap to bowl!' });
  assert.deepEqual(L.actionButtonState('rolling'), { visible: true, disabled: true, label: 'Rolling...' });
  assert.deepEqual(L.actionButtonState('unknown'), { visible: false, disabled: true, label: '' });
});

test('index.html starts with #action hidden so only the overlay Play button is visible', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  assert.match(html, /<button id="action"[^>]*\bhidden\b[^>]*>/);
  assert.match(html, /#action\[hidden\]\s*\{\s*display:\s*none;\s*\}/);
  assert.match(html, /L\.actionButtonState\(phase\)/);
});

test('layoutMode selects side-by-side for desktop and iPad landscape, stacked for mobile and portrait', () => {
  assert.equal(L.layoutMode(1440, 900), 'side');
  assert.equal(L.layoutMode(1024, 768), 'side');
  assert.equal(L.layoutMode(900, 500), 'side');
  assert.equal(L.layoutMode(768, 1024), 'stacked');
  assert.equal(L.layoutMode(390, 844), 'stacked');
  assert.equal(L.layoutMode(844, 390), 'stacked');
  assert.equal(L.layoutMode(900, 420), 'stacked');
});

test('frameBallStatus reports ball indicator dots for frames 1-9, 10th frame bonuses, and game over', () => {
  assert.deepEqual(L.frameBallStatus(1, 1, false, false), {
    totalBalls: 2,
    currentBall: 1,
    dots: ['active', 'pending'],
  });
  assert.deepEqual(L.frameBallStatus(1, 2, false, false), {
    totalBalls: 2,
    currentBall: 2,
    dots: ['spent', 'active'],
  });
  assert.deepEqual(L.frameBallStatus(10, 2, true, false), {
    totalBalls: 3,
    currentBall: 2,
    dots: ['spent', 'active', 'pending'],
  });
  assert.deepEqual(L.frameBallStatus(10, 3, true, false), {
    totalBalls: 3,
    currentBall: 3,
    dots: ['spent', 'spent', 'active'],
  });
  assert.deepEqual(L.frameBallStatus(10, 3, true, true), {
    totalBalls: 3,
    currentBall: 3,
    dots: ['spent', 'spent', 'spent'],
  });
});

test('settleMechanism models upside-down pinsetter drop and mid-frame grabber/sweeper phases', () => {
  // Upside-down pinsetter drop on rack reset.
  const dropStart = L.settleMechanism(true, 0.19);
  assert.equal(dropStart.mode, 'pinsetter');
  assert.equal(dropStart.showFresh, false);
  assert.equal(dropStart.upsideDown, true);
  assert.ok(dropStart.barPos > 0.4 && dropStart.barPos < 0.6);

  const dropFlip = L.settleMechanism(true, 0.45);
  assert.equal(dropFlip.mode, 'pinsetter');
  assert.equal(dropFlip.showFresh, true);
  assert.equal(dropFlip.upsideDown, false);
  assert.ok(dropFlip.flipT > 0 && dropFlip.flipT < 1);

  const dropRetract = L.settleMechanism(true, 0.76);
  assert.equal(dropRetract.mode, 'pinsetter');
  assert.equal(dropRetract.showFresh, true);
  assert.equal(dropRetract.flipT, 1);
  assert.ok(dropRetract.barPos > 0 && dropRetract.barPos < 0.6);

  // Mid-frame grabber & sweeper bar between ball 1 and ball 2.
  const grab = L.settleMechanism(false, 0.12);
  assert.equal(grab.mode, 'sweeper');
  assert.ok(grab.grabberPos > 0 && grab.grabberPos < 1);
  assert.equal(grab.lift, 0);
  assert.equal(grab.sweeperSweep, 0);

  const lifting = L.settleMechanism(false, 0.33);
  assert.equal(lifting.grabberPos, 1);
  assert.ok(lifting.lift > 0 && lifting.lift < 1);
  assert.ok(lifting.sweeperDrop > 0 && lifting.sweeperDrop < 1);

  const sweeping = L.settleMechanism(false, 0.57);
  assert.equal(sweeping.lift, 1);
  assert.equal(sweeping.sweeperDrop, 1);
  assert.ok(sweeping.sweeperSweep > 0.4 && sweeping.sweeperSweep < 0.6);

  const lowering = L.settleMechanism(false, 0.80);
  assert.ok(lowering.lift > 0 && lowering.lift < 1);
  assert.ok(lowering.sweeperDrop > 0 && lowering.sweeperDrop < 1);
  assert.equal(lowering.sweeperSweep, 1);

  const retract = L.settleMechanism(false, 0.94);
  assert.equal(retract.lift, 0);
  assert.equal(retract.sweeperDrop, 0);
  assert.ok(retract.grabberPos > 0 && retract.grabberPos < 1);
});

test('roll: 10th-frame roll 3 on a fresh rack detects splits', () => {
  const g = L.createGame(13);
  for (let i = 0; i < 18; i++) L.roll(g, 0.05, { critter: null, dodge: false });
  L.roll(g, 0.46, { critter: null, dodge: false }); // X
  L.roll(g, 0.54, { critter: null, dodge: false }); // X -> fresh rack for roll 3
  const r3 = L.roll(g, 0.50, { critter: null, dodge: false }); // dead center -> split
  assert.equal(r3.event, 'split');
  assert.equal(g.over, true);
});

