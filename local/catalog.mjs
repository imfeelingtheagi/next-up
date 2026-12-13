import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { releaseToday } from './features.mjs';
export const seed = JSON.parse(readFileSync(new URL('../app/data/starter-shows.json', import.meta.url), 'utf8'));
export const starterIds = [78665, 56778, 38052, 84261, 82227];
const indianLanguages = new Set([
  'assamese', 'bengali', 'bhojpuri', 'gujarati', 'hindi', 'kannada', 'konkani', 'malayalam',
  'marathi', 'odia', 'punjabi', 'sanskrit', 'sindhi', 'tamil', 'telugu', 'urdu',
]);
const indianServices = new Set([
  'altbalaji', 'disney+ hotstar', 'eros now', 'hoichoi', 'jiohotstar', 'jiocinema', 'mx player',
  'sonyliv', 'sun nxt', 'voot', 'zee5',
]);

export function releaseRegion(show) {
  const channel = show.webChannel || show.network;
  if (!channel) return null;
  const country = channel.country?.code;
  if (country) return country === 'IN' || country === 'US' ? country : null;
  if (indianServices.has(channel.name?.toLowerCase()) || indianLanguages.has(show.language?.toLowerCase())) return 'IN';
  return 'US';
}
export function normalize(show, checkedAt) {
  const original = seed.shows.find(item => item.id === show.id);
  const region = releaseRegion(show);
  const episodes = (show._embedded?.episodes || [])
    .filter(episode => /^\d{4}-\d{2}-\d{2}$/.test(episode.airdate || ''))
    .map(episode => ({ id:episode.id, season:episode.season, number:episode.number, name:episode.name || `Episode ${episode.number}`, date:episode.airdate,runtimeMinutes:episode.runtime||undefined }));
  for (const season of show._embedded?.seasons || []) {
    if (season.premiereDate && !episodes.some(episode => episode.season === season.number && episode.number === 1)) {
      episodes.push({ id:-season.id, season:season.number, number:1, name:`Season ${season.number} premiere`, date:season.premiereDate, premiereOnly:true });
    }
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(show.premiered || '') && show.premiered >= releaseToday(new Date(checkedAt), region)
    && !episodes.some(e => e.season === 1 && e.number === 1)) {
    episodes.push({ id:0, season:1, number:1, name:'Season 1 premiere', date:show.premiered, premiereOnly:true });
  }
  return {
    id:show.id, name:show.name,
    summary:(show.summary || '').replace(/<[^>]*>/g,'').replace(/&amp;/g,'&').replace(/&#39;/g,"'"),
    platform:(show.webChannel || show.network)?.name || 'Network TBA', genres:show.genres || [], region,
    poster:original?.localPoster || show.image?.original || show.image?.medium || null,
    backdrop:original?.localBackdrop || null,
    sourceUrl:show.url, officialUrl:show.officialSite || null,
    runtimeMinutes:show.averageRuntime||show.runtime||undefined,
    rating:show.rating?.average, cast:show._embedded?.cast?.slice(0,15).map(c=>c.person.name),
    creators:show._embedded?.crew?.filter(c=>c.type==='Creator').map(c=>c.person.name),
    directors:show._embedded?.crew?.filter(c=>c.type==='Director').map(c=>c.person.name).slice(0,8),
    seasons:(show._embedded?.seasons||[]).filter(s=>s.number>0).map(s=>({number:s.number,order:s.episodeOrder||null,end:s.endDate||null})),
    type:show.type, language:show.language, status:show.status || 'Running', checkedAt,
    renewalConfirmed:(show._embedded?.seasons || []).some(season=>season.number>Math.max(0,...episodes.filter(e=>e.date<=new Date(checkedAt).toISOString().slice(0,10)).map(e=>e.season))),
    episodes:episodes.sort((a,b) => a.date.localeCompare(b.date) || a.season-b.season || (a.number || 0)-(b.number || 0)),
  };
}
export async function requestJSON(path, { signal } = {}) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(`https://api.tvmaze.com${path}`, {
        headers:{ Accept:'application/json' },
        signal:signal ? AbortSignal.any([signal, AbortSignal.timeout(8000)]) : AbortSignal.timeout(8000),
      });
      if (!response.ok) {
        const error = new Error(`Schedule provider returned ${response.status}`);
        error.status = response.status;
        error.retry = response.status === 429 || response.status >= 500;
        throw error;
      }
      return await response.json();
    } catch (error) {
      if (signal?.aborted || attempt === 1 || error.retry === false) throw error;
      await delay(error.status === 429 ? 3000 : 500, undefined, { signal });
    }
  }
}
