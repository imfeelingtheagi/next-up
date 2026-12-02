import { DISCOVERY_DAYS } from './india-premieres.mjs';

const DAY = 86_400_000;
const PAGE_SIZE = 250;
const RETRY_AFTER = 15 * 60_000;
// The newest pages supplement the episode schedule with series-level dates.
const RECENT_PAGES = 9;
const refreshError = 'Couldn’t check every TVmaze source. Saved premiere dates are still shown when available.';

function isPremiereDate(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const time = new Date(date);
  return !Number.isNaN(time.getTime()) && time.toISOString().slice(0, 10) === date;
}

export function createPremiereSchedule({ tv, now, getSetting, setSetting, signal, toShow }) {
  const setting = 'recommendationPremiereSchedule';
  let snapshot = getSetting(setting, {});
  let task;
  let error = null;
  let lastAttempt = -Infinity;

  function collect(entries, cutoff) {
    const titles = new Map();
    for (const [raw, date] of entries) {
      if (raw?.type !== 'Scripted' || !isPremiereDate(date) || date < cutoff) continue;
      const show = toShow(raw, date);
      if (!show) continue;
      const previous = titles.get(show.id);
      if (!previous || date < previous.premiereDate) titles.set(show.id, show);
    }
    return [...titles.values()];
  }

  async function episodes(cutoff) {
    const rows = await tv('/schedule/full', { signal });
    if (!Array.isArray(rows)) throw new Error('Invalid TVmaze schedule.');
    return collect(rows.filter(row => row?.season === 1 && row.number === 1 && !row.type?.startsWith('special'))
      .map(row => {
        const show = row._embedded?.show ?? row.show;
        const premiere = show?.premiered;
        return [show, isPremiereDate(premiere) && isPremiereDate(row.airdate) && premiere < row.airdate ? premiere : row.airdate];
      }), cutoff);
  }

  async function listed(cutoff) {
    const updates = await tv('/updates/shows?since=month', { signal });
    const latestId = Object.keys(updates).reduce((max, id) => Math.max(max, Number(id) || 0), 0);
    if (!Number.isSafeInteger(latestId) || latestId < 1 || latestId > 10000000) throw new Error('Invalid TVmaze index.');
    const entries = [];
    const lastPage = Math.floor(latestId / PAGE_SIZE);
    for (let page = lastPage; page >= 0 && page > lastPage - RECENT_PAGES; page--) {
      try {
        const shows = await tv(`/shows?page=${page}`, { signal });
        if (!Array.isArray(shows)) throw new Error('Invalid TVmaze catalog page.');
        for (const show of shows) entries.push([show, show?.premiered]);
      } catch (cause) {
        if (cause.status !== 404) throw cause;
      }
    }
    return collect(entries, cutoff);
  }

  function get(retry) {
    const time = now().getTime();
    const sources = [['listed', listed], ['episodes', episodes]];
    const stale = sources.filter(([key]) => retry || time - (snapshot[key]?.checkedAt ?? -Infinity) >= DAY);
    if (!task && stale.length && !signal.aborted && (!error || retry || time - lastAttempt >= RETRY_AFTER)) {
      error = null;
      lastAttempt = time;
      // Keep an extra day so local date boundaries never trim the recent window.
      const cutoff = new Date(time - (DISCOVERY_DAYS + 1) * DAY).toISOString().slice(0, 10);
      task = Promise.allSettled(stale.map(([, load]) => load(cutoff))).then(results => {
        if (signal.aborted) return;
        const updated = { ...snapshot };
        for (const [index, result] of results.entries()) {
          if (result.status === 'fulfilled') {
            updated[stale[index][0]] = { checkedAt: time, shows: result.value };
          }
        }
        setSetting(setting, updated);
        snapshot = updated;
        if (results.some(result => result.status === 'rejected')) error = refreshError;
      }).catch(() => {
        if (!signal.aborted) error = refreshError;
      }).finally(() => { task = null; });
    }
    return { shows: showsById(), syncing: Boolean(task), error };
  }

  function showsById() {
    const shows = new Map();
    for (const show of [...(snapshot.listed?.shows ?? []), ...(snapshot.episodes?.shows ?? [])]) shows.set(show.id, show);
    return shows;
  }

  return { get, showsById };
}
