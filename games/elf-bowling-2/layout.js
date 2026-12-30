// Responsive Landscape (800x600 4:3) and Split-Screen Portrait Phone (540x720 3:4)
// layout geometry for Elves in Paradise: Elf Bowling 2. Pure and DOM-free so bounds can be unit tested.

import { DECK_WIDTH, DECK_LENGTH, getZonePoints, isTeeterZone } from './physics.js';

export const LANDSCAPE_W = 800;
export const LANDSCAPE_H = 600;

export const PORTRAIT_W = 540;
export const PORTRAIT_H = 720;

export const LANDSCAPE_HUD_RECTS = {
  minimapOuter: { x: 8, y: 6, w: 76, h: 450 },
  minimapDeck: { x: 18, y: 24, w: 56, h: 414 },
  pod: { x: 670, y: 10, w: 122, h: 212 },
  quitBtn: { x: 681, y: 20, w: 100, h: 27 },
  helpBtn: { x: 681, y: 52, w: 100, h: 27 },
  soundBtn: { x: 681, y: 84, w: 100, h: 27 },
  compass: { cx: 731, cy: 168, r: 36 },
};

// In portrait split-screen mode, top-bar HTML handles Rules/Sound/Quit and the upper
// Scoring Zone Cam replaces the tiny left minimap, so on-canvas pod rects are unused.
export const PORTRAIT_HUD_RECTS = {
  minimapOuter: null,
  minimapDeck: null,
  pod: null,
  quitBtn: null,
  helpBtn: null,
  soundBtn: null,
  compass: null,
};

export const PORTRAIT_SPLIT = {
  scoreboardH: 52,
  zoneCam: { x: 0, y: 52, w: PORTRAIT_W, h: 268 },
  dividerY: 320,
  dividerH: 8,
  launchCam: { x: 0, y: 328, w: PORTRAIT_W, h: 392 },
};

export function isPortraitViewport(viewportW, viewportH) {
  return viewportW <= 640 && viewportH > viewportW;
}

export function getViewportLayout(isPortrait) {
  if (isPortrait) {
    return {
      isPortrait: true,
      w: PORTRAIT_W,
      h: PORTRAIT_H,
      hud: PORTRAIT_HUD_RECTS,
      split: PORTRAIT_SPLIT,
      ship: null,
      storm: { cx: 56, tuckedY: 382, shownY: 382, r: 34, mountY: 328 },
      iceberg: { tx: -36, ty: 176, scale: 0.85 },
      bannerY: 342,
      scoringBannerW: 344,
      introBannerW: 300,
      multBannerW: 332,
      trees: { leftX: 54, rightX: 486, baseY: 706, scale: 0.72 },
      thrower: { santaX: 150, dingleX: 390, baseY: 696, scale: 0.78 },
    };
  }

  return {
    isPortrait: false,
    w: LANDSCAPE_W,
    h: LANDSCAPE_H,
    hud: LANDSCAPE_HUD_RECTS,
    split: null,
    ship: { cx: 400, yOffset: 0, scale: 1.0 },
    storm: { cx: 400, tuckedY: 246, shownY: 246, r: 40, mountY: 194 },
    iceberg: { tx: 0, ty: 0, scale: 1.0 },
    bannerY: 306,
    scoringBannerW: 380,
    introBannerW: 320,
    multBannerW: 360,
    trees: { leftX: 112, rightX: 688, baseY: 576, scale: 1.0 },
    thrower: { santaX: 252, dingleX: 548, baseY: 582, scale: 1.0 },
  };
}

// Projects logical deck coordinates (x in [0..300], y around [600..1200+]) into the
// zoomed-in upper Scoring Zone Cam on portrait phones with gentle overhead perspective.
export function projectZoneCamPoint(x, y, zoneCam = PORTRAIT_SPLIT.zoneCam) {
  const yMin = 600;
  const yMax = DECK_LENGTH;
  const topY = zoneCam.y + 38;
  const bottomY = zoneCam.y + zoneCam.h - 12;
  const t = (y - yMin) / (yMax - yMin);

  const clampedT = Math.max(-0.25, Math.min(1.2, t));
  const halfW = 224 - clampedT * 38; // 448px wide at bottom -> 372px wide at 300 stern
  const screenX = zoneCam.x + zoneCam.w * 0.5 + ((x - DECK_WIDTH / 2) / (DECK_WIDTH / 2)) * halfW;
  const screenY = bottomY - t * (bottomY - topY);
  const scale = Math.max(0.75, 1.22 - clampedT * 0.27);

  return { screenX, screenY, scale };
}

// Projects logical deck coordinates into the lower Launch Deck pane on portrait phones
// so near side railings and launch stance stay cleanly inside the 540px width.
export function projectLaunchCamPoint(x, y, camY, launchCam = PORTRAIT_SPLIT.launchCam) {
  const horizonY = launchCam.y + 84;
  const focal = 520;
  const camHeight = 250;
  const z = (y - camY) + 520;

  const safeZ = Math.max(40, z);
  const scale = focal / safeZ;
  const screenX = launchCam.x + launchCam.w * 0.5 + (x - DECK_WIDTH / 2) * scale * 1.48;
  const screenY = horizonY + camHeight * scale;

  return { screenX, screenY, scale };
}

// Formats a crisp live target-zone readout during the Power beat.
export function getAimTargetSummary(predictedY, activeMultiplier = 1) {
  if (predictedY > DECK_LENGTH) {
    return { label: 'OVERBOARD!', points: 0, overStern: true, isTeeter: false };
  }
  const base = getZonePoints(predictedY);
  if (base === 0) {
    return { label: 'SHORT (0 PTS)', points: 0, overStern: false, isTeeter: false };
  }
  const mult = activeMultiplier > 1 ? activeMultiplier : 1;
  const points = base * mult;
  const isTeeter = isTeeterZone(predictedY);
  const prefix = mult > 1 ? `${mult}X · ` : '';
  const label = isTeeter ? `${prefix}${points} TEETER!` : `${prefix}${points} PTS`;
  return { label, points, overStern: false, isTeeter };
}

export function toIcebergCoords(canvasX, canvasY, layout) {
  const { tx, ty, scale } = layout.iceberg;
  return {
    x: (canvasX - tx) / scale,
    y: (canvasY - ty) / scale,
  };
}
