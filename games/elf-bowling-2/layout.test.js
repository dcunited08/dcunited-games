import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LANDSCAPE_W,
  LANDSCAPE_H,
  PORTRAIT_W,
  PORTRAIT_H,
  LANDSCAPE_HUD_RECTS,
  PORTRAIT_HUD_RECTS,
  isPortraitViewport,
  getViewportLayout,
  toIcebergCoords,
} from './layout.js';
import { createIcebergState, handleIcebergClick, isInIcebergZone } from './iceberg.js';

function rectsOverlap(a, b) {
  return !(
    a.x + a.w <= b.x ||
    b.x + b.w <= a.x ||
    a.y + a.h <= b.y ||
    b.y + b.h <= a.y
  );
}

test('isPortraitViewport activates portrait mode on narrow portrait phones only', () => {
  assert.equal(isPortraitViewport(390, 844), true);
  assert.equal(isPortraitViewport(430, 932), true);
  assert.equal(isPortraitViewport(844, 390), false); // landscape phone
  assert.equal(isPortraitViewport(1280, 720), false); // desktop
  assert.equal(isPortraitViewport(768, 1024), false); // iPad portrait uses 4:3
});

test('portrait layout keeps minimap, ship, control pod, storm meter, and iceberg non-overlapping', () => {
  const layout = getViewportLayout(true);
  assert.equal(layout.w, PORTRAIT_W);
  assert.equal(layout.h, PORTRAIT_H);
  assert.equal(layout.hud, PORTRAIT_HUD_RECTS);

  // Ship bounding box in portrait (center x=270, width ~328, y: 6..158)
  const shipBox = { x: 106, y: 6, w: 328, h: 152 };
  // Storm meter bounding box at shown position
  const stormR = layout.storm.r + 6;
  const stormBox = {
    x: layout.storm.cx - stormR,
    y: layout.storm.shownY - stormR,
    w: stormR * 2,
    h: stormR * 2,
  };
  // Iceberg rendered bounding box from canonical (552..668, 190..326)
  const it = layout.iceberg;
  const icebergBox = {
    x: 552 * it.scale + it.tx,
    y: 190 * it.scale + it.ty,
    w: (668 - 552) * it.scale,
    h: (326 - 190) * it.scale,
  };

  assert.equal(rectsOverlap(layout.hud.minimapOuter, shipBox), false, 'minimap clears ship');
  assert.equal(rectsOverlap(layout.hud.pod, shipBox), false, 'control pod clears ship');
  assert.equal(rectsOverlap(layout.hud.pod, icebergBox), false, 'control pod clears iceberg');
  assert.equal(rectsOverlap(stormBox, icebergBox), false, 'storm meter clears iceberg');
  assert.equal(rectsOverlap(stormBox, shipBox), false, 'storm meter clears scoreboard');
});

test('toIcebergCoords maps portrait and landscape clicks onto canonical iceberg hitboxes accurately', () => {
  const land = getViewportLayout(false);
  assert.equal(land.w, LANDSCAPE_W);
  assert.equal(land.h, LANDSCAPE_H);
  assert.equal(land.hud, LANDSCAPE_HUD_RECTS);
  assert.deepEqual(toIcebergCoords(618, 266, land), { x: 618, y: 266 });

  const port = getViewportLayout(true);
  const ice = createIcebergState();
  // Tap at the portrait screen coordinates of the weak spot
  const screenX = ice.weakSpot.x * port.iceberg.scale + port.iceberg.tx;
  const screenY = ice.weakSpot.y * port.iceberg.scale + port.iceberg.ty;
  const canonical = toIcebergCoords(screenX, screenY, port);

  assert.equal(isInIcebergZone(canonical.x, canonical.y), true);
  const hit = handleIcebergClick(ice, canonical.x, canonical.y);
  assert.equal(hit.hit, true);
  assert.equal(hit.type, 'weak_spot_crack');
});
