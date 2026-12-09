import test from 'node:test';
import assert from 'node:assert/strict';
import {
  gaussianRandom,
  findKnockbackTarget,
  planDingleShot,
} from './ai.js';
import { createElf, stepPhysics, launchElf, FIXED_DT } from './physics.js';

test('gaussianRandom produces finite centered values from uniform rng', () => {
  let calls = 0;
  const seq = [0.5, 0.25, 0.0, 0.75, 0.99, 0.1];
  const rng = () => seq[calls++ % seq.length];
  const z1 = gaussianRandom(rng);
  const z2 = gaussianRandom(rng);
  assert.ok(Number.isFinite(z1));
  assert.ok(Number.isFinite(z2));
});

test('findKnockbackTarget prioritizes Santa elves in 200-400 zone and prefers multiplier elves', () => {
  const shortSanta = createElf({ id: 1, ownerId: 'santa', x: 150, y: 500 });
  const z100Santa = createElf({ id: 2, ownerId: 'santa', x: 150, y: 800 });
  const dingleElf = createElf({ id: 3, ownerId: 'dingle', x: 150, y: 1100 });
  assert.equal(findKnockbackTarget([shortSanta, z100Santa, dingleElf]), null);

  const z200Santa = createElf({ id: 4, ownerId: 'santa', x: 130, y: 960, multiplier: 1 });
  const z300Santa = createElf({ id: 5, ownerId: 'santa', x: 180, y: 1100, multiplier: 1 });
  assert.equal(findKnockbackTarget([shortSanta, z200Santa, z300Santa]).id, 5);

  const z200Double = createElf({ id: 6, ownerId: 'santa', x: 120, y: 950, multiplier: 2 });
  assert.equal(findKnockbackTarget([z300Santa, z200Double]).id, 6);
});

test('planDingleShot chooses knockback when Santa has high-value elf and knockback roll succeeds', () => {
  const santaHigh = createElf({ id: 1, ownerId: 'santa', x: 195, y: 1050, multiplier: 2 });
  // rng returning 0.1 triggers knockback (< 0.4..0.6) and tiny gaussian noise
  let i = 0;
  const fixedSeq = [0.1, 0.5, 0.5, 0.5, 0.5];
  const rng = () => fixedSeq[i++ % fixedSeq.length];

  const plan = planDingleShot({
    elves: [santaHigh],
    round: 2,
    stormTime: 0,
    rng,
  });

  assert.equal(plan.strategy, 'knockback');
  assert.equal(plan.targetElfId, 1);
  assert.ok(plan.aimNorm > 0, `Should aim right toward Santa elf at x=195, got ${plan.aimNorm}`);
  assert.ok(plan.powerNorm >= 0.7 && plan.powerNorm <= 1.0);
});

test('planDingleShot falls back to 200-300 zone placement and compensates for Storm Meter tilt', () => {
  // No Santa threats -> placement shot
  const zeroNoiseRng = () => 0.5;

  const calmLeftTilt = planDingleShot({
    elves: [],
    round: 3,
    stormTime: 1.9 * 0.25, // peak positive storm accel pushing right (+x)
    rng: zeroNoiseRng,
  });
  const calmRightTilt = planDingleShot({
    elves: [],
    round: 3,
    stormTime: 1.9 * 0.75, // peak negative storm accel pushing left (-x)
    rng: zeroNoiseRng,
  });

  assert.equal(calmLeftTilt.strategy, 'placement');
  assert.ok(
    calmLeftTilt.aimNorm < calmRightTilt.aimNorm,
    `AI should counter-aim left (${calmLeftTilt.aimNorm}) when storm pushes right vs (${calmRightTilt.aimNorm})`
  );

  // Verify a zero-noise Round 1 placement shot actually lands cleanly in scoring range
  const calmPlan = planDingleShot({ elves: [], round: 1, stormTime: 0, rng: zeroNoiseRng });
  const testElf = createElf({ id: 10, ownerId: 'dingle' });
  launchElf(testElf, calmPlan.aimNorm, calmPlan.powerNorm);
  let t = 0;
  for (let step = 0; step < 400; step++) {
    const res = stepPhysics([testElf], { round: 1, stormTime: t, dt: FIXED_DT });
    t += FIXED_DT;
    if (res.allStopped) break;
  }
  assert.equal(testElf.status, 'on_deck');
  assert.ok(testElf.y >= 850 && testElf.y <= 1180, `Expected Dingle placement near 200-300, got y=${testElf.y}`);
});

test('planDingleShot tightens aim/power variance from Round 1 to Round 3', () => {
  // Use deterministic rng that yields non-zero gaussian offset
  let idx1 = 0;
  const seq = [0.95, 0.2, 0.1, 0.2, 0.1];
  const r1 = planDingleShot({ elves: [], round: 1, stormTime: 0, rng: () => seq[idx1++ % seq.length] });
  let idx3 = 0;
  const r3 = planDingleShot({ elves: [], round: 3, stormTime: 0, rng: () => seq[idx3++ % seq.length] });

  assert.ok(r1.aimSigma > r3.aimSigma);
  assert.ok(r1.powerSigma > r3.powerSigma);
});

test('findKnockbackTarget avoids ramming Dingle own elf blocking the shot corridor', () => {
  const santaTarget = createElf({ id: 1, ownerId: 'santa', x: 150, y: 1120, multiplier: 2 });
  const dingleBlocker = createElf({ id: 2, ownerId: 'dingle', x: 150, y: 980, multiplier: 3 });
  assert.equal(findKnockbackTarget([santaTarget, dingleBlocker]), null);

  const openSanta = createElf({ id: 3, ownerId: 'santa', x: 220, y: 1080, multiplier: 1 });
  assert.equal(findKnockbackTarget([santaTarget, dingleBlocker, openSanta]).id, 3);
});
