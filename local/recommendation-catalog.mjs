import {sameFilm} from './film-sources.mjs'
import { setTimeout as delay } from 'node:timers/promises';
import { releaseRegion, seed } from './catalog.mjs';
import { releaseToday } from './features.mjs';
import { createIndiaPremieres, DISCOVERY_DAYS, platformLabel, releaseIdentity } from './india-premieres.mjs';
import { buildPremiereCards } from './premiere-cards.mjs';
import { createPremiereSchedule } from './premiere-schedule.mjs';
import { buildRecommendationIndex, cleanSummary, rankRecommendations } from './recommendations.mjs';

const REFRESH_INTERVAL = 14 * 24 * 60 * 60 * 1000;
const PAGE_SIZE = 250;
const PAGE_PAUSE = 900;
const MAX_PAGE = 40000;
const catalogMessage = 'Could not update the TVmaze catalog. You can retry when you’re online.';
const starterMetadata = new Map(seed.shows.map(show => [show.id, { type: show.type, language: show.language }]));

function catalogShow(show, premiereDate) {
  if (!show || !Number.isSafeInteger(show.id) || show.id < 1 || typeof show.name !== 'string') return null;
  const region = releaseRegion(show);
  if (!region || (!premiereDate && ['In Development', 'Pilot Ordered'].includes(show.status))) return null;
  const genres = Array.isArray(show.genres) ? show.genres.filter(value => typeof value === 'string') : [];
  const summary = cleanSummary(show.summary).slice(0, 4000);
  if (!genres.length && !summary) return null;
  return {
    id: show.id,
    name: show.name,
    genres,
    summary,
    type: show.type, runtimeMinutes:show.averageRuntime||show.runtime||undefined,status:show.status,
    language: show.language,
    rating: show.rating?.average,
    platform: platformLabel((show.webChannel || show.network).name),
    year: (premiereDate || show.premiered)?.slice(0, 4) || null,
    region,
    premiereDate,
    poster: /^https:\/\/static\.tvmaze\.com\//.test(show.image?.medium) ? show.image.medium : null,
    sourceUrl: /^https:\/\/www\.tvmaze\.com\//.test(show.url) ? show.url : `https://www.tvmaze.com/shows/${show.id}`,
  };
}

