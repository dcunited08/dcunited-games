import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STATES,
  AIM_STEPS,
  createMatchState,
  startMatch,
  startCoinToss,
  chooseCoinTossCall,
  confirmCoinToss,
  rollRoundMultipliers,
  getRoundBanner,
  computeOscillation,
  handlePrimaryAction,
  tickMatch,
} from './fsm.js';
import { FIXED_DT } from './physics.js';

test('createMatchState initializes on TITLE_SCREEN with zeroed scores', () => {
  const m = createMatchState();
  assert.equal(m.state, STATES.TITLE_SCREEN);
  assert.equal(m.scores.santa, 0);
  assert.equal(m.scores.dingle, 0);
  assert.equal(m.round, 1);
});

test('getRoundBanner returns expected round and sudden-death titles', () => {
  assert.equal(getRoundBanner(1, false), 'ROUND 1\nSMOOTH SAILING');
  assert.equal(getRoundBanner(2, false), 'ROUND 2\nROUGH WATERS');
  assert.equal(getRoundBanner(3, false), 'ROUND 3\nHURRICANE NSTORM');
  assert.equal(getRoundBanner(4, true), 'SUDDEN DEATH\nTIEBREAKER');
});

test('computeOscillation produces a triangle wave in [0, 1]', () => {
  assert.equal(computeOscillation(0), 0);
  assert.ok(Math.abs(computeOscillation(0.5) - 0.5) < 1e-9);
  assert.equal(computeOscillation(1), 1);
  assert.ok(Math.abs(computeOscillation(1.5) - 0.5) < 1e-9);
  assert.equal(computeOscillation(2), 0);
});

test('3-step arcade input flows from ROUND_INTRO -> ELF_ENTRANCE -> GRAB -> AIM -> POWER -> PHYSICS_SIMULATION', () => {
  const m = createMatchState();
  startMatch(m, '2p', 'dingle');
  assert.equal(m.state, STATES.ROUND_INTRO);
  assert.equal(m.activePlayer, 'santa'); // Dingle throws second (hammer)

  // Skip round intro
  handlePrimaryAction(m);
  assert.equal(m.state, STATES.ELF_ENTRANCE);
  assert.equal(m.elves.length, 1);
  assert.equal(m.elves[0].ownerId, 'santa');

  // Skip entrance to grab
  handlePrimaryAction(m);
  assert.equal(m.state, STATES.PLAYER_AIM_AND_LAUNCH);
  assert.equal(m.aimStep, AIM_STEPS.GRAB);

  // Step 1: Grab elf
  handlePrimaryAction(m);
  assert.equal(m.aimStep, AIM_STEPS.AIM);

  // Advance aim phase, then lock aim
  tickMatch(m, 0.4);
  handlePrimaryAction(m);
  assert.equal(m.aimStep, AIM_STEPS.POWER);

  // Advance power phase, then lock power & launch
  tickMatch(m, 0.5);
  const events = handlePrimaryAction(m);
  assert.equal(m.state, STATES.PHYSICS_SIMULATION);
  assert.ok(events.includes('launch'));
  assert.equal(m.throwsLeft.santa, 3);
});

