// Pure Finite State Machine and match controller for Elves in Paradise: Elf Bowling 2.
// Drives Title -> Round Intro -> Elf Entrance -> Aim & Launch -> Physics -> Resolution -> Scoring -> Game Over.

import {
  LAUNCH_X,
  LAUNCH_Y,
  createElf,
  launchElf,
  stepPhysics,
  getZonePoints,
  computeCameraY,
  clamp,
} from './physics.js';

export const STATES = {
  TITLE_SCREEN: 'TITLE_SCREEN',
  COIN_TOSS: 'COIN_TOSS',
  ROUND_INTRO: 'ROUND_INTRO',
  ELF_ENTRANCE: 'ELF_ENTRANCE',
  PLAYER_AIM_AND_LAUNCH: 'PLAYER_AIM_AND_LAUNCH',
  PHYSICS_SIMULATION: 'PHYSICS_SIMULATION',
  TURN_RESOLUTION: 'TURN_RESOLUTION',
  ROUND_SCORING: 'ROUND_SCORING',
  GAME_OVER: 'GAME_OVER',
};

export const AIM_STEPS = {
  GRAB: 'GRAB',
  AIM: 'AIM',
  POWER: 'POWER',
};

export const ROUND_INTRO_DURATION = 2.0;
export const ELF_ENTRANCE_DURATION = 1.1;
export const TURN_RESOLUTION_DURATION = 0.85;
export const SCORING_ELF_DURATION = 1.0;
export const SCORING_EMPTY_DURATION = 1.4;
export const AIM_SWEEP_SPEED = 0.95;   // half-cycles per second
export const POWER_SWEEP_SPEED = 1.25; // half-cycles per second

export function otherPlayer(player) {
  return player === 'santa' ? 'dingle' : 'santa';
}

export function getRoundBanner(round, isSuddenDeath = false) {
  if (isSuddenDeath) return 'SUDDEN DEATH\nTIEBREAKER';
  if (round === 1) return 'ROUND 1\nSMOOTH SAILING';
  if (round === 2) return 'ROUND 2\nROUGH WATERS';
  return 'ROUND 3\nHURRICANE NSTORM';
}

export function computeOscillation(phase) {
  const mod = ((phase % 2) + 2) % 2;
  return mod <= 1 ? mod : 2 - mod;
}

export function createMatchState() {
  return {
    mode: '2p',
    state: STATES.TITLE_SCREEN,
    round: 1,
    isSuddenDeath: false,
    throwsPerPlayer: 4,
    scores: { santa: 0, dingle: 0 },
    throwsLeft: { santa: 4, dingle: 4 },
    roundSecondPlayer: 'dingle',
    activePlayer: 'santa',
    elves: [],
    activeElfId: null,
    nextElfId: 1,
    stormTime: 0,
    aimStep: AIM_STEPS.GRAB,
    aimPhase: 0.5,
    powerPhase: 0,
    lockedAim: 0,
    lockedPower: 0,
    stateTimer: 0,
    camY: 0,
    scoringQueue: [],
    scoringIndex: 0,
    scoringSubTimer: 0,
    scoringElfId: null,
    bannerText: '',
    statusMessage: '',
    collisions: [],
    winner: null,
  };
}

function setupRound(match, round, secondPlayer, isSuddenDeath) {
  match.round = round;
  match.isSuddenDeath = isSuddenDeath;
  match.throwsPerPlayer = isSuddenDeath ? 1 : 4;
  match.throwsLeft = {
    santa: match.throwsPerPlayer,
    dingle: match.throwsPerPlayer,
  };
  match.roundSecondPlayer = secondPlayer;
  match.activePlayer = otherPlayer(secondPlayer);
  match.elves = [];
  match.activeElfId = null;
  match.camY = 0;
  match.state = STATES.ROUND_INTRO;
  match.stateTimer = 0;
  match.bannerText = getRoundBanner(round, isSuddenDeath);
  match.statusMessage = `${match.activePlayer === 'santa' ? 'Santa' : 'Dingle'} throws first!`;
}

