// Keep provider IDs stable across title, date and platform changes. TV IDs stay unchanged.
const movieBase = 10_000_000;
export const movieId = id => movieBase + id;
export const isMovieId = id => Number.isSafeInteger(id) && id > movieBase && id <= movieBase + 2_147_483_647;
export const validId = id => Number.isSafeInteger(id) && id > 0 && (id <= movieBase || isMovieId(id));

/** @param {{access?: string,dates?:{subscription?:string},premiereDate?:string}} movie */
export const movieLabel = movie => movie.access === 'rental' ? 'Paid rental' : movie.dates?.subscription && movie.dates.subscription===movie.premiereDate ? 'Subscription' : 'OTT release';

/** @param {import('../app/lib/types').Show} show
 * @returns {import('../app/lib/types').Episode[]} */
export function releaseEntries(show) {
  if (show.mediaType !== 'movie') return show.episodes;
  // Only the shared calendar needs an entry. Movies have no episodes or seasons.
  const dates=show.dates||{};
  const entries=show.premiereDate && ![dates.rental,dates.subscription].includes(show.premiereDate) ? [{
    id: show.id, date: show.premiereDate, movie: true, number: null, season: 0,
    name: movieLabel(show), premiereOnly: true,
  }] : [];
  for(const [kind,name] of Object.entries({theater:'In theaters',rental:'Paid rental',subscription:'Included with subscription'})){
    if(dates[kind])entries.push({id:show.id,date:dates[kind],movie:true,number:null,season:0,name,kind,premiereOnly:true})
  }
  return entries.sort((a,b)=>a.date.localeCompare(b.date));
}
