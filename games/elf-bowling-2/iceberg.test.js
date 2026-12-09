import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ICEBERG_POINTS,
  MAX_ICEBERG_POINTS_PER_ROUND,
  createIcebergState,
  resetIcebergForRound,
  tickIceberg,
  handleIcebergClick,
  isInIcebergZone,
  getIcebergBonusRecipient,
} from './iceberg.js';
import { STATES } from './fsm.js';

test('iceberg spawns climbing penguins that ascend to peak and float with balloons', () => {
  const ice = createIcebergState();
  assert.equal(ice.sunk, false);
  assert.equal(ice.penguins.length, 0);

  // Tick enough time for a penguin to spawn, climb to summit, and transition to floating
  let sawFloating = false;
  for (let i = 0; i < 600; i++) {
    tickIceberg(ice, 1 / 60, () => 0.4);
    if (ice.penguins.some((p) => p.state === 'floating')) {
      sawFloating = true;
      break;
    }
  }
  assert.equal(sawFloating, true);
  const floater = ice.penguins.find((p) => p.state === 'floating');
  assert.ok(['red', 'green', 'blue'].includes(floater.balloonColor));
});

test('clicking a balloon pops it for +25 and sends penguin plummeting', () => {
  const ice = createIcebergState();
  ice.penguins.push({
    id: 1,
    state: 'floating',
    side: 'left',
    x: 640,
    y: 160,
    vx: 0,
    vy: -25,
    balloonColor: 'red',
    balloonIntact: true,
    progress: 1,
  });

  // Balloon sits ~34px above penguin center
  const hit = handleIcebergClick(ice, 640, 126);
  assert.equal(hit.hit, true);
  assert.equal(hit.type, 'balloon');
  assert.equal(hit.points, ICEBERG_POINTS.BALLOON);
  assert.equal(ice.penguins[0].balloonIntact, false);
  assert.equal(ice.penguins[0].state, 'falling');
});

test('clicking penguin body awards +50 and precision head click awards +100 Headshot!', () => {
  const ice = createIcebergState();
  ice.penguins.push({
    id: 1,
    state: 'climbing',
    side: 'left',
    x: 610,
    y: 250,
    vx: 0,
    vy: 0,
    balloonColor: 'blue',
    balloonIntact: false,
    progress: 0.5,
  });

  // Head hit (offset y - 10)
  const headshot = handleIcebergClick(ice, 610, 240);
  assert.equal(headshot.hit, true);
  assert.equal(headshot.type, 'headshot');
  assert.equal(headshot.points, ICEBERG_POINTS.HEADSHOT);
  assert.equal(headshot.callout, 'Headshot! +100');

  // Second penguin body hit (offset y + 4)
  ice.penguins.push({
    id: 2,
    state: 'climbing',
    side: 'right',
    x: 660,
    y: 260,
    vx: 0,
    vy: 0,
    balloonColor: 'green',
    balloonIntact: false,
    progress: 0.4,
  });
  const bodyHit = handleIcebergClick(ice, 660, 264);
  assert.equal(bodyHit.hit, true);
  assert.equal(bodyHit.type, 'penguin');
  assert.equal(bodyHit.points, ICEBERG_POINTS.PENGUIN);
});

test('clicking hidden weak spot 3 times sinks the iceberg for +150 and resets next round', () => {
  const ice = createIcebergState();
  const wx = ice.weakSpot.x;
  const wy = ice.weakSpot.y;

  const h1 = handleIcebergClick(ice, wx, wy);
  assert.equal(h1.hit, true);
  assert.equal(h1.type, 'weak_spot_crack');
  assert.equal(h1.points, 0);
  assert.equal(ice.weakSpotHits, 1);
  assert.equal(ice.sunk, false);

  const h2 = handleIcebergClick(ice, wx, wy);
  assert.equal(h2.hit, true);
  assert.equal(h2.points, 0);
  assert.equal(ice.weakSpotHits, 2);

  const h3 = handleIcebergClick(ice, wx, wy);
  assert.equal(h3.hit, true);
  assert.equal(h3.type, 'iceberg_sunk');
  assert.equal(h3.points, ICEBERG_POINTS.ICEBERG_SINK);
  assert.equal(ice.sunk, true);

  // Clicking while sunk is a clean miss
  assert.equal(handleIcebergClick(ice, wx, wy).hit, false);

  // Clicking off the iceberg on the deck is a miss (does not eat deck clicks)
  resetIcebergForRound(ice);
  assert.equal(ice.sunk, false);
  assert.equal(ice.weakSpotHits, 0);
  assert.equal(handleIcebergClick(ice, 400, 500).hit, false);
});