export function startMatch(match, mode = '2p', round1SecondPlayer = 'dingle') {
  match.mode = mode;
  match.scores = { santa: 0, dingle: 0 };
  match.nextElfId = 1;
  match.stormTime = 0;
  match.winner = null;
  match.collisions = [];
  setupRound(match, 1, round1SecondPlayer, false);
  return match;
}

function beginElfEntrance(match) {
  const elf = createElf({
    id: match.nextElfId++,
    ownerId: match.activePlayer,
    x: LAUNCH_X,
    y: LAUNCH_Y,
  });
  match.elves.push(elf);
  match.activeElfId = elf.id;
  match.camY = 0;
  match.state = STATES.ELF_ENTRANCE;
  match.stateTimer = 0;
  match.bannerText = '';
  match.statusMessage = `${match.activePlayer === 'santa' ? 'Santa' : 'Dingle'}'s turn — click elf or press Space`;
}

function enterAimAndLaunch(match) {
  match.state = STATES.PLAYER_AIM_AND_LAUNCH;
  match.aimStep = AIM_STEPS.GRAB;
  match.aimPhase = 0.5;
  match.powerPhase = 0;
  match.lockedAim = 0;
  match.lockedPower = 0;
  match.stateTimer = 0;
  match.camY = 0;
}

function enterRoundScoring(match) {
  match.state = STATES.ROUND_SCORING;
  match.stateTimer = 0;
  match.scoringSubTimer = 0;
  match.scoringIndex = 0;
  match.scoringElfId = null;
  match.bannerText = 'THE ROUND IS COMPLETE — NOW SCORING';

  // Sort surviving on-deck elves from 100-zone toward 400-edge so camera pans cleanly
  match.scoringQueue = match.elves
    .filter((e) => e.status === 'on_deck' && getZonePoints(e.y) > 0)
    .sort((a, b) => a.y - b.y);

  match.camY = 450;
}

function finishRoundAndAdvance(match, events) {
  if (match.round < 3) {
    let nextSecond;
    if (match.scores.santa < match.scores.dingle) {
      nextSecond = 'santa';
    } else if (match.scores.dingle < match.scores.santa) {
      nextSecond = 'dingle';
    } else {
      nextSecond = otherPlayer(match.roundSecondPlayer);
    }
    setupRound(match, match.round + 1, nextSecond, false);
    return;
  }

  // Round 3 or Sudden Death complete: check for tie
  if (match.scores.santa === match.scores.dingle) {
    setupRound(match, match.round + 1, otherPlayer(match.roundSecondPlayer), true);
    return;
  }

  match.winner = match.scores.santa > match.scores.dingle ? 'santa' : 'dingle';
  match.state = STATES.GAME_OVER;
  match.stateTimer = 0;
  match.bannerText = 'GAME OVER';
  match.statusMessage = match.winner === 'santa' ? 'Santa is Father Christmas!' : 'Dingle takes the wreath!';
  events.push('game_over');
}

export function handlePrimaryAction(match) {
  const events = [];

  if (match.state === STATES.ROUND_INTRO) {
    beginElfEntrance(match);
    events.push('elevator');
    return events;
  }

  if (match.state === STATES.ELF_ENTRANCE) {
    enterAimAndLaunch(match);
    return events;
  }

  if (match.state === STATES.PLAYER_AIM_AND_LAUNCH) {
    const activeElf = match.elves.find((e) => e.id === match.activeElfId);
    if (match.aimStep === AIM_STEPS.GRAB) {
      match.aimStep = AIM_STEPS.AIM;
      match.aimPhase = 0;
      if (activeElf) activeElf.pose = 'launch_ready';
      events.push('grab');
    } else if (match.aimStep === AIM_STEPS.AIM) {
      match.lockedAim = computeOscillation(match.aimPhase) * 2 - 1;
      match.aimStep = AIM_STEPS.POWER;
      match.powerPhase = 0;
      events.push('lock_aim');
    } else {
      match.lockedPower = computeOscillation(match.powerPhase);
      if (activeElf) {
        launchElf(activeElf, match.lockedAim, match.lockedPower);
      }
      match.throwsLeft[match.activePlayer] = Math.max(0, match.throwsLeft[match.activePlayer] - 1);
      match.state = STATES.PHYSICS_SIMULATION;
      match.stateTimer = 0;
      events.push('launch');
    }
    return events;
  }

  if (match.state === STATES.TURN_RESOLUTION) {
    match.stateTimer = TURN_RESOLUTION_DURATION;
    return events;
  }

  return events;
}

