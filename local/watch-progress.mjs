// Season and episode numbers keep checkmarks stable when TVmaze revises an entry's ID or date.
/** @param {{season: number, number: number | null}} episode */
export const watchKey = episode => `${episode.season}:${episode.number}`;

/**
 * @template {{season: number, number: number | null, date: string, premiereOnly?: boolean}} T
 * @param {T[]} episodes
 */
export function watchEpisodes(episodes) {
  /** @type {Map<string, T>} */
  const unique = new Map();
  for (const episode of episodes) {
    if (!episode.premiereOnly && episode.season > 0 && episode.number !== null && episode.number > 0) {
      unique.set(watchKey(episode), episode);
    }
  }
  return [...unique.values()].sort((a, b) => a.season - b.season || (a.number ?? 0) - (b.number ?? 0));
}

/**
 * @template {{season: number, number: number | null, date: string, premiereOnly?: boolean}} T
 * @param {T[]} episodes
 * @param {string[] | undefined} watched
 * @param {string} today
 */
export function progressFor(episodes, watched, today) {
  const marked = new Set(watched);
  const released = watchEpisodes(episodes).filter(episode => episode.date <= today);
  const remaining = released.filter(episode => !marked.has(watchKey(episode)));
  return { released, remaining, watchedCount: released.length - remaining.length, next: remaining[0] };
}

/**
 * @template {{season: number, number: number | null, date: string, premiereOnly?: boolean}} T
 * @param {T[]} episodes
 * @param {string[] | undefined} watched
 * @param {string} today
 */
export function seasonsFor(episodes, watched, today) {
  const regular = watchEpisodes(episodes);
  const scheduled = [...regular, ...episodes.filter(episode => episode.premiereOnly && episode.season > 0)];
  const seasons = [...new Set(scheduled.map(episode => episode.season))].sort((a, b) => a - b);
  const marked = new Set(watched);
  return seasons.map(number => {
    const released = regular.filter(episode => episode.season === number && episode.date <= today);
    const watchedCount = released.filter(episode => marked.has(watchKey(episode))).length;
    const upcoming = scheduled.filter(episode => episode.season === number && episode.date > today)
      .map(episode => episode.date).sort()[0];
    return {
      number, releasedCount: released.length, watchedCount, upcoming,
      checked: released.length > 0 && watchedCount === released.length,
      airing: released.length > 0 && Boolean(upcoming),
    };
  });
}

/** @param {unknown} input */
export function cleanWatchState(input, movie = false) {
  if (!input || typeof input !== 'object' || !('mode' in input) || !('watched' in input)
    || (input.mode !== 'watching' && input.mode !== 'later') || !Array.isArray(input.watched)
    || input.watched.length > 20000 || input.watched.some(key => typeof key !== 'string' || (movie ? key !== 'movie' : !/^[1-9]\d*:[1-9]\d*$/.test(key)))) {
    throw new Error('Invalid watch progress in this backup.');
  }
  return { mode: input.mode, watched: [...new Set(input.watched)] };
}
