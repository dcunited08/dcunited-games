// 1-Player AI Opponent (Dingle Kringle) shot planner for Elves in Paradise: Elf Bowling 2.
// Evaluates Santa's high-value elves for knockback opportunities, otherwise targets
// the 200-300 zone while compensating for the instantaneous Storm Meter tilt.

import {
  LAUNCH_X,
  LAUNCH_Y,
  ZONE_BOUNDS,
  FRICTION_ACCEL,
  MIN_LAUNCH_SPEED,
  MAX_LAUNCH_SPEED,
  clamp,
  computeStormAccel,
  getZonePoints,
} from './physics.js';

export const AI_DIFFICULTY = {
  1: { aimSigma: 0.14, powerSigma: 0.085, knockbackChance: 0.45 },
  2: { aimSigma: 0.10, powerSigma: 0.065, knockbackChance: 0.52 },
  3: { aimSigma: 0.07, powerSigma: 0.050, knockbackChance: 0.58 },
};

export function gaussianRandom(rng = Math.random) {
  const u1 = Math.max(1e-7, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

export function powerForTargetY(targetY) {
  const distance = Math.max(100, targetY - LAUNCH_Y);
  const v0 = Math.sqrt(2 * FRICTION_ACCEL * distance);
  return clamp((v0 - MIN_LAUNCH_SPEED) / (MAX_LAUNCH_SPEED - MIN_LAUNCH_SPEED), 0, 1);
}

export function findKnockbackTarget(elves) {
  let best = null;
  let bestPriority = -1;

  for (const elf of elves) {
    if (elf.status !== 'on_deck') continue;
    if (elf.ownerId !== 'santa') continue;
    if (elf.y < ZONE_BOUNDS.Z200) continue;

    const baseVal = getZonePoints(elf.y) * (elf.multiplier || 1);
    const priority = baseVal + (elf.y - ZONE_BOUNDS.Z200) * 0.25;
    if (priority > bestPriority) {
      bestPriority = priority;
      best = elf;
    }
  }

  return best;
}

export function planDingleShot({
  elves = [],
  round = 1,
  stormTime = 0,
  rng = Math.random,
} = {}) {
  const tier = clamp(Math.floor(round || 1), 1, 3);
  const cfg = AI_DIFFICULTY[tier];

  // Predict near-term Storm Meter lateral drift and counter-steer
  const axNow = computeStormAccel(tier, stormTime);
  const axMid = computeStormAccel(tier, stormTime + 0.35);
  const avgAx = (axNow + axMid) * 0.5;
  const stormCompensation = -avgAx * 0.0022;

  const target = findKnockbackTarget(elves);
  let strategy = 'placement';
  let targetElfId = null;
  let baseAim;
  let basePower;

  if (target && rng() < cfg.knockbackChance) {
    strategy = 'knockback';
    targetElfId = target.id;
    const dy = Math.max(200, target.y - LAUNCH_Y);
    baseAim = ((target.x - LAUNCH_X) / 135) * (970 / dy) + stormCompensation;
    // Extra momentum behind target to knock Santa overboard or off the stern
    basePower = clamp(powerForTargetY(target.y + 135), 0.72, 0.96);
  } else {
    const targetY = 985 + rng() * 135; // 200-300 sweet spot
    const targetX = 115 + rng() * 70;
    const dy = targetY - LAUNCH_Y;
    baseAim = ((targetX - LAUNCH_X) / 135) * (970 / dy) + stormCompensation;
    basePower = powerForTargetY(targetY);
  }

  const aimNorm = clamp(baseAim + gaussianRandom(rng) * cfg.aimSigma, -0.95, 0.95);
  const powerNorm = clamp(basePower + gaussianRandom(rng) * cfg.powerSigma, 0.25, 1.0);

  return {
    aimNorm,
    powerNorm,
    strategy,
    targetElfId,
    aimSigma: cfg.aimSigma,
    powerSigma: cfg.powerSigma,
  };
}
