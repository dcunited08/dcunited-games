const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('./logic.js');
const {
  WORLD_W, WORLD_H, GROUND_Y, SANTA_X, START_SPEED, MAX_SPEED, MAX_DT_MS, MIN_GAP_SEC,
  PRESENT_POINTS, DISTANCE_PER_POINT, OBSTACLE_TYPES,
  createState, setDuck, jump, release, step, speedAt, santaBox, obstacleBox, presentBox,
  overlaps, makeObstacle, makePresent, minGapPx,
} = L;

// Small seeded PRNG so simulations are repeatable.
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A quiet state: no obstacles now and none scheduled, so physics can be tested alone.
function calm(extra = {}) {
  const s = createState(seeded(1));
  s.obstacles = [];
  s.presents = [];
  s.nextSpawnX = 1e9;
  return Object.assign(s, extra);
}

function run(s, ms, dt = 10) {
  const events = [];
  for (let t = 0; t < ms; t += dt) events.push(...step(s, dt));
  return events;
}

test('world constants are 800x400 with the ground inside it', () => {
  assert.equal(WORLD_W, 800);
  assert.equal(WORLD_H, 400);
  assert.ok(GROUND_Y > 200 && GROUND_Y < WORLD_H);
  assert.deepEqual(Object.keys(OBSTACLE_TYPES).sort(), ['crow', 'fence', 'ice', 'snowman']);
});

test('createState starts alive, on the ground, at the start speed', () => {
  const s = createState(seeded(1));
  assert.equal(s.dead, false);
  assert.equal(s.lift, 0);
  assert.equal(s.onGround, true);
  assert.equal(s.speed, START_SPEED);
  assert.equal(s.score, 0);
  assert.equal(s.presentCount, 0);
  assert.equal(s.distance, 0);
});

test('createState works with no arguments (default random)', () => {
  const s = createState();
  assert.equal(typeof s.random(), 'number');
  step(s, 16);
});

test('jump leaves the ground and reports a jump event on the next step', () => {
  const s = calm();
  assert.equal(jump(s), true);
  assert.equal(s.onGround, false);
  const events = step(s, 16);
  assert.ok(events.includes('jump'));
  assert.ok(s.lift > 0);
  assert.ok(!step(s, 16).includes('jump'));
});

test('no double jump: jump in the air is ignored', () => {
  const s = calm();
  jump(s);
  run(s, 100);
  const vy = s.vy;
  assert.equal(jump(s), false);
  assert.equal(s.vy, vy);
});

test('holding the button jumps higher than tapping', () => {
  const peak = (hold) => {
    const s = calm();
    jump(s);
    if (!hold) release(s);
    let max = 0;
    for (let i = 0; i < 200; i++) { step(s, 8); max = Math.max(max, s.lift); }
    return max;
  };
  const tap = peak(false);
  const held = peak(true);
  assert.ok(tap > 60, `tap jump should still clear small things, got ${tap}`);
  assert.ok(held > tap * 1.5, `held ${held} should beat tap ${tap}`);
});

test('releasing mid-rise cuts the jump short', () => {
  const s = calm();
  jump(s);
  run(s, 100);
  release(s);
  const t = calm();
  jump(t);
  let maxS = 0, maxT = 0;
  for (let i = 0; i < 200; i++) { step(s, 8); step(t, 8); maxS = Math.max(maxS, s.lift); maxT = Math.max(maxT, t.lift); }
  assert.ok(maxS < maxT);
});

test('gravity brings Santa back down with exactly one land event, then he can jump again', () => {
  const s = calm();
  jump(s);
  const events = run(s, 2000);
  assert.equal(events.filter((e) => e === 'land').length, 1);
  assert.equal(s.lift, 0);
  assert.equal(s.onGround, true);
  assert.equal(jump(s), true);
});

test('a held jump button does not make Santa float forever', () => {
  const s = calm();
  jump(s);
  const events = run(s, 2500);
  assert.ok(events.includes('land'));
});

test('ducking shrinks the hitbox from the top while on the ground', () => {
  const s = calm();
  const stand = santaBox(s);
  setDuck(s, true);
  const duck = santaBox(s);
  assert.ok(duck.h < stand.h * 0.7);
  assert.equal(duck.y + duck.h, stand.y + stand.h);
  assert.equal(duck.x, stand.x);
  setDuck(s, false);
  assert.deepEqual(santaBox(s), stand);
});

test('ducking only counts on the ground', () => {
  const s = calm();
  setDuck(s, true);
  jump(s);
  run(s, 100);
  assert.equal(s.ducking, false);
  const air = santaBox(s);
  assert.equal(air.h, santaBox(calm()).h);
  run(s, 2000);
  assert.equal(s.ducking, true);
});

test('speedAt starts modest, ramps with distance, and is capped', () => {
  assert.equal(speedAt(0), START_SPEED);
  assert.ok(speedAt(2000) > speedAt(1000));
  assert.ok(speedAt(1000) > START_SPEED);
  assert.equal(speedAt(1e9), MAX_SPEED);
  assert.ok(MAX_SPEED > START_SPEED);
});

