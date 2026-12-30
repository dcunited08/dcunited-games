// Pseudo-3D perspective renderer for Elves in Paradise: Elf Bowling 2.
// Implements the 800x600 4:3 layout, color palette, S.S. Kringle Cruise scoreboard,
// tilting olive Storm Meter, synchronized overhead minimap, perspective aiming grid,
// and 2000s Flash-era cel-shaded vector cartoon sprites from VISUAL_SPEC.md.

import {
  DECK_WIDTH,
  DECK_LENGTH,
  LAUNCH_X,
  LAUNCH_Y,
  ZONE_BOUNDS,
  MIN_TARGET_Y,
  MAX_TARGET_Y,
  SIDE_FALL_DURATION,
  SHARK_OUT_DURATION,
  getStormTier,
  computeStormAngle,
  getZonePoints,
  predictStoppingY,
  projectDeckPoint,
  projectMinimapPoint,
  clamp,
} from './physics.js';
import {
  STATES,
  AIM_STEPS,
  COIN_TOSS_DURATION,
  ELF_ENTRANCE_DURATION,
  MULTIPLIER_SIGNS,
  isAiTurn,
  computeOscillation,
} from './fsm.js';

import {
  LANDSCAPE_W,
  LANDSCAPE_H,
  LANDSCAPE_HUD_RECTS,
  getViewportLayout,
  toIcebergCoords as mapToIcebergCoords,
  projectZoneCamPoint,
  projectLaunchCamPoint,
  getAimTargetSummary,
} from './layout.js';

export { projectDeckPoint, projectMinimapPoint };

export const CANVAS_W = LANDSCAPE_W;
export const CANVAS_H = LANDSCAPE_H;

export const PALETTE = {
  outline: '#1A1A1A',
  skyTop: '#F4FAFF',
  skyBottom: '#DCEEFF',
  skyStormTop: '#B5C8DC',
  skyStormBottom: '#9AB2C9',
  cloudFill: '#FFFFFF',
  cloudShade: '#C8E2F5',
  oceanTop: '#5B2E8A',
  oceanDeep: '#45206E',
  deckLight: '#C9B48B',
  deckMid: '#BFA67A',
  deckShade: '#B39B70',
  railLight: '#A0A6AC',
  railDark: '#737A82',
  minimapFrame: '#9EA5AC',
  minimapDeck: '#C4B28C',
  shipWhite: '#EAECEF',
  shipNavy: '#1E2B3A',
  shipRed: '#CC1E1E',
  hudHousing: '#B8BDC2',
  ledBg: '#1A1A1A',
  ledYellow: '#FFE600',
  ledRed: '#FF2A2A',
  stormFace: '#3B5238',
  stormBezel: '#9CA3A8',
  santaBriefs: '#E84A27',
  santaJacket: '#D82218',
  dingleBriefs: '#223A8C',
  dingleJacket: '#4A6B8A',
  multiplierYellow: '#F5E027',
  aimHighlight: 'rgba(255, 230, 0, 0.45)',
  elfSkin: '#F6C8B0',
  elfBeard: '#D8D8D8',
  sharkGray: '#8E959C',
  iceLight: '#E4F2F8',
  iceShade: '#B8D6E6',
  treeGreen: '#1F7A3A',
};

// Normalized HUD rectangles converted to 800x600 pixel coords (landscape default)
export const HUD_RECTS = LANDSCAPE_HUD_RECTS;

function roundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.particles = [];
    this.stormMeterDrop = 0; // 0 = tucked behind scoreboard, 1 = fully visible
    this.soundMuted = false;
    this.quitConfirming = false;
    this.layout = getViewportLayout(false);
    this.w = this.layout.w;
    this.h = this.layout.h;
    this.hud = this.layout.hud;
    this.isPortrait = false;
    this.isTouch = false;
    this.dpr = 1;
    this.setLayout(false, false);
  }

  setLayout(isPortrait, isTouch = false) {
    this.layout = getViewportLayout(Boolean(isPortrait));
    this.isPortrait = this.layout.isPortrait;
    this.isTouch = Boolean(isTouch);
    this.w = this.layout.w;
    this.h = this.layout.h;
    this.hud = this.layout.hud;
    const dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
    this.dpr = dpr;
    const targetW = Math.round(this.w * dpr);
    const targetH = Math.round(this.h * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  toIcebergCoords(canvasX, canvasY) {
    return mapToIcebergCoords(canvasX, canvasY, this.layout);
  }

  project(x, y, camY) {
    if (this.layout.split) {
      return projectLaunchCamPoint(x, y, camY, this.layout.split.launchCam);
    }
    return projectDeckPoint(x, y, camY, this.w, this.h);
  }

  spawnCollisionStars(x, y, camY) {
    const p = this.project(x, y, camY);
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI * 2 * i) / 6 + Math.random() * 0.4;
      const speed = 45 + Math.random() * 75;
      this.particles.push({
        type: 'star',
        x: p.screenX,
        y: p.screenY - 12 * p.scale,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 35,
        life: 0.55,
        maxLife: 0.55,
        size: 6 + Math.random() * 5,
      });
    }
  }

  spawnSplash(x, y, camY) {
    const p = this.project(x, y, camY);
    for (let i = 0; i < 10; i++) {
      const angle = -Math.PI * (0.15 + Math.random() * 0.7);
      const speed = 70 + Math.random() * 110;
      this.particles.push({
        type: 'drop',
        x: p.screenX,
        y: p.screenY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 0.65,
        maxLife: 0.65,
        size: 4 + Math.random() * 4,
      });
    }
  }

  updateEffects(match, dt) {
    // Keep Condition dial cleanly visible across all active match states (never tucked behind scoreboard)
    const showMeter =
      match.state !== STATES.TITLE_SCREEN &&
      match.state !== STATES.COIN_TOSS &&
      match.state !== STATES.GAME_OVER;
    this.stormMeterDrop = showMeter ? 1 : 0;

    for (const c of match.collisions) {
      this.spawnCollisionStars(c.x, c.y, match.camY);
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += 190 * dt;
      if (pt.life <= 0) this.particles.splice(i, 1);
    }
  }

  render(match, timeSec, iceberg = null) {
    const ctx = this.ctx;
    ctx.save();

    if (match.state === STATES.COIN_TOSS) {
      this.drawCoinTossScene(ctx, match, timeSec);
      ctx.restore();
      return;
    }

    if (match.state === STATES.GAME_OVER) {
      this.drawGameOverScene(ctx, match, timeSec);
      ctx.restore();
      return;
    }

    if (this.layout.split) {
      this.renderPortraitSplitScreen(ctx, match, timeSec, iceberg);
      ctx.restore();
      return;
    }

    this.drawSkyAndOcean(ctx, match.round, timeSec);
    this.drawIceberg(ctx, timeSec, iceberg);
    this.drawSternSharks(ctx, match, timeSec);
    this.drawPerspectiveDeck(ctx, match, timeSec);

    if (match.state === STATES.PLAYER_AIM_AND_LAUNCH && match.aimStep !== AIM_STEPS.GRAB) {
      this.drawAimingGrid(ctx, match);
    }

    this.drawElves(ctx, match, timeSec);
    this.drawInterruptionOverlay(ctx, match);
    this.drawForegroundDecor(ctx, match);
    this.drawParticles(ctx);
    this.drawSpeechBubble(ctx, match, timeSec);

    // HUD chrome (Condition dial drawn strictly after scoreboard with zero overlap)
    this.drawMinimap(ctx, match);
    this.drawCruiseShipAndScoreboard(ctx, match);
    this.drawStormMeter(ctx, match);
    this.drawControlPod(ctx, match);
    if (match.state === STATES.PLAYER_AIM_AND_LAUNCH && match.aimStep === AIM_STEPS.POWER) {
      this.drawPowerBar(ctx, match);
    }
    this.drawBannersAndPrompts(ctx, match, timeSec);

    ctx.restore();
  }

  renderPortraitSplitScreen(ctx, match, timeSec, iceberg) {
    const { launchCam } = this.layout.split;

    // 1. Lower pane: Launch Deck, Santa/Dingle, Storm Meter, and Iceberg mini-game
    ctx.save();
    ctx.beginPath();
    ctx.rect(launchCam.x, launchCam.y, launchCam.w, launchCam.h);
    ctx.clip();

    this.drawSkyAndOcean(ctx, match.round, timeSec, {
      topY: launchCam.y,
      bottomY: launchCam.y + launchCam.h,
      horizonY: launchCam.y + 84,
    });
    this.drawIceberg(ctx, timeSec, iceberg);
    this.drawSternSharks(ctx, match, timeSec);
    this.drawPerspectiveDeck(ctx, match, timeSec);

    if (match.state === STATES.PLAYER_AIM_AND_LAUNCH && match.aimStep !== AIM_STEPS.GRAB) {
      this.drawAimingGrid(ctx, match);
    }

    this.drawElves(ctx, match, timeSec);
    this.drawInterruptionOverlay(ctx, match);
    this.drawForegroundDecor(ctx, match);
    this.drawParticles(ctx);
    this.drawSpeechBubble(ctx, match, timeSec);
    this.drawStormMeter(ctx, match);
    if (match.state === STATES.PLAYER_AIM_AND_LAUNCH && match.aimStep === AIM_STEPS.POWER) {
      this.drawPowerBar(ctx, match);
    }
    this.drawBannersAndPrompts(ctx, match, timeSec);
    ctx.restore();

    // 2. Upper pane: Zoomed-in Scoring Zone Cam (100-300 + live aim/target bullseye)
    this.drawPortraitZoneCam(ctx, match, timeSec);

    // 3. Nautical split divider rail
    this.drawPortraitDivider(ctx);

    // 4. Compact top Cruise Scoreboard bar
    this.drawPortraitScoreboard(ctx, match);
  }

  drawGameOverScene(ctx, match, timeSec) {
    this.drawSkyAndOcean(ctx, 1, timeSec);
    const W = this.w;
    const H = this.h;
    const beachTop = this.isPortrait ? 430 : 385;

    // Tropical beach celebration foreground
    ctx.fillStyle = '#F5D687';
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, beachTop);
    ctx.quadraticCurveTo(W * 0.5, beachTop - 40, W, beachTop + 5);
    ctx.lineTo(W, H);
    ctx.lineTo(0, H);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Left & right swaying palm trees
    const sway = Math.sin(timeSec * 1.8) * 6;
    const palms = this.isPortrait
      ? [
          [44, 1],
          [W - 44, -1],
        ]
      : [
          [78, 1],
          [722, -1],
        ];
    const palmBaseY = H - 40;
    const palmTopY = this.isPortrait ? 280 : 250;
    for (const [bx, dir] of palms) {
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 14;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(bx, palmBaseY);
      ctx.quadraticCurveTo(bx + dir * 24, (palmBaseY + palmTopY) * 0.5, bx + dir * 42 + sway, palmTopY);
      ctx.stroke();
      ctx.strokeStyle = '#9A6331';
      ctx.lineWidth = 10;
      ctx.stroke();

      const tx = bx + dir * 42 + sway;
      const ty = palmTopY;
      ctx.fillStyle = '#1F8A44';
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 2;
      for (const ang of [-2.4, -1.6, -0.7, 0.2, 0.9]) {
        ctx.save();
        ctx.translate(tx, ty);
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.ellipse(42, 0, 44, 12, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // Father Christmas (wreath) vs. Unemployed portraits
    const santaWon = match.winner === 'santa';
    if (this.isPortrait) {
      this.drawEndPortrait(ctx, 152, 346, 'santa', santaWon, 0.88);
      this.drawEndPortrait(ctx, 388, 346, 'dingle', !santaWon, 0.88);
    } else {
      this.drawEndPortrait(ctx, 178, 228, 'santa', santaWon, 1.0);
      this.drawEndPortrait(ctx, 622, 228, 'dingle', !santaWon, 1.0);
    }

    // Celebrating elves cheering on the beach!
    const cheerY = H - 60;
    const cheerElves = this.isPortrait
      ? [
          { x: 115, y: cheerY, ownerId: 'santa', phase: 0 },
          { x: 215, y: cheerY + 12, ownerId: 'santa', phase: 1.5 },
          { x: 325, y: cheerY + 12, ownerId: 'dingle', phase: 2.6 },
          { x: 425, y: cheerY, ownerId: 'dingle', phase: 4.0 },
        ]
      : [
          { x: 250, y: 540, ownerId: 'santa', phase: 0 },
          { x: 350, y: 552, ownerId: 'santa', phase: 1.5 },
          { x: 450, y: 552, ownerId: 'dingle', phase: 2.6 },
          { x: 550, y: 540, ownerId: 'dingle', phase: 4.0 },
        ];
    for (const ce of cheerElves) {
      const hop = Math.abs(Math.sin(timeSec * 5 + ce.phase)) * 18;
      this.drawCartoonElfSprite(
        ctx,
        ce.x,
        ce.y - hop,
        0.9,
        { ownerId: ce.ownerId, multiplier: 1 },
        timeSec,
        'teetering',
        0,
        false
      );
    }
  }

  drawEndPortrait(ctx, cx, cy, who, isWinner, scale = 1.0) {
    const isSanta = who === 'santa';
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    // Portrait plaque
    ctx.fillStyle = '#FFFDF5';
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 3;
    roundRectPath(ctx, -84, -98, 168, 196, 14);
    ctx.fill();
    ctx.stroke();

    // Background circle
    ctx.fillStyle = isWinner ? '#DCFCE7' : '#F1F5F9';
    ctx.beginPath();
    ctx.arc(0, -14, 58, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Winner's Father Christmas holly wreath
    if (isWinner) {
      ctx.strokeStyle = '#15803D';
      ctx.lineWidth = 11;
      ctx.beginPath();
      ctx.arc(0, -14, 62, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#DC2626';
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI * 2 * i) / 8;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * 62, -14 + Math.sin(a) * 62, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Character bust (Santa vs Dingle)
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2;
    ctx.fillStyle = isSanta ? PALETTE.santaJacket : PALETTE.dingleJacket;
    ctx.beginPath();
    ctx.arc(0, 32, 34, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Face
    ctx.fillStyle = PALETTE.elfSkin;
    ctx.beginPath();
    ctx.arc(0, -12, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Beard (Santa bushy white, Dingle scruffy gray)
    ctx.fillStyle = isSanta ? '#FFFFFF' : '#CBD5E1';
    ctx.beginPath();
    ctx.arc(0, 2, 23, 0.1 * Math.PI, 0.9 * Math.PI);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Hat
    ctx.fillStyle = isSanta ? PALETTE.santaJacket : '#2C4968';
    ctx.beginPath();
    ctx.arc(0, -24, 24, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Eyes & expression (happy winner vs grumpy loser)
    ctx.fillStyle = '#1A1A1A';
    ctx.beginPath();
    ctx.arc(-9, -16, 3, 0, Math.PI * 2);
    ctx.arc(9, -16, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    if (isWinner) {
      ctx.arc(0, -8, 8, 0.1 * Math.PI, 0.9 * Math.PI);
    } else {
      ctx.arc(0, 0, 8, 1.15 * Math.PI, 1.85 * Math.PI);
    }
    ctx.stroke();

    // Status ribbon at bottom of portrait
    ctx.fillStyle = isWinner ? '#15803D' : '#B91C1C';
    roundRectPath(ctx, -74, 58, 148, 28, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '900 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(isWinner ? 'FATHER CHRISTMAS' : 'UNEMPLOYED', 0, 72);

    // Diagonal red stamp on loser
    if (!isWinner) {
      ctx.save();
      ctx.rotate(-0.28);
      ctx.strokeStyle = 'rgba(185, 28, 28, 0.85)';
      ctx.lineWidth = 3;
      ctx.strokeRect(-58, -28, 116, 26);
      ctx.fillStyle = 'rgba(185, 28, 28, 0.9)';
      ctx.font = '900 14px system-ui, sans-serif';
      ctx.fillText('UNEMPLOYED', 0, -15);
      ctx.restore();
    }

    ctx.restore();
  }

  drawCoinTossScene(ctx, match, timeSec) {
    this.drawSkyAndOcean(ctx, 1, timeSec);
    const W = this.w;
    const H = this.h;
    const beachY = this.isPortrait ? 470 : 420;

    // Tropical beach sand foreground
    ctx.fillStyle = '#F3D486';
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, beachY);
    ctx.quadraticCurveTo(W * 0.5, beachY - 35, W, beachY + 5);
    ctx.lineTo(W, H);
    ctx.lineTo(0, H);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.save();
    if (this.isPortrait) {
      const s = W / 800;
      ctx.translate(0, 185);
      ctx.scale(s, s);
    }

    // Right-side yellow landing sand pile
    ctx.fillStyle = '#ECC15B';
    ctx.beginPath();
    ctx.moveTo(490, 480);
    ctx.quadraticCurveTo(590, 390, 695, 480);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Left-side wooden "FRAGILE" crate
    ctx.fillStyle = '#B88346';
    ctx.fillRect(110, 355, 96, 105);
    ctx.strokeRect(110, 355, 96, 105);
    ctx.beginPath();
    ctx.moveTo(110, 355);
    ctx.lineTo(206, 460);
    ctx.moveTo(206, 355);
    ctx.lineTo(110, 460);
    ctx.strokeStyle = '#7C5427';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#FFFDF5';
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2;
    ctx.fillRect(120, 392, 76, 26);
    ctx.strokeRect(120, 392, 76, 26);
    ctx.fillStyle = '#CC1E1E';
    ctx.font = '900 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('FRAGILE', 158, 405);

    // Seesaw choreography (t in 0..1 across 2.2s)
    const ct = match.coinToss;
    const t = ct.phase === 'choose' ? 0 : clamp(ct.timer / COIN_TOSS_DURATION, 0, 1);

    // Seesaw fulcrum
    const fulcrumX = 375;
    const fulcrumY = 472;
    ctx.fillStyle = '#8C5A2B';
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(fulcrumX - 24, fulcrumY + 14);
    ctx.lineTo(fulcrumX, fulcrumY - 22);
    ctx.lineTo(fulcrumX + 24, fulcrumY + 14);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Plank tilt angle transitions sharply when jumper lands at t = 0.30
    const plankAngle = t < 0.3 ? 0.22 : t < 0.42 ? 0.22 - ((t - 0.3) / 0.12) * 0.44 : -0.22;
    ctx.save();
    ctx.translate(fulcrumX, fulcrumY - 18);
    ctx.rotate(plankAngle);
    ctx.fillStyle = '#D1A054';
    roundRectPath(ctx, -125, -7, 250, 14, 4);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Elf 1 (Jumper): starts on FRAGILE crate, arcs onto left seesaw end (t: 0..0.32)
    const dummySanta = { ownerId: 'santa', multiplier: 1 };
    const dummyDingle = { ownerId: 'dingle', multiplier: 1 };
    let jx = 158;
    let jy = 355;
    if (t > 0 && t < 0.32) {
      const k = t / 0.32;
      jx = 158 + (270 - 158) * k;
      jy = 355 + (470 - 355) * k - Math.sin(k * Math.PI) * 110;
    } else if (t >= 0.32) {
      jx = 270;
      jy = 474;
    }
    this.drawCartoonElfSprite(ctx, jx, jy, 0.95, dummySanta, timeSec, 'standing', 0, false);

    // Elf 2 (Flipped Elf): sits on right end of seesaw, rockets off-screen spinning, lands in sand pile!
    if (t < 0.34) {
      this.drawCartoonElfSprite(ctx, 476, 474, 0.95, dummyDingle, timeSec, 'standing', 0, false);
    } else if (t < 0.78) {
      const k = (t - 0.34) / 0.44;
      const fx = 476 + (590 - 476) * k;
      const fy = 474 - Math.sin(k * Math.PI) * 390;
      ctx.save();
      ctx.translate(fx, fy);
      ctx.rotate(k * Math.PI * 6);
      this.drawCartoonElfSprite(ctx, 0, 20, 0.9, dummyDingle, timeSec, 'sliding', 0, false);
      ctx.restore();
    } else {
      // Landed in yellow sand pile!
      // HEADS = head & waving arms sticking UP out of the sandpile;
      // TAILS = bottom/briefs & kicking legs sticking UP out of the sandpile (head buried in sand)!
      const isHeads = ct.result === 'heads';
      ctx.save();
      ctx.beginPath();
      ctx.rect(520, 315, 150, 129);
      ctx.clip();
      ctx.translate(592, 434);
      if (isHeads) {
        // HEADS: head, elf hat, and waving arms upright above the sandpile!
        ctx.rotate(Math.sin(timeSec * 10) * 0.08);
        this.drawCartoonElfSprite(ctx, 0, 26, 0.98, dummyDingle, timeSec, 'teetering', 0, false);
      } else {
        // TAILS: feet-up / bottom-up in the sandpile with legs kicking in the air!
        ctx.rotate(Math.PI + Math.sin(timeSec * 14) * 0.14);
        this.drawCartoonElfSprite(ctx, 0, 30, 0.98, dummyDingle, timeSec, 'standing', 0, false);
      }
      ctx.restore();

      // Sand puff ring around landing
      ctx.fillStyle = '#F3D486';
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(592, 444, 34, 11, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();

    // Header banner for Elf Flip
    const bw = Math.min(440, W - 32);
    ctx.save();
    ctx.fillStyle = '#FFFDF5';
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 3;
    roundRectPath(ctx, (W - bw) / 2, 26, bw, 58, 12);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#CC1E1E';
    ctx.font = `900 ${this.isPortrait ? 18 : 21}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const title =
      ct.phase === 'done'
        ? `${ct.result.toUpperCase()}! ${ct.winner === 'santa' ? 'SANTA' : 'DINGLE'} GETS HAMMER`
        : 'ELF FLIP COIN TOSS';
    ctx.fillText(title, W / 2, 48, bw - 20);
    ctx.fillStyle = '#1E2B3A';
    ctx.font = '700 12px system-ui, sans-serif';
    const callerLabel = match.mode === '2p' ? 'Player 1 (Santa)' : 'Santa';
    const choosePrompt =
      this.isPortrait || this.isTouch
        ? `${callerLabel}: Tap Heads or Tails for last-throw hammer`
        : `${callerLabel}: Press H (Heads) or T (Tails) for last-throw hammer`;
    const sub =
      ct.phase === 'choose'
        ? choosePrompt
        : ct.phase === 'animating'
          ? `${callerLabel} called ${ct.call.toUpperCase()}…`
          : `${ct.winner === 'santa' ? 'Dingle' : 'Santa'} throws first • ${ct.winner === 'santa' ? 'Santa' : 'Dingle'} throws last!`;
    ctx.fillText(sub, W / 2, 70, bw - 20);
    ctx.restore();
  }

  drawSkyAndOcean(ctx, round, timeSec, bounds = null) {
    const W = this.w;
    const topY = bounds ? bounds.topY : 0;
    const bottomY = bounds ? bounds.bottomY : this.h;
    const horizonY = bounds ? bounds.horizonY : this.h * 0.50;
    const isStorm = round >= 3;

    // Sky gradient
    const skyGrad = ctx.createLinearGradient(0, topY, 0, horizonY);
    skyGrad.addColorStop(0, isStorm ? PALETTE.skyStormTop : PALETTE.skyTop);
    skyGrad.addColorStop(1, isStorm ? PALETTE.skyStormBottom : PALETTE.skyBottom);
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, topY, W, horizonY - topY);

    // Drifting cartoon clouds
    const skyH = horizonY - topY;
    const cloudConfigs = bounds
      ? [
          { baseX: 160, y: topY + skyH * 0.42, s: 0.62, speed: 6 },
          { baseX: 370, y: topY + skyH * 0.65, s: 0.55, speed: 4.5 },
        ]
      : [
          { baseX: 165, y: 120, s: 1.0, speed: 6 },
          { baseX: 440, y: 185, s: 0.85, speed: 4.5 },
          { baseX: 290, y: 245, s: 0.7, speed: 8 },
        ];
    for (const c of cloudConfigs) {
      const cx = ((c.baseX + timeSec * c.speed) % (W + 160)) - 80;
      this.drawCloud(ctx, cx, c.y, c.s, isStorm);
    }

    // Iconic royal purple ocean
    const seaGrad = ctx.createLinearGradient(0, horizonY, 0, bottomY);
    seaGrad.addColorStop(0, PALETTE.oceanTop);
    seaGrad.addColorStop(1, PALETTE.oceanDeep);
    ctx.fillStyle = seaGrad;
    ctx.fillRect(0, horizonY, W, bottomY - horizonY);

    // Subtle animated wave crests
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 2;
    const rows = bounds ? 5 : 6;
    for (let row = 0; row < rows; row++) {
      const wy = horizonY + 26 + row * 56;
      const offset = Math.sin(timeSec * 1.4 + row * 1.7) * 18;
      ctx.beginPath();
      for (let wx = 40; wx < W; wx += 140) {
        ctx.moveTo(wx + offset, wy);
        ctx.quadraticCurveTo(wx + 22 + offset, wy - 5, wx + 44 + offset, wy);
      }
      ctx.stroke();
    }

    // Sharp white horizon seam
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, horizonY - 1.5, W, 3);
  }

  drawCloud(ctx, x, y, s, isStorm) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.fillStyle = isStorm ? '#D5E0EC' : PALETTE.cloudFill;
    ctx.strokeStyle = isStorm ? '#6E859E' : PALETTE.cloudShade;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(-28, 6, 18, 0, Math.PI * 2);
    ctx.arc(-6, -4, 24, 0, Math.PI * 2);
    ctx.arc(22, 4, 20, 0, Math.PI * 2);
    ctx.arc(40, 10, 14, 0, Math.PI * 2);
    ctx.fill();
    // Lower shading band
    ctx.fillStyle = isStorm ? '#B5C5D6' : PALETTE.cloudShade;
    ctx.fillRect(-38, 12, 84, 8);
    ctx.restore();
  }

  drawIceberg(ctx, timeSec, iceberg) {
    const sinkOffset = iceberg ? iceberg.sinkProgress * 145 : 0;
    const bob = Math.sin(timeSec * 1.2) * 1.8;
    const { tx, ty, scale } = this.layout.iceberg;

    ctx.save();
    ctx.translate(tx, ty);
    ctx.scale(scale, scale);

    // Clip below waterline so sinking iceberg submerges smoothly into the sea
    ctx.save();
    ctx.beginPath();
    ctx.rect(520, -200, 240, 526);
    ctx.clip();

    if (sinkOffset < 140) {
      ctx.save();
      ctx.translate(0, bob + sinkOffset);

      // Main sunlit left facet (shifted slightly left so iceberg clears Control Pod at x >= 672)
      ctx.beginPath();
      ctx.moveTo(552, 316);
      ctx.lineTo(602, 204);
      ctx.lineTo(622, 190);
      ctx.lineTo(634, 232);
      ctx.lineTo(618, 326);
      ctx.closePath();
      ctx.fillStyle = PALETTE.iceLight;
      ctx.fill();
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Shaded right facet
      ctx.beginPath();
      ctx.moveTo(622, 190);
      ctx.lineTo(652, 224);
      ctx.lineTo(668, 314);
      ctx.lineTo(618, 326);
      ctx.lineTo(634, 232);
      ctx.closePath();
      ctx.fillStyle = PALETTE.iceShade;
      ctx.fill();
      ctx.stroke();

      // Subtle hidden weak-spot seam (grows jagged cracks as clicked 1/3 -> 2/3)
      const hits = iceberg ? iceberg.weakSpotHits : 0;
      const wx = iceberg ? iceberg.weakSpot.x : 618;
      const wy = iceberg ? iceberg.weakSpot.y : 266;
      ctx.strokeStyle = hits > 0 ? '#1E3A5F' : 'rgba(30, 58, 95, 0.55)';
      ctx.lineWidth = hits > 0 ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.moveTo(wx - 7, wy - 4);
      ctx.lineTo(wx, wy + 2);
      ctx.lineTo(wx + 6, wy - 5);
      if (hits >= 1) {
        ctx.moveTo(wx, wy + 2);
        ctx.lineTo(wx - 11, wy + 13);
        ctx.lineTo(wx + 9, wy + 16);
      }
      if (hits >= 2) {
        ctx.moveTo(wx - 4, wy - 14);
        ctx.lineTo(wx + 3, wy - 2);
        ctx.lineTo(wx + 14, wy + 8);
      }
      ctx.stroke();

      ctx.restore();
    }
    ctx.restore();

    // Waterline foam
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(548, 318);
    ctx.quadraticCurveTo(614, 334, 670, 316);
    ctx.stroke();
    ctx.restore();

    // Draw interactive penguins, balloons, and floating score callouts
    if (iceberg) {
      for (const p of iceberg.penguins) {
        this.drawIcebergPenguin(ctx, p, ty);
      }
      for (const c of iceberg.callouts) {
        const alpha = clamp(c.life / c.maxLife, 0, 1);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = '900 13px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.strokeStyle = PALETTE.outline;
        ctx.lineWidth = 3;
        ctx.strokeText(c.text, c.x, c.y);
        ctx.fillStyle = c.color;
        ctx.fillText(c.text, c.x, c.y);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  drawIcebergPenguin(ctx, p, tyOffset = 0) {
    // Fade smoothly near top edge of canvas so floating balloons never look chopped off
    const screenTop = p.y - 46 + tyOffset;
    const topAlpha = screenTop < 26 ? clamp((screenTop + 18) / 44, 0, 1) : 1;
    if (topAlpha <= 0.02) return;

    ctx.save();
    ctx.globalAlpha = topAlpha;
    ctx.translate(p.x, p.y);
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 1.8;

    // Balloon & string when floating
    if (p.state === 'floating' && p.balloonIntact) {
      const colorMap = { red: '#EF4444', green: '#22C55E', blue: '#3B82F6' };
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.lineTo(0, -24);
      ctx.stroke();

      ctx.fillStyle = colorMap[p.balloonColor] || '#EF4444';
      ctx.beginPath();
      ctx.ellipse(0, -34, 11, 13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Gloss highlight
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.beginPath();
      ctx.ellipse(-4, -38, 3, 4.5, -0.3, 0, Math.PI * 2);
      ctx.fill();
    }

    if (p.state === 'falling') {
      ctx.rotate(p.y * 0.08);
    }

    // Penguin body (black outer + white belly)
    ctx.fillStyle = '#18181B';
    ctx.beginPath();
    ctx.ellipse(0, 2, 8.5, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.ellipse(0, 4, 5, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    // Head
    ctx.fillStyle = '#18181B';
    ctx.beginPath();
    ctx.arc(0, -10, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Eyes & orange beak
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(-2.2, -11, 1.5, 0, Math.PI * 2);
    ctx.arc(2.2, -11, 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#F97316';
    ctx.beginPath();
    ctx.moveTo(-2.5, -8.5);
    ctx.lineTo(2.5, -8.5);
    ctx.lineTo(0, -5.5);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  drawSternSharks(ctx, match, timeSec) {
    const leftStern = this.project(45, DECK_LENGTH + 30, match.camY);
    const rightStern = this.project(255, DECK_LENGTH + 30, match.camY);

    // Two lurking gray shark fins/heads behind the 400 stern edge
    const sharks = [
      { x: leftStern.screenX, y: leftStern.screenY, scale: leftStern.scale, phase: 0 },
      { x: rightStern.screenX, y: rightStern.screenY, scale: rightStern.scale, phase: 2.1 },
    ];
    for (const s of sharks) {
      const bob = Math.sin(timeSec * 3.2 + s.phase) * 4 * s.scale;
      ctx.save();
      ctx.translate(s.x, s.y + bob);
      const r = Math.max(8, 22 * s.scale);

      // Shark dorsal fin + lurking head
      ctx.fillStyle = PALETTE.sharkGray;
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-r * 0.9, r * 0.4);
      ctx.quadraticCurveTo(-r * 0.2, -r * 1.1, r * 0.5, -r * 0.5);
      ctx.quadraticCurveTo(r * 0.9, 0, r * 0.8, r * 0.4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Menacing eye
      ctx.fillStyle = '#1A1A1A';
      ctx.beginPath();
      ctx.arc(r * 0.25, -r * 0.12, Math.max(1.5, r * 0.12), 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
  }

  drawPerspectiveDeck(ctx, match, timeSec) {
    const camY = match.camY;
    const nearY = camY - 115;
    const farY = DECK_LENGTH;

    const pNL = this.project(0, nearY, camY);
    const pNR = this.project(DECK_WIDTH, nearY, camY);
    const pFL = this.project(0, farY, camY);
    const pFR = this.project(DECK_WIDTH, farY, camY);

    // Deck wooden side lip (thickness under stern)
    ctx.fillStyle = '#7E6542';
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(pFL.screenX, pFL.screenY);
    ctx.lineTo(pFR.screenX, pFR.screenY);
    ctx.lineTo(pFR.screenX, pFR.screenY + 12 * pFR.scale + 4);
    ctx.lineTo(pFL.screenX, pFL.screenY + 12 * pFL.scale + 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Main warm tan wood trapezoid
    const deckGrad = ctx.createLinearGradient(0, pFL.screenY, 0, this.h);
    deckGrad.addColorStop(0, PALETTE.deckMid);
    deckGrad.addColorStop(1, PALETTE.deckLight);
    ctx.fillStyle = deckGrad;
    ctx.beginPath();
    ctx.moveTo(pFL.screenX, pFL.screenY);
    ctx.lineTo(pFR.screenX, pFR.screenY);
    ctx.lineTo(pNR.screenX, pNR.screenY);
    ctx.lineTo(pNL.screenX, pNL.screenY);
    ctx.closePath();
    ctx.fill();

    // Longitudinal deck wood plank seams
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = 'rgba(105, 80, 46, 0.28)';
    ctx.lineWidth = 1.5;
    for (let px = 30; px < DECK_WIDTH; px += 30) {
      const a = this.project(px, nearY, camY);
      const b = this.project(px, farY, camY);
      ctx.beginPath();
      ctx.moveTo(a.screenX, a.screenY);
      ctx.lineTo(b.screenX, b.screenY);
      ctx.stroke();
    }

    // Authentic 100 / 200 / 300 scoring bands (past 300 is Overboard)
    const zoneBands = [
      { y0: ZONE_BOUNDS.Z100, y1: ZONE_BOUNDS.Z200, color: 'rgba(255,255,255,0.08)', label: '100' },
      { y0: ZONE_BOUNDS.Z200, y1: ZONE_BOUNDS.Z300, color: 'rgba(255,230,0,0.12)', label: '200' },
      { y0: ZONE_BOUNDS.Z300, y1: ZONE_BOUNDS.STERN, color: 'rgba(232,74,39,0.20)', label: '300' },
    ];
    for (const band of zoneBands) {
      const bl0 = this.project(0, band.y0, camY);
      const br0 = this.project(DECK_WIDTH, band.y0, camY);
      const bl1 = this.project(0, band.y1, camY);
      const br1 = this.project(DECK_WIDTH, band.y1, camY);

      ctx.fillStyle = band.color;
      ctx.beginPath();
      ctx.moveTo(bl0.screenX, bl0.screenY);
      ctx.lineTo(br0.screenX, br0.screenY);
      ctx.lineTo(br1.screenX, br1.screenY);
      ctx.lineTo(bl1.screenX, bl1.screenY);
      ctx.closePath();
      ctx.fill();

      // Crisp white painted score line
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = Math.max(1.8, 4 * bl0.scale);
      ctx.beginPath();
      ctx.moveTo(bl0.screenX, bl0.screenY);
      ctx.lineTo(br0.screenX, br0.screenY);
      ctx.stroke();

      // Painted zone score number centered at true visual screen midpoint (never clipped or squished)
      const bandHeight = Math.abs(bl0.screenY - bl1.screenY);
      if (bandHeight >= 8) {
        const midX = (bl0.screenX + br0.screenX + bl1.screenX + br1.screenX) * 0.25;
        const midY = (bl0.screenY + bl1.screenY) * 0.5;
        const fontSize = clamp(Math.round(bandHeight * 0.72), 10, 34);
        ctx.font = `900 ${fontSize}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.strokeStyle = 'rgba(26, 26, 26, 0.55)';
        ctx.lineWidth = Math.max(1.8, fontSize * 0.14);
        ctx.strokeText(band.label, midX, midY);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(band.label, midX, midY);
      }
    }

    // Crisp painted stern drop-off line at end of 300 zone
    ctx.strokeStyle = '#FFFDF5';
    ctx.lineWidth = Math.max(2, 4.5 * pFL.scale);
    ctx.beginPath();
    ctx.moveTo(pFL.screenX, pFL.screenY + 1.5);
    ctx.lineTo(pFR.screenX, pFR.screenY + 1.5);
    ctx.stroke();

    // Launch circle & manhole floor hatch at y = LAUNCH_Y (30)
    if (camY < 180) {
      const lc = this.project(150, 30, camY);
      const rx = 64 * lc.scale;
      const ry = 22 * lc.scale;

      // Subtle outer launch ring & metallic manhole rim
      ctx.strokeStyle = 'rgba(40, 30, 20, 0.48)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(lc.screenX, lc.screenY, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#6B7280';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(lc.screenX, lc.screenY, rx * 0.68, ry * 0.68, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Open shaft during active elevator/manhole pop-up (closed once Moai lands or idle gag takes over)
      if (match.state === STATES.ELF_ENTRANCE) {
        const intr = match.activeInterruption;
        let openAmt = 0;
        if (intr && intr.id === 'elevator_snag') {
          openAmt = 1;
        } else if (intr && intr.id === 'falling_moai') {
          openAmt = intr.timer < 0.35 ? 1 - intr.timer / 0.35 : 0;
        } else if (match.stateTimer < ELF_ENTRANCE_DURATION) {
          const progress = clamp(match.stateTimer / ELF_ENTRANCE_DURATION, 0, 1);
          openAmt = progress < 0.85 ? 1 : (1 - progress) / 0.15;
        }
        if (openAmt > 0.02) {
          ctx.fillStyle = '#1E1A17';
          ctx.beginPath();
          ctx.ellipse(lc.screenX, lc.screenY, rx * 0.65 * openAmt, ry * 0.65 * openAmt, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = PALETTE.railLight;
          ctx.lineWidth = 2;
          ctx.stroke();

          // Swung-open manhole hatch lid off to the right side of the shaft
          ctx.fillStyle = '#8C949C';
          ctx.strokeStyle = PALETTE.outline;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.ellipse(
            lc.screenX + rx * (0.68 + 0.34 * openAmt),
            lc.screenY - ry * 0.28 * openAmt,
            rx * 0.38 * openAmt,
            ry * 0.45 * openAmt,
            -0.35,
            0,
            Math.PI * 2
          );
          ctx.fill();
          ctx.stroke();
        }
      }
    }
    ctx.restore();

    // Deck outer outline
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(pFL.screenX, pFL.screenY);
    ctx.lineTo(pFR.screenX, pFR.screenY);
    ctx.lineTo(pNR.screenX, pNR.screenY);
    ctx.lineTo(pNL.screenX, pNL.screenY);
    ctx.closePath();
    ctx.stroke();

    // Silver side railings & mooring cleats
    this.drawSideRailings(ctx, camY, nearY, farY, timeSec);
  }

  drawSideRailings(ctx, camY, nearY, farY) {
    // Draw waist-high rails along the launch half (0..660), leaving the scoring deck
    // open along the sea drop-off so side-falling elves drop naturally into the ocean.
    const railEnd = Math.min(farY, 660);
    if (railEnd <= nearY) return;
    for (const sideX of [0, DECK_WIDTH]) {
      const sign = sideX === 0 ? -1 : 1;
      const posts = [0, 220, 440, 660];

      // Rail posts
      for (const py of posts) {
        if (py < nearY - 20 || py > railEnd) continue;
        const base = this.project(sideX + sign * 4, py, camY);
        const postH = 26 * base.scale;
        ctx.strokeStyle = PALETTE.outline;
        ctx.lineWidth = Math.max(2, 4 * base.scale);
        ctx.beginPath();
        ctx.moveTo(base.screenX, base.screenY);
        ctx.lineTo(base.screenX, base.screenY - postH);
        ctx.stroke();

        ctx.strokeStyle = PALETTE.railLight;
        ctx.lineWidth = Math.max(1, 2.2 * base.scale);
        ctx.beginPath();
        ctx.moveTo(base.screenX, base.screenY);
        ctx.lineTo(base.screenX, base.screenY - postH);
        ctx.stroke();
      }

      // Top & mid rail bars
      const pN = this.project(sideX + sign * 4, nearY, camY);
      const pF = this.project(sideX + sign * 4, railEnd, camY);
      for (const hMult of [26, 14]) {
        ctx.strokeStyle = PALETTE.outline;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(pN.screenX, pN.screenY - hMult * pN.scale);
        ctx.lineTo(pF.screenX, pF.screenY - hMult * pF.scale);
        ctx.stroke();

        ctx.strokeStyle = PALETTE.railLight;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(pN.screenX, pN.screenY - hMult * pN.scale);
        ctx.lineTo(pF.screenX, pF.screenY - hMult * pF.scale);
        ctx.stroke();
      }
    }
  }

  drawAimingGrid(ctx, match) {
    const camY = match.camY;
    const cols = 10;
    const rows = 18;
    const yStart = 60;
    const yEnd = DECK_LENGTH;

    // Perspective grid overlay
    ctx.save();
    ctx.strokeStyle = 'rgba(20, 20, 20, 0.28)';
    ctx.lineWidth = 1.1;

    for (let c = 0; c <= cols; c++) {
      const gx = (c / cols) * DECK_WIDTH;
      const a = this.project(gx, yStart, camY);
      const b = this.project(gx, yEnd, camY);
      ctx.beginPath();
      ctx.moveTo(a.screenX, a.screenY);
      ctx.lineTo(b.screenX, b.screenY);
      ctx.stroke();
    }

    for (let r = 0; r <= rows; r++) {
      const gy = yStart + (r / rows) * (yEnd - yStart);
      const a = this.project(0, gy, camY);
      const b = this.project(DECK_WIDTH, gy, camY);
      ctx.beginPath();
      ctx.moveTo(a.screenX, a.screenY);
      ctx.lineTo(b.screenX, b.screenY);
      ctx.stroke();
    }

    // True diagonal launch ray from (LAUNCH_X, LAUNCH_Y) through (150 + aimVal * 135, 1000)
    const aimVal =
      match.aimStep === AIM_STEPS.AIM
        ? computeOscillation(match.aimPhase) * 2 - 1
        : match.lockedAim;
    const slope = (aimVal * 135) / 970;
    const rayXAt = (y) => clamp(LAUNCH_X + slope * (y - LAUNCH_Y), 0, DECK_WIDTH);
    const halfCorridor = 16; // matches ELF_RADIUS so blockers in corridor read honestly

    const xStart = rayXAt(yStart);
    const xEnd = rayXAt(yEnd);
    const pBL = this.project(clamp(xStart - halfCorridor, 0, DECK_WIDTH), yStart, camY);
    const pBR = this.project(clamp(xStart + halfCorridor, 0, DECK_WIDTH), yStart, camY);
    const pTL = this.project(clamp(xEnd - halfCorridor, 0, DECK_WIDTH), yEnd, camY);
    const pTR = this.project(clamp(xEnd + halfCorridor, 0, DECK_WIDTH), yEnd, camY);

    ctx.fillStyle = match.aimStep === AIM_STEPS.AIM ? PALETTE.aimHighlight : 'rgba(255, 230, 0, 0.22)';
    ctx.beginPath();
    ctx.moveTo(pBL.screenX, pBL.screenY);
    ctx.lineTo(pBR.screenX, pBR.screenY);
    ctx.lineTo(pTR.screenX, pTR.screenY);
    ctx.lineTo(pTL.screenX, pTL.screenY);
    ctx.closePath();
    ctx.fill();

    // Crisp center launch vector line
    const pOrigin = this.project(xStart, yStart, camY);
    const pTip = this.project(xEnd, yEnd, camY);
    ctx.strokeStyle = match.aimStep === AIM_STEPS.AIM ? 'rgba(26, 26, 26, 0.72)' : 'rgba(26, 26, 26, 0.35)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(pOrigin.screenX, pOrigin.screenY);
    ctx.lineTo(pTip.screenX, pTip.screenY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Honest power fill mapped directly to predicted calm-sea stopping position
    if (match.aimStep === AIM_STEPS.POWER) {
      const powerVal = computeOscillation(match.powerPhase);
      const predictedY = predictStoppingY(powerVal);
      const fillY = Math.min(yEnd, predictedY);
      const overStern = predictedY > yEnd;
      const fillX = rayXAt(fillY);
      const pPL = this.project(clamp(fillX - halfCorridor, 0, DECK_WIDTH), fillY, camY);
      const pPR = this.project(clamp(fillX + halfCorridor, 0, DECK_WIDTH), fillY, camY);

      const pwrGrad = ctx.createLinearGradient(0, pBL.screenY, 0, pTL.screenY);
      pwrGrad.addColorStop(0, 'rgba(56, 224, 92, 0.78)');
      pwrGrad.addColorStop(0.65, 'rgba(255, 230, 0, 0.86)');
      pwrGrad.addColorStop(1, 'rgba(232, 45, 24, 0.90)');

      ctx.fillStyle = pwrGrad;
      ctx.beginPath();
      ctx.moveTo(pBL.screenX, pBL.screenY);
      ctx.lineTo(pBR.screenX, pBR.screenY);
      ctx.lineTo(pPR.screenX, pPR.screenY);
      ctx.lineTo(pPL.screenX, pPL.screenY);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = overStern ? '#FF2A2A' : '#1A1A1A';
      ctx.lineWidth = overStern ? 2.5 : 2;
      ctx.stroke();

      // Target landing ring along the ray (turns bright red if shot would fly off the stern)
      const pLand = this.project(fillX, fillY, camY);
      ctx.fillStyle = overStern ? 'rgba(255, 42, 42, 0.85)' : 'rgba(255, 255, 255, 0.92)';
      ctx.strokeStyle = '#1A1A1A';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(pLand.screenX, pLand.screenY, Math.max(8, 18 * pLand.scale), Math.max(3.5, 7 * pLand.scale), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }

  drawElves(ctx, match, timeSec) {
    // Draw furthest elves first, culling elves that have passed behind the moving camera
    const visible = match.elves
      .filter((e) => e.status !== 'removed' && e.y >= match.camY - 120)
      .slice()
      .sort((a, b) => b.y - a.y);

    for (const elf of visible) {
      const isEntrance =
        match.state === STATES.ELF_ENTRANCE && elf.id === match.activeElfId;
      const isScoringFocus =
        match.state === STATES.ROUND_SCORING && elf.id === match.scoringElfId;

      if (elf.status === 'shark_out') {
        this.drawSharkAttack(ctx, elf, match.camY);
      } else if (elf.status === 'side_fall') {
        this.drawSideFallElf(ctx, elf, match.camY);
      } else if (isEntrance) {
        this.drawElevatorElf(ctx, elf, match, timeSec);
      } else {
        const stretch =
          match.state === STATES.PLAYER_AIM_AND_LAUNCH &&
          match.aimStep === AIM_STEPS.POWER &&
          elf.id === match.activeElfId
            ? computeOscillation(match.powerPhase)
            : 0;
        const activeGag =
          elf.id === match.activeElfId &&
          match.state === STATES.PLAYER_AIM_AND_LAUNCH &&
          match.aimStep === AIM_STEPS.GRAB
            ? match.activeGag
            : null;
        this.drawDeckElf(ctx, elf, match.camY, timeSec, stretch, isScoringFocus, activeGag);
      }
    }
  }

  drawElevatorElf(ctx, elf, match, timeSec) {
    const p = this.project(elf.x, elf.y, match.camY);
    const s = p.scale;
    const intr = match.activeInterruption;

    let liftProgress;
    let squashY = 1;
    if (intr && intr.id === 'elevator_snag') {
      const t = clamp(intr.timer / intr.durationSec, 0, 1);
      // Rise to 60%, stutter twice, then drop back down the shaft!
      if (t < 0.28) liftProgress = (t / 0.28) * 0.62;
      else if (t < 0.72) liftProgress = 0.62 + Math.sin((t - 0.28) * Math.PI * 6) * 0.09;
      else liftProgress = Math.max(0, 0.62 * (1 - (t - 0.72) / 0.28));
    } else if (intr && intr.id === 'falling_moai') {
      liftProgress = 1;
      if (intr.timer >= 0.4) squashY = 0.22;
    } else {
      liftProgress = clamp(match.stateTimer / ELF_ENTRANCE_DURATION, 0, 1);
    }

    // Dual silver elevator poles rising from hatch (retracted once lift finishes or Moai lands)
    const showPoles =
      (intr && intr.id === 'elevator_snag') ||
      (intr && intr.id === 'falling_moai' && intr.timer < 0.35) ||
      (!intr && match.stateTimer < ELF_ENTRANCE_DURATION);
    if (showPoles) {
      const poleH = 85 * s * Math.min(1, liftProgress * 1.3);
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 5;
      for (const dx of [-18 * s, 18 * s]) {
        ctx.beginPath();
        ctx.moveTo(p.screenX + dx, p.screenY);
        ctx.lineTo(p.screenX + dx, p.screenY - poleH);
        ctx.stroke();
        ctx.strokeStyle = '#DCE2E8';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.strokeStyle = PALETTE.outline;
        ctx.lineWidth = 5;
      }
    }

    // Clip below hatch lip so elf visibly rises out of floor
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, this.w, p.screenY + 8);
    ctx.clip();
    const liftOffset = (1 - Math.min(1, liftProgress * 1.2)) * 75 * s;
    ctx.save();
    ctx.translate(p.screenX, p.screenY + liftOffset);
    ctx.scale(1, squashY);
    this.drawCartoonElfSprite(
      ctx,
      0,
      0,
      s,
      elf,
      timeSec,
      'standing',
      0,
      false,
      !intr ? match.activeGag : null
    );
    ctx.restore();
    ctx.restore();
  }

  drawSideFallElf(ctx, elf, camY) {
    const t = clamp(elf.animTimer / SIDE_FALL_DURATION, 0, 1);
    const p = this.project(elf.x, elf.y, camY);
    const arcY = -Math.sin(t * Math.PI) * 55 * p.scale + t * t * 140 * p.scale;
    ctx.save();
    ctx.translate(p.screenX, p.screenY + arcY);
    ctx.rotate(elf.fallSide * t * Math.PI * 2.5);
    this.drawCartoonElfSprite(ctx, 0, 0, p.scale, elf, 0, 'sliding', 0, false);
    ctx.restore();
  }

  drawSharkAttack(ctx, elf, camY) {
    const t = clamp(elf.animTimer / SHARK_OUT_DURATION, 0, 1);
    const p = this.project(clamp(elf.x, 20, DECK_WIDTH - 20), DECK_LENGTH, camY);
    const s = Math.max(0.45, p.scale);

    // Elf tumbles over stern in first 45% of animation
    if (t < 0.48) {
      const k = t / 0.48;
      ctx.save();
      ctx.translate(p.screenX, p.screenY - Math.sin(k * Math.PI) * 35 * s + k * 25 * s);
      ctx.rotate(k * Math.PI * 1.6);
      this.drawCartoonElfSprite(ctx, 0, 0, s, elf, 0, 'sliding', 0, false);
      ctx.restore();
    }

    // Giant shark lunges out of purple water with jaws snapping shut!
    const lunge = Math.sin(clamp((t - 0.1) / 0.85, 0, 1) * Math.PI);
    if (lunge > 0.02) {
      const sy = p.screenY + 30 * s - lunge * 95 * s;
      ctx.save();
      ctx.translate(p.screenX, sy);
      ctx.scale(s, s);

      // Shark head body
      ctx.fillStyle = PALETTE.sharkGray;
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-36, 55);
      ctx.quadraticCurveTo(-34, -35, 0, -52);
      ctx.quadraticCurveTo(34, -35, 36, 55);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Open pink mouth & white teeth
      const jawOpen = t < 0.55 ? 24 : 6;
      ctx.fillStyle = '#C93B52';
      ctx.beginPath();
      ctx.ellipse(0, 6, 24, jawOpen, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      for (let tx = -16; tx <= 16; tx += 8) {
        ctx.beginPath();
        ctx.moveTo(tx - 3, 6 - jawOpen * 0.7);
        ctx.lineTo(tx, 6 - jawOpen * 0.15);
        ctx.lineTo(tx + 3, 6 - jawOpen * 0.7);
        ctx.closePath();
        ctx.fill();
      }

      // Eyes
      ctx.fillStyle = '#1A1A1A';
      ctx.beginPath();
      ctx.arc(-14, -22, 4, 0, Math.PI * 2);
      ctx.arc(14, -22, 4, 0, Math.PI * 2);
      ctx.fill();

      // White splash ring
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(0, 52, 48 * lunge, 10, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.restore();
    }
  }

  drawDeckElf(ctx, elf, camY, timeSec, stretch, showScorePlacard, activeGag = null) {
    const p = this.project(elf.x, elf.y, camY);
    const s = p.scale;

    // Ground shadow
    ctx.fillStyle = 'rgba(20, 15, 10, 0.28)';
    ctx.beginPath();
    ctx.ellipse(p.screenX, p.screenY + 2 * s, 20 * s, 7 * s, 0, 0, Math.PI * 2);
    ctx.fill();

    // Slingshot visual pegs & taut elastic pull-back bands during POWER step
    if (stretch > 0.02) {
      const pullPx = stretch * 38 * s;
      const lx = p.screenX - 46 * s;
      const rx = p.screenX + 46 * s;
      const py = p.screenY - 8 * s;
      const backY = p.screenY + pullPx;

      // Launch pegs
      ctx.fillStyle = '#8C5A2B';
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 2;
      for (const px of [lx, rx]) {
        roundRectPath(ctx, px - 4 * s, py - 14 * s, 8 * s, 20 * s, 3 * s);
        ctx.fill();
        ctx.stroke();
      }

      // Outer dark casing + inner bright elastic band stretching with power
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#1A1A1A';
      ctx.lineWidth = Math.max(4, 6 * s);
      ctx.beginPath();
      ctx.moveTo(lx, py);
      ctx.lineTo(p.screenX, backY);
      ctx.lineTo(rx, py);
      ctx.stroke();

      ctx.strokeStyle = stretch > 0.85 ? '#FF2A2A' : '#FACC15';
      ctx.lineWidth = Math.max(2, 3 * s);
      ctx.beginPath();
      ctx.moveTo(lx, py);
      ctx.lineTo(p.screenX, backY);
      ctx.lineTo(rx, py);
      ctx.stroke();
    }

    this.drawCartoonElfSprite(
      ctx,
      p.screenX,
      p.screenY + stretch * 22 * s,
      s,
      elf,
      timeSec,
      elf.pose,
      stretch,
      showScorePlacard,
      activeGag
    );
  }

  drawCartoonElfSprite(ctx, sx, sy, s, elf, timeSec, pose, stretch, showScorePlacard, activeGag = null) {
    const skinColor = elf.skinHex || (elf.variant === 'sunburned' ? '#E05A47' : PALETTE.elfSkin);
    const isHairy = elf.variant === 'hairy' || elf.overlay === 'thick_body_hair';
    const isCensored = elf.variant === 'censored' || elf.overlay === 'pixelated_censor_bar';
    const isSunburned = elf.variant === 'sunburned';
    const briefsColor =
      elf.multiplier > 1
        ? PALETTE.multiplierYellow
        : elf.ownerId === 'santa'
          ? PALETTE.santaBriefs
          : PALETTE.dingleBriefs;

    ctx.save();
    ctx.translate(sx, sy);
    ctx.scale(s, s);
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2;

    if (pose === 'launch_ready' || pose === 'sliding') {
      // Belly-down / butt-up shuffleboard sliding pose!
      const wobble = pose === 'sliding' ? Math.sin(timeSec * 24) * 0.08 : 0;
      ctx.rotate(wobble);

      // Torso stretched forward
      ctx.fillStyle = skinColor;
      roundRectPath(ctx, -15, -24, 30, 26, 10);
      ctx.fill();
      ctx.stroke();

      // Thick dark back hair for hairy variant
      if (isHairy) {
        ctx.strokeStyle = '#3B281E';
        ctx.lineWidth = 1.6;
        for (const hy of [-20, -15]) {
          ctx.beginPath();
          ctx.moveTo(-9, hy);
          ctx.lineTo(-4, hy + 2);
          ctx.lineTo(0, hy - 1);
          ctx.lineTo(5, hy + 2);
          ctx.lineTo(9, hy);
          ctx.stroke();
        }
        ctx.strokeStyle = PALETTE.outline;
        ctx.lineWidth = 2;
      }

      // Censored variant: bold high-contrast mosaic censor bar over backside!
      if (isCensored && (pose === 'sliding' || elf.y > 100)) {
        const pxColors = ['#1F2937', '#6B7280', '#D1D5DB', '#374151', '#9CA3AF'];
        for (let r = 0; r < 3; r++) {
          for (let c = 0; c < 6; c++) {
            ctx.fillStyle = pxColors[(r * 3 + c) % pxColors.length];
            ctx.fillRect(-15 + c * 5, -10 + r * 5, 5, 5);
          }
        }
        ctx.strokeRect(-15, -10, 30, 15);
      } else {
        // Team-colored (or yellow multiplier) briefs stretching during slingshot
        ctx.fillStyle = briefsColor;
        roundRectPath(ctx, -15, -10, 30, 14 + stretch * 8, 6);
        ctx.fill();
        ctx.stroke();
      }

      // Outstretched arms
      ctx.fillStyle = skinColor;
      roundRectPath(ctx, -25, -26, 11, 7, 3);
      ctx.fill();
      ctx.stroke();
      roundRectPath(ctx, 14, -26, 11, 7, 3);
      ctx.fill();
      ctx.stroke();

      // Head peeking up forward
      ctx.fillStyle = skinColor;
      ctx.beginPath();
      ctx.arc(0, -30, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Pointy elf ears
      ctx.beginPath();
      ctx.moveTo(-10, -31);
      ctx.lineTo(-19, -35);
      ctx.lineTo(-10, -27);
      ctx.moveTo(10, -31);
      ctx.lineTo(19, -35);
      ctx.lineTo(10, -27);
      ctx.fill();
      ctx.stroke();

      // Elf cap
      ctx.fillStyle = elf.ownerId === 'santa' ? '#1F8A44' : '#2D6BA8';
      ctx.beginPath();
      ctx.moveTo(-11, -34);
      ctx.quadraticCurveTo(0, -52, 12, -34);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      // Standing, dancing, or 400-edge frantic teetering pose
      const isDancing = activeGag && activeGag.id === 'dance_chant';
      const teeterTilt =
        pose === 'teetering'
          ? Math.sin(timeSec * 14) * 0.24
          : isDancing
            ? Math.sin(timeSec * 12) * 0.14
            : 0;
      const danceBounce = isDancing ? Math.abs(Math.sin(timeSec * 10)) * 6 : 0;
      const armWave =
        pose === 'teetering'
          ? Math.sin(timeSec * 18) * 18
          : isDancing
            ? Math.sin(timeSec * 12) * 12
            : 0;

      ctx.translate(0, -danceBounce);
      ctx.rotate(teeterTilt);

      // Porcelain toilet prop behind elf!
      if (activeGag && activeGag.prop === 'porcelain_toilet') {
        ctx.fillStyle = '#FFFFFF';
        roundRectPath(ctx, -18, -36, 36, 16, 4);
        ctx.fill();
        ctx.stroke();
        roundRectPath(ctx, -16, -20, 32, 14, 6);
        ctx.fill();
        ctx.stroke();
        roundRectPath(ctx, -10, -8, 20, 8, 2);
        ctx.fill();
        ctx.stroke();
      }

      // Legs
      ctx.fillStyle = skinColor;
      roundRectPath(ctx, -10, -18, 7, 18, 3);
      ctx.fill();
      ctx.stroke();
      roundRectPath(ctx, 3, -18, 7, 18, 3);
      ctx.fill();
      ctx.stroke();

      // Curled elf shoes
      ctx.fillStyle = '#1F8A44';
      roundRectPath(ctx, -13, -4, 11, 5, 2);
      ctx.fill();
      ctx.stroke();
      roundRectPath(ctx, 2, -4, 11, 5, 2);
      ctx.fill();
      ctx.stroke();

      // Torso
      ctx.fillStyle = skinColor;
      roundRectPath(ctx, -13, -42, 26, 26, 8);
      ctx.fill();
      ctx.stroke();

      // Thick dark chest hair for hairy variant
      if (isHairy) {
        ctx.strokeStyle = '#3B281E';
        ctx.lineWidth = 1.6;
        for (const hy of [-37, -32, -28]) {
          ctx.beginPath();
          ctx.moveTo(-8, hy);
          ctx.lineTo(-3, hy + 2);
          ctx.lineTo(0, hy - 1);
          ctx.lineTo(4, hy + 2);
          ctx.lineTo(8, hy);
          ctx.stroke();
        }
        ctx.strokeStyle = PALETTE.outline;
        ctx.lineWidth = 2;
      }

      // Briefs
      ctx.fillStyle = briefsColor;
      roundRectPath(ctx, -13, -25, 26, 11, 4);
      ctx.fill();
      ctx.stroke();

      // Arms
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-13, -36);
      ctx.lineTo(-24, -26 - armWave);
      ctx.moveTo(13, -36);
      ctx.lineTo(24, -26 + armWave);
      ctx.stroke();
      ctx.strokeStyle = skinColor;
      ctx.lineWidth = 3.5;
      ctx.stroke();

      // Head
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 2;
      ctx.fillStyle = skinColor;
      ctx.beginPath();
      ctx.arc(0, -52, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Pointy ears
      ctx.beginPath();
      ctx.moveTo(-11, -53);
      ctx.lineTo(-20, -57);
      ctx.lineTo(-11, -48);
      ctx.moveTo(11, -53);
      ctx.lineTo(20, -57);
      ctx.lineTo(11, -48);
      ctx.fill();
      ctx.stroke();

      // Eyes & expression (pained grimace if sunburned)
      ctx.fillStyle = '#1A1A1A';
      ctx.beginPath();
      ctx.arc(-4, -54, 1.8, 0, Math.PI * 2);
      ctx.arc(4, -54, 1.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      if (isSunburned) {
        ctx.moveTo(-4, -47);
        ctx.lineTo(-1, -49);
        ctx.lineTo(2, -47);
        ctx.lineTo(5, -49);
      } else {
        ctx.arc(0, -49, 4, 0.1 * Math.PI, 0.9 * Math.PI);
      }
      ctx.stroke();

      // Classic elf hat
      ctx.fillStyle = elf.ownerId === 'santa' ? '#1F8A44' : '#2D6BA8';
      ctx.beginPath();
      ctx.moveTo(-12, -58);
      ctx.quadraticCurveTo(2, -78, 14, -58);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Pre-launch idle gag props!
      if (activeGag) {
        this.drawElfGagProp(ctx, activeGag, timeSec);
      }

      // Score placard raised during ROUND_SCORING
      if (showScorePlacard) {
        const mult = elf.multiplier || 1;
        const pts = getZonePoints(elf.y) * mult;
        ctx.fillStyle = '#8B5A2B';
        ctx.fillRect(-2, -92, 4, 24);
        ctx.fillStyle = mult > 1 ? PALETTE.multiplierYellow : '#FFFFFF';
        ctx.strokeStyle = PALETTE.outline;
        ctx.lineWidth = 2;
        roundRectPath(ctx, -32, -120, 64, 30, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#CC1E1E';
        ctx.font = '900 17px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(pts), 0, -105);
        if (mult > 1) {
          ctx.fillStyle = '#1A1A1A';
          roundRectPath(ctx, -16, -138, 32, 16, 4);
          ctx.fill();
          ctx.fillStyle = PALETTE.multiplierYellow;
          ctx.font = '900 11px system-ui, sans-serif';
          ctx.fillText(`${mult}X`, 0, -130);
        }
      }
      // Subtle multiplier pill badge on standing 2x/3x elves (when not showing full score placard)
      if (!showScorePlacard && elf.multiplier > 1) {
        ctx.fillStyle = '#1A1A1A';
        ctx.strokeStyle = PALETTE.multiplierYellow;
        ctx.lineWidth = 1.5;
        roundRectPath(ctx, -14, -92, 28, 15, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = PALETTE.multiplierYellow;
        ctx.font = '900 10px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${elf.multiplier}X`, 0, -84.5);
      }
    }

    // Orbiting dizzy stars over head after elf-on-elf collisions!
    if (elf.dizzyTimer > 0) {
      const headTopY = pose === 'launch_ready' || pose === 'sliding' ? -46 : -76;
      const alpha = clamp(elf.dizzyTimer / 0.35, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      for (let i = 0; i < 3; i++) {
        const ang = timeSec * 7.5 + (i * Math.PI * 2) / 3;
        const ox = Math.cos(ang) * 18;
        const oy = headTopY + Math.sin(ang) * 5;
        ctx.fillStyle = '#FFE600';
        ctx.strokeStyle = PALETTE.outline;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        for (let k = 0; k < 10; k++) {
          const r = k % 2 === 0 ? 5.2 : 2.3;
          const a = (Math.PI * k) / 5 - Math.PI / 2;
          const px = ox + Math.cos(a) * r;
          const py = oy + Math.sin(a) * r;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.restore();
  }

  drawElfGagProp(ctx, gag, timeSec) {
    ctx.save();
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 1.8;

    if (gag.prop === 'green_hula_hoop') {
      const shiftX = Math.sin(timeSec * 14) * 8;
      ctx.strokeStyle = '#22C55E';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(shiftX, -22, 24, 6, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (gag.prop === 'flip_phone') {
      ctx.fillStyle = '#334155';
      roundRectPath(ctx, 14, -56, 7, 13, 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(19, -56);
      ctx.lineTo(22, -64);
      ctx.stroke();
    } else if (gag.prop === 'boombox_and_mic') {
      ctx.fillStyle = '#334155';
      roundRectPath(ctx, -38, -46, 22, 14, 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#94A3B8';
      ctx.beginPath();
      ctx.arc(-32, -39, 4, 0, Math.PI * 2);
      ctx.arc(-22, -39, 4, 0, Math.PI * 2);
      ctx.fill();
      // Mic in right hand
      ctx.fillStyle = '#1E293B';
      ctx.beginPath();
      ctx.arc(24, -34, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (gag.prop === 'porcelain_toilet') {
      // Magazine held open in front
      ctx.fillStyle = '#EF4444';
      roundRectPath(ctx, -11, -35, 22, 14, 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(-8, -32, 16, 4);
    } else if (gag.prop === 'flower_lei') {
      const colors = ['#F472B6', '#FACC15', '#FB923C', '#A855F7', '#F472B6'];
      colors.forEach((col, i) => {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(-10 + i * 5, -40 + Math.abs(i - 2) * 2, 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });
    } else if (gag.prop === 'two_crabs') {
      for (const cx of [-26, 26]) {
        ctx.fillStyle = '#DC2626';
        ctx.beginPath();
        ctx.ellipse(cx, -32, 7, 5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    } else if (gag.prop === 'protest_sign' && gag.text) {
      ctx.font = '900 8.5px system-ui, sans-serif';
      const signW = Math.max(118, ctx.measureText(gag.text).width + 18);
      ctx.fillStyle = '#8B5A2B';
      ctx.fillRect(19, -98, 4, 72);
      ctx.fillStyle = '#FFFDF5';
      roundRectPath(ctx, -signW / 2 + 3, -124, signW, 30, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#B91C1C';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(gag.text, 3, -109);
    }

    ctx.restore();
  }

  drawInterruptionOverlay(ctx, match) {
    const intr = match.activeInterruption;
    if (!intr || intr.id !== 'falling_moai') return;

    const p = this.project(150, 30, match.camY);
    const t = intr.timer;

    // 0..0.4s: drops vertically from top of screen; 0.4..1.2s: sits on elf ("Hi there.");
    // 1.2..2.6s: giant cartoon hand descends, pinches Moai, and lifts it off-screen!
    let moaiY;
    let handY = -200;
    if (t < 0.4) {
      const k = t / 0.4;
      moaiY = -120 + (p.screenY - 12 - -120) * (k * k);
    } else if (t < 1.2) {
      moaiY = p.screenY - 12;
    } else if (t < 1.75) {
      const k = (t - 1.2) / 0.55;
      moaiY = p.screenY - 12;
      handY = -120 + (moaiY - 90 - -120) * k;
    } else {
      const k = clamp((t - 1.75) / 0.85, 0, 1);
      moaiY = p.screenY - 12 - k * 560;
      handY = moaiY - 90;
    }

    ctx.save();
    // Carved gray Easter Island Moai head
    ctx.translate(p.screenX, moaiY);
    ctx.fillStyle = '#8C9298';
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-42, 0);
    ctx.lineTo(-34, -120);
    ctx.lineTo(34, -120);
    ctx.lineTo(42, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Heavy brow ridge, long nose, and stoic mouth
    ctx.fillStyle = '#6E747A';
    ctx.fillRect(-30, -98, 60, 12);
    ctx.strokeRect(-30, -98, 60, 12);
    ctx.fillStyle = '#7D838A';
    ctx.beginPath();
    ctx.moveTo(-8, -86);
    ctx.lineTo(8, -86);
    ctx.lineTo(13, -44);
    ctx.lineTo(-13, -44);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-18, -24);
    ctx.lineTo(18, -24);
    ctx.stroke();
    ctx.restore();

    // Giant cartoon gloved hand descending to pluck Moai away!
    if (t >= 1.2) {
      ctx.save();
      ctx.translate(p.screenX, handY);
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 3;
      // Forearm cuff extending to top of canvas
      ctx.fillRect(-26, -340, 52, 290);
      ctx.strokeRect(-26, -340, 52, 290);
      // Giant pinching fingers
      roundRectPath(ctx, -44, -55, 88, 66, 22);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-14, -10);
      ctx.lineTo(-14, -44);
      ctx.moveTo(14, -10);
      ctx.lineTo(14, -44);
      ctx.stroke();
      ctx.restore();
    }
  }

  drawSpeechBubble(ctx, match, timeSec) {
    const bubble = match.speechBubble;
    if (!bubble || !bubble.text) return;
    const elf = match.elves.find((e) => e.id === bubble.elfId && e.status !== 'removed');
    if (!elf) return;

    const p = this.project(elf.x, elf.y, match.camY);
    const marginX = this.isPortrait ? 132 : 155;
    let bx = clamp(p.screenX, marginX, this.w - marginX);
    let by = clamp(p.screenY - 108 * Math.max(0.72, p.scale), 185, this.h - 120);
    // Keep speech bubbles clear of the dropped Storm Meter
    const storm = this.layout.storm;
    const stormClearY = storm.shownY + storm.r + 24;
    if (this.stormMeterDrop > 0.25 && Math.abs(bx - storm.cx) < 120 && by < stormClearY) {
      by = stormClearY + 6;
    }

    ctx.save();
    // Comical green fart puff behind elf on rare fart gag!
    if (bubble.isFart) {
      const puff = 1 + Math.sin(timeSec * 8) * 0.15;
      ctx.fillStyle = 'rgba(132, 204, 22, 0.55)';
      ctx.beginPath();
      ctx.arc(p.screenX - 16 * p.scale, p.screenY - 12 * p.scale, 14 * p.scale * puff, 0, Math.PI * 2);
      ctx.arc(p.screenX + 12 * p.scale, p.screenY - 18 * p.scale, 11 * p.scale * puff, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.font = '800 12px system-ui, sans-serif';
    const maxLineW = this.isPortrait ? 210 : 236;
    const words = bubble.text.split(' ');
    const lines = [];
    let cur = '';
    for (const w of words) {
      const candidate = cur ? `${cur} ${w}` : w;
      if (ctx.measureText(candidate).width <= maxLineW || !cur) {
        cur = candidate;
      } else {
        lines.push(cur);
        cur = w;
      }
    }
    if (cur) lines.push(cur);

    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const textW = Math.min(this.isPortrait ? 242 : 272, Math.max(96, widest + 24));
    const bh = lines.length > 1 ? 44 : 30;

    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2;
    roundRectPath(ctx, bx - textW / 2, by - bh / 2, textW, bh, 12);
    ctx.fill();
    ctx.stroke();

    // Pointer tail
    ctx.beginPath();
    ctx.moveTo(bx - 7, by + bh / 2 - 1);
    ctx.lineTo(bx, by + bh / 2 + 10);
    ctx.lineTo(bx + 7, by + bh / 2 - 1);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#1A1A1A';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (lines.length === 1) {
      ctx.fillText(lines[0], bx, by, textW - 14);
    } else {
      ctx.fillText(lines[0], bx, by - 7.5, textW - 14);
      ctx.fillText(lines[1], bx, by + 7.5, textW - 14);
    }
    ctx.restore();
  }

  drawForegroundDecor(ctx, match) {
    // Scroll foreground Santa/Dingle back sprites & potted Christmas trees out as camY advances
    const offset = match.camY * 1.35;
    if (offset > 240) return;

    ctx.save();
    ctx.translate(0, offset);

    // Potted Christmas Trees on left & right foreground
    const tr = this.layout.trees;
    this.drawChristmasTree(ctx, tr.leftX, tr.baseY, tr.scale);
    this.drawChristmasTree(ctx, tr.rightX, tr.baseY, tr.scale);

    // Active thrower (back view) positioned behind launch circle, leaning back slightly during POWER pull
    const th = this.layout.thrower;
    const pullStretch =
      match.state === STATES.PLAYER_AIM_AND_LAUNCH && match.aimStep === AIM_STEPS.POWER
        ? computeOscillation(match.powerPhase)
        : 0;
    if (match.state !== STATES.TITLE_SCREEN && match.state !== STATES.ROUND_SCORING) {
      if (match.activePlayer === 'santa') {
        this.drawThrowerBack(ctx, th.santaX, th.baseY + pullStretch * 8, 'santa', th.scale);
      } else {
        this.drawThrowerBack(ctx, th.dingleX, th.baseY + pullStretch * 8, 'dingle', th.scale);
      }
    }

    ctx.restore();
  }

  drawChristmasTree(ctx, cx, baseY, scale) {
    ctx.save();
    ctx.translate(cx, baseY);
    ctx.scale(scale, scale);
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2;

    // Red festive pot
    ctx.fillStyle = '#B8281E';
    ctx.beginPath();
    ctx.moveTo(-26, -32);
    ctx.lineTo(26, -32);
    ctx.lineTo(20, 10);
    ctx.lineTo(-20, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 3 tiered pine triangles
    ctx.fillStyle = PALETTE.treeGreen;
    const tiers = [
      { y: -30, w: 62, h: 52 },
      { y: -64, w: 50, h: 48 },
      { y: -96, w: 36, h: 44 },
    ];
    for (const t of tiers) {
      ctx.beginPath();
      ctx.moveTo(-t.w, t.y);
      ctx.lineTo(0, t.y - t.h);
      ctx.lineTo(t.w, t.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Ornaments
    const ornaments = [
      [-26, -42, '#E84A27'],
      [18, -46, '#FFE600'],
      [-10, -68, '#3B82F6'],
      [22, -74, '#A855F7'],
      [-16, -96, '#FFE600'],
      [10, -104, '#E84A27'],
    ];
    for (const [ox, oy, color] of ornaments) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(ox, oy, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Gold star topper
    ctx.fillStyle = '#FFE600';
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 12 : 5;
      const a = (Math.PI * i) / 5 - Math.PI / 2;
      const px = Math.cos(a) * r;
      const py = -142 + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  drawThrowerBack(ctx, cx, baseY, who, scale = 1.0) {
    const isSanta = who === 'santa';
    ctx.save();
    ctx.translate(cx, baseY);
    ctx.scale(scale, scale);
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2.5;

    if (isSanta) {
      // Classic Santa red coat with plush white fur collar trim
      ctx.fillStyle = PALETTE.santaJacket;
      ctx.beginPath();
      ctx.moveTo(-66, 10);
      ctx.quadraticCurveTo(-72, -88, -32, -102);
      ctx.lineTo(32, -102);
      ctx.quadraticCurveTo(72, -88, 66, 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // White fur collar trim across shoulders
      ctx.fillStyle = '#FFFFFF';
      roundRectPath(ctx, -36, -104, 72, 13, 6);
      ctx.fill();
      ctx.stroke();

      // Iconic white script "Santa" across red coat back
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.font = 'italic 700 22px Georgia, serif';
      ctx.fillText('Santa', 0, -64);
    } else {
      // Dingle Kringle light shirt sleeves + blue "DINGLE'S USED ICE" work vest
      ctx.fillStyle = '#CBD5E1';
      ctx.beginPath();
      ctx.moveTo(-68, 10);
      ctx.quadraticCurveTo(-74, -84, -34, -100);
      ctx.lineTo(34, -100);
      ctx.quadraticCurveTo(74, -84, 68, 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Distinct royal/steel blue vest over sleeves
      ctx.fillStyle = '#255294';
      ctx.beginPath();
      ctx.moveTo(-48, 10);
      ctx.lineTo(-46, -98);
      ctx.lineTo(46, -98);
      ctx.lineTo(48, 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Crisp vest lettering
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.font = '900 12px system-ui, sans-serif';
      ctx.fillText("DINGLE'S", 0, -76);
      ctx.fillStyle = '#FFE600';
      ctx.font = '900 12.5px system-ui, sans-serif';
      ctx.fillText('USED ICE', 0, -61);
      ctx.fillStyle = '#E2E8F0';
      ctx.font = '800 9.5px system-ui, sans-serif';
      ctx.fillText('COMPANY', 0, -48);
    }

    // Back of head + hair/hat
    ctx.fillStyle = isSanta ? '#FFFFFF' : '#C8C8C8';
    ctx.beginPath();
    ctx.arc(0, -118, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = isSanta ? PALETTE.santaJacket : '#1D4278';
    ctx.beginPath();
    ctx.arc(0, -124, 25, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (isSanta) {
      ctx.fillStyle = '#FFFFFF';
      roundRectPath(ctx, -27, -128, 54, 9, 4);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }

  drawParticles(ctx) {
    for (const pt of this.particles) {
      const alpha = clamp(pt.life / pt.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (pt.type === 'star') {
        ctx.fillStyle = '#FFE600';
        ctx.strokeStyle = PALETTE.outline;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let i = 0; i < 10; i++) {
          const r = i % 2 === 0 ? pt.size : pt.size * 0.45;
          const a = (Math.PI * i) / 5;
          const px = pt.x + Math.cos(a) * r;
          const py = pt.y + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.fillStyle = '#E0F2FE';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  drawMinimap(ctx, match) {
    const outer = this.hud.minimapOuter;
    const deck = this.hud.minimapDeck;

    // Riveted silver-gray frame
    ctx.fillStyle = PALETTE.minimapFrame;
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2;
    roundRectPath(ctx, outer.x, outer.y, outer.w, outer.h, 8);
    ctx.fill();
    ctx.stroke();

    // Corner rivets
    ctx.fillStyle = '#5B6268';
    for (const [rx, ry] of [
      [outer.x + 6, outer.y + 8],
      [outer.x + outer.w - 6, outer.y + 8],
      [outer.x + 6, outer.y + outer.h - 8],
      [outer.x + outer.w - 6, outer.y + outer.h - 8],
    ]) {
      ctx.beginPath();
      ctx.arc(rx, ry, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Tan deck strip
    ctx.fillStyle = PALETTE.minimapDeck;
    ctx.fillRect(deck.x, deck.y, deck.w, deck.h);
    ctx.strokeRect(deck.x, deck.y, deck.w, deck.h);

    // Authentic 100 / 200 / 300 scoring bands on the radar minimap
    const bands = [
      { y0: ZONE_BOUNDS.Z100, y1: ZONE_BOUNDS.Z200, tint: 'rgba(255,255,255,0.14)', label: '100' },
      { y0: ZONE_BOUNDS.Z200, y1: ZONE_BOUNDS.Z300, tint: 'rgba(255,230,0,0.18)', label: '200' },
      { y0: ZONE_BOUNDS.Z300, y1: ZONE_BOUNDS.STERN, tint: 'rgba(232,74,39,0.24)', label: '300' },
    ];
    ctx.font = '800 10.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const b of bands) {
      const p0 = projectMinimapPoint(DECK_WIDTH / 2, b.y0, deck);
      const p1 = projectMinimapPoint(DECK_WIDTH / 2, b.y1, deck);
      ctx.fillStyle = b.tint;
      ctx.fillRect(deck.x, p1.y, deck.w, p0.y - p1.y);

      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(deck.x, p0.y);
      ctx.lineTo(deck.x + deck.w, p0.y);
      ctx.stroke();

      const midY = (p0.y + p1.y) * 0.5;
      ctx.fillStyle = '#1A1A1A';
      ctx.fillText(b.label, deck.x + deck.w / 2, midY);
    }
    // Crisp outline around deck strip
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(deck.x, deck.y, deck.w, deck.h);

    // Live synchronized elf dots (100% projected from logical x, y)
    for (const elf of match.elves) {
      if (elf.status !== 'on_deck') continue;
      const pt = projectMinimapPoint(elf.x, elf.y, deck);
      ctx.fillStyle =
        elf.ownerId === 'santa' ? PALETTE.santaBriefs : PALETTE.dingleBriefs;
      ctx.strokeStyle = elf.multiplier > 1 ? PALETTE.multiplierYellow : '#FFFFFF';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  drawStormMeter(ctx, match) {
    if (this.stormMeterDrop <= 0.02) return;

    const { cx, shownY, r, mountY } = this.layout.storm;
    const cy = shownY;
    const dialScale = r / 45;

    const tier = getStormTier(match.round);
    const angle = computeStormAngle(match.round, match.stormTime);

    // Short silver mounting bracket cleanly connecting scoreboard/divider down to top of dial bezel
    const bezelTop = cy - (45 + 6) * dialScale;
    const strutTop = typeof mountY === 'number' ? mountY : bezelTop - 8;
    const strutH = Math.max(0, bezelTop - strutTop + 2);
    if (strutH > 1) {
      ctx.save();
      ctx.fillStyle = PALETTE.stormBezel;
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 2;
      const sw = 18 * dialScale;
      ctx.fillRect(cx - sw / 2, strutTop, sw, strutH);
      ctx.strokeRect(cx - sw / 2, strutTop, sw, strutH);
      ctx.restore();
    }

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(dialScale, dialScale);

    const baseR = 45;

    // Outer silver bezel
    ctx.fillStyle = PALETTE.stormBezel;
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, baseR + 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Dark nautical olive face
    ctx.fillStyle = PALETTE.stormFace;
    ctx.beginPath();
    ctx.arc(0, 0, baseR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Subtle "CONDITION" header inside upper dial chord
    ctx.fillStyle = '#CFE8D2';
    ctx.font = '800 8px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('CONDITION', 0, -baseR + 12);

    // Waterline & side degree ticks
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-baseR + 6, 5);
    ctx.lineTo(baseR - 6, 5);
    ctx.stroke();

    // Tilting boat-hull silhouette with mast (exaggerated slightly so tilt reads instantly)
    ctx.save();
    ctx.translate(0, 5);
    ctx.rotate(angle * 1.45);
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-20, 0);
    ctx.lineTo(20, 0);
    ctx.lineTo(14, 10);
    ctx.lineTo(-14, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Mast & tiny flag
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -21);
    ctx.stroke();
    ctx.fillStyle = '#FF2A2A';
    ctx.beginPath();
    ctx.moveTo(0, -21);
    ctx.lineTo(10, -17);
    ctx.lineTo(0, -13);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Condition state label ("CALM" / "ROUGH" / "STORMY") cleanly centered in lower dial chord
    ctx.fillStyle = tier.tier === 3 ? '#FFE600' : '#E8F5E9';
    ctx.font = '900 10.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(tier.name.toUpperCase(), 0, baseR - 12);

    ctx.restore();
  }

  drawCruiseShipAndScoreboard(ctx, match) {
    // 1. S.S. Kringle Cruise Ship & LED Scoreboard scaled cleanly to current layout
    const ship = this.layout.ship;
    ctx.save();
    ctx.translate(ship.cx, ship.yOffset);
    ctx.scale(ship.scale, ship.scale);
    ctx.translate(-400, 0);
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2;

    // Smokestacks
    for (const sx of [356, 424]) {
      ctx.fillStyle = PALETTE.shipRed;
      roundRectPath(ctx, sx, 12, 26, 28, 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = PALETTE.shipNavy;
      ctx.fillRect(sx, 12, 26, 8);
      ctx.strokeRect(sx, 12, 26, 8);
    }

    // Upper white deck superstructure
    ctx.fillStyle = PALETTE.shipWhite;
    roundRectPath(ctx, 276, 36, 252, 26, 5);
    ctx.fill();
    ctx.stroke();
    roundRectPath(ctx, 240, 56, 326, 26, 5);
    ctx.fill();
    ctx.stroke();

    // Cabin windows
    ctx.fillStyle = PALETTE.shipNavy;
    for (let wx = 256; wx <= 544; wx += 24) {
      ctx.fillRect(wx, 64, 12, 8);
    }

    // Ship hull (white upper, navy stripe, bright red lower)
    ctx.beginPath();
    ctx.moveTo(194, 78);
    ctx.lineTo(614, 78);
    ctx.lineTo(586, 118);
    ctx.lineTo(222, 118);
    ctx.closePath();
    ctx.fillStyle = PALETTE.shipRed;
    ctx.fill();
    ctx.stroke();

    // Navy waterline stripe
    ctx.fillStyle = PALETTE.shipNavy;
    ctx.fillRect(206, 78, 396, 11);

    // Tiny EB2 hull emblem
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '900 10.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('S.S. KRINGLE CRUISE  •  EB2', 404, 100);

    // 2. Suspended Metallic LED Scoreboard Panel
    const sx = 256;
    const sy = 110;
    const sw = 288;
    const sh = 84;

    ctx.fillStyle = PALETTE.hudHousing;
    roundRectPath(ctx, sx, sy, sw, sh, 8);
    ctx.fill();
    ctx.stroke();

    // Left: SANTA
    this.drawLedReadout(ctx, sx + 12, sy + 24, 92, 34, String(match.scores.santa).padStart(4, '0'), PALETTE.ledYellow);
    ctx.fillStyle = PALETTE.santaJacket;
    ctx.font = '900 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SANTA', sx + 58, sy + 17);
    this.drawThrowDots(ctx, sx + 28, sy + 71, match.throwsLeft.santa, match.throwsPerPlayer, PALETTE.santaBriefs);

    // Center: ROUND
    const roundDisplay = match.isSuddenDeath ? 'SD' : String(match.round);
    this.drawLedReadout(ctx, sx + 114, sy + 24, 60, 34, roundDisplay, PALETTE.ledRed);
    ctx.fillStyle = '#1A1A1A';
    ctx.font = '900 11px system-ui, sans-serif';
    ctx.fillText('ROUND', sx + 144, sy + 17);
    ctx.font = '900 10px system-ui, sans-serif';
    ctx.fillText('EB2', sx + 144, sy + 75);

    // Right: DINGLE
    this.drawLedReadout(ctx, sx + 184, sy + 24, 92, 34, String(match.scores.dingle).padStart(4, '0'), PALETTE.ledYellow);
    ctx.fillStyle = PALETTE.dingleBriefs;
    ctx.font = '900 12px system-ui, sans-serif';
    ctx.fillText('DINGLE', sx + 230, sy + 17);
    this.drawThrowDots(ctx, sx + 200, sy + 71, match.throwsLeft.dingle, match.throwsPerPlayer, PALETTE.dingleBriefs);

    // Active turn indicator arrow
    if (
      match.state === STATES.ELF_ENTRANCE ||
      match.state === STATES.PLAYER_AIM_AND_LAUNCH ||
      match.state === STATES.PHYSICS_SIMULATION
    ) {
      const arrowX = match.activePlayer === 'santa' ? sx + 58 : sx + 230;
      ctx.fillStyle = '#FFE600';
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(arrowX - 7, sy - 6);
      ctx.lineTo(arrowX + 7, sy - 6);
      ctx.lineTo(arrowX, sy + 3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }

  drawLedReadout(ctx, x, y, w, h, text, color) {
    ctx.fillStyle = PALETTE.ledBg;
    roundRectPath(ctx, x, y, w, h, 4);
    ctx.fill();
    ctx.strokeStyle = '#4B5259';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.font = '900 22px "Courier New", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + w / 2, y + h / 2 + 1);
    ctx.textBaseline = 'alphabetic';
  }

  drawThrowDots(ctx, startX, y, remaining, total, activeColor) {
    const offset = total === 1 ? 30 : 0;
    for (let i = 0; i < total; i++) {
      const cx = startX + offset + i * 20;
      ctx.fillStyle = i < remaining ? activeColor : '#50565C';
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, y, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  drawControlPod(ctx, match) {
    const pod = this.hud.pod;
    ctx.save();
    ctx.fillStyle = PALETTE.hudHousing;
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2;
    roundRectPath(ctx, pod.x, pod.y, pod.w, pod.h, this.isPortrait ? 14 : 18);
    ctx.fill();
    ctx.stroke();

    const buttons = [
      { rect: this.hud.quitBtn, label: this.quitConfirming ? 'QUIT?' : 'QUIT', warn: this.quitConfirming },
      { rect: this.hud.helpBtn, label: 'HELP', warn: false },
      { rect: this.hud.soundBtn, label: this.soundMuted ? 'MUTED' : 'SOUND', warn: false },
    ];
    for (const b of buttons) {
      ctx.fillStyle = b.warn ? '#D97706' : '#C92420';
      roundRectPath(ctx, b.rect.x, b.rect.y, b.rect.w, b.rect.h, 11);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = `900 ${this.isPortrait ? 10 : 12}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.label, b.rect.x + b.rect.w / 2, b.rect.y + b.rect.h / 2 + 0.5);
    }

    // Compass rose / porthole dial
    const c = this.hud.compass;
    const needleLen = c.r * 0.5;
    ctx.fillStyle = '#EBF3FA';
    ctx.beginPath();
    ctx.arc(c.cx, c.cy, c.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#1E2B3A';
    ctx.font = `800 ${this.isPortrait ? 7.5 : 9}px system-ui, sans-serif`;
    ctx.fillText('N', c.cx, c.cy - c.r + (this.isPortrait ? 7 : 9));
    ctx.fillText('S', c.cx, c.cy + c.r - (this.isPortrait ? 6 : 8));
    ctx.fillText('E', c.cx + c.r - (this.isPortrait ? 7 : 9), c.cy + 1);
    ctx.fillText('W', c.cx - c.r + (this.isPortrait ? 7 : 9), c.cy + 1);

    // Compass needle gently wobbles with ship roll
    const needleAngle = computeStormAngle(match.round, match.stormTime) * 1.6;
    ctx.save();
    ctx.translate(c.cx, c.cy);
    ctx.rotate(needleAngle);
    ctx.fillStyle = '#CC1E1E';
    ctx.beginPath();
    ctx.moveTo(0, -needleLen);
    ctx.lineTo(4, 0);
    ctx.lineTo(-4, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#1E2B3A';
    ctx.beginPath();
    ctx.moveTo(0, needleLen);
    ctx.lineTo(4, 0);
    ctx.lineTo(-4, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.restore();
  }

  drawPowerBar(ctx, match) {
    const powerVal = computeOscillation(match.powerPhase);
    const predictedY = predictStoppingY(powerVal);
    const activeElf = match.elves.find((e) => e.id === match.activeElfId);
    const summary = getAimTargetSummary(predictedY, activeElf ? activeElf.multiplier : 1);
    const normForY = (y) => clamp((y - MIN_TARGET_Y) / (MAX_TARGET_Y - MIN_TARGET_Y), 0, 1);

    ctx.save();
    if (this.isPortrait) {
      // Compact horizontal power gauge cleanly positioned in the open sky of portrait launchCam
      // between the left Condition dial (x <= 95) and right Iceberg (x >= 433)
      const barW = 216;
      const barH = 16;
      const barX = (this.w - barW) / 2;
      const barY = 362;

      ctx.fillStyle = 'rgba(26, 26, 26, 0.88)';
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 2;
      roundRectPath(ctx, barX - 6, barY - 18, barW + 12, barH + 24, 9);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#FFE600';
      ctx.font = '900 9.5px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('POWER', this.w / 2, barY - 9);

      const grad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
      grad.addColorStop(0, '#22C55E');
      grad.addColorStop(0.55, '#FACC15');
      grad.addColorStop(0.84, '#F97316');
      grad.addColorStop(1, '#EF4444');
      ctx.fillStyle = grad;
      roundRectPath(ctx, barX, barY, Math.max(4, barW * powerVal), barH, 4);
      ctx.fill();

      // Calibrated 100/200/300/OB ticks
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
      ctx.lineWidth = 1.5;
      for (const yMark of [ZONE_BOUNDS.Z100, ZONE_BOUNDS.Z200, ZONE_BOUNDS.Z300, ZONE_BOUNDS.STERN]) {
        const mx = barX + normForY(yMark) * barW;
        ctx.beginPath();
        ctx.moveTo(mx, barY);
        ctx.lineTo(mx, barY + barH);
        ctx.stroke();
      }

      // Live needle
      const nx = barX + powerVal * barW;
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 1.5;
      ctx.fillRect(nx - 2.5, barY - 3, 5, barH + 6);
      ctx.strokeRect(nx - 2.5, barY - 3, 5, barH + 6);

      ctx.restore();
      return;
    }

    // Landscape: crisp vertical Power Gauge neatly positioned below Control Pod & above right Christmas tree
    const hx = 710;
    const hy = 230;
    const hw = 78;
    const hh = 188;
    const hcx = hx + hw / 2;
    const gx = hx + 42;
    const gy = hy + 24;
    const gw = 22;
    const gh = 132;

    // Outer housing
    ctx.fillStyle = PALETTE.hudHousing;
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2;
    roundRectPath(ctx, hx, hy, hw, hh, 10);
    ctx.fill();
    ctx.stroke();

    // Header cleanly centered
    ctx.fillStyle = '#1E2B3A';
    ctx.font = '900 10.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('POWER', hcx, hy + 12);

    // Track
    ctx.fillStyle = '#1A1A1A';
    roundRectPath(ctx, gx, gy, gw, gh, 5);
    ctx.fill();
    ctx.stroke();

    // Gradient fill from bottom up
    const fillH = Math.max(4, gh * powerVal);
    const grad = ctx.createLinearGradient(0, gy + gh, 0, gy);
    grad.addColorStop(0, '#22C55E');
    grad.addColorStop(0.55, '#FACC15');
    grad.addColorStop(0.84, '#F97316');
    grad.addColorStop(1, '#EF4444');
    ctx.fillStyle = grad;
    roundRectPath(ctx, gx + 2, gy + gh - fillH + 2, gw - 4, Math.max(2, fillH - 4), 3);
    ctx.fill();

    // Calibrated zone ticks + labels on left side of track
    const ticks = [
      { y: ZONE_BOUNDS.Z100, label: '100' },
      { y: ZONE_BOUNDS.Z200, label: '200' },
      { y: ZONE_BOUNDS.Z300, label: '300' },
      { y: ZONE_BOUNDS.STERN, label: 'OB' },
    ];
    ctx.font = '800 9px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const tk of ticks) {
      const ty = gy + gh * (1 - normForY(tk.y));
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(gx, ty);
      ctx.lineTo(gx + gw, ty);
      ctx.stroke();
      ctx.fillStyle = tk.label === 'OB' ? '#B91C1C' : '#1E2B3A';
      ctx.fillText(tk.label, gx - 6, ty);
    }

    // Bright moving indicator bar
    const ny = gy + gh * (1 - powerVal);
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 1.5;
    ctx.fillRect(gx - 3, ny - 2.5, gw + 6, 5);
    ctx.strokeRect(gx - 3, ny - 2.5, gw + 6, 5);

    // Live target readout badge cleanly centered at bottom of power housing
    ctx.fillStyle = summary.overStern
      ? '#CC1E1E'
      : summary.isTeeter
        ? '#D97706'
        : summary.points > 0
          ? '#005C55'
          : '#334155';
    roundRectPath(ctx, hx + 5, hy + hh - 26, hw - 10, 20, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '900 8.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(summary.label, hcx, hy + hh - 16, hw - 16);

    ctx.restore();
  }

  drawBannersAndPrompts(ctx, match, timeSec) {
    const W = this.w;
    const H = this.h;
    const cx = W / 2;
    const bannerY = this.layout.bannerY;

    // Round Intro or Round Scoring banner (sized cleanly to clear Condition dial & iceberg)
    if (match.state === STATES.ROUND_INTRO || match.state === STATES.ROUND_SCORING) {
      const lines = match.bannerText.split('\n');
      const bw =
        match.state === STATES.ROUND_SCORING
          ? this.layout.scoringBannerW
          : this.layout.introBannerW;
      const bh = lines.length > 1 ? 70 : 44;
      const bx = (W - bw) / 2;

      ctx.save();
      ctx.fillStyle = '#FFFDF5';
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 3;
      roundRectPath(ctx, bx, bannerY, bw, bh, 10);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#CC1E1E';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (lines.length === 1) {
        ctx.font = `900 ${this.isPortrait ? 14.5 : 16.5}px system-ui, sans-serif`;
        ctx.fillText(lines[0], cx, bannerY + bh / 2, bw - 20);
      } else {
        ctx.font = `900 ${this.isPortrait ? 18 : 20}px system-ui, sans-serif`;
        ctx.fillText(lines[0], cx, bannerY + 23, bw - 20);
        ctx.fillStyle = '#1E2B3A';
        ctx.font = `800 ${this.isPortrait ? 15.5 : 17.5}px system-ui, sans-serif`;
        ctx.fillText(lines[1], cx, bannerY + 50, bw - 20);
      }
      ctx.restore();
    }

    // Multiplier elf sign ("Double Points, Baby!" / "Triple Points, Daddy-O!") during entrance & grab
    const activeElf = match.elves.find((e) => e.id === match.activeElfId);
    if (
      activeElf &&
      activeElf.multiplier > 1 &&
      (match.state === STATES.ELF_ENTRANCE ||
        (match.state === STATES.PLAYER_AIM_AND_LAUNCH && match.aimStep === AIM_STEPS.GRAB))
    ) {
      const signText = MULTIPLIER_SIGNS[activeElf.multiplier] || `${activeElf.multiplier}X POINTS!`;
      const mw = this.layout.multBannerW;
      const my = bannerY + 4;
      ctx.save();
      ctx.fillStyle = PALETTE.multiplierYellow;
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 3;
      roundRectPath(ctx, cx - mw / 2, my, mw, 48, 10);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#1A1A1A';
      ctx.font = `900 ${this.isPortrait ? 15.5 : 18}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`★ ${activeElf.multiplier}X: ${signText} ★`, cx, my + 24, mw - 18);
      ctx.restore();
    }

    // Slim, crisp 3-step action callout pill at very bottom (leaves slingshot elf & thrower 100% clear)
    const pillH = 26;
    const pillY = H - pillH - 8;
    const pillW = Math.min(390, W - 36);
    const touchCopy = this.isPortrait || this.isTouch;

    if (match.state === STATES.PLAYER_AIM_AND_LAUNCH) {
      let prompt = '';
      if (isAiTurn(match)) {
        prompt =
          match.aiPlan && match.aiPlan.strategy === 'knockback'
            ? 'DINGLE IS LINING UP A KNOCKBACK SHOT!'
            : 'DINGLE IS AIMING…';
      } else if (match.aimStep === AIM_STEPS.GRAB) {
        const who = match.activePlayer === 'santa' ? 'SANTA' : 'DINGLE';
        prompt = touchCopy ? `1/3 ${who}: TAP TO GRAB ELF` : `1/3 ${who}: CLICK OR SPACE TO GRAB`;
      } else if (match.aimStep === AIM_STEPS.AIM) {
        prompt = touchCopy ? '2/3 TAP TO LOCK AIM' : '2/3 CLICK OR SPACE TO LOCK AIM';
      } else {
        prompt = touchCopy ? '3/3 TAP TO LAUNCH!' : '3/3 CLICK OR SPACE TO LAUNCH!';
      }

      const pulse = 0.92 + 0.08 * Math.sin(timeSec * 6);
      ctx.save();
      ctx.globalAlpha = pulse;
      ctx.fillStyle = 'rgba(26, 26, 26, 0.88)';
      ctx.strokeStyle = isAiTurn(match) ? '#60A5FA' : '#FFE600';
      ctx.lineWidth = 2;
      roundRectPath(ctx, cx - pillW / 2, pillY, pillW, pillH, 13);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isAiTurn(match) ? '#93C5FD' : '#FFE600';
      ctx.font = '800 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(prompt, cx, pillY + pillH / 2 + 0.5, pillW - 20);
      ctx.restore();
    } else if (
      match.statusMessage &&
      (match.state === STATES.TURN_RESOLUTION ||
        match.state === STATES.ROUND_INTRO ||
        match.state === STATES.ROUND_SCORING ||
        (match.state === STATES.ELF_ENTRANCE && match.activeInterruption))
    ) {
      const sw = Math.min(410, W - 36);
      const displayMsg =
        match.state === STATES.TURN_RESOLUTION
          ? `${match.statusMessage} • ${touchCopy ? 'Tap' : 'Click / Space'}`
          : match.statusMessage;
      ctx.save();
      ctx.fillStyle = 'rgba(26, 26, 26, 0.88)';
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      roundRectPath(ctx, cx - sw / 2, pillY, sw, pillH, 13);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 12.5px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(displayMsg, cx, pillY + pillH / 2 + 0.5, sw - 20);
      ctx.restore();
    }
  }

  drawPortraitZoneCam(ctx, match, timeSec) {
    const { zoneCam } = this.layout.split;
    ctx.save();
    ctx.beginPath();
    ctx.rect(zoneCam.x, zoneCam.y, zoneCam.w, zoneCam.h);
    ctx.clip();

    // 1. Royal purple ocean backdrop
    const seaGrad = ctx.createLinearGradient(0, zoneCam.y, 0, zoneCam.y + zoneCam.h);
    seaGrad.addColorStop(0, PALETTE.oceanDeep);
    seaGrad.addColorStop(1, PALETTE.oceanTop);
    ctx.fillStyle = seaGrad;
    ctx.fillRect(zoneCam.x, zoneCam.y, zoneCam.w, zoneCam.h);

    // Subtle ocean wave ripples
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 2;
    for (let row = 0; row < 5; row++) {
      const wy = zoneCam.y + 18 + row * 54;
      const offset = Math.sin(timeSec * 1.5 + row * 1.9) * 16;
      ctx.beginPath();
      for (let wx = 20; wx < zoneCam.w; wx += 130) {
        ctx.moveTo(wx + offset, wy);
        ctx.quadraticCurveTo(wx + 20 + offset, wy - 4, wx + 40 + offset, wy);
      }
      ctx.stroke();
    }

    // Circling shark fins patrolling behind the stern 400 drop-off
    const finY = zoneCam.y + 20;
    for (const [baseX, dir, speed] of [[170, 1, 28], [370, -1, 22]]) {
      const fx = 110 + ((baseX + dir * timeSec * speed + 640) % 320);
      ctx.save();
      ctx.translate(fx, finY + Math.sin(timeSec * 3 + baseX) * 2.5);
      ctx.scale(dir, 1);
      ctx.fillStyle = PALETTE.sharkGray;
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-10, 4);
      ctx.quadraticCurveTo(-2, -13, 8, -9);
      ctx.quadraticCurveTo(4, -1, 10, 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 2. Zoomed-in wooden scoring deck (y = 600..1200)
    const yStart = 600;
    const pBL = projectZoneCamPoint(0, yStart, zoneCam);
    const pBR = projectZoneCamPoint(DECK_WIDTH, yStart, zoneCam);
    const pTL = projectZoneCamPoint(0, DECK_LENGTH, zoneCam);
    const pTR = projectZoneCamPoint(DECK_WIDTH, DECK_LENGTH, zoneCam);

    // Stern wooden edge lip
    ctx.fillStyle = '#7E6542';
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(pTL.screenX, pTL.screenY);
    ctx.lineTo(pTR.screenX, pTR.screenY);
    ctx.lineTo(pTR.screenX, pTR.screenY - 7);
    ctx.lineTo(pTL.screenX, pTL.screenY - 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Warm wooden deck trapezoid
    const deckGrad = ctx.createLinearGradient(0, pTL.screenY, 0, pBL.screenY);
    deckGrad.addColorStop(0, PALETTE.deckMid);
    deckGrad.addColorStop(1, PALETTE.deckLight);
    ctx.fillStyle = deckGrad;
    ctx.beginPath();
    ctx.moveTo(pTL.screenX, pTL.screenY);
    ctx.lineTo(pTR.screenX, pTR.screenY);
    ctx.lineTo(pBR.screenX, pBR.screenY);
    ctx.lineTo(pBL.screenX, pBL.screenY);
    ctx.closePath();
    ctx.fill();

    ctx.save();
    ctx.clip();

    // Longitudinal deck planks
    ctx.strokeStyle = 'rgba(105, 80, 46, 0.28)';
    ctx.lineWidth = 1.5;
    for (let px = 30; px < DECK_WIDTH; px += 30) {
      const a = projectZoneCamPoint(px, yStart, zoneCam);
      const b = projectZoneCamPoint(px, DECK_LENGTH, zoneCam);
      ctx.beginPath();
      ctx.moveTo(a.screenX, a.screenY);
      ctx.lineTo(b.screenX, b.screenY);
      ctx.stroke();
    }

    // High-contrast authentic 100 / 200 / 300 scoring bands
    const zoneBands = [
      { y0: ZONE_BOUNDS.Z100, y1: ZONE_BOUNDS.Z200, color: 'rgba(255,255,255,0.10)', label: '100' },
      { y0: ZONE_BOUNDS.Z200, y1: ZONE_BOUNDS.Z300, color: 'rgba(255,230,0,0.14)', label: '200' },
      { y0: ZONE_BOUNDS.Z300, y1: ZONE_BOUNDS.STERN, color: 'rgba(232,74,39,0.24)', label: '300' },
    ];

    for (const band of zoneBands) {
      const bl0 = projectZoneCamPoint(0, band.y0, zoneCam);
      const br0 = projectZoneCamPoint(DECK_WIDTH, band.y0, zoneCam);
      const bl1 = projectZoneCamPoint(0, band.y1, zoneCam);
      const br1 = projectZoneCamPoint(DECK_WIDTH, band.y1, zoneCam);

      ctx.fillStyle = band.color;
      ctx.beginPath();
      ctx.moveTo(bl0.screenX, bl0.screenY);
      ctx.lineTo(br0.screenX, br0.screenY);
      ctx.lineTo(br1.screenX, br1.screenY);
      ctx.lineTo(bl1.screenX, bl1.screenY);
      ctx.closePath();
      ctx.fill();

      // Bold white painted score line
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = band.label === '300' ? 3 : 2.5;
      ctx.beginPath();
      ctx.moveTo(bl0.screenX, bl0.screenY);
      ctx.lineTo(br0.screenX, br0.screenY);
      ctx.stroke();

      // Clear zone labels in center + subtle left margin tag so elves never obscure the band value
      const bandH = Math.abs(bl0.screenY - bl1.screenY);
      const midY = (band.y0 + band.y1) * 0.5;
      const mid = projectZoneCamPoint(DECK_WIDTH * 0.5, midY, zoneCam);
      const side = projectZoneCamPoint(24, midY, zoneCam);
      const centerSize = clamp(Math.floor(bandH * 0.56), 14, 28);

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${centerSize}px system-ui, sans-serif`;
      ctx.strokeStyle = 'rgba(26, 26, 26, 0.45)';
      ctx.lineWidth = 2.5;
      ctx.strokeText(band.label, mid.screenX, mid.screenY);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(band.label, mid.screenX, mid.screenY);

      ctx.font = '800 10.5px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(26, 26, 26, 0.55)';
      ctx.fillText(band.label, side.screenX, side.screenY);
    }

    // 3. Live aiming corridor & power target bullseye inside the Scoring Zone Cam
    let targetSummary = null;
    if (match.state === STATES.PLAYER_AIM_AND_LAUNCH && match.aimStep !== AIM_STEPS.GRAB) {
      const aimVal =
        match.aimStep === AIM_STEPS.AIM
          ? computeOscillation(match.aimPhase) * 2 - 1
          : match.lockedAim;
      const slope = (aimVal * 135) / 970;
      const rayXAt = (y) => clamp(LAUNCH_X + slope * (y - LAUNCH_Y), 0, DECK_WIDTH);
      const halfCorridor = 16;

      const x0 = rayXAt(yStart);
      const x1 = rayXAt(DECK_LENGTH);
      const cBL = projectZoneCamPoint(clamp(x0 - halfCorridor, 0, DECK_WIDTH), yStart, zoneCam);
      const cBR = projectZoneCamPoint(clamp(x0 + halfCorridor, 0, DECK_WIDTH), yStart, zoneCam);
      const cTL = projectZoneCamPoint(clamp(x1 - halfCorridor, 0, DECK_WIDTH), DECK_LENGTH, zoneCam);
      const cTR = projectZoneCamPoint(clamp(x1 + halfCorridor, 0, DECK_WIDTH), DECK_LENGTH, zoneCam);

      ctx.fillStyle = match.aimStep === AIM_STEPS.AIM ? 'rgba(255, 230, 0, 0.42)' : 'rgba(255, 230, 0, 0.22)';
      ctx.beginPath();
      ctx.moveTo(cBL.screenX, cBL.screenY);
      ctx.lineTo(cBR.screenX, cBR.screenY);
      ctx.lineTo(cTR.screenX, cTR.screenY);
      ctx.lineTo(cTL.screenX, cTL.screenY);
      ctx.closePath();
      ctx.fill();

      const pOrig = projectZoneCamPoint(x0, yStart, zoneCam);
      const pTip = projectZoneCamPoint(x1, DECK_LENGTH, zoneCam);
      ctx.strokeStyle = match.aimStep === AIM_STEPS.AIM ? 'rgba(26, 26, 26, 0.78)' : 'rgba(26, 26, 26, 0.38)';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.moveTo(pOrig.screenX, pOrig.screenY);
      ctx.lineTo(pTip.screenX, pTip.screenY);
      ctx.stroke();
      ctx.setLineDash([]);

      if (match.aimStep === AIM_STEPS.POWER) {
        const powerVal = computeOscillation(match.powerPhase);
        const predictedY = predictStoppingY(powerVal);
        const activeElf = match.elves.find((e) => e.id === match.activeElfId);
        targetSummary = getAimTargetSummary(predictedY, activeElf ? activeElf.multiplier : 1);

        const fillY = clamp(predictedY, yStart, DECK_LENGTH);
        const fillX = rayXAt(fillY);
        if (predictedY > yStart) {
          const pPL = projectZoneCamPoint(clamp(fillX - halfCorridor, 0, DECK_WIDTH), fillY, zoneCam);
          const pPR = projectZoneCamPoint(clamp(fillX + halfCorridor, 0, DECK_WIDTH), fillY, zoneCam);
          const pwrGrad = ctx.createLinearGradient(0, cBL.screenY, 0, cTL.screenY);
          pwrGrad.addColorStop(0, 'rgba(56, 224, 92, 0.76)');
          pwrGrad.addColorStop(0.65, 'rgba(255, 230, 0, 0.84)');
          pwrGrad.addColorStop(1, 'rgba(232, 45, 24, 0.90)');

          ctx.fillStyle = pwrGrad;
          ctx.beginPath();
          ctx.moveTo(cBL.screenX, cBL.screenY);
          ctx.lineTo(cBR.screenX, cBR.screenY);
          ctx.lineTo(pPR.screenX, pPR.screenY);
          ctx.lineTo(pPL.screenX, pPL.screenY);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = targetSummary.overStern ? '#FF2A2A' : '#1A1A1A';
          ctx.lineWidth = 2.2;
          ctx.stroke();
        }

        // High-contrast target bullseye along the aim corridor
        const ringY = clamp(predictedY, yStart + 6, DECK_LENGTH + 18);
        const ringX = rayXAt(Math.min(ringY, DECK_LENGTH));
        const pLand = projectZoneCamPoint(ringX, ringY, zoneCam);
        ctx.fillStyle = targetSummary.overStern ? 'rgba(255, 42, 42, 0.88)' : 'rgba(255, 255, 255, 0.95)';
        ctx.strokeStyle = '#1A1A1A';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.ellipse(pLand.screenX, pLand.screenY, 19, 8.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = targetSummary.overStern ? '#FFFFFF' : '#E11D48';
        ctx.beginPath();
        ctx.arc(pLand.screenX, pLand.screenY, 4.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // Crisp outer deck border
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(pTL.screenX, pTL.screenY);
    ctx.lineTo(pTR.screenX, pTR.screenY);
    ctx.lineTo(pBR.screenX, pBR.screenY);
    ctx.lineTo(pBL.screenX, pBL.screenY);
    ctx.closePath();
    ctx.stroke();

    // 4. Zoomed-in Elves inside the Scoring Zone Cam (y >= 585)
    const zoneElves = match.elves
      .filter((e) => e.status !== 'removed' && (e.y >= 585 || e.status === 'shark_out'))
      .slice()
      .sort((a, b) => b.y - a.y);

    for (const elf of zoneElves) {
      const isScoringFocus =
        match.state === STATES.ROUND_SCORING && elf.id === match.scoringElfId;

      if (elf.status === 'shark_out') {
        const t = clamp(elf.animTimer / SHARK_OUT_DURATION, 0, 1);
        const p = projectZoneCamPoint(clamp(elf.x, 20, DECK_WIDTH - 20), DECK_LENGTH, zoneCam);
        const s = p.scale * 0.58;
        if (t < 0.5) {
          const k = t / 0.5;
          ctx.save();
          ctx.translate(p.screenX, p.screenY - k * 22);
          ctx.rotate(k * Math.PI * 1.5);
          this.drawCartoonElfSprite(ctx, 0, 0, s, elf, timeSec, 'sliding', 0, false);
          ctx.restore();
        }
        // Splash foam burst behind stern
        const splash = Math.sin(clamp(t, 0, 1) * Math.PI);
        if (splash > 0.05) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
          ctx.beginPath();
          ctx.ellipse(p.screenX, p.screenY - 12, 22 * splash, 9 * splash, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (elf.status === 'side_fall') {
        const t = clamp(elf.animTimer / SIDE_FALL_DURATION, 0, 1);
        const p = projectZoneCamPoint(elf.x, elf.y, zoneCam);
        ctx.save();
        ctx.translate(p.screenX + elf.fallSide * t * 34, p.screenY + t * 24);
        ctx.rotate(elf.fallSide * t * Math.PI * 2);
        this.drawCartoonElfSprite(ctx, 0, 0, p.scale * 0.56, elf, timeSec, 'sliding', 0, false);
        ctx.restore();
      } else {
        const p = projectZoneCamPoint(elf.x, elf.y, zoneCam);
        const s = p.scale * 0.62;
        // Ground contact shadow + clear team ring
        ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
        ctx.beginPath();
        ctx.ellipse(p.screenX, p.screenY + 2, 16 * s, 6 * s, 0, 0, Math.PI * 2);
        ctx.fill();

        const teamRing = elf.ownerId === 'santa' ? PALETTE.santaBriefs : PALETTE.dingleBriefs;
        ctx.strokeStyle = elf.multiplier > 1 ? PALETTE.multiplierYellow : teamRing;
        ctx.lineWidth = isScoringFocus ? 3.5 : 2.2;
        ctx.beginPath();
        ctx.ellipse(p.screenX, p.screenY + 1, 18 * s, 7 * s, 0, 0, Math.PI * 2);
        ctx.stroke();

        this.drawCartoonElfSprite(
          ctx,
          p.screenX,
          p.screenY,
          s,
          elf,
          timeSec,
          elf.teetering ? 'teetering' : elf.pose,
          0,
          isScoringFocus,
          null
        );
      }
    }

    // Incoming elf indicator at bottom edge of Zone Cam while elf slides up from launch deck
    if (match.state === STATES.PHYSICS_SIMULATION) {
      const active = match.elves.find((e) => e.id === match.activeElfId);
      if (active && active.status === 'on_deck' && active.y < 585) {
        const pIn = projectZoneCamPoint(clamp(active.x, 12, DECK_WIDTH - 12), 612, zoneCam);
        const color = active.ownerId === 'santa' ? PALETTE.santaBriefs : PALETTE.dingleBriefs;
        ctx.fillStyle = color;
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(pIn.screenX, zoneCam.y + zoneCam.h - 20);
        ctx.lineTo(pIn.screenX - 10, zoneCam.y + zoneCam.h - 6);
        ctx.lineTo(pIn.screenX + 10, zoneCam.y + zoneCam.h - 6);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }

    // 5. Top-left SCORING CAM badge
    ctx.fillStyle = 'rgba(22, 29, 27, 0.78)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 1.2;
    roundRectPath(ctx, 10, zoneCam.y + 5, 122, 22, 11);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#E11D48';
    ctx.beginPath();
    ctx.arc(21, zoneCam.y + 16, 3.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 10.5px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('SCORING CAM', 30, zoneCam.y + 16.5);

    // 6. Top-right live target readout pill during Power beat
    if (targetSummary) {
      const pillW = Math.max(118, targetSummary.label.length * 8.4 + 24);
      const pillX = zoneCam.w - pillW - 10;
      const pillY = zoneCam.y + 5;
      ctx.fillStyle = targetSummary.overStern
        ? '#CC1E1E'
        : targetSummary.isTeeter
          ? '#D97706'
          : targetSummary.points > 0
            ? '#005C55'
            : 'rgba(22, 29, 27, 0.82)';
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.6;
      roundRectPath(ctx, pillX, pillY, pillW, 22, 11);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '900 11.5px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(targetSummary.label, pillX + pillW / 2, pillY + 11.5);
    }

    ctx.restore();
  }

  drawPortraitDivider(ctx) {
    const { dividerY, dividerH } = this.layout.split;
    ctx.save();
    ctx.fillStyle = PALETTE.shipNavy;
    ctx.fillRect(0, dividerY, this.w, dividerH);
    ctx.fillStyle = PALETTE.shipRed;
    ctx.fillRect(0, dividerY + 2, this.w, dividerH - 4);
    ctx.fillStyle = PALETTE.outline;
    ctx.fillRect(0, dividerY, this.w, 1.5);
    ctx.fillRect(0, dividerY + dividerH - 1.5, this.w, 1.5);
    ctx.restore();
  }

  drawPortraitScoreboard(ctx, match) {
    const h = this.layout.split.scoreboardH;
    const W = this.w;
    const activeTurn =
      match.state === STATES.ELF_ENTRANCE ||
      match.state === STATES.PLAYER_AIM_AND_LAUNCH ||
      match.state === STATES.PHYSICS_SIMULATION;

    ctx.save();
    // Nautical navy scoreboard strip with crimson accent rim
    ctx.fillStyle = PALETTE.shipNavy;
    ctx.fillRect(0, 0, W, h);
    ctx.fillStyle = PALETTE.shipRed;
    ctx.fillRect(0, h - 4, W, 4);

    // Left: SANTA score + throw dots
    const santaActive = activeTurn && match.activePlayer === 'santa';
    if (santaActive) {
      ctx.fillStyle = 'rgba(255, 230, 0, 0.14)';
      roundRectPath(ctx, 8, 5, 198, h - 13, 8);
      ctx.fill();
    }
    ctx.fillStyle = santaActive ? PALETTE.ledYellow : '#FFFFFF';
    ctx.font = '900 11px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(santaActive ? '▶ SANTA' : 'SANTA', 14, 15);
    this.drawThrowDots(ctx, 20, 34, match.throwsLeft.santa, match.throwsPerPlayer, PALETTE.santaBriefs);
    this.drawLedReadout(ctx, 114, 9, 86, 30, String(match.scores.santa).padStart(4, '0'), PALETTE.ledYellow);

    // Center: ROUND badge
    const roundDisplay = match.isSuddenDeath ? 'SD' : `${match.round}/3`;
    ctx.fillStyle = '#CBD5E1';
    ctx.font = '800 9.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('ROUND', W / 2, 11);
    this.drawLedReadout(ctx, W / 2 - 36, 17, 72, 24, roundDisplay, PALETTE.ledRed);

    // Right: DINGLE score + throw dots
    const dingleActive = activeTurn && match.activePlayer === 'dingle';
    if (dingleActive) {
      ctx.fillStyle = 'rgba(96, 165, 250, 0.18)';
      roundRectPath(ctx, W - 206, 5, 198, h - 13, 8);
      ctx.fill();
    }
    this.drawLedReadout(ctx, W - 200, 9, 86, 30, String(match.scores.dingle).padStart(4, '0'), PALETTE.ledYellow);
    ctx.fillStyle = dingleActive ? '#93C5FD' : '#FFFFFF';
    ctx.font = '900 11px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(dingleActive ? 'DINGLE ◀' : 'DINGLE', W - 14, 15);
    this.drawThrowDots(ctx, W - 92, 34, match.throwsLeft.dingle, match.throwsPerPlayer, PALETTE.dingleBriefs);

    ctx.restore();
  }
}