test('getIcebergBonusRecipient enforces planner attribution rules for 1P and 2P modes', () => {
  // 1P mode: always credits Santa during active gameplay (even on AI Dingle's turn)
  assert.equal(getIcebergBonusRecipient({ mode: '1p', state: STATES.PLAYER_AIM_AND_LAUNCH, activePlayer: 'dingle' }), 'santa');
  assert.equal(getIcebergBonusRecipient({ mode: '1p', state: STATES.PHYSICS_SIMULATION, activePlayer: 'dingle' }), 'santa');
  assert.equal(getIcebergBonusRecipient({ mode: '1p', state: STATES.TURN_RESOLUTION, activePlayer: 'santa' }), 'santa');
  assert.equal(getIcebergBonusRecipient({ mode: '1p', state: STATES.ROUND_SCORING, activePlayer: 'santa' }), null);
  assert.equal(getIcebergBonusRecipient({ mode: '1p', state: STATES.TITLE_SCREEN, activePlayer: 'santa' }), null);

  // 2P mode: credits active player during their turn only, ignores non-turn transitions
  assert.equal(getIcebergBonusRecipient({ mode: '2p', state: STATES.ELF_ENTRANCE, activePlayer: 'dingle' }), 'dingle');
  assert.equal(getIcebergBonusRecipient({ mode: '2p', state: STATES.PLAYER_AIM_AND_LAUNCH, activePlayer: 'santa' }), 'santa');
  assert.equal(getIcebergBonusRecipient({ mode: '2p', state: STATES.PHYSICS_SIMULATION, activePlayer: 'dingle' }), 'dingle');
  assert.equal(getIcebergBonusRecipient({ mode: '2p', state: STATES.TURN_RESOLUTION, activePlayer: 'dingle' }), null);
  assert.equal(getIcebergBonusRecipient({ mode: '2p', state: STATES.GAME_OVER, activePlayer: 'santa' }), null);
});

test('tickIceberg cleans up expired callouts, off-screen floaters, falling penguins, and sunken climbers', () => {
  const ice = createIcebergState();
  ice.penguins.push(
    { id: 1, state: 'floating', side: 'left', x: 640, y: -35, vx: 0, vy: -30, balloonColor: 'red', balloonIntact: true, progress: 1 },
    { id: 2, state: 'falling', side: 'right', x: 650, y: 345, vx: 0, vy: 50, balloonColor: 'blue', balloonIntact: false, progress: 1 },
    { id: 3, state: 'climbing', side: 'right', x: 670, y: 260, vx: 0, vy: 0, balloonColor: 'green', balloonIntact: false, progress: 0.4 }
  );

  // Sink the iceberg while penguin 3 is climbing
  handleIcebergClick(ice, ice.weakSpot.x, ice.weakSpot.y);
  handleIcebergClick(ice, ice.weakSpot.x, ice.weakSpot.y);
  handleIcebergClick(ice, ice.weakSpot.x, ice.weakSpot.y);
  assert.equal(ice.sunk, true);
  assert.equal(ice.penguins.find((p) => p.id === 3).state, 'falling');

  // Tick enough time for callouts to expire, penguins to exit, and sinkProgress to finish
  for (let i = 0; i < 120; i++) tickIceberg(ice, 1 / 60, () => 0.7);
  assert.equal(ice.penguins.length, 0);
  assert.equal(ice.callouts.length, 0);
  assert.equal(ice.sinkProgress, 1);
});

test('floating penguins stay clear of right Control Pod, isInIcebergZone isolates clicks, and round points are capped', () => {
  const ice = createIcebergState();
  // Even with rng pushing maximum right drift, floaters must stay left of the Control Pod (x < 668)
  for (let i = 0; i < 900; i++) {
    tickIceberg(ice, 1 / 60, () => 0.99);
    for (const p of ice.penguins) {
      if (p.state === 'floating') {
        assert.ok(p.x < 668, `Floating penguin drifted behind Control Pod at x=${p.x}`);
      }
    }
  }

  assert.equal(isInIcebergZone(625, 220), true);
  assert.equal(isInIcebergZone(400, 500), false);

  // Round bonus cap prevents infinite camping
  const ice2 = createIcebergState();
  let totalPts = 0;
  for (let n = 0; n < 6; n++) {
    ice2.penguins.push({
      id: 100 + n,
      state: 'climbing',
      side: 'left',
      x: 610,
      y: 250,
      vx: 0,
      vy: 0,
      balloonColor: 'red',
      balloonIntact: false,
      progress: 0.5,
    });
    const res = handleIcebergClick(ice2, 610, 240);
    totalPts += res.points;
  }
  assert.equal(totalPts, MAX_ICEBERG_POINTS_PER_ROUND);
  resetIcebergForRound(ice2);
  assert.equal(ice2.roundPoints, 0);
});

