// Pure Finite State Machine and match controller for Elves in Paradise: Elf Bowling 2.
// Drives Title -> Coin Toss -> Round Intro -> Elf Entrance -> Aim & Launch (Human or AI)
// -> Physics -> Resolution -> Scoring -> Game Over.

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
import { planDingleShot } from './ai.js';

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

export const COIN_TOSS_DURATION = 2.2;
export const ROUND_INTRO_DURATION = 2.0;
export const ELF_ENTRANCE_DURATION = 1.1;
export const TURN_RESOLUTION_DURATION = 0.85;
export const SCORING_ELF_DURATION = 1.0;
export const SCORING_EMPTY_DURATION = 1.4;
export const AIM_SWEEP_SPEED = 0.95;   // half-cycles per second
export const POWER_SWEEP_SPEED = 1.25; // half-cycles per second
export const AI_AIM_DURATION = 0.6;
export const AI_POWER_DURATION = 0.6;

export const MULTIPLIER_SIGNS = {
  2: 'Double Points, Baby!',
  3: 'Triple Points, Daddy-O',
};

export function otherPlayer(player) {
  return player === 'santa' ? 'dingle' : 'santa';
}

export function isAiTurn(match) {
  return match.mode === '1p' && match.activePlayer === 'dingle';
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

export function rollRoundMultipliers(isSuddenDeath, rng = Math.random) {
  if (isSuddenDeath) {
    return { santa: null, dingle: null };
  }
  const plan = { santa: null, dingle: null };
  for (const player of ['santa', 'dingle']) {
    if (rng() < 0.6) {
      const multiplier = rng() < 0.7 ? 2 : 3;
      const throwIndex = Math.floor(rng() * 4) % 4;
      plan[player] = { multiplier, throwIndex };
    }
  }
  return plan;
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
    throwsTaken: { santa: 0, dingle: 0 },
    roundMultipliers: { santa: null, dingle: null },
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
    aiPlan: null,
    aiStepTimer: 0,
    coinToss: {
      phase: 'choose', // 'choose' | 'animating' | 'done'
      call: null,      // 'heads' | 'tails'
      result: null,    // 'heads' | 'tails'
      winner: null,    // 'santa' | 'dingle'
      timer: 0,
    },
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

function setupRound(match, round, secondPlayer, isSuddenDeath, rng = Math.random) {
  match.round = round;
  match.isSuddenDeath = isSuddenDeath;
  match.throwsPerPlayer = isSuddenDeath ? 1 : 4;
  match.throwsLeft = {
    santa: match.throwsPerPlayer,
    dingle: match.throwsPerPlayer,
  };
  match.throwsTaken = { santa: 0, dingle: 0 };
  match.roundMultipliers = rollRoundMultipliers(isSuddenDeath, rng);
  match.roundSecondPlayer = secondPlayer;
  match.activePlayer = otherPlayer(secondPlayer);
  match.elves = [];
  match.activeElfId = null;
  match.aiPlan = null;
  match.aiStepTimer = 0;
  match.camY = 0;
  match.state = STATES.ROUND_INTRO;
  match.stateTimer = 0;
  match.bannerText = getRoundBanner(round, isSuddenDeath);
  match.statusMessage = `${match.activePlayer === 'santa' ? 'Santa' : 'Dingle'} throws first!`;
}

export function startCoinToss(match, mode = '1p') {
  match.mode = mode;
  match.scores = { santa: 0, dingle: 0 };
  match.nextElfId = 1;
  match.stormTime = 0;
  match.winner = null;
  match.collisions = [];
  match.elves = [];
  match.activeElfId = null;
  match.camY = 0;
  match.state = STATES.COIN_TOSS;
  match.stateTimer = 0;
  match.bannerText = 'ELF FLIP COIN TOSS';
  match.statusMessage = 'Call Heads or Tails for the last-throw hammer!';
  match.coinToss = {
    phase: 'choose',
    call: null,
    result: null,
    winner: null,
    timer: 0,
  };
  return match;
}

export function chooseCoinTossCall(match, call, rng = Math.random) {
  if (match.state !== STATES.COIN_TOSS || match.coinToss.phase !== 'choose') return match;
  const cleanCall = call === 'tails' ? 'tails' : 'heads';
  const result = rng() < 0.5 ? 'heads' : 'tails';
  const winner = result === cleanCall ? 'santa' : 'dingle';
  match.coinToss = {
    phase: 'animating',
    call: cleanCall,
    result,
    winner,
    timer: 0,
  };
  return match;
}

export function confirmCoinToss(match, rng = Math.random) {
  if (match.state !== STATES.COIN_TOSS || match.coinToss.phase !== 'done') return match;
  return startMatch(match, match.mode, match.coinToss.winner, rng);
}

export function startMatch(match, mode = '2p', round1SecondPlayer = 'dingle', rng = Math.random) {
  match.mode = mode;
  match.scores = { santa: 0, dingle: 0 };
  match.nextElfId = 1;
  match.stormTime = 0;
  match.winner = null;
  match.collisions = [];
  setupRound(match, 1, round1SecondPlayer, false, rng);
  return match;
}

function beginElfEntrance(match) {
  const player = match.activePlayer;
  const multSlot = match.roundMultipliers[player];
  const throwIdx = match.throwsTaken[player];
  const multiplier = multSlot && multSlot.throwIndex === throwIdx ? multSlot.multiplier : 1;

  const elf = createElf({
    id: match.nextElfId++,
    ownerId: player,
    x: LAUNCH_X,
    y: LAUNCH_Y,
    multiplier,
  });
  match.elves.push(elf);
  match.activeElfId = elf.id;
  match.camY = 0;
  match.state = STATES.ELF_ENTRANCE;
  match.stateTimer = 0;
  match.bannerText = '';
  if (multiplier > 1) {
    match.statusMessage = `${MULTIPLIER_SIGNS[multiplier]} (${multiplier}x ${player === 'santa' ? 'Santa' : 'Dingle'})`;
  } else if (isAiTurn(match)) {
    match.statusMessage = 'Dingle is stepping up…';
  } else {
    match.statusMessage = `${player === 'santa' ? 'Santa' : 'Dingle'}'s turn — click elf or press Space`;
  }
}

function enterAimAndLaunch(match, rng = Math.random) {
  match.state = STATES.PLAYER_AIM_AND_LAUNCH;
  match.aimPhase = 0.5;
  match.powerPhase = 0;
  match.lockedAim = 0;
  match.lockedPower = 0;
  match.stateTimer = 0;
  match.camY = 0;

  if (isAiTurn(match)) {
    const activeElf = match.elves.find((e) => e.id === match.activeElfId);
    if (activeElf) activeElf.pose = 'launch_ready';
    match.aimStep = AIM_STEPS.AIM;
    match.aiPlan = planDingleShot({
      elves: match.elves.filter((e) => e.id !== match.activeElfId),
      round: match.round,
      stormTime: match.stormTime + AI_AIM_DURATION + AI_POWER_DURATION,
      rng,
    });
    match.aiStepTimer = 0;
    match.statusMessage =
      match.aiPlan.strategy === 'knockback'
        ? 'Dingle is lining up a knockback shot!'
        : 'Dingle is aiming…';
  } else {
    match.aimStep = AIM_STEPS.GRAB;
    match.aiPlan = null;
    match.aiStepTimer = 0;
  }
}

function executeLaunch(match, aimNorm, powerNorm, events) {
  const activeElf = match.elves.find((e) => e.id === match.activeElfId);
  match.lockedAim = aimNorm;
  match.lockedPower = powerNorm;
  if (activeElf) {
    launchElf(activeElf, aimNorm, powerNorm);
  }
  match.throwsLeft[match.activePlayer] = Math.max(0, match.throwsLeft[match.activePlayer] - 1);
  match.throwsTaken[match.activePlayer] += 1;
  match.state = STATES.PHYSICS_SIMULATION;
  match.stateTimer = 0;
  match.aiPlan = null;
  events.push('launch');
}

function enterRoundScoring(match) {
  match.state = STATES.ROUND_SCORING;
  match.stateTimer = 0;
  match.scoringSubTimer = 0;
  match.scoringIndex = 0;
  match.scoringElfId = null;
  match.bannerText = 'THE ROUND IS COMPLETE — NOW SCORING';

  match.scoringQueue = match.elves
    .filter((e) => e.status === 'on_deck' && getZonePoints(e.y) > 0)
    .sort((a, b) => a.y - b.y);

  match.camY = 450;
}

function finishRoundAndAdvance(match, events, rng = Math.random) {
  if (match.round < 3) {
    let nextSecond;
    if (match.scores.santa < match.scores.dingle) {
      nextSecond = 'santa';
    } else if (match.scores.dingle < match.scores.santa) {
      nextSecond = 'dingle';
    } else {
      nextSecond = otherPlayer(match.roundSecondPlayer);
    }
    setupRound(match, match.round + 1, nextSecond, false, rng);
    events.push('new_round');
    return;
  }

  if (match.scores.santa === match.scores.dingle) {
    setupRound(match, match.round + 1, otherPlayer(match.roundSecondPlayer), true, rng);
    events.push('new_round');
    return;
  }

  match.winner = match.scores.santa > match.scores.dingle ? 'santa' : 'dingle';
  match.state = STATES.GAME_OVER;
  match.stateTimer = 0;
  match.bannerText = 'GAME OVER';
  match.statusMessage =
    match.winner === 'santa' ? 'Santa is Father Christmas!' : 'Dingle takes the wreath!';
  events.push('game_over');
}

export function handlePrimaryAction(match, rng = Math.random) {
  const events = [];

  if (match.state === STATES.COIN_TOSS) {
    if (match.coinToss.phase === 'done') {
      confirmCoinToss(match, rng);
      events.push('new_round');
    }
    return events;
  }

  if (match.state === STATES.ROUND_INTRO) {
    beginElfEntrance(match);
    events.push('elevator');
    return events;
  }

  if (match.state === STATES.ELF_ENTRANCE) {
    if (!isAiTurn(match)) {
      enterAimAndLaunch(match, rng);
    }
    return events;
  }

  if (match.state === STATES.PLAYER_AIM_AND_LAUNCH) {
    if (isAiTurn(match)) return events;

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
      executeLaunch(match, match.lockedAim, computeOscillation(match.powerPhase), events);
    }
    return events;
  }

  if (match.state === STATES.TURN_RESOLUTION) {
    match.stateTimer = TURN_RESOLUTION_DURATION;
    return events;
  }

  return events;
}

export function tickMatch(match, dt, rng = Math.random) {
  const events = [];
  match.stormTime += dt;
  match.collisions = [];

  if (match.state === STATES.COIN_TOSS) {
    if (match.coinToss.phase === 'animating') {
      match.coinToss.timer += dt;
      if (match.coinToss.timer >= COIN_TOSS_DURATION) {
        match.coinToss.timer = COIN_TOSS_DURATION;
        match.coinToss.phase = 'done';
        const winLabel = match.coinToss.winner === 'santa' ? 'Santa' : 'Dingle';
        match.statusMessage = `${match.coinToss.result.toUpperCase()}! ${winLabel} gets the second-throw hammer!`;
        events.push('coin_toss_done');
      }
    }
    return events;
  }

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
      enterAimAndLaunch(match, rng);
    }
    return events;
  }

  if (match.state === STATES.PLAYER_AIM_AND_LAUNCH) {
    if (isAiTurn(match) && match.aiPlan) {
      match.aiStepTimer += dt;
      if (match.aimStep === AIM_STEPS.AIM) {
        const t = clamp(match.aiStepTimer / AI_AIM_DURATION, 0, 1);
        const targetPhase = (match.aiPlan.aimNorm + 1) * 0.5;
        match.aimPhase = 0.5 + (targetPhase - 0.5) * t;
        if (t >= 1) {
          match.lockedAim = match.aiPlan.aimNorm;
          match.aimStep = AIM_STEPS.POWER;
          match.aiStepTimer = 0;
          match.powerPhase = 0;
          events.push('lock_aim');
        }
      } else {
        const t = clamp(match.aiStepTimer / AI_POWER_DURATION, 0, 1);
        match.powerPhase = match.aiPlan.powerNorm * t;
        if (t >= 1) {
          executeLaunch(match, match.aiPlan.aimNorm, match.aiPlan.powerNorm, events);
        }
      }
      return events;
    }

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
        const multLabel = activeElf.multiplier > 1 ? ` (${activeElf.multiplier}x!)` : '';
        match.statusMessage =
          pts > 0 ? `Landed in the ${pts} zone!${multLabel}` : 'Short shot — blocker on deck!';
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
        finishRoundAndAdvance(match, events, rng);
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
      const multTag = current.multiplier > 1 ? ` (${current.multiplier}x!)` : '';
      match.statusMessage = `${current.ownerId === 'santa' ? 'Santa' : 'Dingle'} +${pts} pts${multTag}`;
      events.push('score_tick');
    }

    match.scoringSubTimer += dt;
    if (match.scoringSubTimer >= SCORING_ELF_DURATION) {
      match.scoringSubTimer = 0;
      match.scoringIndex += 1;
      if (match.scoringIndex >= match.scoringQueue.length) {
        finishRoundAndAdvance(match, events, rng);
      }
    }
    return events;
  }

  return events;
}
