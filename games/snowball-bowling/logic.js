// Snowball Bowling rules (real 10-pin bowling, snowmen as pins), kept free of
// DOM and canvas so they can be unit tested. Loaded as a plain <script> in the
// browser (exposes window.SnowballLogic, which also works from file://) and
// via require() in Node tests.
//
// Coordinates: the lane is a unit square. x runs 0..1 left to right, y runs
// from 0 (the foul line, where the bowler stands) to 1 (the far end).
(function (root) {
  const FRAMES = 10;
  const BALL_R = 0.04;
  const PIN_R = 0.03;
  const HIT_DIST = BALL_R + PIN_R;
  const KNOCK_DIST = 0.13;
  const CONE_COS = 0.6;
    const PIN_COST = 0.04;
  const GUTTER_MIN = 0.1;
  const GUTTER_MAX = 0.9;
  const POS_MIN = 0.3, POS_MAX = 0.7;
  const MAX_ANGLE = 0.25;
  const SHUFFLE_CHANCE = 0.2;
  const SHUFFLE_MAX = 0.06;
  const BEST_KEY = 'dcunited-games.snowball-bowling.best';
  const PIN_DX = 0.12, PIN_DY = 0.07, HEAD_Y = 0.68;

  const HECKLES = {
    strike: ['Timber! ...all of us.', 'Okay, okay, lucky one!', 'We never saw that coming!', 'Strike! Our carrots are flat.'],
    spare: ['Pfft, you got the last of us.', 'Nicely cleaned up!', 'Spare us... oh wait, you did not.'],
    gutter: ["Is that all you've got?", 'My grandma rolls faster!', 'The gutter called, it says hi.', 'Did you throw it at the penguins?'],
    miss: ['Not even a wobble!', 'Whoosh. Right past us.', 'We felt a breeze, that was it.'],
    some: ["Ow! Hey, that was my hat!", 'A few of us got bumped.', 'Keep trying, we have plenty more snow.', 'Not bad, rookie.'],
  };

  // mulberry32 over a seed stored on the object, so game state stays serialisable.
  function nextRandom(obj) {
    obj.seed = (obj.seed + 0x6d2b79f5) >>> 0;
    let t = obj.seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  // Classic triangle, head pin (row of one) nearest the bowler.
  function layoutPins() {
    const pins = [];
    for (let row = 0; row < 4; row++) {
      for (let i = 0; i <= row; i++) {
        pins.push({ id: pins.length, x: 0.5 + (i - row / 2) * PIN_DX, y: HEAD_Y + row * PIN_DY, standing: true });
      }
    }
    return pins;
  }

  // Triangle wave 0 -> 1 -> 0 used for every sweeping marker.
  function sweep(t, periodMs) {
    const p = (((t / periodMs) % 2) + 2) % 2;
    return p <= 1 ? p : 2 - p;
  }

  const positionFor = s => POS_MIN + (POS_MAX - POS_MIN) * s;
  const angleFor = s => (s - 0.5) * 2 * MAX_ANGLE;

  // How far down the lane a ball of this power gets.
  function reach(power) {
    return 0.75 + 0.35 * Math.min(1, Math.max(0, power));
  }

  // Straight line from `pos` at `angle` (radians from straight ahead). Once
  // the ball leaves the lane it is in the gutter and stays at the gutter edge.
  function ballPath(pos, angle, power, limit = reach(power)) {
    const slope = Math.tan(angle);
    let end = Math.min(limit, 1);
    let gutter = false;
    if (slope !== 0) {
      const edge = slope > 0 ? GUTTER_MAX : GUTTER_MIN;
      const yOut = (edge - pos) / slope;
      if (yOut < end) { gutter = true; end = Math.max(0, yOut); }
    }
    const points = [];
    const steps = 20;
    for (let i = 0; i <= steps; i++) {
      const y = (end * i) / steps;
      points.push({ x: pos + slope * y, y });
    }
    if (gutter) {
      const edgeX = slope > 0 ? 0.94 : 0.06;
      const rest = Math.min(limit, 1);
      for (let i = 1; i <= 5; i++) points.push({ x: edgeX, y: end + ((rest - end) * i) / 5 });
    }
    return { points, gutter, reach: Math.min(limit, 1), slope, pos };
  }

  const unit = (x, y) => { const d = Math.hypot(x, y) || 1; return [x / d, y / d]; };

  // The ball ploughs on through snowmen; each hit costs it some reach. Fallen
  // snowmen push neighbours within a forward cone, chaining a few steps.
  function simulate(pins, pos, angle, power) {
    let limit = reach(power);
    const path0 = ballPath(pos, angle, power, limit);
    const fallen = [];
    const maxDepth = power < 0.6 ? 1 : power < 0.8 ? 2 : 3;
    const slope = path0.slope;
    const [dirX, dirY] = unit(Math.sin(angle), Math.cos(angle));
    const order = pins.filter(p => p.standing).sort((a, b) => a.y - b.y);
    for (const pin of order) {
      if (!pin.standing) continue;
      if (pin.y > limit) break;
      const bx = pos + slope * pin.y;
      if (bx < GUTTER_MIN || bx > GUTTER_MAX) break;
      if (Math.abs(bx - pin.x) >= HIT_DIST) continue;
      limit -= PIN_COST;
      pin.standing = false;
      fallen.push(pin.id);
      const side = (pin.x - bx) / HIT_DIST;
      const queue = [{ pin, push: unit(dirX + side * 0.9, dirY), depth: 0 }];
      while (queue.length) {
        const { pin: m, push, depth } = queue.shift();
        if (depth >= maxDepth) continue;
        for (const n of pins) {
          if (!n.standing) continue;
          const vx = n.x - m.x, vy = n.y - m.y;
          const d = Math.hypot(vx, vy);
          if (d >= KNOCK_DIST) continue;
          const [ux, uy] = unit(vx, vy);
          if (ux * push[0] + uy * push[1] < CONE_COS) continue;
          n.standing = false;
          fallen.push(n.id);
          queue.push({ pin: n, push: unit(push[0] * 0.5 + ux * 0.5, push[1] * 0.5 + uy * 0.5), depth: depth + 1 });
        }
      }
    }
    const path = ballPath(pos, angle, power, Math.max(0, limit));
    return { fallen, path };
  }

  function classifyRoll({ count, before, gutter }) {
    if (count === before && count > 0) return before === 10 ? 'strike' : 'spare';
    if (count === 0) return gutter ? 'gutter' : 'miss';
    return 'some';
  }

  function pickHeckle(rng, kind) {
    const list = HECKLES[kind];
    return list[Math.floor(nextRandom(rng) * list.length)];
  }

  // About one first roll in five, a cheeky snowman shuffles sideways.
  function maybeShuffle(game) {
    const roll = nextRandom(game);
    const pick = nextRandom(game);
    const amount = nextRandom(game);
    const standing = game.pins.filter(p => p.standing);
    if (!standing.length || roll >= SHUFFLE_CHANCE) return null;
    const pin = standing[Math.floor(pick * standing.length)];
    const from = pin.x;
    const mag = 0.02 + amount * (SHUFFLE_MAX - 0.02);
    const to = from + (from + mag > 0.85 || (from > 0.5 && amount < 0.5) ? -mag : mag);
    pin.x = to;
    return { id: pin.id, from, to };
  }

  // ---- scoring ----

  // Where the game stands after these pin counts (one per roll).
  function frameState(rolls) {
    let frame = 1, ball = 1, pins = 10, over = false, bonus = false, newRack = false;
    for (const v of rolls) {
      pins -= v;
      newRack = false;
      if (frame < FRAMES) {
        if (pins === 0 || ball === 2) { frame++; ball = 1; pins = 10; newRack = true; } else ball++;
      } else {
        if (pins === 0) { pins = 10; newRack = true; bonus = true; }
        if (ball === 3 || (ball === 2 && !bonus)) over = true;
        else ball++;
      }
    }
    return { frame, ball: over ? 3 : ball, pins, over, newRack };
  }

  // Frames with display marks (X, /, -, digits) and running totals. A total is
  // null until the frame's bonus rolls have been bowled.
  function scoreGame(rolls) {
    const frames = [];
    let idx = 0, running = 0, complete = false;
    for (let f = 1; f <= FRAMES; f++) {
      const frame = { rolls: [], marks: [], total: null };
      frames.push(frame);
      let pins = 10;
      const take = n => { for (let i = 0; i < n && idx < rolls.length; i++) { frame.rolls.push(rolls[idx++]); } };
      const mark = v => {
        let m;
        if (v === 10 && pins === 10) m = 'X';
        else if (v === pins) m = '/';
        else m = v === 0 ? '-' : v;
        pins -= v;
        if (pins === 0) pins = 10;
        return m;
      };
      const start = idx;
      let need;
      if (f < FRAMES) {
        take(1);
        if (frame.rolls.length && frame.rolls[0] !== 10) take(1);
        need = frame.rolls[0] === 10 ? 1 : 2;
      } else {
        take(2);
        need = frame.rolls.length === 2 && frame.rolls[0] + frame.rolls[1] < 10 ? 2 : 3;
        if (need === 3) take(1);
      }
      frame.marks = frame.rolls.map(mark);
      if (frame.rolls.length < need) { idx = start + frame.rolls.length; continue; }
      let total = frame.rolls.reduce((a, b) => a + b, 0);
      if (f < FRAMES && total === 10) {
        const bonusRolls = need === 1 ? 2 : 1;
        const extra = rolls.slice(idx, idx + bonusRolls);
        if (extra.length < bonusRolls) { continue; }
        total += extra.reduce((a, b) => a + b, 0);
      }
      running += total;
      frame.total = running;
      if (f === FRAMES) complete = true;
    }
    const done = frames.filter(fr => fr.total !== null);
    return { frames, total: done.length ? done[done.length - 1].total : 0, complete };
  }

  // ---- game ----

  function createGame(seed = Date.now()) {
    return { seed: seed >>> 0, pins: layoutPins(), rolls: [], frame: 1, ball: 1, score: 0, over: false, shuffle: null };
  }

  // Rolls one snowball. posSweep and aimSweep are the locked 0..1 sweep values
  // for the foul-line position and the angle; power is 0..1.
  function roll(game, posSweep, aimSweep, power) {
    if (game.over) return null;
    const before = game.pins.filter(p => p.standing).length;
    const pos = positionFor(posSweep);
    const angle = angleFor(aimSweep);
    const { fallen, path } = simulate(game.pins, pos, angle, power);
    const count = fallen.length;
    const kind = classifyRoll({ count, before, gutter: path.gutter });
    const heckle = pickHeckle(game, kind);
    game.rolls.push(count);
    const st = frameState(game.rolls);
    game.frame = st.frame;
    game.ball = st.ball;
    game.over = st.over;
    game.score = scoreGame(game.rolls).total;
    game.shuffle = null;
    const result = { fallen, count, gutter: path.gutter, kind, heckle, path, pos, angle, before, newRack: st.newRack, frameDone: false };
    if (st.newRack || game.over) {
      result.frameDone = true;
      result.pinsAfter = game.pins.map(p => ({ ...p }));
    }
    if (st.newRack && !game.over) {
      game.pins = layoutPins();
      if (st.ball === 1) game.shuffle = maybeShuffle(game);
    }
    return result;
  }

  function parseBest(raw) {
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }

  function updateBest(best, score) {
    return score > best ? { best: score, isNew: true } : { best, isNew: false };
  }

  const api = {
    FRAMES, BALL_R, PIN_R, HIT_DIST, KNOCK_DIST, GUTTER_MIN, GUTTER_MAX, SHUFFLE_MAX, BEST_KEY, HECKLES,
    nextRandom, layoutPins, sweep, positionFor, angleFor, reach, ballPath, classifyRoll, pickHeckle,
    maybeShuffle, frameState, scoreGame, createGame, roll, parseBest, updateBest,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SnowballLogic = api;
})(this);