test('a complete 3-round 2-Player match plays from start to GAME_OVER cleanly', () => {
  const m = createMatchState();
  startMatch(m, '2p', 'dingle');

  let safetyTicks = 0;
  let shotsFired = 0;

  while (m.state !== STATES.GAME_OVER && safetyTicks < 60000) {
    if (m.state === STATES.ROUND_INTRO) {
      handlePrimaryAction(m);
    } else if (m.state === STATES.ELF_ENTRANCE) {
      tickMatch(m, 0.6);
      tickMatch(m, 0.6); // let timer finish naturally
    } else if (m.state === STATES.PLAYER_AIM_AND_LAUNCH) {
      if (m.aimStep === AIM_STEPS.GRAB) {
        handlePrimaryAction(m);
      } else if (m.aimStep === AIM_STEPS.AIM) {
        // Aim dead center
        m.aimPhase = 0.5;
        handlePrimaryAction(m);
      } else if (m.aimStep === AIM_STEPS.POWER) {
        // Give Santa a scoring shot (0.65) and Dingle a slightly shorter shot (0.55) so there's no tie
        m.powerPhase = m.activePlayer === 'santa' ? 0.65 : 0.55;
        handlePrimaryAction(m);
        shotsFired += 1;
      }
    } else {
      tickMatch(m, FIXED_DT);
    }
    safetyTicks += 1;
  }

  assert.equal(m.state, STATES.GAME_OVER);
  assert.equal(shotsFired, 24, '3 rounds x 8 throws = 24 shots');
  assert.ok(m.scores.santa > 0, `Santa should have scored points, got ${m.scores.santa}`);
  assert.ok(m.winner === 'santa' || m.winner === 'dingle');
});

test('tied scores after Round 3 trigger a sudden-death tiebreaker round with 1 throw each', () => {
  const m = createMatchState();
  startMatch(m, '2p', 'dingle');

  // Fast-forward to end of Round 3 with tied scores and zero surviving elves
  m.round = 3;
  m.scores.santa = 400;
  m.scores.dingle = 400;
  m.throwsLeft.santa = 0;
  m.throwsLeft.dingle = 0;
  m.elves = [];
  m.state = STATES.TURN_RESOLUTION;
  m.stateTimer = 0.9;

  // Tick into ROUND_SCORING (0 elves) then advance into sudden death
  tickMatch(m, 0.1);
  assert.equal(m.state, STATES.ROUND_SCORING);

  for (let i = 0; i < 120 && m.state === STATES.ROUND_SCORING; i++) {
    tickMatch(m, FIXED_DT);
  }

  assert.equal(m.state, STATES.ROUND_INTRO);
  assert.equal(m.isSuddenDeath, true);
  assert.equal(m.throwsPerPlayer, 1);
  assert.equal(m.throwsLeft.santa, 1);
  assert.equal(m.throwsLeft.dingle, 1);
});

test('trailing player gets second-throw hammer advantage in Rounds 2 and 3', () => {
  const m = createMatchState();
  startMatch(m, '2p', 'dingle');

  // Finish Round 1 with Dingle leading -> Santa should get hammer (throw second) in Round 2
  m.round = 1;
  m.scores.santa = 100;
  m.scores.dingle = 300;
  m.throwsLeft.santa = 0;
  m.throwsLeft.dingle = 0;
  m.elves = [];
  m.state = STATES.ROUND_SCORING;
  m.scoringQueue = [];
  m.stateTimer = 1.5;

  tickMatch(m, 0.1);
  assert.equal(m.round, 2);
  assert.equal(m.roundSecondPlayer, 'santa');
  assert.equal(m.activePlayer, 'dingle'); // leader throws first
});

