// Responsive Landscape (800x600 4:3) and Portrait Phone (540x720 3:4) layout geometry
// for Elves in Paradise: Elf Bowling 2. Pure and DOM-free so bounds can be unit tested.

export const LANDSCAPE_W = 800;
export const LANDSCAPE_H = 600;

export const PORTRAIT_W = 540;
export const PORTRAIT_H = 720;

export const LANDSCAPE_HUD_RECTS = {
  minimapOuter: { x: 8, y: 6, w: 76, h: 450 },
  minimapDeck: { x: 18, y: 24, w: 56, h: 414 },
  pod: { x: 672, y: 12, w: 120, h: 198 },
  quitBtn: { x: 686, y: 24, w: 92, h: 24 },
  helpBtn: { x: 686, y: 54, w: 92, h: 24 },
  soundBtn: { x: 686, y: 84, w: 92, h: 24 },
  compass: { cx: 732, cy: 158, r: 36 },
};

export const PORTRAIT_HUD_RECTS = {
  minimapOuter: { x: 8, y: 8, w: 58, h: 432 },
  minimapDeck: { x: 16, y: 24, w: 42, h: 400 },
  pod: { x: 454, y: 10, w: 78, h: 146 },
  quitBtn: { x: 461, y: 18, w: 64, h: 22 },
  helpBtn: { x: 461, y: 44, w: 64, h: 22 },
  soundBtn: { x: 461, y: 70, w: 64, h: 22 },
  compass: { cx: 493, cy: 124, r: 24 },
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
      ship: { cx: 270, yOffset: -2, scale: 0.78 },
      storm: { cx: 270, tuckedY: 104, shownY: 248, r: 40 },
      iceberg: { tx: -162, ty: 54, scale: 1.0 },
      bannerY: 174,
      scoringBannerW: 344,
      introBannerW: 296,
      multBannerW: 330,
      trees: { leftX: 60, rightX: 480, baseY: 706, scale: 0.82 },
      thrower: { santaX: 152, dingleX: 388, baseY: 716, scale: 0.84 },
    };
  }

  return {
    isPortrait: false,
    w: LANDSCAPE_W,
    h: LANDSCAPE_H,
    hud: LANDSCAPE_HUD_RECTS,
    ship: { cx: 400, yOffset: 0, scale: 1.0 },
    storm: { cx: 400, tuckedY: 128, shownY: 258, r: 45 },
    iceberg: { tx: 0, ty: 0, scale: 1.0 },
    bannerY: 210,
    scoringBannerW: 380,
    introBannerW: 320,
    multBannerW: 350,
    trees: { leftX: 112, rightX: 688, baseY: 576, scale: 1.0 },
    thrower: { santaX: 252, dingleX: 548, baseY: 595, scale: 1.0 },
  };
}

export function toIcebergCoords(canvasX, canvasY, layout) {
  const { tx, ty, scale } = layout.iceberg;
  return {
    x: (canvasX - tx) / scale,
    y: (canvasY - ty) / scale,
  };
}