export function tickMatch(match, dt) {
  const events = [];
  match.stormTime += dt;
  match.collisions = [];

  if (match.state === STATES.ROUND_INTRO) {
    match.stateTimer += dt;
    if (match.stateTimer >= ROUND_INTRO_DURATION) {
      beginElfEntrance(match);
      events.push('elevator');
    }
    return events;
  }

  if (match.state === STATES.ELF_ENTRANCE) {
    match.stateTimer += dt;
    if (match.stateTimer >= ELF_ENTRANCE_DURATION) {
      enterAimAndLaunch(match);
    }
    return events;
  }

  if (match.state === STATES.PLAYER_AIM_AND_LAUNCH) {
    if (match.aimStep === AIM_STEPS.AIM) {
      match.aimPhase += dt * AIM_SWEEP_SPEED;
    } else if (match.aimStep === AIM_STEPS.POWER) {
      match.powerPhase += dt * POWER_SWEEP_SPEED;
    }
    return events;
  }

  if (match.state === STATES.PHYSICS_SIMULATION) {
    match.stateTimer += dt;
    const result = stepPhysics(match.elves, {
      round: match.round,
      stormTime: match.stormTime,
      dt,
    });
    match.collisions = result.collisions;

    if (result.collisions.length > 0) events.push('collision');
    for (const ev of result.events) {
      events.push(ev.type);
    }

    match.camY = computeCameraY(match.elves, match.activeElfId, match.camY, dt);

    if (result.allStopped && !result.anyAnimating) {
      const activeElf = match.elves.find((e) => e.id === match.activeElfId);
      const pts = activeElf && activeElf.status === 'on_deck' ? getZonePoints(activeElf.y) : 0;
      if (activeElf && activeElf.status === 'on_deck') {
        match.statusMessage = pts > 0 ? `Landed in the ${pts} zone!` : 'Short shot — blocker on deck!';
      } else {
        match.statusMessage = 'Overboard!';
      }
      match.state = STATES.TURN_RESOLUTION;
      match.stateTimer = 0;
    }
    return events;
  }

  if (match.state === STATES.TURN_RESOLUTION) {
    match.stateTimer += dt;
    if (match.stateTimer >= TURN_RESOLUTION_DURATION) {
      const next = otherPlayer(match.activePlayer);
      if (match.throwsLeft[next] > 0) {
        match.activePlayer = next;
        beginElfEntrance(match);
        events.push('elevator');
      } else if (match.throwsLeft[match.activePlayer] > 0) {
        beginElfEntrance(match);
        events.push('elevator');
      } else {
        enterRoundScoring(match);
        events.push('round_complete');
      }
    }
    return events;
  }

  if (match.state === STATES.ROUND_SCORING) {
    match.stateTimer += dt;
    if (match.scoringQueue.length === 0) {
      match.camY = clamp(match.camY + dt * 240, 450, 820);
      if (match.stateTimer >= SCORING_EMPTY_DURATION) {
        finishRoundAndAdvance(match, events);
      }
      return events;
    }

    const current = match.scoringQueue[match.scoringIndex];
    const targetCam = clamp(current.y - 260, 450, 820);
    match.camY += (targetCam - match.camY) * Math.min(1, dt * 6);

    if (!current.scoreAwarded) {
      const pts = getZonePoints(current.y) * (current.multiplier || 1);
      match.scores[current.ownerId] += pts;
      current.scoreAwarded = true;
      match.scoringElfId = current.id;
      match.statusMessage = `${current.ownerId === 'santa' ? 'Santa' : 'Dingle'} +${pts} pts!`;
      events.push('score_tick');
    }

    match.scoringSubTimer += dt;
    if (match.scoringSubTimer >= SCORING_ELF_DURATION) {
      match.scoringSubTimer = 0;
      match.scoringIndex += 1;
      if (match.scoringIndex >= match.scoringQueue.length) {
        finishRoundAndAdvance(match, events);
      }
    }
    return events;
  }

  return events;
}
