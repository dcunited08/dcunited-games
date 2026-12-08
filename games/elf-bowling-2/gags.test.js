import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_GAGS,
  loadGagsData,
  pickElfVariant,
  rollRandomInterruption,
  rollPreLaunchGag,
  pickLaunchQuip,
  pickCollisionQuip,
  pickLandingReaction,
} from './gags.js';

test('DEFAULT_GAGS stays in sync with games/elf-bowling-2/gags.json', () => {
  const jsonPath = path.join(path.dirname(new URL(import.meta.url).pathname), 'gags.json');
  const diskData = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  assert.deepEqual(DEFAULT_GAGS, diskData);
});

test('loadGagsData fetches valid JSON and falls back cleanly on network or parse error', async () => {
  const custom = { ...DEFAULT_GAGS, collision_quips: ['Custom bonk!'] };
  const loaded = await loadGagsData(async () => ({
    ok: true,
    json: async () => custom,
  }));
  assert.deepEqual(loaded.collision_quips, ['Custom bonk!']);

  const fallbackHttp = await loadGagsData(async () => ({ ok: false }));
  assert.deepEqual(fallbackHttp, DEFAULT_GAGS);

  const fallbackErr = await loadGagsData(async () => {
    throw new Error('offline');
  });
  assert.deepEqual(fallbackErr, DEFAULT_GAGS);
});

test('pickElfVariant respects weighted distribution across all 4 variants', () => {
  assert.equal(pickElfVariant(DEFAULT_GAGS, () => 0.10).id, 'standard');
  assert.equal(pickElfVariant(DEFAULT_GAGS, () => 0.75).id, 'sunburned');
  assert.equal(pickElfVariant(DEFAULT_GAGS, () => 0.88).id, 'hairy');
  assert.equal(pickElfVariant(DEFAULT_GAGS, () => 0.98).id, 'censored');
  assert.equal(pickElfVariant(DEFAULT_GAGS, () => 0.9999).id, 'censored');
});

test('rollRandomInterruption triggers elevator_snag, falling_moai, or null based on probability', () => {
  const snag = rollRandomInterruption(DEFAULT_GAGS, () => 0.01);
  assert.equal(snag.id, 'elevator_snag');
  assert.equal(snag.forfeit_in_classic_chaos, false);

  const moai = rollRandomInterruption(DEFAULT_GAGS, () => 0.055);
  assert.equal(moai.id, 'falling_moai');
  assert.equal(moai.forfeit_in_classic_chaos, true);
  assert.equal(moai.quip, 'Hi there.');

  assert.equal(rollRandomInterruption(DEFAULT_GAGS, () => 0.5), null);
});

test('rollPreLaunchGag returns protest sign, idle prop gag, or null', () => {
  // First rng > 0.6 skips idle gag
  assert.equal(rollPreLaunchGag(DEFAULT_GAGS, () => 0.8), null);

  // Protest sign branch (first rng < 0.6, second rng < 0.35)
  const seqSign = [0.2, 0.1, 0.0];
  let i = 0;
  const signGag = rollPreLaunchGag(DEFAULT_GAGS, () => seqSign[i++ % seqSign.length]);
  assert.equal(signGag.kind, 'protest_sign');
  assert.equal(signGag.text, DEFAULT_GAGS.protest_signs[0]);

  // Idle prop gag branch (first rng < 0.6, second rng >= 0.35)
  const seqProp = [0.2, 0.7, 0.99];
  let j = 0;
  const propGag = rollPreLaunchGag(DEFAULT_GAGS, () => seqProp[j++ % seqProp.length]);
  assert.equal(propGag.kind, 'idle_prop');
  assert.equal(propGag.id, 'crabs_gag');
  assert.equal(propGag.prop, 'two_crabs');
});

test('quip and landing reaction pickers cover all score tiers and rare fart gag', () => {
  assert.ok(DEFAULT_GAGS.launch_quips.includes(pickLaunchQuip(DEFAULT_GAGS, () => 0.2)));
  assert.ok(DEFAULT_GAGS.collision_quips.includes(pickCollisionQuip(DEFAULT_GAGS, () => 0.5)));

  // Rare fart gag (first rng < 0.12)
  const fart = pickLandingReaction(DEFAULT_GAGS, 200, () => 0.05);
  assert.equal(fart.isFart, true);
  assert.equal(fart.text, 'Clear the deck!');

  // Normal zone reactions (first rng >= 0.12)
  const seq = [0.5, 0.0];
  const makeRng = () => {
    let idx = 0;
    return () => seq[idx++ % seq.length];
  };
  assert.ok(DEFAULT_GAGS.landing_reactions.short.includes(pickLandingReaction(DEFAULT_GAGS, 0, makeRng()).text));
  assert.ok(DEFAULT_GAGS.landing_reactions.score_100_200.includes(pickLandingReaction(DEFAULT_GAGS, 100, makeRng()).text));
  assert.ok(DEFAULT_GAGS.landing_reactions.score_100_200.includes(pickLandingReaction(DEFAULT_GAGS, 200, makeRng()).text));
  assert.ok(DEFAULT_GAGS.landing_reactions.score_300.includes(pickLandingReaction(DEFAULT_GAGS, 300, makeRng()).text));
  assert.ok(DEFAULT_GAGS.landing_reactions.score_400.includes(pickLandingReaction(DEFAULT_GAGS, 400, makeRng()).text));
});