test('state speed ramps as Santa runs and never exceeds the cap', () => {
  const s = calm({ ghost: true });
  const first = s.speed;
  run(s, 20000, 16);
  assert.ok(s.speed > first);
  s.distance = 1e7;
  step(s, 16);
  assert.equal(s.speed, MAX_SPEED);
});

test('dt is clamped so a backgrounded tab cannot teleport Santa', () => {
  const s = calm();
  step(s, 60 * 1000);
  assert.ok(s.distance <= (START_SPEED * MAX_DT_MS) / 1000 + 1e-9);
  assert.ok(s.distance > 0);
  const t = calm();
  jump(t);
  step(t, 60 * 1000);
  assert.ok(t.lift < 400);
});

test('bad dt values (negative, NaN) do not move anything', () => {
  const s = calm();
  assert.deepEqual(step(s, -5), []);
  assert.deepEqual(step(s, NaN), []);
  assert.equal(s.distance, 0);
});

test('distance gives one point per DISTANCE_PER_POINT px, as whole numbers', () => {
  const s = calm();
  run(s, 3000, 16);
  assert.equal(s.score, Math.floor(s.distance / DISTANCE_PER_POINT));
  assert.ok(Number.isInteger(s.score));
  assert.ok(s.score > 0);
});

test('obstacles scroll left at the current speed', () => {
  const s = calm();
  const o = makeObstacle('snowman', 700);
  s.obstacles.push(o);
  step(s, 40);
  assert.ok(Math.abs(o.x - (700 - s.speed * 0.04)) < 1e-6);
});

test('off-screen objects are removed', () => {
  const s = calm();
  s.obstacles.push(makeObstacle('snowman', -500));
  s.presents.push(makePresent(-500, 200));
  step(s, 16);
  assert.equal(s.obstacles.length, 0);
  assert.equal(s.presents.length, 0);
});

test('hitboxes are shrunk to be forgiving', () => {
  for (const [type, def] of Object.entries(OBSTACLE_TYPES)) {
    const o = makeObstacle(type, 300);
    const b = obstacleBox(o);
    assert.ok(b.w < def.w && b.h < def.h, type);
  }
  const p = makePresent(100, 100);
  assert.ok(presentBox(p).w < 28);
});

test('overlaps is a plain AABB test (touching edges do not count)', () => {
  assert.equal(overlaps({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 5, w: 10, h: 10 }), true);
  assert.equal(overlaps({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 10, h: 10 }), false);
  assert.equal(overlaps({ x: 0, y: 0, w: 10, h: 10 }, { x: 0, y: 20, w: 10, h: 10 }), false);
});

for (const type of ['snowman', 'ice', 'fence']) {
  test(`running into a ${type} ends the run`, () => {
    const s = calm();
    s.obstacles.push(makeObstacle(type, SANTA_X + 20));
    const events = step(s, 16);
    assert.ok(events.includes('dead'));
    assert.equal(s.dead, true);
  });

  test(`a jump in mid-air clears a ${type} directly below`, () => {
    const s = calm();
    jump(s);
    run(s, 250, 5);
    assert.ok(s.lift > 70);
    s.obstacles.push(makeObstacle(type, SANTA_X - 5));
    assert.ok(!step(s, 4).includes('dead'));
  });
}

test('a crow hits a standing Santa but passes over a ducking one', () => {
  const standing = calm();
  standing.obstacles.push(makeObstacle('crow', SANTA_X + 5));
  assert.ok(step(standing, 16).includes('dead'));

  const ducking = calm();
  setDuck(ducking, true);
  ducking.obstacles.push(makeObstacle('crow', SANTA_X + 5));
  const events = run(ducking, 600, 8);
  assert.ok(!events.includes('dead'));
  assert.equal(ducking.dead, false);
});

test('a crow is a flying obstacle above the ground', () => {
  const o = makeObstacle('crow', 500);
  assert.ok(o.y + o.h < GROUND_Y);
});

test('dead state ignores input and stops advancing', () => {
  const s = calm();
  s.obstacles.push(makeObstacle('snowman', SANTA_X + 20));
  step(s, 16);
  const d = s.distance;
  assert.equal(jump(s), false);
  assert.deepEqual(step(s, 16), []);
  assert.equal(s.distance, d);
  assert.doesNotThrow(() => { setDuck(s, true); release(s); });
});

test('collecting a present gives +10 and a present event', () => {
  const s = calm();
  s.presents.push(makePresent(SANTA_X + 10, GROUND_Y - 40));
  const events = step(s, 16);
  assert.ok(events.includes('present'));
  assert.equal(s.presents.length, 0);
  assert.equal(s.presentCount, 1);
  assert.equal(PRESENT_POINTS, 10);
  assert.equal(s.score, 10 + Math.floor(s.distance / DISTANCE_PER_POINT));
});

