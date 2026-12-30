import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DECK_WIDTH,
  DECK_LENGTH,
  ELF_RADIUS,
  RESTITUTION,
  FIXED_DT,
  LAUNCH_X,
  LAUNCH_Y,
  getStormTier,
  computeStormAngle,
  computeStormAccel,
  getZonePoints,
  isTeeterZone,
  createElf,
  predictStoppingY,
  computeLaunchVelocity,
  launchElf,
  stepPhysics,
  projectDeckPoint,
  projectMinimapPoint,
  computeCameraY,
} from './physics.js';

test('deck and physics constants match VISUAL_SPEC and PRD', () => {
  assert.equal(DECK_WIDTH, 300);
  assert.equal(DECK_LENGTH, 1200);
  assert.equal(ELF_RADIUS, 16);
  assert.equal(RESTITUTION, 0.75);
  assert.equal(FIXED_DT, 1 / 60);
});

test('zone scoring boundaries match authentic 100/200/300 bands of 1200-unit deck', () => {
  assert.equal(getZonePoints(-10), 0);
  assert.equal(getZonePoints(0), 0);
  assert.equal(getZonePoints(659.9), 0);
  assert.equal(getZonePoints(660), 100);
  assert.equal(getZonePoints(863.9), 100);
  assert.equal(getZonePoints(864), 200);
  assert.equal(getZonePoints(1043.9), 200);
  assert.equal(getZonePoints(1044), 300);
  assert.equal(getZonePoints(1151.9), 300);
  assert.equal(getZonePoints(1152), 300);
  assert.equal(getZonePoints(1200), 300);
  assert.equal(getZonePoints(1200.1), 0);

  assert.equal(isTeeterZone(1151.9), false);
  assert.equal(isTeeterZone(1152), true);
  assert.equal(isTeeterZone(1200), true);
  assert.equal(isTeeterZone(1201), false);
});

test('Storm Meter amplitude and angular frequency escalate across Rounds 1, 2, 3', () => {
  const t1 = getStormTier(1);
  const t2 = getStormTier(2);
  const t3 = getStormTier(3);
  const t4 = getStormTier(4); // sudden death uses storm tier 3

  assert.equal(t1.name, 'Calm');
  assert.equal(t2.name, 'Rough');
  assert.equal(t3.name, 'Stormy');
  assert.equal(t1.amplitude, 0.12);
  assert.equal(t2.amplitude, 0.28);
  assert.equal(t3.amplitude, 0.48);
  assert.equal(t4.amplitude, 0.48);
  assert.equal(getStormTier(0).amplitude, 0.12);

  // Peak angles at quarter period
  assert.ok(Math.abs(computeStormAngle(1, t1.period / 4) - 0.12) < 1e-6);
  assert.ok(Math.abs(computeStormAngle(2, t2.period / 4) - 0.28) < 1e-6);
  assert.ok(Math.abs(computeStormAngle(3, t3.period / 4) - 0.48) < 1e-6);

  // Lateral acceleration grows aggressively across rounds
  const a1 = computeStormAccel(1, t1.period / 4);
  const a2 = computeStormAccel(2, t2.period / 4);
  const a3 = computeStormAccel(3, t3.period / 4);
  assert.ok(a1 > 0 && a2 > a1 * 2 && a3 > a2 * 1.5);
});

test('sliding friction stops a launched elf cleanly in the scoring zone', () => {
  const elf = createElf({ id: 1, ownerId: 'santa' });
  assert.equal(elf.x, LAUNCH_X);
  assert.equal(elf.y, LAUNCH_Y);

  launchElf(elf, 0, 0.65);
  assert.ok(elf.vy > 0);

  let steps = 0;
  let result;
  do {
    result = stepPhysics([elf], { round: 1, stormTime: 0, dt: FIXED_DT });
    steps += 1;
  } while (!result.allStopped && steps < 600);

  assert.equal(result.allStopped, true);
  assert.equal(elf.status, 'on_deck');
  assert.equal(elf.vx, 0);
  assert.equal(elf.vy, 0);
  assert.ok(elf.y >= 660 && elf.y <= 1200, `Expected elf to land in scoring zone, got y=${elf.y}`);
});

