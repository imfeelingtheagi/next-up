// Keep provider IDs stable across title, date and platform changes. TV IDs stay unchanged.
const movieBase = 10_000_000;
export const movieId = id => movieBase + id;
export const isMovieId = id => Number.isSafeInteger(id) && id > movieBase && id <= movieBase + 2_147_483_647;
export const validId = id => Number.isSafeInteger(id) && id > 0 && (id <= movieBase || isMovieId(id));

/** @param {{access?: string}} movie */
export const movieLabel = movie => movie.access === 'rental' ? 'Paid rental' : 'OTT release';

/** @param {import('../app/lib/types').Show} show
 * @returns {import('../app/lib/types').Episode[]} */
export function releaseEntries(show) {
  if (show.mediaType !== 'movie') return show.episodes;
  // Only the shared calendar needs an entry. Movies have no episodes or seasons.
  return show.premiereDate ? [{
    id: show.id, date: show.premiereDate, movie: true, number: null, season: 0,
    name: movieLabel(show), premiereOnly: true,
  }] : [];
}
