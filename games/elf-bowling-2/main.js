// Fixed-timestep game loop (dt = 1/60s), input router, Iceberg mini-game hook,
// Coin Toss modal, AI Dingle pacing, and localStorage stats for Elf Bowling 2 (Phase 2).

import { FIXED_DT } from './physics.js';
import {
  STATES,
  AIM_STEPS,
  createMatchState,
  startCoinToss,
  chooseCoinTossCall,
  confirmCoinToss,
  isAiTurn,
  handlePrimaryAction,
  tickMatch,
} from './fsm.js';
import {
  createIcebergState,
  resetIcebergForRound,
  tickIceberg,
  handleIcebergClick,
  getIcebergBonusRecipient,
} from './iceberg.js';
import { loadStats, recordMatchResult } from './storage.js';
import { Renderer, CANVAS_W, CANVAS_H, HUD_RECTS } from './renderer.js';

const canvas = document.getElementById('game');
const renderer = new Renderer(canvas);
const match = createMatchState();
const iceberg = createIcebergState();

const titleOverlay = document.getElementById('title-overlay');
const coinTossBar = document.getElementById('cointoss-bar');
const coinTossChoose = document.getElementById('cointoss-choose');
const coinTossDone = document.getElementById('cointoss-done');
const gameOverOverlay = document.getElementById('gameover-overlay');
const rulesOverlay = document.getElementById('rules-overlay');

const btn1p = document.getElementById('btn-1p');
const btn2p = document.getElementById('btn-2p');
const btnRules = document.getElementById('btn-rules');
const btnCloseRules = document.getElementById('btn-close-rules');
const btnHeads = document.getElementById('btn-heads');
const btnTails = document.getElementById('btn-tails');
const btnCoinPlay = document.getElementById('btn-coin-play');
const btnRematch = document.getElementById('btn-rematch');
const btnTitle = document.getElementById('btn-title');
const actionBtn = document.getElementById('action');

const hudTurn = document.getElementById('hud-turn');
const hudRound = document.getElementById('hud-round');
const hudScore = document.getElementById('hud-score');
const hudBest = document.getElementById('hud-best');
const hudRecord = document.getElementById('hud-record');
const winnerTitle = document.getElementById('winner-title');
const winnerSummary = document.getElementById('winner-summary');
const winnerBadge = document.getElementById('winner-badge');

let stats = loadStats();
let lastResultRecorded = false;
let lastIsNewBest = false;
let lastTimestamp = 0;
let accumulator = 0;
let elapsedSec = 0;

function hitTestRect(x, y, rect) {
  return x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
}

function getCanvasCoords(ev) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((ev.clientX - rect.left) / rect.width) * CANVAS_W,
    y: ((ev.clientY - rect.top) / rect.height) * CANVAS_H,
  };
}