test('Storm Meter curves shots more aggressively in Round 3 than Round 1', () => {
  function runSlide(round) {
    const tier = getStormTier(round);
    const elf = createElf({ id: 1, ownerId: 'santa' });
    launchElf(elf, 0, 0.65);
    // Start slightly before peak tilt and sample over 0.45s (within positive half-cycle for all rounds)
    let t = tier.period * 0.15;
    for (let i = 0; i < 27; i++) {
      stepPhysics([elf], { round, stormTime: t, dt: FIXED_DT });
      t += FIXED_DT;
    }
    return Math.abs(elf.x - LAUNCH_X);
  }

  const drift1 = runSlide(1);
  const drift2 = runSlide(2);
  const drift3 = runSlide(3);
  assert.ok(drift1 > 2, `Expected noticeable drift in Round 1, got ${drift1}`);
  assert.ok(drift2 > drift1 * 1.8, `Round 2 drift (${drift2}) should significantly exceed Round 1 (${drift1})`);
  assert.ok(drift3 > drift2 * 1.4, `Round 3 drift (${drift3}) should exceed Round 2 (${drift2})`);
});

test('circle-to-circle elastic collision transfers momentum between elves', () => {
  const striker = createElf({ id: 1, ownerId: 'santa', x: 150, y: 800 });
  const target = createElf({ id: 2, ownerId: 'dingle', x: 150, y: 830 });
  striker.vy = 300;

  const result = stepPhysics([striker, target], { round: 1, stormTime: 0, dt: FIXED_DT });

  assert.equal(result.collisions.length, 1);
  assert.equal(result.collisions[0].aId, 1);
  assert.equal(result.collisions[0].bId, 2);
  assert.ok(target.vy > 200, `Target should gain forward velocity, got ${target.vy}`);
  assert.ok(striker.vy < 100, `Striker should lose forward velocity, got ${striker.vy}`);

  // Also test exact center overlap fallback normal
  const a = createElf({ id: 3, ownerId: 'santa', x: 150, y: 500 });
  const b = createElf({ id: 4, ownerId: 'dingle', x: 150, y: 500 });
  a.vy = 100;
  const overlapRes = stepPhysics([a, b], { round: 1, stormTime: 0, dt: FIXED_DT });
  assert.ok(Math.hypot(b.x - a.x, b.y - a.y) >= ELF_RADIUS * 2 - 1e-6);
  assert.ok(overlapRes.collisions.length >= 0);
});

test('elves exiting left or right bounds trigger side_fall and transition to removed', () => {
  const leftElf = createElf({ id: 1, ownerId: 'santa', x: 1, y: 500 });
  leftElf.vx = -120;
  const rightElf = createElf({ id: 2, ownerId: 'dingle', x: 299, y: 500 });
  rightElf.vx = 120;

  const r1 = stepPhysics([leftElf, rightElf], { round: 1, stormTime: 0, dt: FIXED_DT });
  assert.equal(leftElf.status, 'side_fall');
  assert.equal(leftElf.fallSide, -1);
  assert.equal(rightElf.status, 'side_fall');
  assert.equal(rightElf.fallSide, 1);
  assert.equal(r1.events.filter((e) => e.type === 'side_fall').length, 2);
  assert.equal(r1.anyAnimating, true);

  for (let i = 0; i < 65; i++) {
    stepPhysics([leftElf, rightElf], { round: 1, stormTime: 0, dt: FIXED_DT });
  }
  assert.equal(leftElf.status, 'removed');
  assert.equal(rightElf.status, 'removed');
});

test('elves crossing stern edge (>1200) trigger shark_out and teetering triggers on 300 stern edge', () => {
  const teeterElf = createElf({ id: 1, ownerId: 'santa', x: 150, y: 1180 });
  const sharkElf = createElf({ id: 2, ownerId: 'dingle', x: 150, y: 1199 });
  sharkElf.vy = 180;

  const r1 = stepPhysics([teeterElf, sharkElf], { round: 1, stormTime: 0, dt: FIXED_DT });
  assert.equal(teeterElf.status, 'on_deck');
  assert.equal(teeterElf.teetering, true);
  assert.equal(sharkElf.status, 'shark_out');
  assert.equal(r1.events.some((e) => e.type === 'shark_out' && e.elfId === 2), true);

  for (let i = 0; i < 90; i++) {
    stepPhysics([teeterElf, sharkElf], { round: 1, stormTime: 0, dt: FIXED_DT });
  }
  assert.equal(sharkElf.status, 'removed');
});

