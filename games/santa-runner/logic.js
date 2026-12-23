// Santa Runner rules, kept free of DOM and canvas so they can be unit tested.
// Loaded as a plain <script> in the browser (exposes window.SantaRunnerLogic, which
// also works from file://) and via require() in Node tests.
//
// Units: logical pixels in an 800x400 world, time in milliseconds passed to step().
// Screen y grows downward; `lift` is Santa's height above the ground (up is positive).
(function (root) {
  const WORLD_W = 800;
  const WORLD_H = 400;
  const GROUND_Y = 330;
  const SANTA_X = 110;

  const START_SPEED = 280;            // px per second
  const MAX_SPEED = 560;
  const SPEED_RAMP = 0.02;            // extra px/s per px travelled
  const MAX_DT_MS = 50;               // a backgrounded tab cannot teleport Santa

  const JUMP_V = 760;                 // px/s upward
  const GRAVITY = 2600;               // px/s^2 (falling, or rising with the button released)
  const HOLD_GRAVITY = 1300;          // lighter while rising with the button held

  const SANTA_W = 34;                 // forgiving hitbox (sprite is about 48x72)
  const SANTA_H = 62;
  const SANTA_DUCK_H = 32;

  const DISTANCE_PER_POINT = 10;
  const PRESENT_POINTS = 10;
  const PRESENT_SIZE = 28;
  const PRESENT_HIT = 22;

  const MIN_GAP_SEC = 0.85;           // minimum clear time between obstacles
  const GAP_PAD = 1.1;                // covers the speed-up while the gap scrolls in
  const EXTRA_GAP_SEC = 1.1;          // random extra on top of the minimum
  const CROW_FROM_DISTANCE = 1500;
  const SPAWN_AHEAD = 100;
  const FIRST_OBSTACLE_X = WORLD_W + 250;

  // Full sprite sizes; hitboxes are shrunk by (hx, hy) on each side.
  const OBSTACLE_TYPES = {
    snowman: { w: 46, h: 64, hx: 6, hy: 6, bottom: 0 },
    ice: { w: 44, h: 52, hx: 5, hy: 5, bottom: 0 },
    fence: { w: 80, h: 36, hx: 6, hy: 5, bottom: 0 },
    crow: { w: 50, h: 34, hx: 7, hy: 6, bottom: 40, flying: true },
  };
  const GROUND_TYPES = ['snowman', 'ice', 'fence'];

  function speedAt(distance) {
    return Math.min(MAX_SPEED, START_SPEED + Math.max(0, distance) * SPEED_RAMP);
  }

  function minGapPx(speed) {
    return speed * MIN_GAP_SEC * GAP_PAD;
  }

  function createState(random = Math.random, options = {}) {
    return {
      random,
      ghost: !!options.ghost,           // test helper: cannot die
      time: 0,
      distance: 0,
      speed: START_SPEED,
      score: 0,
      presentCount: 0,
      lift: 0,
      vy: 0,
      onGround: true,
      holding: false,
      duckHeld: false,
      ducking: false,
      dead: false,
      obstacles: [],
      presents: [],
      nextSpawnX: FIRST_OBSTACLE_X,
      nextId: 1,
      pending: [],
    };
  }

  function makeObstacle(type, x, id = 0) {
    const def = OBSTACLE_TYPES[type];
    return { id, type, x, y: GROUND_Y - def.bottom - def.h, w: def.w, h: def.h };
  }

  function makePresent(x, y, id = 0) {
    return { id, x, y, w: PRESENT_SIZE, h: PRESENT_SIZE };
  }

  function santaBox(state) {
    const h = state.ducking ? SANTA_DUCK_H : SANTA_H;
    return { x: SANTA_X, y: GROUND_Y - state.lift - h, w: SANTA_W, h };
  }

  function obstacleBox(o) {
    const def = OBSTACLE_TYPES[o.type];
    return { x: o.x + def.hx, y: o.y + def.hy, w: o.w - def.hx * 2, h: o.h - def.hy * 2 };
  }

  function presentBox(p) {
    const m = (p.w - PRESENT_HIT) / 2;
    return { x: p.x + m, y: p.y + m, w: PRESENT_HIT, h: PRESENT_HIT };
  }

  function overlaps(a, b) {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  }

  function updateDuck(state) {
    state.ducking = state.duckHeld && state.onGround;
  }

  function setDuck(state, on) {
    state.duckHeld = !!on;
    updateDuck(state);
  }

  function jump(state) {
    if (state.dead || !state.onGround) return false;
    state.onGround = false;
    state.vy = JUMP_V;
    state.holding = true;
    state.ducking = false;
    state.pending.push('jump');
    return true;
  }

  function release(state) {
    state.holding = false;
  }

  // Spawning --------------------------------------------------------------------

  function pick(random, list) {
    return list[Math.min(list.length - 1, Math.floor(random() * list.length))];
  }

  function addPresent(state, x, y) {
    state.presents.push(makePresent(x, y, state.nextId++));
  }

  // Presents in an arc over a ground obstacle (collected by jumping).
  function arcOver(state, o) {
    const n = 5;
    const spacing = 38;
    const cx = o.x + o.w / 2;
    const peak = 52;
    const base = o.h + 26;
    for (let i = 0; i < n; i++) {
      const t = (i / (n - 1)) * 2 - 1;
      const height = base + peak * (1 - t * t);
      addPresent(state, cx + (i - (n - 1) / 2) * spacing - PRESENT_SIZE / 2, GROUND_Y - height - PRESENT_SIZE / 2);
    }
    return cx + ((n - 1) / 2) * spacing + PRESENT_SIZE / 2;
  }

  // Presents low enough to scoop up while running or ducking.
  function rowAt(state, x, count) {
    for (let i = 0; i < count; i++) addPresent(state, x + i * 40, GROUND_Y - 22 - PRESENT_SIZE / 2);
    return x + (count - 1) * 40 + PRESENT_SIZE;
  }

  function spawnPattern(state) {
    const { random } = state;
    const x = state.nextSpawnX;
    let end;
    if (random() < 0.15) {
      end = rowAt(state, x, 3 + Math.floor(random() * 3));
    } else {
      const allowCrow = state.distance >= CROW_FROM_DISTANCE;
      const type = allowCrow && random() < 0.3 ? 'crow' : pick(random, GROUND_TYPES);
      const o = makeObstacle(type, x, state.nextId++);
      o.spawnSpeed = state.speed;
      state.obstacles.push(o);
      end = x + o.w;
      if (random() < 0.6) {
        end = Math.max(end, type === 'crow' ? rowAt(state, x, 3) : arcOver(state, o));
      }
    }
    const gap = minGapPx(state.speed) + random() * EXTRA_GAP_SEC * state.speed;
    state.nextSpawnX = end + gap;
  }

  // Step ------------------------------------------------------------------------

  function step(state, dtMs) {
    if (state.dead || !(dtMs > 0)) return [];
    const events = state.pending.splice(0);
    const dtMsClamped = Math.min(dtMs, MAX_DT_MS);
    const dt = dtMsClamped / 1000;

    state.time += dtMsClamped;
    state.speed = speedAt(state.distance);
    const dx = state.speed * dt;
    state.distance += dx;
    state.score = Math.floor(state.distance / DISTANCE_PER_POINT) + state.presentCount * PRESENT_POINTS;

    if (!state.onGround) {
      const g = state.holding && state.vy > 0 ? HOLD_GRAVITY : GRAVITY;
      state.lift += state.vy * dt;
      state.vy -= g * dt;
      if (state.lift <= 0) {
        state.lift = 0;
        state.vy = 0;
        state.onGround = true;
        events.push('land');
      }
    }
    updateDuck(state);

    for (const o of state.obstacles) o.x -= dx;
    for (const p of state.presents) p.x -= dx;
    state.nextSpawnX -= dx;
    state.obstacles = state.obstacles.filter((o) => o.x + o.w > -60);
    state.presents = state.presents.filter((p) => p.x + p.w > -60);

    while (state.nextSpawnX < WORLD_W + SPAWN_AHEAD) spawnPattern(state);

    const me = santaBox(state);
    const keep = [];
    for (const p of state.presents) {
      if (overlaps(me, presentBox(p))) {
        state.presentCount++;
        state.score += PRESENT_POINTS;
        events.push('present');
      } else {
        keep.push(p);
      }
    }
    state.presents = keep;

    if (!state.ghost && state.obstacles.some((o) => overlaps(me, obstacleBox(o)))) {
      state.dead = true;
      events.push('dead');
    }
    return events;
  }

  const api = {
    WORLD_W, WORLD_H, GROUND_Y, SANTA_X, START_SPEED, MAX_SPEED, MAX_DT_MS, MIN_GAP_SEC,
    DISTANCE_PER_POINT, PRESENT_POINTS, PRESENT_SIZE, SANTA_W, SANTA_H, SANTA_DUCK_H,
    OBSTACLE_TYPES,
    createState, setDuck, jump, release, step, speedAt, minGapPx,
    santaBox, obstacleBox, presentBox, overlaps, makeObstacle, makePresent,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SantaRunnerLogic = api;
})(this);
