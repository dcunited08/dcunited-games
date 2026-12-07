const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('./logic.js');

const rep = (n, v) => Array(n).fill(v);

test('rng is deterministic per seed and stays in [0,1)', () => {
  const a = { seed: 5 }, b = { seed: 5 };
  for (let i = 0; i < 20; i++) {
    const x = L.nextRandom(a);
    assert.equal(x, L.nextRandom(b));
    assert.ok(x >= 0 && x < 1);
  }
  assert.notEqual(L.nextRandom({ seed: 1 }), L.nextRandom({ seed: 2 }));
});

test('sweep is a triangle wave between 0 and 1', () => {
  assert.equal(L.sweep(0, 1000), 0);
  assert.equal(L.sweep(500, 1000), 0.5);
  assert.equal(L.sweep(1000, 1000), 1);
  assert.equal(L.sweep(1500, 1000), 0.5);
  assert.equal(L.sweep(-500, 1000), 0.5);
});

test('layout is the classic 1-2-3-4 triangle with the head pin nearest the bowler', () => {
  const pins = L.layoutPins();
  assert.equal(pins.length, 10);
  const rows = [...new Set(pins.map(p => p.y))].sort((a, b) => a - b);
  assert.equal(rows.length, 4);
  rows.forEach((y, i) => assert.equal(pins.filter(p => p.y === y).length, i + 1));
  const head = pins.find(p => p.y === rows[0]);
  assert.equal(head.x, 0.5);
  pins.forEach((p, i) => { assert.equal(p.id, i); assert.ok(p.standing); });
  assert.ok(rows[0] > 0.5, 'pins are down the far end of the lane');
});

test('the bowler position and aim angle map from sweep values', () => {
  assert.equal(L.positionFor(0.5), 0.5);
  assert.ok(L.positionFor(0) > 0 && L.positionFor(0) < 0.5);
  assert.ok(L.positionFor(1) > 0.5 && L.positionFor(1) < 1);
  assert.equal(L.angleFor(0.5), 0);
  assert.ok(L.angleFor(0) < 0 && L.angleFor(1) > 0);
  assert.equal(L.angleFor(0), -L.angleFor(1));
});

test('ball path goes in a straight line at the chosen angle', () => {
  const p = L.ballPath(0.5, 0, 1);
  assert.equal(p.gutter, false);
  assert.ok(p.points.every(pt => pt.x === 0.5));
  const q = L.ballPath(0.5, 0.2, 1);
  const end = q.points[q.points.length - 1];
  assert.ok(end.x > 0.5);
  const mid = q.points[Math.floor(q.points.length / 2)];
  assert.ok(Math.abs((mid.x - 0.5) / mid.y - Math.tan(0.2)) < 1e-9);
});

test('a ball angled hard off the lane ends in the gutter and stays there', () => {
  const p = L.ballPath(0.5, 0, 1);
  assert.equal(p.gutter, false);
  const g = L.ballPath(0.2, -0.45, 1);
  assert.equal(g.gutter, true);
  const last = g.points[g.points.length - 1];
  assert.ok(last.x < L.GUTTER_MIN);
  const g2 = L.ballPath(0.8, 0.45, 0.2);
  assert.equal(g2.gutter, true);
});

test('power sets how far the ball rolls', () => {
  assert.ok(L.reach(0) < L.reach(0.5));
  assert.ok(L.reach(0.5) < L.reach(1));
  assert.ok(L.reach(0.9) > 0.9, 'good power reaches the back row');
  const weak = L.ballPath(0.5, 0, 0.1);
  assert.ok(weak.points[weak.points.length - 1].y > L.layoutPins()[0].y, 'even a weak ball reaches the head pin');
});

test('a weak ball down the middle still knocks the head snowman', () => {
  const g = L.createGame(1);
  g.shuffle = null;
  const r = L.roll(g, 0.5, 0.5, 0.1);
  assert.ok(r.count >= 1 && r.count < 10);
});

test('a ball down the middle at good power ploughs through several pins', () => {
  const g = L.createGame(1);
  g.shuffle = null;
  const r = L.roll(g, 0.5, 0.5, 0.8);
  assert.ok(r.count >= 3, 'got ' + r.count);
  assert.equal(r.fallen.length, r.count);
  r.pinsAfter.forEach(p => assert.equal(p.standing, !r.fallen.includes(p.id)));
  assert.deepEqual(g.rolls, [r.count]);
});

