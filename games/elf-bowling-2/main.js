// Fixed-timestep game loop (dt = 1/60s), input router, Web Audio synthesis,
// data-driven gags.json loader, Iceberg mini-game, Coin Toss, AI Dingle, and stats.

import { FIXED_DT, MAX_LAUNCH_SPEED } from './physics.js';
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
  isInIcebergZone,
  getIcebergBonusRecipient,
} from './iceberg.js';
import { loadGagsData } from './gags.js';
import { SoundEngine } from './audio.js';
import { loadStats, recordMatchResult, loadPrefs, savePrefs } from './storage.js';
import { isPortraitViewport } from './layout.js';
import { Renderer } from './renderer.js';

const canvas = document.getElementById('game');
const renderer = new Renderer(canvas);
const sound = new SoundEngine();
const match = createMatchState();
const iceberg = createIcebergState();

// Asynchronously hydrate gags.json (gracefully falls back to DEFAULT_GAGS if offline)
loadGagsData().then((data) => {
  match.gagsData = data;
});

const titleOverlay = document.getElementById('title-overlay');
const coinTossBar = document.getElementById('cointoss-bar');
const coinTossChoose = document.getElementById('cointoss-choose');
const coinTossDone = document.getElementById('cointoss-done');
const gameOverBar = document.getElementById('gameover-bar');
const rulesOverlay = document.getElementById('rules-overlay');

const btn1p = document.getElementById('btn-1p');
const btn2p = document.getElementById('btn-2p');
const btnRules = document.getElementById('btn-rules');
const btnRulesTop = document.getElementById('rules-top');
const btnCloseRules = document.getElementById('btn-close-rules');
const btnQuitRules = document.getElementById('btn-quit-rules');
const btnHeads = document.getElementById('btn-heads');
const btnTails = document.getElementById('btn-tails');
const btnCoinPlay = document.getElementById('btn-coin-play');
const btnOver1p = document.getElementById('btn-over-1p');
const btnOver2p = document.getElementById('btn-over-2p');
const btnTitle = document.getElementById('btn-title');
const actionBtn = document.getElementById('action');
const muteBtn = document.getElementById('mute');
const chaosToggle = document.getElementById('toggle-classic-chaos');
const hideHelpToggle = document.getElementById('toggle-hide-help');
const helpCopy = document.getElementById('help-copy');

const hudTurn = document.getElementById('hud-turn');
const hudRound = document.getElementById('hud-round');
const hudScore = document.getElementById('hud-score');
const hudBest = document.getElementById('hud-best');
const hudRecord = document.getElementById('hud-record');
const winnerTitle = document.getElementById('winner-title');
const winnerSummary = document.getElementById('winner-summary');
const winnerBadge = document.getElementById('winner-badge');

let stats = loadStats();
let prefs = loadPrefs();
let lastResultRecorded = false;
let lastIsNewBest = false;
let lastTimestamp = 0;
let accumulator = 0;
let elapsedSec = 0;
let quitConfirmTimer = 0;

function syncCanvasLayout() {
  const isPortrait = isPortraitViewport(window.innerWidth, window.innerHeight);
  const isTouch = Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  renderer.setLayout(isPortrait, isTouch);
}

syncCanvasLayout();
window.addEventListener('resize', syncCanvasLayout);
window.addEventListener('orientationchange', syncCanvasLayout);

function renderMuteButton(muted) {
  muteBtn.setAttribute('aria-pressed', String(muted));
  muteBtn.setAttribute('aria-label', muted ? 'Unmute sound' : 'Mute sound');
  muteBtn.innerHTML = muted
    ? '<span aria-hidden="true">🔇</span><span class="btn-label"> Muted</span>'
    : '<span aria-hidden="true">🔊</span><span class="btn-label"> Sound</span>';
}

// Restore saved audio and UI preferences
sound.setMuted(prefs.muted);
renderer.soundMuted = prefs.muted;
renderMuteButton(prefs.muted);
match.classicChaos = prefs.classicChaos;
chaosToggle.checked = prefs.classicChaos;
hideHelpToggle.checked = prefs.hideHelp;
helpCopy.hidden = prefs.hideHelp;