test('FSM handles natural ROUND_INTRO expiry, TURN_RESOLUTION skip, overboard/short shots, and tied-round hammer swap', () => {
  const m = createMatchState();
  // Primary action on TITLE_SCREEN is a safe no-op
  assert.deepEqual(handlePrimaryAction(m), []);
  assert.deepEqual(tickMatch(m, 0.1), []);

  startMatch(m, '2p', 'dingle');
  // Natural ROUND_INTRO expiry
  tickMatch(m, 2.5);
  assert.equal(m.state, STATES.ELF_ENTRANCE);

  // Advance to launch and fire a very short shot to the left (power = 0)
  handlePrimaryAction(m); // entrance -> grab
  handlePrimaryAction(m); // grab -> aim
  m.aimPhase = 0.1;
  handlePrimaryAction(m); // aim -> power
  m.powerPhase = 0;
  handlePrimaryAction(m); // launch
  while (m.state === STATES.PHYSICS_SIMULATION) tickMatch(m, FIXED_DT);
  assert.equal(m.state, STATES.TURN_RESOLUTION);
  assert.match(m.statusMessage, /Short shot/);

  // Skip TURN_RESOLUTION with primary action
  handlePrimaryAction(m);
  tickMatch(m, FIXED_DT);
  assert.equal(m.state, STATES.ELF_ENTRANCE);
  assert.equal(m.activePlayer, 'dingle');

  // Fire an overboard max-power shot straight down center into the shark
  handlePrimaryAction(m);
  handlePrimaryAction(m);
  m.aimPhase = 0.5;
  handlePrimaryAction(m);
  m.powerPhase = 1;
  handlePrimaryAction(m);
  let sawShark = false;
  while (m.state === STATES.PHYSICS_SIMULATION) {
    const ev = tickMatch(m, FIXED_DT);
    if (ev.includes('shark_out')) sawShark = true;
  }
  assert.equal(sawShark, true);
  assert.equal(m.statusMessage, 'Overboard!');

  // Test tied scores at end of Round 1 alternating hammer
  m.round = 1;
  m.scores.santa = 200;
  m.scores.dingle = 200;
  m.roundSecondPlayer = 'dingle';
  m.throwsLeft.santa = 0;
  m.throwsLeft.dingle = 0;
  m.elves = [];
  m.state = STATES.ROUND_SCORING;
  m.scoringQueue = [];
  m.stateTimer = 1.5;
  tickMatch(m, 0.1);
  assert.equal(m.round, 2);
  assert.equal(m.roundSecondPlayer, 'santa');

  // Test Santa leading at end of Round 2 giving Dingle the hammer in Round 3
  m.scores.santa = 500;
  m.scores.dingle = 200;
  m.elves = [];
  m.state = STATES.ROUND_SCORING;
  m.scoringQueue = [];
  m.stateTimer = 1.5;
  tickMatch(m, 0.1);
  assert.equal(m.round, 3);
  assert.equal(m.roundSecondPlayer, 'dingle');
});

test('Elf Flip coin toss animates seesaw and assigns Round 1 second-throw hammer to winner', () => {
  const m = createMatchState();
  startCoinToss(m, '1p');
  assert.equal(m.state, STATES.COIN_TOSS);
  assert.equal(m.coinToss.phase, 'choose');

  // Calling heads when rng < 0.5 lands heads -> Santa wins toss -> Santa gets hammer (throws second)
  chooseCoinTossCall(m, 'heads', () => 0.2);
  assert.equal(m.coinToss.phase, 'animating');
  assert.equal(m.coinToss.result, 'heads');
  assert.equal(m.coinToss.winner, 'santa');

  // Tick through 2.2s seesaw animation
  for (let i = 0; i < 140; i++) tickMatch(m, FIXED_DT);
  assert.equal(m.coinToss.phase, 'done');

  confirmCoinToss(m);
  assert.equal(m.state, STATES.ROUND_INTRO);
  assert.equal(m.roundSecondPlayer, 'santa');
  assert.equal(m.activePlayer, 'dingle'); // toss loser throws first

  // Now verify Dingle winning toss gives Dingle the hammer
  const m2 = createMatchState();
  startCoinToss(m2, '2p');
  chooseCoinTossCall(m2, 'heads', () => 0.8); // lands tails -> Dingle wins
  assert.equal(m2.coinToss.result, 'tails');
  assert.equal(m2.coinToss.winner, 'dingle');
  for (let i = 0; i < 140; i++) tickMatch(m2, FIXED_DT);
  handlePrimaryAction(m2); // Space/click confirms when done
  assert.equal(m2.state, STATES.ROUND_INTRO);
  assert.equal(m2.roundSecondPlayer, 'dingle');
  assert.equal(m2.activePlayer, 'santa');
});