test('chain knock-on: a fallen pin takes down a neighbour ahead of it in a cone', () => {
  const g = L.createGame(1);
  g.pins = [
    { id: 0, x: 0.5, y: 0.7, standing: true },
    { id: 1, x: 0.5 + L.HIT_DIST * 1.3, y: 0.77, standing: true },
  ];
  assert.equal(L.ballPath(0.5, 0, 1).points.length > 0, true);
  const r = L.roll(g, 0.5, 0.5, 0.8);
  assert.deepEqual(r.fallen.sort(), [0, 1]);
});

test('chain knock-on does not go backwards toward the bowler or far sideways', () => {
  const g = L.createGame(1);
  g.pins = [
    { id: 0, x: 0.5, y: 0.8, standing: true },
    { id: 1, x: 0.5 + L.HIT_DIST * 1.3, y: 0.72, standing: true },
    { id: 2, x: 0.5 + L.KNOCK_DIST * 3, y: 0.8, standing: true },
  ];
  const r = L.roll(g, 0.5, 0.5, 0.9);
  assert.deepEqual(r.fallen, [0]);
});

test('a strike is achievable and a decent pocket throw usually knocks most pins', () => {
  let strikes = 0, total = 0, n = 0;
  for (let pos = 0.4; pos <= 0.6001; pos += 0.02) {
    for (let a = 0.45; a <= 0.5501; a += 0.025) {
      const g = L.createGame(3);
      g.shuffle = null;
      const r = L.roll(g, pos, a, 0.85);
      total += r.count; n++;
      if (r.kind === 'strike') strikes++;
    }
  }
  assert.ok(strikes > 0, 'no strike found');
  assert.ok(total / n >= 6, 'average ' + total / n);
});

test('stronger power plows through more pins than weak power', () => {
  const run = pw => { const g = L.createGame(1); g.shuffle = null; return L.roll(g, 0.5, 0.5, pw).count; };
  assert.ok(run(1) >= run(0.7));
  assert.ok(run(0.7) > run(0.5));
  assert.ok(run(0.5) >= run(0.1));
  assert.ok(run(1) > run(0.1));
});

test('a gutter ball scores zero and is classed as a gutter', () => {
  const g = L.createGame(1);
  g.shuffle = null;
  const r = L.roll(g, 0, 0, 1);
  assert.equal(r.count, 0);
  assert.equal(r.gutter, true);
  assert.equal(r.kind, 'gutter');
});

test('classifyRoll sorts outcomes', () => {
  assert.equal(L.classifyRoll({ count: 10, before: 10, gutter: false }), 'strike');
  assert.equal(L.classifyRoll({ count: 4, before: 4, gutter: false }), 'spare');
  assert.equal(L.classifyRoll({ count: 0, before: 10, gutter: true }), 'gutter');
  assert.equal(L.classifyRoll({ count: 0, before: 10, gutter: false }), 'miss');
  assert.equal(L.classifyRoll({ count: 5, before: 10, gutter: false }), 'some');
});

