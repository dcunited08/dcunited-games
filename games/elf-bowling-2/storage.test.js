import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BEST_SCORE_KEY,
  RECORD_KEY,
  PREFS_KEY,
  loadStats,
  recordMatchResult,
  loadPrefs,
  savePrefs,
} from './storage.js';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };
}

test('loadStats returns defaults on empty or corrupted storage', () => {
  const mem = makeMemoryStorage();
  assert.deepEqual(loadStats(mem), { bestScore: 0, wins: 0, losses: 0 });

  mem.setItem(BEST_SCORE_KEY, 'not-a-number');
  mem.setItem(RECORD_KEY, '{bad json');
  assert.deepEqual(loadStats(mem), { bestScore: 0, wins: 0, losses: 0 });

  // Safe when storage throws
  const broken = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
  };
  assert.deepEqual(loadStats(broken), { bestScore: 0, wins: 0, losses: 0 });
  assert.deepEqual(recordMatchResult({ mode: '1p', santaScore: 900, winner: 'santa' }, broken), {
    bestScore: 0,
    wins: 0,
    losses: 0,
    isNewBest: false,
  });
});

test('recordMatchResult persists 1-Player Santa best score and W/L record, excluding 2-Player matches', () => {
  const mem = makeMemoryStorage();

  // 2P match must NOT mutate personal best or W/L record
  const res2p = recordMatchResult({ mode: '2p', santaScore: 2400, winner: 'santa' }, mem);
  assert.equal(res2p.bestScore, 0);
  assert.equal(res2p.wins, 0);
  assert.equal(res2p.losses, 0);
  assert.equal(res2p.isNewBest, false);

  // 1P Santa win updates best score and wins
  const res1 = recordMatchResult({ mode: '1p', santaScore: 1250, winner: 'santa' }, mem);
  assert.equal(res1.bestScore, 1250);
  assert.equal(res1.wins, 1);
  assert.equal(res1.losses, 0);
  assert.equal(res1.isNewBest, true);
  assert.equal(mem.getItem(BEST_SCORE_KEY), '1250');

  // 1P Dingle win increments losses without lowering best score
  const res2 = recordMatchResult({ mode: '1p', santaScore: 800, winner: 'dingle' }, mem);
  assert.equal(res2.bestScore, 1250);
  assert.equal(res2.wins, 1);
  assert.equal(res2.losses, 1);
  assert.equal(res2.isNewBest, false);

  // Reloading returns persisted stats
  assert.deepEqual(loadStats(mem), { bestScore: 1250, wins: 1, losses: 1 });
});

test('loadPrefs and savePrefs persist settings safely even when localStorage throws', () => {
  const mem = makeMemoryStorage();
  assert.deepEqual(loadPrefs(mem), { muted: false, classicChaos: false, hideHelp: false });
  savePrefs({ muted: true, classicChaos: true, hideHelp: true }, mem);
  assert.deepEqual(loadPrefs(mem), { muted: true, classicChaos: true, hideHelp: true });

  const broken = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
  };
  assert.deepEqual(loadPrefs(broken), { muted: false, classicChaos: false, hideHelp: false });
  assert.doesNotThrow(() => savePrefs({ muted: true }, broken));
});