function persistPrefs() {
  savePrefs({
    muted: sound.muted,
    classicChaos: match.classicChaos,
    hideHelp: hideHelpToggle.checked,
  });
}

function hitTestRect(x, y, rect) {
  return Boolean(rect) && x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
}

function getCanvasCoords(ev) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((ev.clientX - rect.left) / rect.width) * renderer.w,
    y: ((ev.clientY - rect.top) / rect.height) * renderer.h,
  };
}

function toggleMute() {
  const nextMuted = !sound.muted;
  sound.setMuted(nextMuted);
  renderer.soundMuted = nextMuted;
  renderMuteButton(nextMuted);
  persistPrefs();
}

function syncUI() {
  const onTitle = match.state === STATES.TITLE_SCREEN;
  const onCoinToss = match.state === STATES.COIN_TOSS;
  const onGameOver = match.state === STATES.GAME_OVER;

  titleOverlay.hidden = !onTitle;
  gameOverBar.hidden = !onGameOver;
  if (btnQuitRules) btnQuitRules.hidden = onTitle;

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
    const canSkip = !isAiTurn(match) && !match.activeInterruption;
    actionBtn.disabled = !canSkip;
    actionBtn.textContent = match.activeInterruption
      ? 'Watch Out!'
      : isAiTurn(match)
        ? 'Dingle Entering…'
        : match.activeGag
          ? 'Skip Gag'
          : 'Continue';
  } else if (match.state === STATES.TURN_RESOLUTION) {
    actionBtn.disabled = false;
    actionBtn.textContent = 'Continue';
  } else if (match.state === STATES.ROUND_SCORING) {
    actionBtn.disabled = false;
    actionBtn.textContent = 'Skip Scoring';
  } else {
    actionBtn.disabled = true;
    actionBtn.textContent = 'Sliding…';
  }
}