test('heckles come from the right list and are seeded', () => {
  for (const kind of ['strike', 'spare', 'gutter', 'miss', 'some']) {
    assert.ok(L.HECKLES[kind].length >= 3, kind);
    const line = L.pickHeckle({ seed: 9 }, kind);
    assert.ok(L.HECKLES[kind].includes(line));
    assert.equal(line, L.pickHeckle({ seed: 9 }, kind));
  }
  const seen = new Set();
  const o = { seed: 1 };
  for (let i = 0; i < 60; i++) seen.add(L.pickHeckle(o, 'gutter'));
  assert.ok(seen.size > 1);
  assert.ok(L.HECKLES.gutter.some(l => /grandma/i.test(l)));
  assert.ok(L.HECKLES.gutter.some(l => /all you've got/i.test(l)));
});

test('roll results carry the heckle line for the outcome', () => {
  const g = L.createGame(2);
  g.shuffle = null;
  const r = L.roll(g, 0, 0, 1);
  assert.ok(L.HECKLES.gutter.includes(r.heckle));
});

test('shuffle moves one standing snowman sideways, about 20% of first rolls', () => {
  let moved = 0;
  for (let s = 1; s <= 400; s++) {
    const g = { seed: s, pins: L.layoutPins() };
    const sh = L.maybeShuffle(g);
    if (sh) {
      moved++;
      const p = g.pins[sh.id];
      assert.ok(p.standing);
      assert.equal(p.x, sh.to);
      assert.notEqual(sh.from, sh.to);
      assert.ok(Math.abs(sh.to - sh.from) <= L.SHUFFLE_MAX + 1e-9);
      assert.equal(g.pins.filter(q => q.x !== L.layoutPins()[q.id].x).length, 1);
    } else {
      assert.deepEqual(g.pins, L.layoutPins());
    }
  }
  assert.ok(moved > 400 * 0.1 && moved < 400 * 0.3, 'moved ' + moved);
});

test('shuffle does nothing when no snowman is standing', () => {
  const g = { seed: 1, pins: L.layoutPins().map(p => ({ ...p, standing: false })) };
  for (let i = 0; i < 20; i++) assert.equal(L.maybeShuffle(g), null);
});

test('shuffle only happens at the start of a frame, never before the second roll', () => {
  let second = 0;
  for (let s = 1; s <= 200; s++) {
    const g = L.createGame(s);
    g.shuffle = null;
    L.roll(g, 0.5, 0.5, 0.6);
    if (g.ball === 2) { second++; assert.equal(g.shuffle, null); }
  }
  assert.ok(second > 0);
});

// ---- scoring ----

test('perfect game of 12 strikes scores 300', () => {
  const s = L.scoreGame(rep(12, 10));
  assert.equal(s.total, 300);
  assert.equal(s.complete, true);
  assert.deepEqual(s.frames.map(f => f.total), [30, 60, 90, 120, 150, 180, 210, 240, 270, 300]);
  assert.deepEqual(s.frames[9].marks, ['X', 'X', 'X']);
  assert.deepEqual(s.frames[0].marks, ['X']);
});

test('all spares with 5s scores 150', () => {
  const s = L.scoreGame(rep(21, 5));
  assert.equal(s.total, 150);
  assert.deepEqual(s.frames[0].marks, [5, '/']);
  assert.deepEqual(s.frames[9].marks, [5, '/', 5]);
  assert.equal(s.frames[0].total, 15);
});

test('gutter game scores 0 with dash marks', () => {
  const s = L.scoreGame(rep(20, 0));
  assert.equal(s.total, 0);
  assert.deepEqual(s.frames[3].marks, ['-', '-']);
  assert.equal(s.complete, true);
});

test('strike takes the next two rolls, spare the next one', () => {
  const s = L.scoreGame([10, 3, 4, 7, 3, 5, 0]);
  assert.deepEqual(s.frames.map(f => f.total).filter(t => t !== null), [17, 24, 39, 44]);
  assert.equal(s.total, 44);
  assert.equal(s.complete, false);
});

test('frames waiting on bonus rolls have no total yet', () => {
  const s = L.scoreGame([10]);
  assert.equal(s.frames[0].total, null);
  assert.equal(s.total, 0);
  const t = L.scoreGame([10, 4]);
  assert.equal(t.frames[0].total, null);
  const u = L.scoreGame([7, 3]);
  assert.equal(u.frames[0].total, null);
  const v = L.scoreGame([7, 3, 4]);
  assert.equal(v.frames[0].total, 14);
  assert.equal(v.frames[1].total, null);
  assert.equal(L.scoreGame([]).frames.length, 10);
  assert.equal(L.scoreGame([]).frames[0].marks.length, 0);
});

test('10th frame: open frame gets two rolls, spare and strike get three', () => {
  const open = L.scoreGame([...rep(18, 0), 3, 4]);
  assert.equal(open.total, 7);
  assert.equal(open.complete, true);
  const spare = L.scoreGame([...rep(18, 0), 6, 4, 10]);
  assert.equal(spare.total, 20);
  assert.deepEqual(spare.frames[9].marks, [6, '/', 'X']);
  const strike = L.scoreGame([...rep(18, 0), 10, 7, 3]);
  assert.equal(strike.total, 20);
  assert.deepEqual(strike.frames[9].marks, ['X', 7, '/']);
  const strike2 = L.scoreGame([...rep(18, 0), 10, 0, 6]);
  assert.deepEqual(strike2.frames[9].marks, ['X', '-', 6]);
  assert.equal(strike2.total, 16);
  const incomplete = L.scoreGame([...rep(18, 0), 10, 7]);
  assert.equal(incomplete.complete, false);
  assert.equal(incomplete.frames[9].total, null);
});

test('frameState tracks frame, ball, pins and game end', () => {
  assert.deepEqual(L.frameState([]), { frame: 1, ball: 1, pins: 10, over: false, newRack: false });
  assert.deepEqual(L.frameState([3]), { frame: 1, ball: 2, pins: 7, over: false, newRack: false });
  assert.deepEqual(L.frameState([3, 4]), { frame: 2, ball: 1, pins: 10, over: false, newRack: true });
  assert.deepEqual(L.frameState([10]), { frame: 2, ball: 1, pins: 10, over: false, newRack: true });
  const tenth = rep(18, 0);
  assert.deepEqual(L.frameState(tenth), { frame: 10, ball: 1, pins: 10, over: false, newRack: true });
  assert.deepEqual(L.frameState([...tenth, 10]), { frame: 10, ball: 2, pins: 10, over: false, newRack: true });
  assert.deepEqual(L.frameState([...tenth, 6]), { frame: 10, ball: 2, pins: 4, over: false, newRack: false });
  assert.deepEqual(L.frameState([...tenth, 6, 4]), { frame: 10, ball: 3, pins: 10, over: false, newRack: true });
  assert.equal(L.frameState([...tenth, 6, 3]).over, true);
  assert.equal(L.frameState([...tenth, 6, 4, 2]).over, true);
  assert.equal(L.frameState([...tenth, 10, 10, 10]).over, true);
  assert.deepEqual(L.frameState([...tenth, 10, 4]), { frame: 10, ball: 3, pins: 6, over: false, newRack: false });
});

test('the rack resets after a strike', () => {
  const g = L.createGame(1);
  g.pins = L.layoutPins();
  g.pins.forEach(p => { p.standing = true; });
  let strike = null;
  for (let a = 0.4; a <= 0.6 && !strike; a += 0.01) {
    for (let pos = 0.4; pos <= 0.6 && !strike; pos += 0.01) {
      const t = L.createGame(1);
      if (L.roll(t, pos, a, 0.9).kind === 'strike') strike = t;
    }
  }
  assert.ok(strike, 'a strike exists');
  assert.equal(strike.frame, 2);
  assert.equal(strike.ball, 1);
  assert.ok(strike.pins.every(p => p.standing));
  assert.equal(strike.pins.length, 10);
});

test('knocked snowmen stay down for the second roll and the rack resets afterwards', () => {
  const g = L.createGame(1);
  g.shuffle = null;
  const r1 = L.roll(g, 0.5, 0.5, 0.7);
  assert.ok(r1.count > 0 && r1.count < 10, 'count ' + r1.count);
  assert.equal(g.ball, 2);
  assert.equal(g.frame, 1);
  assert.equal(g.pins.filter(p => p.standing).length, 10 - r1.count);
  L.roll(g, 0, 0, 1);
  assert.equal(g.frame, 2);
  assert.equal(g.ball, 1);
  assert.ok(g.pins.every(p => p.standing));
});

test('a full game of gutter balls ends after 20 rolls and refuses more', () => {
  const g = L.createGame(7);
  for (let i = 0; i < 20; i++) {
    assert.equal(g.over, false);
    L.roll(g, 0, 0, 1);
  }
  assert.equal(g.over, true);
  assert.equal(g.score, 0);
  assert.equal(L.roll(g, 0.5, 0.5, 1), null);
  assert.equal(g.rolls.length, 20);
});

test('game score follows the rolls', () => {
  const g = L.createGame(11);
  g.rolls = [10, 10];
  g.pins.forEach(p => { p.standing = true; });
  const r = L.roll(g, 0, 0, 1);
  assert.equal(r.count, 0);
  assert.equal(g.score, 20);
  assert.equal(g.frame, 3);
});

test('createGame starts at frame 1 with a full rack', () => {
  const g = L.createGame(1);
  assert.equal(g.frame, 1);
  assert.equal(g.ball, 1);
  assert.equal(g.score, 0);
  assert.equal(g.over, false);
  assert.deepEqual(g.rolls, []);
  assert.equal(g.pins.length, 10);
});

test('best score helpers', () => {
  assert.equal(L.parseBest('120'), 120);
  assert.equal(L.parseBest(null), 0);
  assert.equal(L.parseBest('abc'), 0);
  assert.equal(L.parseBest('-5'), 0);
  assert.deepEqual(L.updateBest(100, 300), { best: 300, isNew: true });
  assert.deepEqual(L.updateBest(500, 300), { best: 500, isNew: false });
  assert.deepEqual(L.updateBest(0, 0), { best: 0, isNew: false });
  assert.equal(L.BEST_KEY, 'dcunited-games.snowball-bowling.best');
});

test('throwing is forgiving: random throws usually knock something down', () => {
  const r = { seed: 99 };
  let total = 0, zero = 0;
  const N = 500;
  for (let i = 0; i < N; i++) {
    const game = L.createGame(i + 1);
    const res = L.roll(game, L.nextRandom(r), L.nextRandom(r), L.nextRandom(r));
    total += res.count;
    if (res.count === 0) zero++;
  }
  assert.ok(zero / N <= 0.35, `too many empty throws: ${zero / N}`);
  assert.ok(total / N >= 3, `too few pins on average: ${total / N}`);
});

test('even the weakest throw reaches the head snowman', () => {
  const game = L.createGame(1);
  const head = Math.min(...game.pins.map(p => p.y));
  assert.ok(L.reach(0) > head);
});
