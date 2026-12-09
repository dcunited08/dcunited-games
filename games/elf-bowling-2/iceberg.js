// Interactive right-side Iceberg Penguin & Balloon Bonus Mini-Game
// for Elves in Paradise: Elf Bowling 2. Kept 100% DOM-free for unit testing.

import { STATES } from './fsm.js';

export const ICEBERG_POINTS = {
  BALLOON: 25,
  PENGUIN: 50,
  HEADSHOT: 100,
  ICEBERG_SINK: 150,
};

export const MAX_ICEBERG_POINTS_PER_ROUND = 300;
export const ICEBERG_ZONE = { xMin: 530, xMax: 668, yMin: 24, yMax: 334 };

export const BALLOON_COLORS = ['red', 'green', 'blue'];

const LEFT_SLOPE = { x0: 564, y0: 312, x1: 618, y1: 192 };
const RIGHT_SLOPE = { x0: 660, y0: 310, x1: 626, y1: 192 };

export function createIcebergState() {
  return {
    penguins: [],
    nextPenguinId: 1,
    spawnTimer: 1.2,
    weakSpotHits: 0,
    sunk: false,
    sinkProgress: 0,
    roundPoints: 0,
    weakSpot: { x: 618, y: 266, r: 22 },
    callouts: [],
  };
}

export function resetIcebergForRound(ice) {
  ice.penguins = [];
  ice.spawnTimer = 1.2;
  ice.weakSpotHits = 0;
  ice.sunk = false;
  ice.sinkProgress = 0;
  ice.roundPoints = 0;
  ice.callouts = [];
  return ice;
}

export function isInIcebergZone(canvasX, canvasY) {
  return (
    canvasX >= ICEBERG_ZONE.xMin &&
    canvasX <= ICEBERG_ZONE.xMax &&
    canvasY >= ICEBERG_ZONE.yMin &&
    canvasY <= ICEBERG_ZONE.yMax
  );
}

function addCallout(ice, text, x, y, color = '#FFE600') {
  ice.callouts.push({ text, x, y, color, life: 1.1, maxLife: 1.1 });
}

export function tickIceberg(ice, dt, rng = Math.random) {
  for (let i = ice.callouts.length - 1; i >= 0; i--) {
    const c = ice.callouts[i];
    c.life -= dt;
    c.y -= 26 * dt;
    if (c.life <= 0) ice.callouts.splice(i, 1);
  }

  if (ice.sunk) {
    ice.sinkProgress = Math.min(1, ice.sinkProgress + dt * 0.9);
  } else {
    ice.spawnTimer -= dt;
    const activeCount = ice.penguins.filter((p) => p.state !== 'falling').length;
    if (ice.spawnTimer <= 0 && activeCount < 3) {
      const side = rng() < 0.5 ? 'left' : 'right';
      const slope = side === 'left' ? LEFT_SLOPE : RIGHT_SLOPE;
      const colorIdx = Math.floor(rng() * BALLOON_COLORS.length) % BALLOON_COLORS.length;
      ice.penguins.push({
        id: ice.nextPenguinId++,
        state: 'climbing',
        side,
        x: slope.x0,
        y: slope.y0,
        vx: 0,
        vy: 0,
        balloonColor: BALLOON_COLORS[colorIdx],
        balloonIntact: false,
        progress: 0,
      });
      ice.spawnTimer = 2.6 + rng() * 1.8;
    }
  }

  for (let i = ice.penguins.length - 1; i >= 0; i--) {
    const p = ice.penguins[i];
    if (p.state === 'climbing') {
      const slope = p.side === 'left' ? LEFT_SLOPE : RIGHT_SLOPE;
      p.progress += dt * 0.24;
      p.x = slope.x0 + (slope.x1 - slope.x0) * Math.min(1, p.progress);
      p.y = slope.y0 + (slope.y1 - slope.y0) * Math.min(1, p.progress);
      if (p.progress >= 1) {
        p.state = 'floating';
        p.balloonIntact = true;
        // Drift gently left/center so balloons never hide behind the right Control Pod (x >= 672)
        p.vx = (rng() - 0.65) * 14;
        p.vy = -26;
      }
    } else if (p.state === 'floating') {
      p.x = Math.max(545, Math.min(656, p.x + p.vx * dt));
      p.y += p.vy * dt;
      if (p.y < -40) ice.penguins.splice(i, 1);
    } else {
      p.vy += 320 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.y > 350) ice.penguins.splice(i, 1);
    }
  }
}

function awardCappedPoints(ice, rawPoints) {
  const remaining = Math.max(0, MAX_ICEBERG_POINTS_PER_ROUND - (ice.roundPoints || 0));
  const awarded = Math.min(rawPoints, remaining);
  ice.roundPoints = (ice.roundPoints || 0) + awarded;
  return awarded;
}

