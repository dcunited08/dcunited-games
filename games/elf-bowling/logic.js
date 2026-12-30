// Elf Bowling rules and 2D pin physics, kept free of DOM and canvas so
// they can be unit tested. Modeled directly after classic 1999 1-tap arcade
// holiday bowling: 10 frames, classic 1-2-3-4 triangle, sweeping arrow bar,
// hopping frog/bunny and side-of-lane reindeer visitors, and rare cheeky pin
// sidesteps.
//
// Coordinates: the lane is a unit square. x runs 0..1 left to right, y runs
// from 0 (the foul line) to 1 (the back wall).
(function (root) {
  const FRAMES = 10;
  const ARROW_COUNT = 9;
  const BALL_R = 0.041;
  const PIN_R = 0.0315;
  const GUTTER_X = 0.11;
  const BALL_SPEED = 1.05;
  const CRITTER_Y = 0.40;
  const CRITTER_R = 0.046;
  const CRITTER_SPEED = 0.40;
  const CRITTER_CHANCE = 0.50;
  const DODGE_CHANCE = 0.12;
  const DODGE_T = 0.45;
  const STEPS = 72;
  const DT = 1 / 60;
  const BEST_KEY = 'dcunited-games.elf-bowling.best';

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

  // Triangle wave 0 -> 1 -> 0 for the sweeping aim arrow.
  function sweep(t, periodMs) {
    const p = (((t / periodMs) % 2) + 2) % 2;
    return p <= 1 ? p : 2 - p;
  }

  // Maps sweep [0, 1] across both gutters (0.07..0.93) and the icy lane.
  function aimFromSweep(s) {
    return 0.07 + 0.86 * Math.max(0, Math.min(1, s));
  }

  // Strike-capable "pocket" slivers on either side of the headpin, found by sweeping
  // simulateRoll on a fresh rack (strikes at about 0.436-0.475 and 0.525-0.564).
  const POCKET_MIN = 0.026;
  const POCKET_MAX = 0.059;

  function isPocketAim(aim) {
    const d = Math.abs(aim - 0.5);
    return d >= POCKET_MIN && d <= POCKET_MAX;
  }

  // Classifies an aim x-coordinate into gutter, outer whiff edge, strike pocket, or plain lane.
  function aimZone(aim) {
    if (aim < GUTTER_X || aim > 1 - GUTTER_X) return 'gutter';
    const outerReach = 0.284 - (BALL_R + PIN_R);
    if (aim < outerReach || aim > 1 - outerReach) return 'edge';
    return isPocketAim(aim) ? 'pocket' : 'lane';
  }

  // Keyboard shortcuts must not hijack browser combos such as Ctrl/Cmd+R (reload).
  function hasShortcutModifier(e) {
    return !!(e.ctrlKey || e.metaKey || e.altKey);
  }

  function isRestartShortcut(e) {
    return e.code === 'KeyR' && !hasShortcutModifier(e);
  }

  // Only ask before discarding a game that is actually underway.
  function needsRestartConfirm(game, phase) {
    if (phase === 'ready' || phase === 'over') return false;
    return true;
  }

  // The panel/bottom action button is only shown during active play; on the
  // start and game-over overlays the overlay's own button is the sole Play CTA.
  function actionButtonState(phase) {
    if (phase === 'aim') return { visible: true, disabled: false, label: 'Tap to bowl!' };
    if (phase === 'rolling') return { visible: true, disabled: true, label: 'Rolling...' };
    return { visible: false, disabled: true, label: '' };
  }

  // Classic 1999 side-by-side split-screen on desktop (>=900px) & iPad landscape;
  // compact stacked split-screen on portrait tablets and phones.
  function layoutMode(width, height) {
    return width >= 900 && height >= 500 ? 'side' : 'stacked';
  }

  // Ball indicator dots for the 10-pin mini status diagram (2 balls normally, 3 in 10th with bonus).
  function frameBallStatus(frame, rollInFrame, tenthBonus, over) {
    const totalBalls = frame === FRAMES && tenthBonus ? 3 : 2;
    const currentBall = Math.max(1, Math.min(totalBalls, rollInFrame));
    const dots = [];
    for (let b = 1; b <= totalBalls; b++) {
      if (over || b < currentBall) dots.push('spent');
      else if (b === currentBall) dots.push('active');
      else dots.push('pending');
    }
    return { totalBalls, currentBall, dots };
  }

  // Normalized animation timeline [0..1] for the mechanical pinsetter (upside-down elf drop)
  // and mid-frame grabber + sweeper bar (lifts remaining standing elves while clearing fallen ones).
  function settleMechanism(rackReset, progress) {
    const p = Math.max(0, Math.min(1, progress));
    if (rackReset) {
      if (p < 0.38) {
        return { mode: 'pinsetter', barPos: p / 0.38, showFresh: false, upsideDown: true, flipT: 0 };
      }
      if (p < 0.52) {
        return { mode: 'pinsetter', barPos: 1, showFresh: true, upsideDown: false, flipT: (p - 0.38) / 0.14 };
      }
      return { mode: 'pinsetter', barPos: 1 - (p - 0.52) / 0.48, showFresh: true, upsideDown: false, flipT: 1 };
    }
    if (p < 0.24) {
      return { mode: 'sweeper', grabberPos: p / 0.24, lift: 0, sweeperDrop: 0, sweeperSweep: 0 };
    }
    if (p < 0.42) {
      const u = (p - 0.24) / 0.18;
      return { mode: 'sweeper', grabberPos: 1, lift: u, sweeperDrop: u, sweeperSweep: 0 };
    }
    if (p < 0.72) {
      return { mode: 'sweeper', grabberPos: 1, lift: 1, sweeperDrop: 1, sweeperSweep: (p - 0.42) / 0.30 };
    }
    if (p < 0.88) {
      const u = 1 - (p - 0.72) / 0.16;
      return { mode: 'sweeper', grabberPos: 1, lift: u, sweeperDrop: u, sweeperSweep: 1 };
    }
    return { mode: 'sweeper', grabberPos: 1 - (p - 0.88) / 0.12, lift: 0, sweeperDrop: 0, sweeperSweep: 1 };
  }

  const HIT_REACTIONS = ['spin', 'yelp', 'fly', 'hat'];
  const YELP_WORDS = ['Yikes!', 'Oof!', 'Eep!', 'My cocoa!', 'Elf down!'];

  function hitHash(pinId, frame, seed) {
    let h = (Math.imul(pinId | 0, 0x9e3779b1) ^ Math.imul(frame | 0, 0x85ebca6b) ^ Math.imul(seed | 0, 0xc2b2ae35)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
  }

  // Deterministic per-elf reaction so replays/rendering never flicker between kinds.
  function hitReaction(pinId, frame, seed = 0) {
    return HIT_REACTIONS[hitHash(pinId, frame, seed) % HIT_REACTIONS.length];
  }

  function yelpWord(pinId, frame, seed = 0) {
    return YELP_WORDS[(hitHash(pinId, frame, seed) >>> 8) % YELP_WORDS.length];
  }

  function advanceCritter(critter, dt) {
    if (critter.type === 'reindeer') return { ...critter };
    const minX = GUTTER_X + 0.05;
    const maxX = 1 - minX;
    let nx = critter.x + critter.dir * CRITTER_SPEED * dt;
    let ndir = critter.dir;
    if (nx < minX) { nx = minX + (minX - nx); ndir = 1; }
    else if (nx > maxX) { nx = maxX - (nx - maxX); ndir = -1; }
    return { ...critter, x: nx, dir: ndir };
  }

  // Deterministic 2D physics simulation for a single 1-tap straight throw.
  function simulateRoll(initialPins, aim, opts = {}) {
    const critter = opts.critter || null;
    const dodgePinId = opts.dodgePinId || null;
    const dodgeDir = opts.dodgeDir || 1;
    const pins = initialPins.map(p => ({ ...p, vx: 0, vy: 0, hitVx: 0, hitVy: 0, fallenAt: null, hitX: p.x, hitY: p.y }));
    const dodgedTarget = dodgePinId ? pins.find(p => p.id === dodgePinId && p.standing) : null;
    const dodgedPin = dodgedTarget ? { id: dodgedTarget.id, dir: dodgeDir, at: DODGE_T } : null;

    let bx = aim, by = 0, bvx = 0;
    const gutter = bx < GUTTER_X || bx > 1 - GUTTER_X;
    if (gutter) bx = bx < 0.5 ? GUTTER_X * 0.5 : 1 - GUTTER_X * 0.5;

    let curCritter = critter ? { ...critter } : null;
    let critterHit = false;
    let critterHitAt = null;
    const critterPath = curCritter ? [{ x: curCritter.x, dir: curCritter.dir }] : null;

    const path = [{ x: bx, y: by, gutter }];
    const hitDist = BALL_R + PIN_R;
    const pinHitDist = PIN_R * 2.16;

    for (let s = 1; s <= STEPS; s++) {
      const t = s / STEPS;

      // Advance hopping frog/bunny (reindeer stays peeking from the side).
      if (curCritter) {
        if (!critterHit) curCritter = advanceCritter(curCritter, DT);
        critterPath.push({ x: curCritter.x, dir: curCritter.dir });
      }

      // Advance bowling ball straight down the lane (or along the gutter) until the back pit.
      if (!gutter && by < 1.02) bx += bvx * DT;
      by = Math.min(1.02, by + BALL_SPEED * DT);

      // Classic 1999 critter Easter eggs:
      // - Frog/bunny hopping across lane: bonk pops them up harmlessly without hurting score.
      // - Reindeer peeking from the side: gutterball on its side pops out and bonks snow on it!
      if (curCritter && !critterHit) {
        if (curCritter.type === 'reindeer') {
          const sameSide = curCritter.side === 'left' ? aim < GUTTER_X : aim > 1 - GUTTER_X;
          if (gutter && sameSide && by >= CRITTER_Y) {
            critterHit = true;
            critterHitAt = t;
          }
        } else if (!gutter && Math.hypot(bx - curCritter.x, by - CRITTER_Y) < BALL_R + CRITTER_R) {
          critterHit = true;
          critterHitAt = t;
        }
      }

      path.push({ x: bx, y: by, gutter });

      // Ball-to-pin collisions (skip dodged pin — it cheekily hops out of the way!).
      if (!gutter && by < 1.02) {
        for (const p of pins) {
          if (!p.standing || (dodgedPin && p.id === dodgedPin.id)) continue;
          const dx = p.x - bx, dy = p.y - by;
          const dist = Math.hypot(dx, dy);
          if (dist < hitDist) {
            p.standing = false;
            p.fallenAt = t;
            p.hitX = p.x;
            p.hitY = p.y;
            const nx = dist > 1e-6 ? dx / dist : 0;
            const ny = dist > 1e-6 ? dy / dist : 1;
            const squareness = 0.15 + 0.85 * Math.max(0, ny);
            p.vx = (nx * 1.50 + bvx * 0.45) * squareness;
            p.vy = Math.max(0.18, (ny * 1.05 + 0.32) * squareness);
            p.hitVx = p.vx;
            p.hitVy = p.vy;
            bvx -= nx * 0.11 * squareness;
          }
        }
      }

      // Advance knocked pins and resolve pin-to-pin chain scatter.
      for (const p of pins) {
        if (p.standing || p.fallenAt === null) continue;
        p.x += p.vx * DT;
        p.y += p.vy * DT;
        p.vx *= 0.955;
        p.vy *= 0.955;
      }
      for (const a of pins) {
        if (a.standing || a.fallenAt === null) continue;
        const speed = Math.hypot(a.vx, a.vy);
        if (speed < 0.24) continue;
        for (const b of pins) {
          if (!b.standing || (dodgedPin && b.id === dodgedPin.id)) continue;
          const dx = b.x - a.x, dy = b.y - a.y;
          const dist = Math.hypot(dx, dy);
          if (dist < pinHitDist) {
            b.standing = false;
            b.fallenAt = t;
            b.hitX = b.x;
            b.hitY = b.y;
            const nx = dist > 1e-6 ? dx / dist : 0;
            const ny = dist > 1e-6 ? dy / dist : 1;
            b.vx = nx * speed * 0.80 + a.vx * 0.24;
            b.vy = Math.max(0.18, ny * speed * 0.80 + a.vy * 0.24);
            b.hitVx = b.vx;
            b.hitVy = b.vy;
            a.vx *= 0.55;
            a.vy *= 0.55;
          }
        }
      }
    }

    const knocked = pins.filter(p => p.fallenAt !== null);
    const fallen = knocked.map(p => p.id);
    const impacts = knocked.map(p => ({ id: p.id, t: p.fallenAt, x: p.hitX, y: p.hitY, vx: p.hitVx, vy: p.hitVy }));
    return { fallen, impacts, path, gutter, critterHit, critterHitAt, critterPath, dodgedPin };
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

  // Spawns one of the three classic 1999 visitors (Santa-hat frog, bunny, reindeer) on frames 2+.
  function planCritter(game) {
    const chance = nextRandom(game);
    const kind = nextRandom(game);
    const side = nextRandom(game);
    if (game.frame >= 2 && game.rollInFrame === 1 && chance < CRITTER_CHANCE) {
      const fromLeft = side < 0.5;
      if (kind < 0.36) {
        game.critter = { type: 'frog', x: fromLeft ? GUTTER_X + 0.06 : 1 - GUTTER_X - 0.06, dir: fromLeft ? 1 : -1 };
      } else if (kind < 0.72) {
        game.critter = { type: 'bunny', x: fromLeft ? GUTTER_X + 0.06 : 1 - GUTTER_X - 0.06, dir: fromLeft ? 1 : -1 };
      } else {
        game.critter = { type: 'reindeer', side: fromLeft ? 'left' : 'right', x: fromLeft ? 0.06 : 0.94, dir: fromLeft ? 1 : -1 };
      }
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

  function roll(game, aim, opts = {}) {
    if (game.over) return null;
    const prevFrame = game.frame;
    const prevRollInFrame = game.rollInFrame;
    const critter = opts.critter !== undefined ? opts.critter : game.critter;

    // Rare cheeky 1999 sidestep gag: headpin hops aside on dead-center nose shots in frames 3+,
    // never stealing an earned pocket strike.
    const dodgeRoll = nextRandom(game);
    const dodgeSide = nextRandom(game);
    const headpinStanding = game.pins[0] && game.pins[0].standing;
    const organicDodge = prevFrame >= 3 && prevRollInFrame === 1 && headpinStanding && Math.abs(aim - 0.5) < 0.025 && dodgeRoll < DODGE_CHANCE;
    const doDodge = opts.dodge !== undefined ? (opts.dodge && headpinStanding) : organicDodge;

    const sim = simulateRoll(game.pins, aim, {
      critter,
      dodgePinId: doDodge ? 1 : null,
      dodgeDir: dodgeSide < 0.5 ? -1 : 1,
    });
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
    const freshRack = prevRollInFrame === 1 || (prevFrame === FRAMES && (
      (prevRollInFrame === 2 && game.rolls[f10Start] === 10) ||
      (prevRollInFrame === 3 && (game.rolls[f10Start] === 10
        ? game.rolls[f10Start + 1] === 10
        : game.rolls[f10Start] + game.rolls[f10Start + 1] === 10))
    ));
    let event = 'hit';
    if (isStrike) {
      game.strikeStreak++;
      event = game.strikeStreak >= 3 ? 'turkey' : game.strikeStreak === 2 ? 'double' : 'strike';
    } else {
      game.strikeStreak = 0;
      if (sim.dodgedPin) event = 'dodge';
      else if (sim.gutter) event = 'gutter';
      else if (pinsDown === 0) event = 'miss';
      else if (isSpare) event = 'spare';
      else if (freshRack && isSplit(game.pins)) event = 'split';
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
      critter,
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
    FRAMES, ARROW_COUNT, BALL_R, PIN_R, GUTTER_X, BALL_SPEED,
    CRITTER_Y, CRITTER_R, CRITTER_SPEED, DODGE_T, STEPS, BEST_KEY,
    nextRandom, layoutPins, sweep, aimFromSweep, aimZone, isPocketAim, advanceCritter,
    hasShortcutModifier, isRestartShortcut, needsRestartConfirm, actionButtonState,
    layoutMode, frameBallStatus, settleMechanism,
    HIT_REACTIONS, YELP_WORDS, hitReaction, yelpWord,
    simulateRoll, isSplit, scoreFrames, planCritter, createGame, roll,
    parseBest, updateBest,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ElfBowlingLogic = api;
})(this);
