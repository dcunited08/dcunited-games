// 2D logical shuffleboard physics, Storm Meter drift, collision solver,
// and perspective/minimap projection math for Elves in Paradise: Elf Bowling 2.
// Kept 100% DOM-free so it can be unit tested directly under Node.

export const DECK_WIDTH = 300;
export const DECK_LENGTH = 1200;
export const ELF_RADIUS = 16;
export const RESTITUTION = 0.75;
export const FIXED_DT = 1 / 60;

export const LAUNCH_X = DECK_WIDTH / 2;
export const LAUNCH_Y = 30;

export const ZONE_BOUNDS = {
  Z100: DECK_LENGTH * 0.55,   // 660
  Z200: DECK_LENGTH * 0.72,   // 864
  Z300: DECK_LENGTH * 0.87,   // 1044
  TEETER: DECK_LENGTH * 0.96, // 1152 (far stern lip inside the 300 zone)
  STERN: DECK_LENGTH,         // 1200
};

export const FRICTION_ACCEL = 220;
export const STOP_SPEED = 6;
export const K_TILT = 340;
export const MIN_TARGET_Y = 520;
export const MAX_TARGET_Y = 1265;
export const MIN_LAUNCH_SPEED = 464;
export const MAX_LAUNCH_SPEED = 755;
export const SIDE_FALL_DURATION = 0.9;
export const SHARK_OUT_DURATION = 1.3;

export const STORM_TIERS = {
  1: {
    tier: 1,
    name: 'Calm',
    label: 'Condition Calm',
    amplitude: 0.12,
    period: 4.5,
    omega: (2 * Math.PI) / 4.5,
  },
  2: {
    tier: 2,
    name: 'Rough',
    label: 'Condition Rough',
    amplitude: 0.28,
    period: 3.0,
    omega: (2 * Math.PI) / 3.0,
  },
  3: {
    tier: 3,
    name: 'Stormy',
    label: 'Condition Stormy',
    amplitude: 0.48,
    period: 1.9,
    omega: (2 * Math.PI) / 1.9,
  },
};

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function getStormTier(round) {
  const clamped = clamp(Math.floor(round || 1), 1, 3);
  return STORM_TIERS[clamped];
}

export function computeStormAngle(round, timeSec) {
  const tier = getStormTier(round);
  return tier.amplitude * Math.sin(tier.omega * timeSec);
}

export function computeStormAccel(round, timeSec) {
  const theta = computeStormAngle(round, timeSec);
  return K_TILT * Math.sin(theta);
}

export function getZonePoints(y) {
  if (y < ZONE_BOUNDS.Z100 || y > ZONE_BOUNDS.STERN) return 0;
  if (y < ZONE_BOUNDS.Z200) return 100;
  if (y < ZONE_BOUNDS.Z300) return 200;
  return 300;
}

export function isTeeterZone(y) {
  return y >= ZONE_BOUNDS.TEETER && y <= ZONE_BOUNDS.STERN;
}

export function createElf({
  id,
  ownerId,
  x = LAUNCH_X,
  y = LAUNCH_Y,
  multiplier = 1,
  variant = 'standard',
}) {
  return {
    id,
    ownerId,
    x,
    y,
    vx: 0,
    vy: 0,
    status: 'on_deck', // 'on_deck' | 'side_fall' | 'shark_out' | 'removed'
    teetering: false,
    multiplier,
    variant,
    animTimer: 0,
    dizzyTimer: 0,
    fallSide: 0,
    fallVx: 0,
    fallVy: 0,
    scoreAwarded: false,
    pose: 'standing', // 'standing' | 'launch_ready' | 'sliding' | 'teetering'
  };
}

export function predictStoppingY(powerNorm) {
  const clampedPower = clamp(powerNorm, 0, 1);
  return MIN_TARGET_Y + clampedPower * (MAX_TARGET_Y - MIN_TARGET_Y);
}

export function computeLaunchVelocity(aimNorm, powerNorm) {
  const clampedAim = clamp(aimNorm, -1, 1);
  const clampedPower = clamp(powerNorm, 0, 1);

  // Aim maps across the 10-column deck lane toward a far target at y = 1000
  const targetDx = clampedAim * 135;
  const targetDy = 970;
  const rayLen = Math.hypot(targetDx, targetDy);
  const cosAngle = targetDy / rayLen;

  // Map power linearly to calm-sea stopping y so the visual power meter matches physics
  const targetY = predictStoppingY(clampedPower);
  const travelDist = Math.max(80, (targetY - LAUNCH_Y) / cosAngle);
  const speed = Math.sqrt(2 * FRICTION_ACCEL * travelDist) + 0.5 * FRICTION_ACCEL * FIXED_DT;

  return {
    vx: speed * (targetDx / rayLen),
    vy: speed * cosAngle,
    speed,
  };
}

export function launchElf(elf, aimNorm, powerNorm) {
  const { vx, vy } = computeLaunchVelocity(aimNorm, powerNorm);
  elf.vx = vx;
  elf.vy = vy;
  elf.pose = 'sliding';
  return elf;
}