test('a present out of reach is not collected', () => {
  const s = calm();
  s.presents.push(makePresent(SANTA_X + 10, 20));
  assert.ok(!step(s, 16).includes('present'));
  assert.equal(s.presents.length, 1);
});

// Spawning -------------------------------------------------------------------

function collectSpawns(seed, steps, dt = 16) {
  const s = createState(seeded(seed), { ghost: true });
  const seen = new Map();
  for (let i = 0; i < steps; i++) {
    step(s, dt);
    for (const o of s.obstacles) if (!seen.has(o.id)) seen.set(o.id, { ...o, spawnPos: o.x + s.distance, spawnSpeed: s.speed });
  }
  return { s, list: [...seen.values()].sort((a, b) => a.id - b.id) };
}

test('obstacles spawn ahead of the screen, not on top of Santa', () => {
  const { list } = collectSpawns(3, 600);
  assert.ok(list.length > 5);
  for (const o of list) assert.ok(o.spawnPos - 0 >= 0 && o.x >= WORLD_W - 100, `spawned at ${o.x}`);
});

test('spawn gaps always leave enough room to clear (thousands of steps, many seeds)', () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const { list } = collectSpawns(seed, 6000);
    assert.ok(list.length > 40, `seed ${seed} spawned ${list.length}`);
    for (let i = 1; i < list.length; i++) {
      const prev = list[i - 1];
      const cur = list[i];
      const gap = cur.spawnPos - (prev.spawnPos + prev.w);
      const need = cur.spawnSpeed * MIN_GAP_SEC;
      assert.ok(gap >= need, `seed ${seed} #${i}: gap ${gap.toFixed(1)} < needed ${need.toFixed(1)}`);
      assert.ok(gap >= minGapPx(prev.spawnSpeed) - 1e-6);
    }
  }
});

test('gaps grow with speed', () => {
  assert.ok(minGapPx(MAX_SPEED) > minGapPx(START_SPEED));
  assert.ok(minGapPx(START_SPEED) >= START_SPEED * MIN_GAP_SEC);
});

test('every obstacle type shows up eventually; crows wait until Santa has run a while', () => {
  const { list } = collectSpawns(11, 8000);
  const types = new Set(list.map((o) => o.type));
  for (const t of Object.keys(OBSTACLE_TYPES)) assert.ok(types.has(t), t);
  const early = collectSpawns(12, 120).list;
  assert.ok(early.every((o) => o.type !== 'crow'));
});

test('presents spawn in arcs and rows and never inside an obstacle', () => {
  const s = createState(seeded(21), { ghost: true });
  let sawPresent = false;
  for (let i = 0; i < 6000; i++) {
    step(s, 16);
    for (const p of s.presents) {
      sawPresent = true;
      for (const o of s.obstacles) {
        assert.equal(overlaps(presentBox(p), obstacleBox(o)), false);
      }
    }
  }
  assert.ok(sawPresent);
});

test('the first obstacle gives Santa a grace period', () => {
  const s = createState(seeded(5));
  assert.ok(s.nextSpawnX >= WORLD_W + 150);
});

// Beatability: a plain tap-jump at the right moment must clear every ground obstacle
// at both the start and the cap speed, with a comfortable timing window.
for (const type of ['snowman', 'ice', 'fence']) {
  for (const [label, distance] of [['start', 0], ['cap', 1e9]]) {
    test(`a tap jump clears a ${type} at ${label} speed with a forgiving timing window`, () => {
      const DT = 5;
      let survivors = 0;
      for (let k = 0; k < 300; k++) {
        const s = calm({ distance });
        s.obstacles.push(makeObstacle(type, SANTA_X + 420));
        let dead = false;
        for (let f = 0; f < 400 && !dead; f++) {
          if (f === k) { jump(s); release(s); }
          if (step(s, DT).includes('dead')) dead = true;
        }
        if (!dead) survivors++;
      }
      assert.ok(survivors * DT >= 90, `${type}@${label}: window ${survivors * DT}ms`);
    });
  }
}

test('ducking beats a crow at both speeds', () => {
  for (const distance of [0, 1e9]) {
    const s = calm({ distance });
    setDuck(s, true);
    s.obstacles.push(makeObstacle('crow', SANTA_X + 420));
    const events = run(s, 2000, 5);
    assert.ok(!events.includes('dead'));
  }
});

test('the whole game is deterministic for a given seed and input script', () => {
  const play = () => {
    const s = createState(seeded(99));
    const log = [];
    for (let i = 0; i < 2000; i++) {
      if (i % 90 === 10) jump(s);
      if (i % 90 === 25) release(s);
      if (i % 200 === 100) setDuck(s, true);
      if (i % 200 === 130) setDuck(s, false);
      log.push(step(s, 16).join(','));
    }
    const { random, ...rest } = s;
    return JSON.stringify({ rest, log });
  };
  assert.equal(play(), play());
});