test('projectDeckPoint and projectMinimapPoint give readable scoring-zone height and safe clamping', () => {
  const p = projectDeckPoint(150, 0, 0, 800, 600);
  assert.equal(p.screenX, 400);
  assert.ok(p.screenY >= 520 && p.screenY <= 580, `Launch line should sit near bottom, got ${p.screenY}`);

  // Scoring zone (Z100=660 to STERN=1200) and far 300 band (1044..1200) must have crisp readable height at camY=0
  const p100 = projectDeckPoint(150, 660, 0, 800, 600);
  const p300 = projectDeckPoint(150, 1044, 0, 800, 600);
  const pStern = projectDeckPoint(150, 1200, 0, 800, 600);
  const scoringSpan = p100.screenY - pStern.screenY;
  const band300Span = p300.screenY - pStern.screenY;
  assert.ok(scoringSpan >= 50, `Expected scoring zone vertical span >= 50px, got ${scoringSpan.toFixed(1)}px`);
  assert.ok(band300Span >= 11, `Expected 300 band height >= 11px at launch view, got ${band300Span.toFixed(1)}px`);
  assert.ok(pStern.screenY > 300, `Stern should sit below the y=300 ocean horizon, got ${pStern.screenY}`);

  // Near-camera clamp prevents division by zero or negative z
  const clamped = projectDeckPoint(150, 0, 1000, 800, 600);
  assert.ok(Number.isFinite(clamped.scale) && clamped.scale > 0);

  const rect = { x: 10, y: 20, w: 60, h: 400 };
  const launchMap = projectMinimapPoint(150, 0, rect);
  assert.equal(launchMap.x, 40);
  assert.equal(launchMap.y, 420);

  const sternMap = projectMinimapPoint(300, 1200, rect);
  assert.equal(sternMap.x, 70);
  assert.equal(sternMap.y, 20);
});

test('predictStoppingY matches actual calm-sea landing position across power levels', () => {
  for (const power of [0.35, 0.55, 0.75, 0.88]) {
    const predicted = predictStoppingY(power);
    const elf = createElf({ id: 1, ownerId: 'santa' });
    launchElf(elf, 0, power);
    let steps = 0;
    let res;
    do {
      res = stepPhysics([elf], { round: 1, stormTime: 0, dt: FIXED_DT });
      steps += 1;
    } while (!res.allStopped && steps < 600);
    assert.equal(elf.status, 'on_deck');
    assert.ok(
      Math.abs(elf.y - predicted) <= 15,
      `Power ${power}: predicted y=${predicted.toFixed(1)} vs actual y=${elf.y.toFixed(1)}`
    );
  }
});

test('backward collisions clamp on-deck elves to y >= 0', () => {
  const a = createElf({ id: 1, ownerId: 'santa', x: 150, y: 2 });
  const b = createElf({ id: 2, ownerId: 'dingle', x: 150, y: 12 });
  b.vy = -120;
  stepPhysics([a, b], { round: 1, stormTime: 0, dt: FIXED_DT });
  assert.ok(a.y >= 0, `Expected elf y >= 0, got ${a.y}`);
});

test('computeLaunchVelocity clamps inputs and computeCameraY tracks active elf', () => {
  const low = computeLaunchVelocity(-2, -1);
  const high = computeLaunchVelocity(2, 5);
  assert.ok(low.vx < 0 && high.vx > 0);
  assert.ok(high.speed > low.speed);

  const elf = createElf({ id: 7, ownerId: 'santa', x: 150, y: 600 });
  const nextCam = computeCameraY([elf], 7, 0, 0.25);
  assert.ok(nextCam > 0 && nextCam <= 440);
  assert.equal(computeCameraY([elf], 999, 100, 0.25), 100);
});