function syncUI() {
  const onTitle = match.state === STATES.TITLE_SCREEN;
  const onCoinToss = match.state === STATES.COIN_TOSS;
  const onGameOver = match.state === STATES.GAME_OVER;

  titleOverlay.hidden = !onTitle;
  gameOverOverlay.hidden = !onGameOver;

  // Coin toss bar sits unobtrusively at bottom so the seesaw animation stays fully visible
  coinTossBar.hidden = !onCoinToss || match.coinToss.phase === 'animating';
  coinTossChoose.hidden = !(onCoinToss && match.coinToss.phase === 'choose');
  coinTossDone.hidden = !(onCoinToss && match.coinToss.phase === 'done');

  hudBest.textContent = String(stats.bestScore);
  hudRecord.textContent = `${stats.wins}–${stats.losses}`;

  if (onGameOver) {
    winnerTitle.textContent =
      match.winner === 'santa'
        ? 'Santa Wins! — Father Christmas'
        : 'Dingle Wins! — Santa is Unemployed';
    winnerSummary.textContent = `Final Score — Santa ${match.scores.santa} : Dingle ${match.scores.dingle}`;
    if (match.mode === '1p' && lastIsNewBest) {
      winnerBadge.textContent = `★ New Personal Best: ${stats.bestScore}!`;
      winnerBadge.hidden = false;
    } else if (match.mode === '1p') {
      winnerBadge.textContent = `1P Record vs. Dingle: ${stats.wins}W – ${stats.losses}L`;
      winnerBadge.hidden = false;
    } else {
      winnerBadge.hidden = true;
    }
  }

  hudRound.textContent = match.isSuddenDeath ? 'SD' : `${match.round}/3`;
  hudScore.textContent = `${match.scores.santa} – ${match.scores.dingle}`;
  hudTurn.textContent = onTitle
    ? 'Ready'
    : onCoinToss
      ? 'Elf Flip'
      : onGameOver
        ? 'Game Over'
        : isAiTurn(match)
          ? 'Dingle (AI)'
          : match.activePlayer === 'santa'
            ? 'Santa'
            : 'Dingle';

  if (onTitle) {
    actionBtn.textContent = 'Start 1-Player Match';
    actionBtn.disabled = false;
  } else if (onCoinToss) {
    if (match.coinToss.phase === 'done') {
      actionBtn.textContent = 'Play Round 1';
      actionBtn.disabled = false;
    } else {
      actionBtn.textContent =
        match.coinToss.phase === 'choose' ? 'Choose Heads or Tails' : 'Flipping Elf…';
      actionBtn.disabled = true;
    }
  } else if (onGameOver) {
    actionBtn.textContent = 'Play Again';
    actionBtn.disabled = false;
  } else if (match.state === STATES.PLAYER_AIM_AND_LAUNCH) {
    if (isAiTurn(match)) {
      actionBtn.disabled = true;
      actionBtn.textContent = 'Dingle AI Aiming…';
    } else {
      actionBtn.disabled = false;
      if (match.aimStep === AIM_STEPS.GRAB) {
        actionBtn.textContent = `Grab ${match.activePlayer === 'santa' ? "Santa's" : "Dingle's"} Elf`;
      } else if (match.aimStep === AIM_STEPS.AIM) {
        actionBtn.textContent = 'Lock Aim';
      } else {
        actionBtn.textContent = 'Launch Elf!';
      }
    }
  } else if (match.state === STATES.ROUND_INTRO) {
    actionBtn.disabled = false;
    actionBtn.textContent = 'Continue';
  } else if (match.state === STATES.ELF_ENTRANCE) {
    actionBtn.disabled = isAiTurn(match);
    actionBtn.textContent = isAiTurn(match) ? 'Dingle Entering…' : 'Continue';
  } else {
    actionBtn.disabled = true;
    actionBtn.textContent =
      match.state === STATES.ROUND_SCORING ? 'Scoring Round…' : 'Sliding…';
  }
}

function handleEvents(events) {
  for (const ev of events) {
    if (ev === 'new_round') {
      resetIcebergForRound(iceberg);
    } else if (ev === 'shark_out') {
      const active = match.elves.find((e) => e.id === match.activeElfId);
      if (active) renderer.spawnSplash(active.x, 1200, match.camY);
    } else if (ev === 'game_over' && !lastResultRecorded) {
      lastResultRecorded = true;
      const saved = recordMatchResult({
        mode: match.mode,
        santaScore: match.scores.santa,
        winner: match.winner,
      });
      stats = { bestScore: saved.bestScore, wins: saved.wins, losses: saved.losses };
      lastIsNewBest = saved.isNewBest;
    }
  }
}

function beginMode(mode) {
  rulesOverlay.hidden = true;
  lastResultRecorded = false;
  lastIsNewBest = false;
  resetIcebergForRound(iceberg);
  startCoinToss(match, mode);
  syncUI();
}

function returnToTitle() {
  rulesOverlay.hidden = true;
  match.state = STATES.TITLE_SCREEN;
  match.elves = [];
  match.camY = 0;
  resetIcebergForRound(iceberg);
  syncUI();
}

