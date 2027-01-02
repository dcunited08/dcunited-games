const test = require('node:test');
const assert = require('node:assert/strict');
const Hub = require('./hub.js');

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(key, String(value)); },
    removeItem(key) { map.delete(key); },
  };
}

function throwingStorage() {
  return {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
  };
}

const CATALOG = [
  { id: 'snake', name: 'Snake', href: 'games/snake/index.html', category: 'arcade', bestKey: 'dcunited-games.snake.best', bestStyle: 'best' },
  { id: 'elf-bowling', name: 'Elf Bowling', href: 'games/elf-bowling/index.html', category: 'arcade', bestKey: 'dcunited-games.elf-bowling.best', bestStyle: 'best' },
  { id: 'elf-bowling-2', name: 'Elf Bowling 2', href: 'games/elf-bowling-2/index.html', category: 'arcade', bestKey: 'dcunited-games.elf-bowling-2.best', bestStyle: 'best' },
  { id: 'chickens-vs-pigs', name: 'Chickens vs Pigs', href: 'games/chickens-vs-pigs/index.html', category: 'board', bestKey: 'dcunited-games.chickens-vs-pigs.wins', bestStyle: 'wins' },
  { id: 'wars-of-the-roses', name: 'Wars of the Roses', href: 'games/wars-of-the-roses/index.html', category: 'board', bestKey: 'dcunited-games.wars-of-the-roses.crowns', bestStyle: 'crowns' },
  { id: 'nonograms', name: 'Nonograms', href: 'games/nonograms/index.html', category: 'puzzles', bestKey: 'dcunited-games.logic.nonograms.solved', bestStyle: 'solved' },
  { id: 'logic', name: 'Logic puzzles', href: 'games/logic/index.html', category: 'puzzles', isLogicHub: true, bestStyle: 'solved' },
];

test('readNumber returns positive numbers and defaults to 0 on invalid or failing storage', () => {
  const s = memoryStorage({ ok: '1420', zero: '0', neg: '-5', bad: 'abc', inf: 'Infinity' });
  assert.equal(Hub.readNumber(s, 'ok'), 1420);
  assert.equal(Hub.readNumber(s, 'zero'), 0);
  assert.equal(Hub.readNumber(s, 'neg'), 0);
  assert.equal(Hub.readNumber(s, 'bad'), 0);
  assert.equal(Hub.readNumber(s, 'inf'), 0);
  assert.equal(Hub.readNumber(s, 'missing'), 0);
  assert.equal(Hub.readNumber(null, 'ok'), 0);
  assert.equal(Hub.readNumber(throwingStorage(), 'ok'), 0);
});

test('readLogicSolvedTotal sums solved counts across logic hub puzzles (excluding top-level nonograms)', () => {
  assert.equal(Hub.LOGIC_PUZZLES.includes('nonograms'), false);
  const s = memoryStorage({
    'dcunited-games.logic.star-battle.solved': '3',
    'dcunited-games.logic.killer-sudoku.solved': '5',
    'dcunited-games.logic.nonograms.solved': '9',
    'dcunited-games.logic.binairo.solved': 'bad',
    'dcunited-games.logic.hashi.solved': '2',
  });
  assert.equal(Hub.readLogicSolvedTotal(s), 10);
  assert.equal(Hub.readLogicSolvedTotal(memoryStorage()), 0);
});

test('readRecent and recordPlay persist timestamps safely', () => {
  const s = memoryStorage();
  assert.deepEqual(Hub.readRecent(s), {});
  Hub.recordPlay(s, 'snake', 10000);
  Hub.recordPlay(s, 'logic', 25000);
  assert.deepEqual(Hub.readRecent(s), { snake: 10000, logic: 25000 });

  // Ignores bad inputs and storage errors
  Hub.recordPlay(s, '', 30000);
  Hub.recordPlay(s, 'snake', -1);
  assert.deepEqual(Hub.readRecent(s), { snake: 10000, logic: 25000 });
  assert.doesNotThrow(() => Hub.recordPlay(throwingStorage(), 'snake', 1000));
  assert.doesNotThrow(() => Hub.recordPlay(null, 'snake', 1000));

  // Tolerates corrupted JSON and non-object values
  assert.deepEqual(Hub.readRecent(memoryStorage({ [Hub.RECENT_KEY]: '{bad' })), {});
  assert.deepEqual(Hub.readRecent(memoryStorage({ [Hub.RECENT_KEY]: '[1,2]' })), {});
  assert.deepEqual(Hub.readRecent(memoryStorage({ [Hub.RECENT_KEY]: '{"a":123,"b":-5,"c":"x"}' })), { a: 123 });
  assert.deepEqual(Hub.readRecent(throwingStorage()), {});
});

test('formatRelativeTime formats elapsed times cleanly', () => {
  const now = 1_700_000_000_000;
  const min = 60 * 1000;
  const hr = 60 * min;
  const day = 24 * hr;

  assert.equal(Hub.formatRelativeTime(0, now), '');
  assert.equal(Hub.formatRelativeTime(NaN, now), '');
  assert.equal(Hub.formatRelativeTime(now + 5000, now), '');
  assert.equal(Hub.formatRelativeTime(now - 20 * 1000, now), 'Just now');
  assert.equal(Hub.formatRelativeTime(now - 15 * min, now), '15m ago');
  assert.equal(Hub.formatRelativeTime(now - 3 * hr, now), '3h ago');
  assert.equal(Hub.formatRelativeTime(now - 30 * hr, now), 'Yesterday');
  assert.equal(Hub.formatRelativeTime(now - 4 * day, now), '4d ago');
  assert.equal(Hub.formatRelativeTime(now - 14 * day, now), '2w ago');
  assert.equal(Hub.formatRelativeTime(now - 65 * day, now), '2mo ago');
});

