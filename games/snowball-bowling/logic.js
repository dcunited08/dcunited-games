// Snowball Bowling rules and 2D pin physics, kept free of DOM and canvas so
// they can be unit tested. Loaded as a plain <script> in the browser (exposes
// window.SnowballLogic, which works from file://) and via require() in Node.
//
// Coordinates: the lane is a unit square. x runs 0..1 left to right, y runs
// from 0 (the foul line) to 1 (the back snowbank).
(function (root) {
  const FRAMES = 10;
  const BALL_R = 0.044;
  const PIN_R = 0.030;
  const GUTTER_X = 0.11;
  const HOOK_ACCEL = 0.44;
  const BALL_SPEED = 1.05;
  const CRITTER_Y = 0.38;
  const CRITTER_R = 0.045;
  const CRITTER_SPEED = 0.42;
  const CRITTER_CHANCE = 0.35;
  const STEPS = 60;
  const DT = 1 / STEPS;
  const BEST_KEY = 'dcunited-games.snowball-bowling.best';

  // mulberry32 over a seed stored on the object, so game state stays serialisable.
  function nextRandom(obj) {
    obj.seed = (obj.seed + 0x6d2b79f5) >>> 0;
    let t = obj.seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  // Classic 10-pin 1-2-3-4 triangle with pin 1 (headpin) closest to the player.
  function layoutPins() {
    const pins = [];
    const rows = [
      [0.64, [0]],
      [0.72, [-1, 1]],
      [0.80, [-2, 0, 2]],
      [0.88, [-3, -1, 1, 3]],
    ];
    const dx = 0.072;
    let id = 1;
    for (const [y, offsets] of rows) {
      for (const off of offsets) {
        pins.push({ id: id++, x: 0.5 + off * dx, y, standing: true });
      }
    }
    return pins;
  }

  // Triangle wave 0 -> 1 -> 0.
  function sweep(t, periodMs) {
    const p = (((t / periodMs) % 2) + 2) % 2;
    return p <= 1 ? p : 2 - p;
  }

  // Signed triangle wave -1 -> 1 -> -1, used for the curve/spin meter.
  function sweepSigned(t, periodMs) {
    return sweep(t, periodMs) * 2 - 1;
  }

  function advanceCritter(x, dir, dt) {
    const minX = GUTTER_X + 0.04;
    const maxX = 1 - minX;
    let nx = x + dir * CRITTER_SPEED * dt;
    let ndir = dir;
    if (nx < minX) { nx = minX + (minX - nx); ndir = 1; }
    else if (nx > maxX) { nx = maxX - (nx - maxX); ndir = -1; }
    return { x: nx, dir: ndir };
  }

  // Deterministic 2D physics simulation for a single snowball throw.
  // `aim` is lane x (0..1), `spin` is hook (-1 left .. +1 right).
  function simulateRoll(initialPins, aim, spin, critter = null) {
    const pins = initialPins.map(p => ({ ...p, vx: 0, vy: 0, fallenAt: null, hitX: p.x, hitY: p.y }));
    const clampedSpin = Math.max(-1, Math.min(1, spin));
    let bx = aim, by = 0, bvx = 0;
    let gutter = bx < GUTTER_X || bx > 1 - GUTTER_X;
    if (gutter) bx = bx < 0.5 ? GUTTER_X * 0.5 : 1 - GUTTER_X * 0.5;

    let cx = critter ? critter.x : 0;
    let cdir = critter ? critter.dir : 1;
    let critterHit = false;
    let critterHitAt = null;
    const critterPath = critter ? [{ x: cx, dir: cdir }] : null;

    const path = [{ x: bx, y: by, gutter }];
    const hitDist = BALL_R + PIN_R;
    const pinHitDist = PIN_R * 2.25;

    for (let s = 1; s <= STEPS; s++) {
      const t = s / STEPS;
      if (critter) {
        if (!critterHit) {
          const next = advanceCritter(cx, cdir, DT);
          cx = next.x;
          cdir = next.dir;
        }
        critterPath.push({ x: cx, dir: cdir });
      }

      if (!gutter) {
        bvx += clampedSpin * HOOK_ACCEL * DT * (0.4 + 1.2 * t);
        bx += bvx * DT;
        by += BALL_SPEED * DT;
        if (bx < GUTTER_X || bx > 1 - GUTTER_X) {
          gutter = true;
          bx = bx < 0.5 ? GUTTER_X * 0.5 : 1 - GUTTER_X * 0.5;
          bvx = 0;
        }
      } else {
        by += BALL_SPEED * DT;
      }

      // Optional sliding penguin distraction mid-lane.
      if (!gutter && critter && !critterHit && Math.hypot(bx - cx, by - CRITTER_Y) < BALL_R + CRITTER_R) {
        critterHit = true;
        critterHitAt = t;
        bvx += (bx >= cx ? 1 : -1) * 0.28;
      }

      path.push({ x: bx, y: by, gutter });

      // Ball-to-pin collisions.
      if (!gutter) {
        for (const p of pins) {
          if (!p.standing) continue;
          const dx = p.x - bx, dy = p.y - by;
          const dist = Math.hypot(dx, dy);
          if (dist < hitDist) {
            p.standing = false;
            p.fallenAt = t;
            p.hitX = p.x;
            p.hitY = p.y;
            const nx = dist > 1e-6 ? dx / dist : 0;
            const ny = dist > 1e-6 ? dy / dist : 1;
            p.vx = nx * 1.15 + bvx * 0.45;
            p.vy = Math.max(0.45, ny * 1.05 + 0.35);
            bvx -= nx * 0.09;
          }
        }
      }

      // Advance knocked pins and resolve pin-to-pin chain scatter.
      for (const p of pins) {
        if (p.standing || p.fallenAt === null) continue;
        p.x += p.vx * DT;
        p.y += p.vy * DT;
        p.vx *= 0.93;
        p.vy *= 0.93;
      }
      for (const a of pins) {
        if (a.standing || a.fallenAt === null) continue;
        const speed = Math.hypot(a.vx, a.vy);
        if (speed < 0.18) continue;
        for (const b of pins) {
          if (!b.standing) continue;
          const dx = b.x - a.x, dy = b.y - a.y;
          const dist = Math.hypot(dx, dy);
          if (dist < pinHitDist) {
            b.standing = false;
            b.fallenAt = t;
            b.hitX = b.x;
            b.hitY = b.y;
            const nx = dist > 1e-6 ? dx / dist : 0;
            const ny = dist > 1e-6 ? dy / dist : 1;
            b.vx = nx * speed * 0.85 + a.vx * 0.25;
            b.vy = Math.max(0.25, ny * speed * 0.85 + a.vy * 0.25);
            a.vx *= 0.55;
            a.vy *= 0.55;
          }
        }
      }
    }

    const knocked = pins.filter(p => p.fallenAt !== null);
    const fallen = knocked.map(p => p.id);
    const impacts = knocked.map(p => ({ id: p.id, t: p.fallenAt, x: p.hitX, y: p.hitY, vx: p.vx, vy: p.vy }));
    return { fallen, impacts, path, gutter, critterHit, critterHitAt, critterPath };
  }

  // A split occurs on roll 1 when the headpin is down and >=2 non-adjacent pin clusters remain.
  function isSplit(pins) {
    const standing = pins.filter(p => p.standing);
    if (standing.length < 2 || standing.some(p => p.id === 1)) return false;
    const seen = new Set([standing[0].id]);
    const queue = [standing[0]];
    while (queue.length) {
      const cur = queue.shift();
      for (const other of standing) {
        if (!seen.has(other.id) && Math.hypot(other.x - cur.x, other.y - cur.y) <= 0.155) {
          seen.add(other.id);
          queue.push(other);
        }
      }
    }
    return seen.size < standing.length;
  }

  function fmtPin(n) {
    return n === 0 ? '-' : String(n);
  }

  // Standard 10-frame bowling scoring.
  function scoreFrames(rolls) {
    const frames = [];
    let i = 0;
    let total = 0;

    for (let f = 0; f < FRAMES; f++) {
      if (f < FRAMES - 1) {
        if (i >= rolls.length) {
          frames.push({ rolls: [], symbols: [], cumulative: null, complete: false });
          continue;
        }
        const r1 = rolls[i];
        if (r1 === 10) {
          let cumulative = null;
          if (i + 2 < rolls.length) {
            total += 10 + rolls[i + 1] + rolls[i + 2];
            cumulative = total;
          }
          frames.push({ rolls: [10], symbols: ['X'], cumulative, complete: true });
          i += 1;
        } else if (i + 1 >= rolls.length) {
          frames.push({ rolls: [r1], symbols: [fmtPin(r1)], cumulative: null, complete: false });
          i += 1;
        } else {
          const r2 = rolls[i + 1];
          if (r1 + r2 === 10) {
            let cumulative = null;
            if (i + 2 < rolls.length) {
              total += 10 + rolls[i + 2];
              cumulative = total;
            }
            frames.push({ rolls: [r1, r2], symbols: [fmtPin(r1), '/'], cumulative, complete: true });
          } else {
            total += r1 + r2;
            frames.push({ rolls: [r1, r2], symbols: [fmtPin(r1), fmtPin(r2)], cumulative: total, complete: true });
          }
          i += 2;
        }
      } else {
        const r = rolls.slice(i, i + 3);
        const symbols = [];
        if (r.length >= 1) symbols.push(r[0] === 10 ? 'X' : fmtPin(r[0]));
        if (r.length >= 2) {
          if (r[0] === 10) symbols.push(r[1] === 10 ? 'X' : fmtPin(r[1]));
          else symbols.push(r[0] + r[1] === 10 ? '/' : fmtPin(r[1]));
        }
        if (r.length >= 3) {
          if (r[0] === 10 && r[1] < 10 && r[1] + r[2] === 10) symbols.push('/');
          else symbols.push(r[2] === 10 ? 'X' : fmtPin(r[2]));
        }
        const complete = (r.length === 2 && r[0] + r[1] < 10) || r.length === 3;
        let cumulative = null;
        if (complete) {
          total += r.reduce((s, v) => s + v, 0);
          cumulative = total;
        }
        frames.push({ rolls: r, symbols, cumulative, complete });
      }
    }
    return { frames, total };
  }

  function planCritter(game) {
    const chance = nextRandom(game);
    const side = nextRandom(game);
    if (game.frame >= 2 && game.rollInFrame === 1 && chance < CRITTER_CHANCE) {
      const fromLeft = side < 0.5;
      game.critter = { x: fromLeft ? GUTTER_X + 0.05 : 1 - GUTTER_X - 0.05, dir: fromLeft ? 1 : -1 };
    } else {
      game.critter = null;
    }
  }

  function createGame(seed = Date.now()) {
    return {
      seed: seed >>> 0,
      pins: layoutPins(),
      rolls: [],
      frame: 1,
      rollInFrame: 1,
      over: false,
      strikeStreak: 0,
      critter: null,
    };
  }

  function roll(game, aim, spin = 0, critterOverride = undefined) {
    if (game.over) return null;
    const prevFrame = game.frame;
    const prevRollInFrame = game.rollInFrame;
    const critter = critterOverride !== undefined ? critterOverride : game.critter;
    const sim = simulateRoll(game.pins, aim, spin, critter);
    const fallenSet = new Set(sim.fallen);
    for (const p of game.pins) {
      if (fallenSet.has(p.id)) p.standing = false;
    }
    const pinsDown = sim.fallen.length;
    const standingAfter = game.pins.filter(p => p.standing).length;
    game.rolls.push(pinsDown);

    // Classify throw event for callouts & SFX.
    const f10Start = game.rolls.length - prevRollInFrame;
    const isStrike = pinsDown === 10 && (prevRollInFrame === 1 || (prevFrame === FRAMES && standingAfter === 0 && (
      (prevRollInFrame === 2 && game.rolls[f10Start] === 10) ||
      (prevRollInFrame === 3 && (game.rolls[f10Start] === 10
        ? game.rolls[f10Start + 1] === 10
        : game.rolls[f10Start] + game.rolls[f10Start + 1] === 10))
    )));
    const isSpare = !isStrike && standingAfter === 0 && pinsDown > 0;
    let event = 'hit';
    if (isStrike) {
      game.strikeStreak++;
      event = game.strikeStreak >= 3 ? 'turkey' : game.strikeStreak === 2 ? 'double' : 'strike';
    } else {
      game.strikeStreak = 0;
      if (sim.gutter) event = 'gutter';
      else if (pinsDown === 0) event = 'miss';
      else if (isSpare) event = 'spare';
      else if (prevRollInFrame === 1 && isSplit(game.pins)) event = 'split';
    }

    // Advance frame state and reset rack when needed.
    let rackReset = false;
    if (prevFrame < FRAMES) {
      if (isStrike || prevRollInFrame === 2) {
        game.frame++;
        game.rollInFrame = 1;
        game.pins = layoutPins();
        rackReset = true;
      } else {
        game.rollInFrame = 2;
      }
    } else {
      const r1 = game.rolls[f10Start];
      if (prevRollInFrame === 1) {
        game.rollInFrame = 2;
        if (r1 === 10) {
          game.pins = layoutPins();
          rackReset = true;
        }
      } else if (prevRollInFrame === 2) {
        const r2 = game.rolls[f10Start + 1];
        if (r1 === 10 || r1 + r2 === 10) {
          game.rollInFrame = 3;
          if (standingAfter === 0) {
            game.pins = layoutPins();
            rackReset = true;
          }
        } else {
          game.over = true;
        }
      } else {
        game.over = true;
      }
    }

    if (game.over) game.critter = null;
    else planCritter(game);

    const scoring = scoreFrames(game.rolls);
    return {
      ...sim,
      pinsDown,
      event,
      strikeStreak: game.strikeStreak,
      score: scoring.total,
      frames: scoring.frames,
      frame: prevFrame,
      rollInFrame: prevRollInFrame,
      rackReset,
    };
  }

  function parseBest(raw) {
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }

  function updateBest(best, score) {
    return score > best ? { best: score, isNew: true } : { best, isNew: false };
  }

  const api = {
    FRAMES, BALL_R, PIN_R, GUTTER_X, HOOK_ACCEL, BALL_SPEED,
    CRITTER_Y, CRITTER_R, CRITTER_SPEED, STEPS, BEST_KEY,
    nextRandom, layoutPins, sweep, sweepSigned, advanceCritter,
    simulateRoll, isSplit, scoreFrames, planCritter, createGame, roll,
    parseBest, updateBest,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SnowballLogic = api;
})(this);