export function stepPhysics(elves, { round = 1, stormTime = 0, dt = FIXED_DT } = {}) {
  const collisions = [];
  const events = [];
  const stormAx = computeStormAccel(round, stormTime);

  // 1. Integrate velocities, Storm Meter lateral acceleration, and sliding friction
  for (const elf of elves) {
    if (elf.status === 'on_deck') {
      const speed = Math.hypot(elf.vx, elf.vy);
      if (speed > 0) {
        // Apply ship-roll lateral drift to sliding elves
        elf.vx += stormAx * dt;

        // Apply Coulomb sliding friction opposing current motion
        const newSpeed = Math.hypot(elf.vx, elf.vy);
        const drop = FRICTION_ACCEL * dt;
        if (newSpeed <= drop || newSpeed <= STOP_SPEED) {
          elf.vx = 0;
          elf.vy = 0;
        } else {
          const factor = (newSpeed - drop) / newSpeed;
          elf.vx *= factor;
          elf.vy *= factor;
        }

        elf.x += elf.vx * dt;
        elf.y += elf.vy * dt;
      }
    } else if (elf.status === 'side_fall') {
      elf.animTimer += dt;
      elf.x += elf.fallVx * dt;
      elf.y += elf.fallVy * dt;
      if (elf.animTimer >= SIDE_FALL_DURATION) {
        elf.status = 'removed';
      }
    } else if (elf.status === 'shark_out') {
      elf.animTimer += dt;
      if (elf.animTimer >= SHARK_OUT_DURATION) {
        elf.status = 'removed';
      }
    }
  }

  // 2. Resolve circle-to-circle elastic collisions among on-deck elves
  const minDist = ELF_RADIUS * 2;
  for (let i = 0; i < elves.length; i++) {
    const a = elves[i];
    if (a.status !== 'on_deck') continue;
    for (let j = i + 1; j < elves.length; j++) {
      const b = elves[j];
      if (b.status !== 'on_deck') continue;

      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);

      if (dist < minDist) {
        const nx = dist > 1e-6 ? dx / dist : 0;
        const ny = dist > 1e-6 ? dy / dist : 1;
        const overlap = (minDist - dist) * 0.5;

        a.x -= nx * overlap;
        a.y = Math.max(0, a.y - ny * overlap);
        b.x += nx * overlap;
        b.y = Math.max(0, b.y + ny * overlap);

        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const vn = rvx * nx + rvy * ny;

        if (vn < 0) {
          const impulse = -(1 + RESTITUTION) * vn * 0.5;
          a.vx -= impulse * nx;
          a.vy -= impulse * ny;
          b.vx += impulse * nx;
          b.vy += impulse * ny;

          collisions.push({
            aId: a.id,
            bId: b.id,
            x: (a.x + b.x) * 0.5,
            y: (a.y + b.y) * 0.5,
            intensity: -vn,
          });
        }
      }
    }
  }

  // 3. Enforce deck side drop-offs, stern shark removal, and 400 teeter detection
  let allStopped = true;
  let anyAnimating = false;

  for (const elf of elves) {
    if (elf.status === 'on_deck') {
      if (elf.x < 0 || elf.x > DECK_WIDTH) {
        elf.status = 'side_fall';
        elf.fallSide = elf.x < 0 ? -1 : 1;
        elf.fallVx = elf.fallSide * 130;
        elf.fallVy = elf.vy * 0.35;
        elf.vx = 0;
        elf.vy = 0;
        elf.teetering = false;
        elf.animTimer = 0;
        anyAnimating = true;
        events.push({
          type: 'side_fall',
          elfId: elf.id,
          ownerId: elf.ownerId,
          side: elf.fallSide,
          x: elf.x,
          y: elf.y,
        });
      } else if (elf.y > DECK_LENGTH) {
        elf.status = 'shark_out';
        elf.vx = 0;
        elf.vy = 0;
        elf.teetering = false;
        elf.animTimer = 0;
        anyAnimating = true;
        events.push({
          type: 'shark_out',
          elfId: elf.id,
          ownerId: elf.ownerId,
          x: elf.x,
          y: DECK_LENGTH,
        });
      } else {
        const moving = Math.hypot(elf.vx, elf.vy) > 0;
        if (moving) {
          allStopped = false;
          elf.pose = 'sliding';
        } else {
          elf.teetering = isTeeterZone(elf.y);
          elf.pose = elf.teetering ? 'teetering' : 'standing';
        }
      }
    } else if (elf.status === 'side_fall' || elf.status === 'shark_out') {
      anyAnimating = true;
    }
  }

  return { collisions, events, allStopped, anyAnimating };
}

// Elevated camera-follow perspective projection tuned so 100-300 scoring zones
// stay tall and legible from the launch line while clearing the left minimap and Condition dial.
export function projectDeckPoint(x, y, camY, canvasW, canvasH) {
  const horizonY = canvasH * 0.295;
  const focal = 640;
  const camHeight = 374;
  const z = (y - camY) + 640;

  const safeZ = Math.max(40, z);
  const scale = focal / safeZ;

  const screenX = (canvasW * 0.50) + (x - 150) * scale * 1.88;
  const screenY = horizonY + (camHeight * scale);

  return { screenX, screenY, scale };
}

export function projectMinimapPoint(x, y, minimapRect) {
  return {
    x: minimapRect.x + (x / DECK_WIDTH) * minimapRect.w,
    y: minimapRect.y + (1 - y / DECK_LENGTH) * minimapRect.h,
  };
}

export function computeCameraY(elves, activeElfId, currentCamY, dt) {
  const active = elves.find((e) => e.id === activeElfId);
  if (!active) return currentCamY;
  const targetY = clamp(active.y - 160, 0, 760);
  const alpha = Math.min(1, dt * 8);
  return currentCamY + (targetY - currentCamY) * alpha;
}
