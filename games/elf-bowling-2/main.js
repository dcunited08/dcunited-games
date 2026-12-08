// Fixed-timestep game loop (dt = 1/60s), input router, and UI overlay controller
// for Elves in Paradise: Elf Bowling 2 (Phase 1: Core Physics & 2-Player Hot-Seat Loop).

import { FIXED_DT } from './physics.js';
import {
  STATES,
  AIM_STEPS,
  createMatchState,
  startMatch,
  handlePrimaryAction,
  tickMatch,
} from './fsm.js';
import { Renderer, CANVAS_W, CANVAS_H, HUD_RECTS } from './renderer.js';

const canvas = document.getElementById('game');
const renderer = new Renderer(canvas);
const match = createMatchState();

const titleOverlay = document.getElementById('title-overlay');
const gameOverOverlay = document.getElementById('gameover-overlay');
const rulesOverlay = document.getElementById('rules-overlay');
const btn2p = document.getElementById('btn-2p');
const btn1p = document.getElementById('btn-1p');
const btnRules = document.getElementById('btn-rules');
const btnCloseRules = document.getElementById('btn-close-rules');
const btnRematch = document.getElementById('btn-rematch');
const btnTitle = document.getElementById('btn-title');
const actionBtn = document.getElementById('action');
const hudTurn = document.getElementById('hud-turn');
const hudRound = document.getElementById('hud-round');
const hudScore = document.getElementById('hud-score');
const winnerTitle = document.getElementById('winner-title');
const winnerSummary = document.getElementById('winner-summary');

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
  const onGameOver = match.state === STATES.GAME_OVER;

  titleOverlay.hidden = !onTitle;
  gameOverOverlay.hidden = !onGameOver;

  if (onGameOver) {
    winnerTitle.textContent =
      match.winner === 'santa' ? 'Santa Wins! (Father Christmas)' : 'Dingle Wins! (Father Christmas)';
    winnerSummary.textContent = `Final Score — Santa ${match.scores.santa} : Dingle ${match.scores.dingle}`;
  }

  hudRound.textContent = match.isSuddenDeath ? 'SD' : `${match.round}/3`;
  hudScore.textContent = `${match.scores.santa} – ${match.scores.dingle}`;
  hudTurn.textContent = onTitle
    ? 'Ready'
    : onGameOver
      ? 'Game Over'
      : match.activePlayer === 'santa'
        ? 'Santa'
        : 'Dingle';

  if (onTitle) {
    actionBtn.textContent = 'Start 2-Player Match';
    actionBtn.disabled = false;
  } else if (onGameOver) {
    actionBtn.textContent = 'Play Again';
    actionBtn.disabled = false;
  } else if (match.state === STATES.PLAYER_AIM_AND_LAUNCH) {
    actionBtn.disabled = false;
    if (match.aimStep === AIM_STEPS.GRAB) {
      actionBtn.textContent = `Grab ${match.activePlayer === 'santa' ? "Santa's" : "Dingle's"} Elf`;
    } else if (match.aimStep === AIM_STEPS.AIM) {
      actionBtn.textContent = 'Lock Aim';
    } else {
      actionBtn.textContent = 'Launch Elf!';
    }
  } else if (match.state === STATES.ROUND_INTRO || match.state === STATES.ELF_ENTRANCE) {
    actionBtn.disabled = false;
    actionBtn.textContent = 'Continue';
  } else {
    actionBtn.disabled = true;
    actionBtn.textContent =
      match.state === STATES.ROUND_SCORING ? 'Scoring Round…' : 'Sliding…';
  }
}

function handleEvents(events) {
  for (const ev of events) {
    if (ev === 'shark_out') {
      const active = match.elves.find((e) => e.id === match.activeElfId);
      if (active) renderer.spawnSplash(active.x, 1200, match.camY);
    }
  }
}

function startTwoPlayer() {
  rulesOverlay.hidden = true;
  startMatch(match, '2p', 'dingle');
  syncUI();
}

function returnToTitle() {
  rulesOverlay.hidden = true;
  match.state = STATES.TITLE_SCREEN;
  match.elves = [];
  match.camY = 0;
  syncUI();
}

function triggerPrimaryAction() {
  if (!rulesOverlay.hidden) return;
  if (match.state === STATES.TITLE_SCREEN || match.state === STATES.GAME_OVER) {
    startTwoPlayer();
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

  // Top-right HUD control pod buttons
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

btn2p.addEventListener('click', startTwoPlayer);
btn1p.addEventListener('click', startTwoPlayer); // Phase 2 adds AI Dingle
btnRules.addEventListener('click', () => {
  rulesOverlay.hidden = false;
});
btnCloseRules.addEventListener('click', () => {
  rulesOverlay.hidden = true;
});
btnRematch.addEventListener('click', startTwoPlayer);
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
      renderer.updateEffects(match, FIXED_DT);
      accumulator -= FIXED_DT;
    }
    syncUI();
  }

  renderer.render(match, elapsedSec);
  requestAnimationFrame(frame);
}

// Expose read-only hook for automated browser inspection
window.__EB2__ = { match, renderer, startTwoPlayer, triggerPrimaryAction };

syncUI();
requestAnimationFrame(frame);
