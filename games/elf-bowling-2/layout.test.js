import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LANDSCAPE_W,
  LANDSCAPE_H,
  PORTRAIT_W,
  PORTRAIT_H,
  LANDSCAPE_HUD_RECTS,
  PORTRAIT_HUD_RECTS,
  PORTRAIT_SPLIT,
  isPortraitViewport,
  getViewportLayout,
  toIcebergCoords,
  projectZoneCamPoint,
  projectLaunchCamPoint,
  getAimTargetSummary,
} from './layout.js';
import { DECK_WIDTH, DECK_LENGTH, LAUNCH_Y, ZONE_BOUNDS } from './physics.js';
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

test('portrait split-screen layout partitions the 540x720 canvas cleanly with non-overlapping HUD', () => {
  const layout = getViewportLayout(true);
  assert.equal(layout.w, PORTRAIT_W);
  assert.equal(layout.h, PORTRAIT_H);
  assert.equal(layout.hud, PORTRAIT_HUD_RECTS);
  assert.equal(layout.split, PORTRAIT_SPLIT);

  // Seamless vertical partition: top scoreboard -> zoneCam -> divider -> launchCam
  const { scoreboardH, zoneCam, dividerY, dividerH, launchCam } = layout.split;
  assert.equal(zoneCam.y, scoreboardH);
  assert.equal(zoneCam.y + zoneCam.h, dividerY);
  assert.equal(dividerY + dividerH, launchCam.y);
  assert.equal(launchCam.y + launchCam.h, PORTRAIT_H);

  // Storm meter and iceberg both live in the lower launch pane without overlapping each other or crossing the divider
  const stormR = layout.storm.r + 6;
  const stormBox = {
    x: layout.storm.cx - stormR,
    y: layout.storm.shownY - stormR,
    w: stormR * 2,
    h: stormR * 2,
  };
  const it = layout.iceberg;
  const icebergBox = {
    x: 552 * it.scale + it.tx,
    y: 190 * it.scale + it.ty,
    w: (668 - 552) * it.scale,
    h: (326 - 190) * it.scale,
  };

  assert.ok(stormBox.y >= launchCam.y, 'storm meter sits cleanly inside lower pane');
  assert.ok(icebergBox.y >= launchCam.y, 'iceberg sits cleanly inside lower pane');
  assert.ok(icebergBox.x + icebergBox.w <= PORTRAIT_W, 'iceberg fits inside portrait width');
  assert.equal(rectsOverlap(stormBox, icebergBox), false, 'storm meter clears iceberg');
});

test('projectZoneCamPoint gives wide, tall, readable 100/200/300 scoring zones inside the upper portrait cam', () => {
  const { zoneCam } = PORTRAIT_SPLIT;
  const z100L = projectZoneCamPoint(0, ZONE_BOUNDS.Z100, zoneCam);
  const z100R = projectZoneCamPoint(DECK_WIDTH, ZONE_BOUNDS.Z100, zoneCam);
  const z300L = projectZoneCamPoint(0, ZONE_BOUNDS.Z300, zoneCam);
  const sternL = projectZoneCamPoint(0, DECK_LENGTH, zoneCam);
  const sternR = projectZoneCamPoint(DECK_WIDTH, DECK_LENGTH, zoneCam);

  // Stern is above Z300 which is above Z100
  assert.ok(sternL.screenY < z300L.screenY && z300L.screenY < z100L.screenY);
  // Scoring area (100..300) is genuinely tall and clear (>= 160px) and 300 band is generously legible (>= 45px)
  assert.ok(z100L.screenY - sternL.screenY >= 160, 'total scoring zone height >= 160px');
  assert.ok(z300L.screenY - sternL.screenY >= 45, '300 band height >= 45px');
  // Wide deck with side-fall ocean margins inside 540px width
  assert.ok(sternR.screenX - sternL.screenX >= 340, 'stern width >= 340px');
  assert.ok(z100L.screenX > 10 && z100R.screenX < PORTRAIT_W - 10, 'deck stays inside portrait width');
  assert.ok(sternL.screenY > zoneCam.y + 18, 'leaves room above stern for ocean & sharks');

  // Landscape Condition dial sits cleanly below the S.S. Kringle Cruise scoreboard (bottom y=194) and above horizon (y=300)
  const land = getViewportLayout(false);
  const dialOuterR = land.storm.r + 6;
  assert.ok(land.storm.shownY - dialOuterR > 194, 'landscape Condition dial clears scoreboard bottom');
  assert.ok(land.storm.shownY + dialOuterR < 300, 'landscape Condition dial clears ocean horizon');
  assert.ok(land.bannerY > land.storm.shownY + dialOuterR, 'landscape banners clear Condition dial');
});

test('projectLaunchCamPoint keeps the lower launch deck centered without clipping rails', () => {
  const { launchCam } = PORTRAIT_SPLIT;
  const nearL = projectLaunchCamPoint(0, 0, 0, launchCam);
  const nearR = projectLaunchCamPoint(DECK_WIDTH, 0, 0, launchCam);
  const launchCenter = projectLaunchCamPoint(DECK_WIDTH / 2, LAUNCH_Y, 0, launchCam);
  const farCenter = projectLaunchCamPoint(DECK_WIDTH / 2, DECK_LENGTH, 0, launchCam);

  assert.ok(nearL.screenX >= 12 && nearR.screenX <= PORTRAIT_W - 12, 'near deck edges stay inside 540px width');
  assert.ok(farCenter.screenY >= launchCam.y + 40 && farCenter.screenY < launchCenter.screenY);
  assert.ok(launchCenter.screenY > launchCam.y + 180 && launchCenter.screenY < PORTRAIT_H - 40);
});

test('getAimTargetSummary formats live target readouts for every zone and multiplier', () => {
  assert.deepEqual(getAimTargetSummary(600, 1), {
    label: 'SHORT (0 PTS)',
    points: 0,
    overStern: false,
    isTeeter: false,
  });
  assert.deepEqual(getAimTargetSummary(750, 1), {
    label: '100 PTS',
    points: 100,
    overStern: false,
    isTeeter: false,
  });
  assert.deepEqual(getAimTargetSummary(950, 1), {
    label: '200 PTS',
    points: 200,
    overStern: false,
    isTeeter: false,
  });
  assert.deepEqual(getAimTargetSummary(1100, 2), {
    label: '2X · 600 PTS',
    points: 600,
    overStern: false,
    isTeeter: false,
  });
  assert.deepEqual(getAimTargetSummary(1180, 1), {
    label: '300 TEETER!',
    points: 300,
    overStern: false,
    isTeeter: true,
  });
  assert.deepEqual(getAimTargetSummary(1180, 3), {
    label: '3X · 900 TEETER!',
    points: 900,
    overStern: false,
    isTeeter: true,
  });
  assert.deepEqual(getAimTargetSummary(1230, 1), {
    label: 'OVERBOARD!',
    points: 0,
    overStern: true,
    isTeeter: false,
  });
});

test('toIcebergCoords maps portrait and landscape clicks onto canonical iceberg hitboxes accurately', () => {
  const land = getViewportLayout(false);
  assert.equal(land.w, LANDSCAPE_W);
  assert.equal(land.h, LANDSCAPE_H);
  assert.equal(land.hud, LANDSCAPE_HUD_RECTS);
  assert.equal(land.split, null);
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
