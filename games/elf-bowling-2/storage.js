// localStorage persistence for 1-Player personal best score and W/L record vs. Dingle.
// Keeps 2-Player hot-seat matches excluded per planner specification.

export const BEST_SCORE_KEY = 'dcunited-games.elf-bowling-2.best';
export const RECORD_KEY = 'dcunited-games.elf-bowling-2.record';
export const PREFS_KEY = 'dcunited-games.elf-bowling-2.prefs';

function resolveStorage(storage) {
  if (storage !== undefined) return storage;
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

export function loadStats(storage) {
  const store = resolveStorage(storage);
  let bestScore = 0;
  let wins = 0;
  let losses = 0;

  try {
    const rawBest = Number(store?.getItem(BEST_SCORE_KEY));
    if (Number.isFinite(rawBest) && rawBest > 0) bestScore = Math.floor(rawBest);
  } catch {
    // ignore unavailable storage
  }

  try {
    const rawRec = store?.getItem(RECORD_KEY);
    if (rawRec) {
      const parsed = JSON.parse(rawRec);
      if (Number.isFinite(parsed?.wins) && parsed.wins > 0) wins = Math.floor(parsed.wins);
      if (Number.isFinite(parsed?.losses) && parsed.losses > 0) losses = Math.floor(parsed.losses);
    }
  } catch {
    // ignore corrupted or unavailable storage
  }

  return { bestScore, wins, losses };
}

export function recordMatchResult({ mode, santaScore = 0, winner }, storage) {
  const store = resolveStorage(storage);
  const current = loadStats(store);
  if (mode !== '1p') {
    return { ...current, isNewBest: false };
  }

  const cleanScore = Math.max(0, Math.floor(santaScore));
  const isNewBest = cleanScore > current.bestScore;
  const next = {
    bestScore: isNewBest ? cleanScore : current.bestScore,
    wins: current.wins + (winner === 'santa' ? 1 : 0),
    losses: current.losses + (winner === 'dingle' ? 1 : 0),
  };

  try {
    store?.setItem(BEST_SCORE_KEY, String(next.bestScore));
    store?.setItem(RECORD_KEY, JSON.stringify({ wins: next.wins, losses: next.losses }));
  } catch {
    return { ...current, isNewBest: false };
  }

  return { ...next, isNewBest };
}

export function loadPrefs(storage) {
  const store = resolveStorage(storage);
  const defaults = { muted: false, classicChaos: false, hideHelp: false };
  try {
    const raw = store?.getItem(PREFS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return {
      muted: Boolean(parsed?.muted),
      classicChaos: Boolean(parsed?.classicChaos),
      hideHelp: Boolean(parsed?.hideHelp),
    };
  } catch {
    return defaults;
  }
}

export function savePrefs(prefs, storage) {
  const store = resolveStorage(storage);
  try {
    store?.setItem(PREFS_KEY, JSON.stringify({
      muted: Boolean(prefs?.muted),
      classicChaos: Boolean(prefs?.classicChaos),
      hideHelp: Boolean(prefs?.hideHelp),
    }));
  } catch {
    // ignore unavailable storage
  }
}