export function createRecommendationCatalog({ db, tv, now, getSetting, setSetting, indiaFetch, onMoviesUpdated, pagePause = PAGE_PAUSE }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS recommendation_catalog (
      show_id INTEGER PRIMARY KEY,
      page INTEGER NOT NULL,
      data TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS recommendation_catalog_page ON recommendation_catalog(page);
  `);
  const saveShow = db.prepare('INSERT OR REPLACE INTO recommendation_catalog(show_id,page,data) VALUES(?,?,?)');
  const deletePage = db.prepare('DELETE FROM recommendation_catalog WHERE page=?');
  const readAll = db.prepare('SELECT data FROM recommendation_catalog');
  const readOne = db.prepare('SELECT data FROM recommendation_catalog WHERE show_id=?');
  const countShows = db.prepare('SELECT COUNT(*) AS n FROM recommendation_catalog');
  const controller = new AbortController();
  const schedule = createPremiereSchedule({ tv, now, getSetting, setSetting, signal: controller.signal, toShow: catalogShow });
  const india = createIndiaPremieres({ now, getSetting, setSetting, signal: controller.signal, loadPage: indiaFetch, onMoviesUpdated });
  let syncTask;
  let syncError = null;
  let index;
  let indexedMovies;
  const rankedCache = new Map();

  function savePage(page, shows, state) {
    db.exec('BEGIN IMMEDIATE');
    try {
      deletePage.run(page);
      for (const raw of shows) {
        const show = catalogShow(raw);
        if (show) saveShow.run(show.id, page, JSON.stringify(show));
      }
      setSetting('recommendationCatalogSync', state);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    index = undefined;
    rankedCache.clear();
  }

  async function sync() {
    const { signal } = controller;
    let state = getSetting('recommendationCatalogSync', {});
    if (state.nextPage === undefined || state.nextPage === null) {
      const recent = await tv('/updates/shows?since=month', { signal });
      signal.throwIfAborted();
      const latestId = Object.keys(recent).reduce((max, id) => Math.max(max, Number(id) || 0), 0);
      if (!latestId || latestId / PAGE_SIZE > MAX_PAGE) throw new Error('Invalid TVmaze index.');
      // Revisit the catalog periodically for edited descriptions and new shows.
      const latestPage = Math.floor(latestId / PAGE_SIZE);
      // Sample older pages early so useful picks arrive during the initial download.
      const previewPages = latestPage > 20 ? [latestPage, ...[0.1, 0.3, 0.5, 0.7, 0.9]
        .map(fraction => Math.floor(latestPage * fraction))] : [];
      state = { nextPage: latestPage, previewPages, sampledPages: [], completedAt: state.completedAt || null };
      setSetting('recommendationCatalogSync', state);
    }

    while (state.nextPage !== null) {
      const previewPages = state.previewPages || [];
      const sampledPages = state.sampledPages || [];
      const page = previewPages[0] ?? state.nextPage;
      let shows;
      try {
        shows = await tv(`/shows?page=${page}`, { signal });
      } catch (error) {
        if (error.status !== 404) throw error;
        shows = [];
      }
      signal.throwIfAborted();
      if (!Array.isArray(shows)) throw new Error('Invalid TVmaze catalog page.');
      if (previewPages.length) {
        state = { ...state, previewPages: previewPages.slice(1), sampledPages: [...sampledPages, page] };
      } else {
        let nextPage = page - 1;
        while (sampledPages.includes(nextPage)) nextPage--;
        state = {
          ...state,
          nextPage: nextPage < 0 ? null : nextPage,
          completedAt: nextPage < 0 ? now().toISOString() : state.completedAt,
        };
      }
      savePage(page, shows, state);
      if (state.nextPage !== null) await delay(pagePause, undefined, { signal });
    }
  }

  function start(retry) {
    if (syncTask || controller.signal.aborted || (syncError && !retry)) return;
    const state = getSetting('recommendationCatalogSync', {});
    if (state.nextPage === null && now().getTime() - Date.parse(state.completedAt) < REFRESH_INTERVAL) return;
    syncError = null;
    syncTask = sync().catch(() => {
      if (!controller.signal.aborted) syncError = catalogMessage;
    }).finally(() => { syncTask = null; });
  }

  function editions(followed,saved=[]){
    const tracked=[...followed,...saved].filter(s=>s.mediaType==='movie')
    return india.movies().map(film=>{
      const match=tracked.find(s=>s.id===film.id||sameFilm(s,film))
      return match&&film.id!==match.id?{...film,id:match.id}:film
    })
  }
  function recommendations(followed, feedback, focusId, retry = false, savedIds = [], media = 'all',filters={}) {
    const indiaState = followed.length ? india.get(retry) : {};
    const films = india.movies();
    if (media === 'movie') {
      // Keep movie-only filtering responsive even before the full TV index downloads.
      const candidates = new Set(films.map(film => film.id));
      const known = knownPremieres();
      const liked = Object.entries(feedback).flatMap(([key, value]) => {
        if (value.rating !== 'more' || candidates.has(Number(key))) return [];
        const title = knownShow(Number(key), known);
        return title ? [title] : [];
      });
      const filmIndex = buildRecommendationIndex([...films, ...liked]);
      return {
        picks: rankRecommendations(filmIndex, followed, feedback, {
          filters, focusId, savedIds, media, candidateIds: candidates, limit: films.length,
        }),
        hidden: hiddenShows(feedback, known),
        catalog: { count: films.length, syncing: Boolean(indiaState.syncing), error: indiaState.error || null },
      };
    }
    if (indexedMovies !== films && (!index || !indiaState.syncing)) {
      indexedMovies = films;
      index = undefined;
      rankedCache.clear();
    }
    if (followed.length) start(retry);
    const catalogCount = countShows.get().n + films.length;
    if (!index && catalogCount && followed.length) {
      index = buildRecommendationIndex([...readAll.all().map(row => JSON.parse(row.data)), ...films]);
    }
    let picks = [];
    if (index && followed.length) {
      const key = JSON.stringify([filters,media, focusId, followed.map(show => [show.id, show.checkedAt,show.choice]), feedback, savedIds]);
      if (!rankedCache.has(key)) {
        if (rankedCache.size >= 8) rankedCache.clear();
        const anchors = followed.map(show => ({ ...starterMetadata.get(show.id), ...show }));
        rankedCache.set(key, rankRecommendations(index, anchors, feedback, { filters, focusId, savedIds, media }));
      }
      picks = rankedCache.get(key);
    }
    return {
      picks, hidden: hiddenShows(feedback, knownPremieres()),
      catalog: { count: catalogCount, syncing: Boolean(syncTask || indiaState.syncing),
        error: [syncError, indiaState.error].filter(Boolean).join(' ') || null },
    };
  }

  function knownPremieres() {
    return new Map([...schedule.showsById(), ...[...india.rows(), ...india.movies()].map(show => [show.id, show])]);
  }

  function knownShow(id, scheduled) {
    const row = readOne.get(id);
    return scheduled.get(id) ?? (row ? JSON.parse(row.data) : undefined);
  }

  function hiddenShows(feedback, scheduled) {
    return Object.entries(feedback).filter(([, value]) => value.rating === 'hide').map(([key]) => {
      const id = Number(key);
      return { id, name: knownShow(id, scheduled)?.name ?? `Show #${id}` };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }

  function premieres(followed, feedback, focusId, retry, saved, region, media = 'all',filters={}) {
    const scheduleState = media === 'movie' ? { shows: new Map(), syncing: false } : schedule.get(retry);
    const indiaState = region === 'US' ? { rows: india.rows(), syncing: false, error: null } : india.get(retry);
    const { shows } = scheduleState;
    const clock = now();
    const dates = { IN: releaseToday(clock, 'IN'), US: releaseToday(clock, 'US') };
    const cutoffFor = date => new Date(Date.parse(date) - DISCOVERY_DAYS * 86_400_000).toISOString().slice(0, 10);
    const cutoffs = { IN: cutoffFor(dates.IN), US: cutoffFor(dates.US) };

    const savedIds = new Set(saved.map(show => show.id));
    const trackKey = show => show.region + ':' + releaseIdentity(show);
    const entries = [...shows.values()];
    const tvEntries = new Map();
    for (const [index, show] of entries.entries()) {
      const key = trackKey(show);
      const siblings = tvEntries.get(key) ?? [];
      siblings.push(index);
      tvEntries.set(key, siblings);
    }
    for (const show of media === 'movie' ? [] : indiaState.rows) {
      const matches = tvEntries.get(trackKey(show)) ?? [];
      const sameDate = matches.filter(index => entries[index].premiereDate === show.premiereDate);
      const index = matches.length === 1 ? matches[0] : sameDate.length === 1 ? sameDate[0] : undefined;
      const match = entries[index];
      const releaseSources = [{ name: show.source, url: show.sourceUrl }];
      if (!show.returning && match?.premiereDate === show.premiereDate) {
        releaseSources.push({ name: match.source ?? 'TVmaze', url: match.sourceUrl });
      }
      const release = { ...show, cast:show.cast?.length?show.cast:match?.cast,creators:match?.creators,directors:show.directors?.length?show.directors:match?.directors,id: match?.id ?? show.id, announcementId: show.id,
        poster: match?.poster ?? show.poster, releaseSources };
      if (!show.returning && index !== undefined) entries[index] = release;
      else entries.push(release);
    }

    const { upcoming, recent } = buildPremiereCards(media === 'movie' ? [] : entries, followed, saved, feedback, region, dates, cutoffs);
    // Movies already have a cross-platform identity, distinct from same-name series.
    if (media !== 'tv' && region !== 'US') {
      for (const film of editions(followed,saved)) {
        if (feedback[film.id]?.rating === 'hide') continue;
        if (film.premiereDate >= dates.IN) upcoming.push(film);
        else if (film.premiereDate >= cutoffs.IN) recent.push(film);
      }
      const byDate = (a, b) => a.premiereDate.localeCompare(b.premiereDate) || a.name.localeCompare(b.name);
      upcoming.sort(byDate);
      recent.sort((a,b) => byDate(b,a));
    }

    function rank(candidates, limit) {
      const documents = new Map();
      for (const show of candidates) if (!documents.has(show.id)) documents.set(show.id, show);
      const known = knownPremieres();
      for (const [key, value] of Object.entries(feedback)) {
        const id = Number(key);
        if (value.rating !== 'more' || documents.has(id)) continue;
        const show = knownShow(id, known);
        if (show) documents.set(id, show);
      }
      const premiereIndex = buildRecommendationIndex([...documents.values()]);
      const anchors = followed.map(show => ({ ...starterMetadata.get(show.id), ...show }));
      return rankRecommendations(premiereIndex, anchors, feedback, {
        filters, focusId, limit: media === 'movie' ? candidates.length : limit, savedIds: [...savedIds], matchLanguage: false,
        candidateIds: new Set(candidates.map(show => show.id)),
      });
    }
    return {
      picks: rank(upcoming, 36),
      recent: rank(recent, 36),
      browse: upcoming,
      browseRecent: recent,
      preferredIds: Object.entries(feedback).filter(([, value]) => value.rating === 'more').map(([id]) => Number(id)),
      hidden: hiddenShows(feedback, knownPremieres()),
      catalog: {
        count: upcoming.length + recent.length, syncing: scheduleState.syncing || indiaState.syncing,
        error: [scheduleState.error, indiaState.error].filter(Boolean).join(' ') || null,
      },
    };
  }

  return {
    recommendations, premieres, knownPremieres, refreshSchedule:()=>schedule.get(false),
    contains: id => knownPremieres().has(id) || Boolean(readOne.get(id)),
    indiaReleases: () => india.rows(),
    offers:india.offers,movies: india.movies, searchMovies: india.searchMovies, movieRefreshDue: india.movieRefreshDue, movieSyncing: india.syncing,
    refreshIndia: retry => india.refresh(retry),
    close: () => controller.abort(),
  };
}