function handleEvents(events) {
  for (const ev of events) {
    if (ev === 'new_round') {
      resetIcebergForRound(iceberg);
    } else if (ev === 'elevator') {
      sound.playElevatorFanfare();
    } else if (ev === 'elevator_snag') {
      sound.playElevatorSnag();
    } else if (ev === 'moai_whistle') {
      sound.playMoaiWhistle();
    } else if (ev === 'moai_thud') {
      sound.playMoaiThud();
    } else if (ev === 'grab') {
      sound.playGrab();
    } else if (ev === 'lock_aim') {
      sound.playLockAim();
    } else if (ev === 'launch') {
      sound.playLaunch();
    } else if (ev === 'collision') {
      sound.playCollision();
    } else if (ev === 'side_fall') {
      sound.playSideFall();
      const splashes = (match.lastSplashEvents || []).filter((s) => s.type === 'side_fall');
      for (const s of splashes) renderer.spawnSplash(s.x, s.y, match.camY);
    } else if (ev === 'shark_out') {
      sound.playSharkChomp();
      const splashes = (match.lastSplashEvents || []).filter((s) => s.type === 'shark_out');
      if (splashes.length > 0) {
        for (const s of splashes) renderer.spawnSplash(s.x, 1200, match.camY);
      } else {
        const active = match.elves.find((e) => e.id === match.activeElfId);
        if (active) renderer.spawnSplash(active.x, 1200, match.camY);
      }
    } else if (ev === 'fart') {
      sound.playFart();
    } else if (ev === 'round_complete') {
      sound.playRoundComplete();
    } else if (ev === 'score_tick') {
      sound.playScoreTick();
    } else if (ev === 'game_over' && !lastResultRecorded) {
      lastResultRecorded = true;
      sound.stopSlide();
      sound.playGameOver(match.winner === 'santa');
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
  sound.unlock();
  rulesOverlay.hidden = true;
  lastResultRecorded = false;
  lastIsNewBest = false;
  resetIcebergForRound(iceberg);
  startCoinToss(match, mode);
  syncUI();
}

function returnToTitle() {
  sound.stopSlide();
  rulesOverlay.hidden = true;
  quitConfirmTimer = 0;
  renderer.quitConfirming = false;
  renderer.particles.length = 0;
  renderer.stormMeterDrop = 0;
  match.state = STATES.TITLE_SCREEN;
  match.round = 1;
  match.isSuddenDeath = false;
  match.scores = { santa: 0, dingle: 0 };
  match.throwsLeft = { santa: 4, dingle: 4 };
  match.throwsTaken = { santa: 0, dingle: 0 };
  match.elves = [];
  match.activeElfId = null;
  match.aiPlan = null;
  match.activeGag = null;
  match.activeInterruption = null;
  match.speechBubble = null;
  match.scoringQueue = [];
  match.scoringElfId = null;
  match.lastSplashEvents = [];
  match.turnKnockouts = 0;
  match.camY = 0;
  resetIcebergForRound(iceberg);
  syncUI();
}

function triggerPrimaryAction() {
  sound.unlock();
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
  if (ev.button !== 0 || !ev.isPrimary) return;
  ev.preventDefault();
  sound.unlock();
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

  // 1. Top-right HUD control pod buttons (2-tap QUIT confirmation prevents accidental match loss)
  if (hitTestRect(x, y, renderer.hud.quitBtn)) {
    if (quitConfirmTimer > 0) {
      returnToTitle();
    } else {
      quitConfirmTimer = 2.5;
      renderer.quitConfirming = true;
    }
    return;
  }
  quitConfirmTimer = 0;
  renderer.quitConfirming = false;

  if (hitTestRect(x, y, renderer.hud.helpBtn)) {
    sound.stopSlide();
    rulesOverlay.hidden = false;
    return;
  }
  if (hitTestRect(x, y, renderer.hud.soundBtn)) {
    toggleMute();
    return;
  }

  // 2. Iceberg Bonus Mini-Game hitboxes (isolated during active play so near-misses never misfire shots)
  const bonusRecipient = getIcebergBonusRecipient(match);
  if (bonusRecipient) {
    const icePt = renderer.toIcebergCoords(x, y);
    const iceHit = handleIcebergClick(iceberg, icePt.x, icePt.y);
    if (iceHit.hit) {
      sound.playIcebergHit(iceHit.type);
      if (iceHit.points > 0) {
        match.scores[bonusRecipient] += iceHit.points;
      }
      syncUI();
      return;
    }
    if (
      match.state !== STATES.TURN_RESOLUTION &&
      isInIcebergZone(icePt.x, icePt.y)
    ) {
      return;
    }
  }

  // 3. Deck launch / smooth tap-to-continue action
  triggerPrimaryAction();
});

window.addEventListener('keydown', (ev) => {
  if (ev.repeat) return;
  if (ev.code === 'Escape' && !rulesOverlay.hidden) {
    rulesOverlay.hidden = true;
    return;
  }
  if (ev.code === 'KeyM') {
    toggleMute();
    return;
  }
  if (!rulesOverlay.hidden) return;

  if (match.state === STATES.COIN_TOSS && match.coinToss.phase === 'choose') {
    if (ev.code === 'KeyH') {
      ev.preventDefault();
      btnHeads.click();
      return;
    }
    if (ev.code === 'KeyT') {
      ev.preventDefault();
      btnTails.click();
      return;
    }
  }

  if (ev.code === 'Space' || ev.code === 'Enter') {
    if (ev.target && ev.target.closest('input, a, label')) return;
    if (ev.code === 'Enter' && ev.target && ev.target.closest('button')) return;
    if (ev.code === 'Space' && ev.target && ev.target.closest('button') && ev.target !== actionBtn) {
      // Prevent lingering focus on Mute/Rules/Mode buttons from hijacking Space gameplay
      ev.target.blur();
    }
    ev.preventDefault();
    triggerPrimaryAction();
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) sound.stopSlide();
  lastTimestamp = 0;
});
window.addEventListener('blur', () => {
  sound.stopSlide();
});

btn1p.addEventListener('click', () => {
  btn1p.blur();
  beginMode('1p');
});
btn2p.addEventListener('click', () => {
  btn2p.blur();
  beginMode('2p');
});
btnRules.addEventListener('click', () => {
  sound.stopSlide();
  rulesOverlay.hidden = false;
});
if (btnRulesTop) {
  btnRulesTop.addEventListener('click', () => {
    btnRulesTop.blur();
    sound.stopSlide();
    rulesOverlay.hidden = false;
  });
}
btnCloseRules.addEventListener('click', () => {
  btnCloseRules.blur();
  rulesOverlay.hidden = true;
});
if (btnQuitRules) {
  btnQuitRules.addEventListener('click', () => {
    btnQuitRules.blur();
    returnToTitle();
  });
}
btnHeads.addEventListener('click', () => {
  btnHeads.blur();
  sound.unlock();
  sound.playCoinToss();
  chooseCoinTossCall(match, 'heads');
  syncUI();
});
btnTails.addEventListener('click', () => {
  btnTails.blur();
  sound.unlock();
  sound.playCoinToss();
  chooseCoinTossCall(match, 'tails');
  syncUI();
});
btnCoinPlay.addEventListener('click', () => {
  btnCoinPlay.blur();
  sound.unlock();
  confirmCoinToss(match);
  resetIcebergForRound(iceberg);
  syncUI();
});
btnOver1p.addEventListener('click', () => {
  btnOver1p.blur();
  beginMode('1p');
});
btnOver2p.addEventListener('click', () => {
  btnOver2p.blur();
  beginMode('2p');
});
btnTitle.addEventListener('click', () => {
  btnTitle.blur();
  returnToTitle();
});
actionBtn.addEventListener('click', () => {
  actionBtn.blur();
  triggerPrimaryAction();
});
muteBtn.addEventListener('click', () => {
  muteBtn.blur();
  toggleMute();
});

chaosToggle.addEventListener('change', () => {
  match.classicChaos = chaosToggle.checked;
  persistPrefs();
});
hideHelpToggle.addEventListener('change', () => {
  helpCopy.hidden = hideHelpToggle.checked;
  persistPrefs();
});

function updateSlideAudio() {
  if (match.state !== STATES.PHYSICS_SIMULATION || !rulesOverlay.hidden) {
    sound.stopSlide();
    return;
  }
  let maxSpeed = 0;
  for (const e of match.elves) {
    if (e.status === 'on_deck') {
      maxSpeed = Math.max(maxSpeed, Math.hypot(e.vx, e.vy));
    }
  }
  sound.updateSlide(maxSpeed / MAX_LAUNCH_SPEED);
}

function frame(timestamp) {
  if (!lastTimestamp) lastTimestamp = timestamp;
  const frameDt = Math.min(0.05, (timestamp - lastTimestamp) / 1000);
  lastTimestamp = timestamp;
  elapsedSec += frameDt;

  if (quitConfirmTimer > 0) {
    quitConfirmTimer = Math.max(0, quitConfirmTimer - frameDt);
    renderer.quitConfirming = quitConfirmTimer > 0;
  }

  if (rulesOverlay.hidden) {
    accumulator += frameDt;
    while (accumulator >= FIXED_DT) {
      const events = tickMatch(match, FIXED_DT);
      handleEvents(events);
      if (match.state !== STATES.TITLE_SCREEN && match.state !== STATES.COIN_TOSS && match.state !== STATES.GAME_OVER) {
        tickIceberg(iceberg, FIXED_DT);
      }
      renderer.updateEffects(match, FIXED_DT);
      accumulator -= FIXED_DT;
    }
    updateSlideAudio();
    syncUI();
  }

  renderer.render(match, elapsedSec, iceberg);
  requestAnimationFrame(frame);
}

// Expose read-only hook for automated browser inspection
window.__EB2__ = {
  match,
  iceberg,
  renderer,
  sound,
  getStats: () => stats,
  beginMode,
  triggerPrimaryAction,
};

syncUI();
requestAnimationFrame(frame);
