// localStorage persistence for 1-Player personal best score and W/L record vs. Dingle.
// Keeps 2-Player hot-seat matches excluded per planner specification.

export const BEST_SCORE_KEY = 'dcunited-games.elf-bowling-2.best';
export const RECORD_KEY = 'dcunited-games.elf-bowling-2.record';

export function loadStats(storage = globalThis.localStorage) {
  let bestScore = 0;
  let wins = 0;
  let losses = 0;

  try {
    const rawBest = Number(storage?.getItem(BEST_SCORE_KEY));
    if (Number.isFinite(rawBest) && rawBest > 0) bestScore = Math.floor(rawBest);
  } catch {
    // ignore unavailable storage
  }

  try {
    const rawRec = storage?.getItem(RECORD_KEY);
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

export function recordMatchResult(
  { mode, santaScore = 0, winner },
  storage = globalThis.localStorage
) {
  const current = loadStats(storage);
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
    storage?.setItem(BEST_SCORE_KEY, String(next.bestScore));
    storage?.setItem(RECORD_KEY, JSON.stringify({ wins: next.wins, losses: next.losses }));
  } catch {
    return { ...current, isNewBest: false };
  }

  return { ...next, isNewBest };
}