export function handleIcebergClick(ice, canvasX, canvasY) {
  // 1. Check floating balloons first (+25)
  for (const p of ice.penguins) {
    if (p.state === 'floating' && p.balloonIntact) {
      const bx = p.x;
      const by = p.y - 34;
      if (Math.hypot(canvasX - bx, canvasY - by) <= 20) {
        p.balloonIntact = false;
        p.state = 'falling';
        p.vy = 20;
        const points = awardCappedPoints(ice, ICEBERG_POINTS.BALLOON);
        const callout = points > 0 ? `+${points}` : 'MAX BONUS!';
        addCallout(ice, callout, bx, by, '#7DD3FC');
        return {
          hit: true,
          type: 'balloon',
          points,
          callout,
          x: bx,
          y: by,
        };
      }
    }
  }

  // 2. Check penguins (headshot +100, body +50)
  for (const p of ice.penguins) {
    if (p.state === 'falling') continue;
    const headDist = Math.hypot(canvasX - p.x, canvasY - (p.y - 10));
    if (headDist <= 12) {
      p.balloonIntact = false;
      p.state = 'falling';
      p.vx = (p.side === 'left' ? -1 : 1) * 35;
      p.vy = -40;
      const points = awardCappedPoints(ice, ICEBERG_POINTS.HEADSHOT);
      const callout = points > 0 ? `Headshot! +${points}` : 'MAX BONUS!';
      addCallout(ice, callout, p.x, p.y - 18, '#FFE600');
      return {
        hit: true,
        type: 'headshot',
        points,
        callout,
        x: p.x,
        y: p.y - 10,
      };
    }

    const bodyDist = Math.hypot(canvasX - p.x, canvasY - (p.y + 3));
    if (bodyDist <= 18) {
      p.balloonIntact = false;
      p.state = 'falling';
      p.vx = (p.side === 'left' ? -1 : 1) * 28;
      p.vy = -25;
      const points = awardCappedPoints(ice, ICEBERG_POINTS.PENGUIN);
      const callout = points > 0 ? `+${points}` : 'MAX BONUS!';
      addCallout(ice, callout, p.x, p.y - 10, '#FDE047');
      return {
        hit: true,
        type: 'penguin',
        points,
        callout,
        x: p.x,
        y: p.y,
      };
    }
  }

  // 3. Check hidden 3-hit weak spot on iceberg (+150, sinks iceberg for round)
  if (!ice.sunk) {
    const dist = Math.hypot(canvasX - ice.weakSpot.x, canvasY - ice.weakSpot.y);
    if (dist <= ice.weakSpot.r) {
      ice.weakSpotHits += 1;
      if (ice.weakSpotHits >= 3) {
        ice.sunk = true;
        for (const p of ice.penguins) {
          if (p.state === 'climbing') {
            p.state = 'falling';
            p.vy = 20;
          }
        }
        const points = awardCappedPoints(ice, ICEBERG_POINTS.ICEBERG_SINK);
        const callout = points > 0 ? `ICEBERG SUNK! +${points}` : 'ICEBERG SUNK!';
        addCallout(ice, callout, ice.weakSpot.x, ice.weakSpot.y - 24, '#38BDF8');
        return {
          hit: true,
          type: 'iceberg_sunk',
          points,
          callout,
          x: ice.weakSpot.x,
          y: ice.weakSpot.y,
        };
      }
      addCallout(ice, `CRACK! (${ice.weakSpotHits}/3)`, ice.weakSpot.x, ice.weakSpot.y - 14, '#E0F2FE');
      return {
        hit: true,
        type: 'weak_spot_crack',
        points: 0,
        callout: `CRACK! (${ice.weakSpotHits}/3)`,
        x: ice.weakSpot.x,
        y: ice.weakSpot.y,
      };
    }
  }

  return { hit: false, type: null, points: 0, callout: '', x: canvasX, y: canvasY };
}

export function getIcebergBonusRecipient(match) {
  if (match.mode === '1p') {
    if (
      match.state === STATES.ELF_ENTRANCE ||
      match.state === STATES.PLAYER_AIM_AND_LAUNCH ||
      match.state === STATES.PHYSICS_SIMULATION ||
      match.state === STATES.TURN_RESOLUTION
    ) {
      return 'santa';
    }
    return null;
  }

  if (
    match.state === STATES.ELF_ENTRANCE ||
    match.state === STATES.PLAYER_AIM_AND_LAUNCH ||
    match.state === STATES.PHYSICS_SIMULATION
  ) {
    return match.activePlayer;
  }
  return null;
}