function triggerPrimaryAction() {
  if (!rulesOverlay.hidden) return;
  if (match.state === STATES.TITLE_SCREEN) {
    beginMode('1p');
    return;
  }
  if (match.state === STATES.GAME_OVER) {
    beginMode(match.mode);
    return;
  }
  const events = handlePrimaryAction(match);
  handleEvents(events);
  syncUI();
}

canvas.addEventListener('pointerdown', (ev) => {
  ev.preventDefault();
  if (!rulesOverlay.hidden) return;
  if (match.state === STATES.TITLE_SCREEN || match.state === STATES.GAME_OVER) return;

  const { x, y } = getCanvasCoords(ev);

  if (match.state === STATES.COIN_TOSS) {
    if (match.coinToss.phase === 'done') {
      confirmCoinToss(match);
      resetIcebergForRound(iceberg);
      syncUI();
    }
    return;
  }

  // 1. Top-right HUD control pod buttons
  if (hitTestRect(x, y, HUD_RECTS.quitBtn)) {
    returnToTitle();
    return;
  }
  if (hitTestRect(x, y, HUD_RECTS.helpBtn)) {
    rulesOverlay.hidden = false;
    return;
  }
  if (hitTestRect(x, y, HUD_RECTS.soundBtn)) {
    renderer.soundMuted = !renderer.soundMuted;
    return;
  }

  // 2. Iceberg Bonus Mini-Game hitboxes (checked BEFORE deck launch so clicks never misfire a shot!)
  const bonusRecipient = getIcebergBonusRecipient(match);
  if (bonusRecipient) {
    const iceHit = handleIcebergClick(iceberg, x, y);
    if (iceHit.hit) {
      if (iceHit.points > 0) {
        match.scores[bonusRecipient] += iceHit.points;
      }
      syncUI();
      return;
    }
  }

  // 3. Deck launch action (ignored automatically during AI Dingle's turn)
  triggerPrimaryAction();
});

window.addEventListener('keydown', (ev) => {
  if (ev.code === 'Space') {
    ev.preventDefault();
    triggerPrimaryAction();
  } else if (ev.code === 'Escape' && !rulesOverlay.hidden) {
    rulesOverlay.hidden = true;
  }
});

btn1p.addEventListener('click', () => beginMode('1p'));
btn2p.addEventListener('click', () => beginMode('2p'));
btnRules.addEventListener('click', () => {
  rulesOverlay.hidden = false;
});
btnCloseRules.addEventListener('click', () => {
  rulesOverlay.hidden = true;
});
btnHeads.addEventListener('click', () => {
  chooseCoinTossCall(match, 'heads');
  syncUI();
});
btnTails.addEventListener('click', () => {
  chooseCoinTossCall(match, 'tails');
  syncUI();
});
btnCoinPlay.addEventListener('click', () => {
  confirmCoinToss(match);
  resetIcebergForRound(iceberg);
  syncUI();
});
btnRematch.addEventListener('click', () => beginMode(match.mode));
btnTitle.addEventListener('click', returnToTitle);
actionBtn.addEventListener('click', triggerPrimaryAction);

function frame(timestamp) {
  if (!lastTimestamp) lastTimestamp = timestamp;
  const frameDt = Math.min(0.05, (timestamp - lastTimestamp) / 1000);
  lastTimestamp = timestamp;
  elapsedSec += frameDt;

  if (rulesOverlay.hidden) {
    accumulator += frameDt;
    while (accumulator >= FIXED_DT) {
      const events = tickMatch(match, FIXED_DT);
      handleEvents(events);
      if (match.state !== STATES.TITLE_SCREEN && match.state !== STATES.COIN_TOSS) {
        tickIceberg(iceberg, FIXED_DT);
      }
      renderer.updateEffects(match, FIXED_DT);
      accumulator -= FIXED_DT;
    }
    syncUI();
  }

  renderer.render(match, elapsedSec, iceberg);
  requestAnimationFrame(frame);
}

// Expose read-only hook for automated browser verification
window.__EB2__ = {
  match,
  iceberg,
  renderer,
  getStats: () => stats,
  beginMode,
  triggerPrimaryAction,
};

syncUI();
requestAnimationFrame(frame);