test('multiplier elves spawn up to 1 per player per round (disabled in sudden death) and score up to 1200', () => {
  // Deterministic rng: < 0.6 spawns, < 0.7 gives 2x, >= 0.7 gives 3x
  const seq = [0.2, 0.5, 0.1, 0.3, 0.85, 0.9];
  let idx = 0;
  const plan = rollRoundMultipliers(false, () => seq[idx++ % seq.length]);
  assert.equal(plan.santa.multiplier, 2);
  assert.equal(plan.dingle.multiplier, 3);
  assert.ok(plan.santa.throwIndex >= 0 && plan.santa.throwIndex <= 3);
  assert.ok(plan.dingle.throwIndex >= 0 && plan.dingle.throwIndex <= 3);

  // Disabled in sudden death
  const sdPlan = rollRoundMultipliers(true, () => 0.1);
  assert.equal(sdPlan.santa, null);
  assert.equal(sdPlan.dingle, null);

  // Verify 3x yellow-briefs elf owned by Dingle on 400 edge awards 1200 to Dingle (not Santa)
  const m = createMatchState();
  startMatch(m, '2p', 'dingle');
  m.throwsLeft.santa = 0;
  m.throwsLeft.dingle = 0;
  m.elves = [
    {
      id: 1,
      ownerId: 'dingle',
      x: 150,
      y: 1185,
      vx: 0,
      vy: 0,
      status: 'on_deck',
      teetering: true,
      multiplier: 3,
      variant: 'standard',
      animTimer: 0,
      fallSide: 0,
      fallVx: 0,
      fallVy: 0,
      scoreAwarded: false,
      pose: 'teetering',
    },
  ];
  m.state = STATES.TURN_RESOLUTION;
  m.stateTimer = 0.9;
  tickMatch(m, 0.1); // enters ROUND_SCORING
  tickMatch(m, 0.1); // awards 400 * 3 = 1200 to dingle
  assert.equal(m.scores.dingle, 1200);
  assert.equal(m.scores.santa, 0);
});

test('1-Player mode runs AI Dingle animated aim/power turns and completes a full 3-round match', () => {
  const m = createMatchState();
  let rngTick = 0;
  const deterministicRng = () => {
    rngTick = (rngTick * 1664525 + 1013904223) >>> 0;
    return (rngTick % 10000) / 10000;
  };
  startMatch(m, '1p', 'dingle', deterministicRng);

  let ticks = 0;
  let aiLaunches = 0;
  let santaLaunches = 0;

  while (m.state !== STATES.GAME_OVER && ticks < 80000) {
    if (m.state === STATES.ROUND_INTRO) {
      handlePrimaryAction(m);
    } else if (m.state === STATES.ELF_ENTRANCE) {
      tickMatch(m, 0.6, deterministicRng);
      tickMatch(m, 0.6, deterministicRng);
    } else if (m.state === STATES.PLAYER_AIM_AND_LAUNCH) {
      if (m.activePlayer === 'dingle') {
        // Human action during AI turn must be ignored
        assert.deepEqual(handlePrimaryAction(m), []);
        const evs = tickMatch(m, FIXED_DT, deterministicRng);
        if (evs.includes('launch')) aiLaunches += 1;
      } else {
        if (m.aimStep === AIM_STEPS.GRAB) {
          handlePrimaryAction(m);
        } else if (m.aimStep === AIM_STEPS.AIM) {
          m.aimPhase = 0.5;
          handlePrimaryAction(m);
        } else {
          m.powerPhase = 0.68;
          handlePrimaryAction(m);
          santaLaunches += 1;
        }
      }
    } else {
      tickMatch(m, FIXED_DT, deterministicRng);
    }
    ticks += 1;
  }

  assert.equal(m.state, STATES.GAME_OVER);
  assert.ok(aiLaunches >= 12, `Expected >= 12 AI throws, got ${aiLaunches}`);
  assert.ok(santaLaunches >= 12, `Expected >= 12 Santa throws, got ${santaLaunches}`);
  assert.ok(m.winner === 'santa' || m.winner === 'dingle');
});


