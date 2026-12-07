// Snowball Bowling rules, kept free of DOM and canvas so they can be unit tested.
// Loaded as a plain <script> in the browser (exposes window.SnowballLogic, which
// also works from file://) and via require() in Node tests.
//
// Coordinates: the lane is a unit square. x runs 0..1 left to right, y runs
// from 0 (the throwing line) to 1 (the far end of the lane).
(function (root) {
  const ROLLS = 10;
  const BALL_R = 0.05;
  const MAN_R = 0.04;
  const HIT_DIST = BALL_R + MAN_R;
  const KNOCK_DIST = 0.15;
  const BONUS_CHANCE = 0.35;
  const BEST_KEY = 'dcunited-games.snowball-bowling.best';
  // Nearest row first: [y, points, snowmen in the row].
  const ROWS = [[0.35, 100, 6], [0.5, 200, 5], [0.65, 300, 4], [0.8, 400, 3]];

  // mulberry32 over a seed stored on the object, so game state stays serialisable.
  function nextRandom(obj) {
    obj.seed = (obj.seed + 0x6d2b79f5) >>> 0;
    let t = obj.seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function layoutSnowmen() {
    const men = [];
    for (const [y, value, count] of ROWS) {
      for (let i = 0; i < count; i++) {
        men.push({ id: men.length, x: (i + 1) / (count + 1), y, value, standing: true });
      }
    }
    return men;
  }

  // Triangle wave 0 -> 1 -> 0 used for both the aim marker and the power meter.
  function sweep(t, periodMs) {
    const p = (((t / periodMs) % 2) + 2) % 2;
    return p <= 1 ? p : 2 - p;
  }

  // How far down the lane a ball of this power gets.
  function reach(power) {
    return 0.2 + 0.8 * Math.min(1, Math.max(0, power));
  }

  function planBonus(game) {
    const roll = nextRandom(game);
    const pick = nextRandom(game);
    const mult = nextRandom(game) < 0.5 ? 2 : 3;
    const standing = game.snowmen.filter(m => m.standing);
    game.bonus = standing.length && roll < BONUS_CHANCE
      ? { id: standing[Math.floor(pick * standing.length)].id, mult }
      : null;
  }

  function createGame(seed = Date.now()) {
    const game = { seed: seed >>> 0, snowmen: layoutSnowmen(), rollsLeft: ROLLS, score: 0, over: false, bonus: null };
    planBonus(game);
    return game;
  }

  // Rolls one snowball. `aim` is the lane x (0..1), `power` 0..1.
  // The ball stops at the first snowman it meets; fallen snowmen then knock
  // over any standing neighbours close enough, chaining along.
  function roll(game, aim, power) {
    if (game.over) return null;
    const stopY = reach(power);
    const hit = game.snowmen
      .filter(m => m.standing && m.y <= stopY && Math.abs(m.x - aim) < HIT_DIST)
      .sort((a, b) => a.y - b.y)[0];
    const fallen = [];
    if (hit) {
      const queue = [hit];
      hit.standing = false;
      while (queue.length) {
        const m = queue.shift();
        fallen.push(m.id);
        for (const n of game.snowmen) {
          if (n.standing && Math.hypot(n.x - m.x, n.y - m.y) < KNOCK_DIST) {
            n.standing = false;
            queue.push(n);
          }
        }
      }
    }
    const bonusHit = !!game.bonus && fallen.includes(game.bonus.id);
    const multiplier = bonusHit ? game.bonus.mult : 1;
    const points = fallen.reduce((sum, id) => sum + game.snowmen.find(m => m.id === id).value, 0) * multiplier;
    game.score += points;
    game.rollsLeft--;
    const cleared = game.snowmen.every(m => !m.standing);
    if (cleared) game.snowmen = layoutSnowmen();
    if (game.rollsLeft <= 0) {
      game.over = true;
      game.bonus = null;
    } else {
      planBonus(game);
    }
    return { fallen, points, multiplier, bonusHit, cleared, stopY: hit ? hit.y : stopY };
  }

  function parseBest(raw) {
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }

  function updateBest(best, score) {
    return score > best ? { best: score, isNew: true } : { best, isNew: false };
  }

  const api = {
    ROLLS, BALL_R, MAN_R, KNOCK_DIST, BEST_KEY, ROWS,
    nextRandom, layoutSnowmen, sweep, reach, planBonus, createGame, roll, parseBest, updateBest,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SnowballLogic = api;
})(this);
