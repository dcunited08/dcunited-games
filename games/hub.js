// Shared home-hub state helpers for dcunited-games.
// Browser: window.GamesHub. Node: require('./hub.js').
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GamesHub = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  const RECENT_KEY = 'dcunited-games.recent';
  const LOGIC_PUZZLES = [
    'star-battle',
    'killer-sudoku',
    'nonograms',
    'numberlink',
    'nurikabe',
    'slitherlink',
    'logic-grid',
    'hashi',
    'futoshiki',
    'tents',
    'light-up',
    'calcudoku',
    'binairo',
    'jigsaw-sudoku',
  ];

  function readNumber(storage, key) {
    if (!storage || !key) return 0;
    try {
      const n = Number(storage.getItem(key));
      return Number.isFinite(n) && n > 0 ? n : 0;
    } catch {
      return 0;
    }
  }

  function readLogicSolvedTotal(storage) {
    let total = 0;
    for (const name of LOGIC_PUZZLES) {
      total += readNumber(storage, `dcunited-games.logic.${name}.solved`);
    }
    return total;
  }

  function readRecent(storage) {
    if (!storage) return {};
    try {
      const raw = storage.getItem(RECENT_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      const clean = {};
      for (const [id, ts] of Object.entries(parsed)) {
        if (typeof ts === 'number' && Number.isFinite(ts) && ts > 0) {
          clean[id] = ts;
        }
      }
      return clean;
    } catch {
      return {};
    }
  }

  function recordPlay(storage, gameId, now) {
    const ts = now === undefined ? Date.now() : now;
    if (!storage || typeof gameId !== 'string' || !gameId) return;
    if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0) return;
    const recent = readRecent(storage);
    recent[gameId] = ts;
    try {
      storage.setItem(RECENT_KEY, JSON.stringify(recent));
    } catch {
      // Ignore quota / privacy mode errors.
    }
  }

  function formatRelativeTime(timestamp, now) {
    const ref = now === undefined ? Date.now() : now;
    if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp <= 0) return '';
    const diff = ref - timestamp;
    if (diff < 0) return '';
    const minute = 60 * 1000;
    const hour = 60 * minute;
    const day = 24 * hour;
    if (diff < minute) return 'Just now';
    if (diff < hour) return `${Math.floor(diff / minute)}m ago`;
    if (diff < day) return `${Math.floor(diff / hour)}h ago`;
    const days = Math.floor(diff / day);
    if (days === 1) return 'Yesterday';
    if (days < 7) return `${days}d ago`;
    if (days < 28) return `${Math.floor(days / 7)}w ago`;
    return `${Math.floor(days / 30) || 1}mo ago`;
  }

  function formatPlayedLabel(relativeTime) {
    if (!relativeTime) return '';
    if (relativeTime === 'Just now') return 'Played just now';
    if (relativeTime === 'Yesterday') return 'Played yesterday';
    return `Played ${relativeTime}`;
  }

  function formatScoreBadge(value, style) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return '';
    const formatted = value.toLocaleString('en-US');
    if (style === 'wins') return `${formatted} ${value === 1 ? 'win' : 'wins'}`;
    if (style === 'crowns') return `${formatted} ${value === 1 ? 'crown' : 'crowns'}`;
    if (style === 'solved') return `${formatted} solved`;
    return `Best: ${formatted}`;
  }

  function buildHubSummary(games, storage, now) {
    const ref = now === undefined ? Date.now() : now;
    const recent = readRecent(storage);
    const enriched = games.map((game) => {
      const best = game.isLogicHub
        ? readLogicSolvedTotal(storage)
        : readNumber(storage, game.bestKey);
      const lastPlayed = recent[game.id] || 0;
      const relativeTime = formatRelativeTime(lastPlayed, ref);
      return {
        ...game,
        best,
        bestLabel: formatScoreBadge(best, game.bestStyle),
        lastPlayed,
        relativeTime,
        playedLabel: formatPlayedLabel(relativeTime),
        isRecent: lastPlayed > 0 && (ref - lastPlayed) < 24 * 60 * 60 * 1000,
      };
    });

    const bestsSaved = enriched.filter((g) => g.best > 0).length;
    const totalGames = enriched.length;
    const gamesWord = totalGames === 1 ? 'game' : 'games';
    const bestsWord = bestsSaved === 1 ? 'best' : 'bests';
    const summaryText = bestsSaved > 0
      ? `${totalGames} ${gamesWord} · ${bestsSaved} ${bestsWord} saved`
      : `${totalGames} ${gamesWord}`;
    const mobileSummaryText = bestsSaved > 0
      ? `${bestsSaved} ${bestsWord}`
      : `${totalGames} ${gamesWord}`;

    const jumpBackIn = enriched
      .filter((g) => g.lastPlayed > 0 || g.best > 0)
      .sort((a, b) => (b.lastPlayed - a.lastPlayed) || (b.best - a.best))
      .slice(0, 3);

    return {
      totalGames,
      bestsSaved,
      summaryText,
      mobileSummaryText,
      games: enriched,
      jumpBackIn,
    };
  }

  function filterGames(games, category) {
    const items = !category || category === 'all'
      ? games.slice()
      : games.filter((g) => g.category === category);
    const countLabel = `Showing ${items.length} ${items.length === 1 ? 'game' : 'games'}`;
    return { items, countLabel };
  }

  return {
    RECENT_KEY,
    LOGIC_PUZZLES,
    readNumber,
    readLogicSolvedTotal,
    readRecent,
    recordPlay,
    formatRelativeTime,
    formatPlayedLabel,
    formatScoreBadge,
    buildHubSummary,
    filterGames,
  };
}));