test('formatPlayedLabel prefixes relative time naturally', () => {
  assert.equal(Hub.formatPlayedLabel(''), '');
  assert.equal(Hub.formatPlayedLabel('Just now'), 'Played just now');
  assert.equal(Hub.formatPlayedLabel('Yesterday'), 'Played yesterday');
  assert.equal(Hub.formatPlayedLabel('15m ago'), 'Played 15m ago');
});

test('formatScoreBadge formats all game stat styles with commas', () => {
  assert.equal(Hub.formatScoreBadge(0, 'best'), '');
  assert.equal(Hub.formatScoreBadge(1420, 'best'), 'Best: 1,420');
  assert.equal(Hub.formatScoreBadge(1, 'wins'), '1 win');
  assert.equal(Hub.formatScoreBadge(8, 'wins'), '8 wins');
  assert.equal(Hub.formatScoreBadge(1, 'crowns'), '1 crown');
  assert.equal(Hub.formatScoreBadge(12, 'crowns'), '12 crowns');
  assert.equal(Hub.formatScoreBadge(1, 'solved'), '1 solved');
  assert.equal(Hub.formatScoreBadge(9, 'solved'), '9 solved');
  assert.equal(Hub.formatScoreBadge(42, 'other'), 'Best: 42');
});

test('buildHubSummary aggregates real scores, recent sessions, and Jump back in top 3', () => {
  const now = 1_700_000_000_000;
  const min = 60 * 1000;
  const day = 24 * 60 * min;

  // Empty storage: no jump-back-in items, clean summary
  const empty = Hub.buildHubSummary(CATALOG, memoryStorage(), now);
  assert.equal(empty.totalGames, 7);
  assert.equal(empty.bestsSaved, 0);
  assert.equal(empty.summaryText, '7 games');
  assert.equal(empty.mobileSummaryText, '7 games');
  assert.deepEqual(empty.jumpBackIn, []);

  // Single best saved: singular grammar
  const one = Hub.buildHubSummary(CATALOG, memoryStorage({
    'dcunited-games.snake.best': '50',
  }), now);
  assert.equal(one.bestsSaved, 1);
  assert.equal(one.summaryText, '7 games · 1 best saved');
  assert.equal(one.mobileSummaryText, '1 best');
  assert.equal(one.jumpBackIn.length, 1);
  assert.equal(one.jumpBackIn[0].id, 'snake');

  // Populated storage: sorts by lastPlayed desc, then best desc, capped at 3
  const s = memoryStorage({
    'dcunited-games.snake.best': '1420',
    'dcunited-games.elf-bowling.best': '218',
    'dcunited-games.chickens-vs-pigs.wins': '8',
    'dcunited-games.logic.star-battle.solved': '4',
    'dcunited-games.logic.hashi.solved': '5',
    'dcunited-games.logic.nonograms.solved': '6',
    [Hub.RECENT_KEY]: JSON.stringify({
      'elf-bowling': now - day,
      snake: now - 15 * min,
      logic: now - 2 * day,
      'wars-of-the-roses': now - 5 * day,
    }),
  });
  const summary = Hub.buildHubSummary(CATALOG, s, now);
  assert.equal(summary.bestsSaved, 5);
  assert.equal(summary.summaryText, '7 games · 5 bests saved');
  assert.equal(summary.mobileSummaryText, '5 bests');
  assert.deepEqual(summary.jumpBackIn.map((g) => g.id), ['snake', 'elf-bowling', 'logic']);
  assert.equal(summary.jumpBackIn[0].bestLabel, 'Best: 1,420');
  assert.equal(summary.jumpBackIn[0].relativeTime, '15m ago');
  assert.equal(summary.jumpBackIn[0].playedLabel, 'Played 15m ago');
  assert.equal(summary.jumpBackIn[2].best, 9);
  assert.equal(summary.jumpBackIn[2].bestLabel, '9 solved');
  const nono = summary.games.find((g) => g.id === 'nonograms');
  assert.equal(nono.best, 6);
  assert.equal(nono.bestLabel, '6 solved');
});

test('filterGames filters by category and formats count label', () => {
  const all = Hub.filterGames(CATALOG, 'all');
  assert.equal(all.items.length, 7);
  assert.equal(all.countLabel, 'Showing 7 games');

  const puzzles = Hub.filterGames(CATALOG, 'puzzles');
  assert.equal(puzzles.items.length, 2);
  assert.equal(puzzles.countLabel, 'Showing 2 games');

  const board = Hub.filterGames(CATALOG, 'board');
  assert.equal(board.items.length, 2);
  assert.equal(board.countLabel, 'Showing 2 games');

  const unknown = Hub.filterGames(CATALOG, 'rpg');
  assert.equal(unknown.items.length, 0);
  assert.equal(unknown.countLabel, 'Showing 0 games');
});
