import { decorate, updateLog, agenda, followedPerson, paused } from './guide.mjs';
import { sameFilm } from './film-sources.mjs';
import { isMovieId } from './media.mjs';
import { trackedMovie } from './movies.mjs';
import { DatabaseSync } from 'node:sqlite';
import {
  mkdirSync,
  readFileSync,
  existsSync,
  writeFileSync,
  renameSync,
  readdirSync,
  unlinkSync,
  statSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { createWatchStore, WatchError } from './watch-store.mjs';
import { isIndiaDiscoveryId, releaseIdentity } from './india-premieres.mjs';
import { indiaShow, withIndiaReleases } from './india-show-cache.mjs';
import { createRecommendationCatalog } from './recommendation-catalog.mjs';
import { cleanRecommendationFeedback } from './recommendations.mjs';
import { seed, starterIds, normalize, releaseRegion, requestJSON } from './catalog.mjs';
import {
  defaultPreferences,
  cleanPreferences,
  changesBetween,
  reminderPlan,
  calendarExport,
  validateBackup,
  releaseToday,
} from './features.mjs';
const SIX_HOURS = 6 * 60 * 60 * 1000;
export class TrackerError extends Error {
  constructor(message, status = 503) {
    super(message);
    this.status = status;
  }
}
export function createStore({
  databasePath,
  initialIds,
  tv = requestJSON,
  indiaFetch = tv === requestJSON ? undefined : null,
  now = () => new Date(),
  recommendationPagePause,
  backupDirectory = join(dirname(databasePath), 'backups'),
}) {
  mkdirSync(dirname(databasePath), { recursive: true, mode: 0o700 });
  mkdirSync(backupDirectory, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(databasePath);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS followed_shows(show_id INTEGER PRIMARY KEY,added_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS show_cache(show_id INTEGER PRIMARY KEY,data TEXT NOT NULL,checked_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS activity(id INTEGER PRIMARY KEY AUTOINCREMENT,event_key TEXT UNIQUE NOT NULL,show_id INTEGER NOT NULL,show_name TEXT NOT NULL,kind TEXT NOT NULL,title TEXT NOT NULL,body TEXT NOT NULL,old_date TEXT,new_date TEXT,source_url TEXT NOT NULL,created_at TEXT NOT NULL);
 `);
  const putCache = db.prepare(
    'INSERT INTO show_cache(show_id,data,checked_at) VALUES(?,?,?) ON CONFLICT(show_id) DO UPDATE SET data=excluded.data,checked_at=excluded.checked_at',
  );
  const setSetting = (key, value) =>
    db
      .prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
      .run(key, JSON.stringify(value));
  const getSetting = (key, fallback) => {
    const row = db.prepare('SELECT value FROM settings WHERE key=?').get(key);
    if (!row) return fallback;
    try {
      return JSON.parse(row.value);
    } catch {
      return fallback;
    }
  };
  if (!db.prepare("SELECT value FROM settings WHERE key='initialized'").get()) {
    let ids = initialIds;
    const importPath = new URL('../.local-data/import.json', import.meta.url);
    if (ids === undefined && existsSync(importPath)) ids = JSON.parse(readFileSync(importPath, 'utf8')).followedIds;
    ids ??= starterIds;
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const raw of seed.shows) {
        const show = normalize(raw, seed.capturedAt);
        putCache.run(show.id, JSON.stringify(show), show.checkedAt);
      }
      for (const id of ids) {
        if (!Number.isSafeInteger(id) || id < 1) throw new Error('Invalid imported show ID');
        db.prepare('INSERT OR IGNORE INTO followed_shows(show_id,added_at) VALUES(?,?)').run(
          id,
          now().toISOString(),
        );
      }
      setSetting('initialized', true);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      db.close();
      throw error;
    }
  }
  const preferences = () => cleanPreferences(getSetting('preferences', defaultPreferences));
  const rawShows = () =>
    db
      .prepare(
        'SELECT c.data FROM followed_shows f JOIN show_cache c ON c.show_id=f.show_id ORDER BY f.added_at,f.show_id',
      )
      .all()
      .map((row) => JSON.parse(row.data));
  const watch = createWatchStore(db, now);
  const catalog = createRecommendationCatalog({
    db,
    onMoviesUpdated: syncMovieDates,
    tv,
    now,
    getSetting,
    setSetting,
    indiaFetch,
    pagePause: recommendationPagePause,
  });
  const recommendationFeedback = () => getSetting('recommendationFeedback', {});

  function getRecommendations(focusId, retry = false, region = '', media = 'all', mood = '') {
    const guide = preferences().guide;
    const filters = { mood, people: guide.people, services: guide.onlyMine ? guide.services : [] };
    const followed = savedShows();
    if (focusId && !followed.some((show) => show.id === focusId)) {
      throw new TrackerError('Choose a title in your library.', 404);
    }
    const feedback = recommendationFeedback();
    return region
      ? catalog.premieres(followed, feedback, focusId, retry, watch.queue(), region, media, filters)
      : catalog.recommendations(followed, feedback, focusId, retry, watch.queueIds(), media, filters);
  }

  function saveRecommendationFeedback(id, rating) {
    const feedback = recommendationFeedback();
    if (rating === null) {
      delete feedback[id];
    } else {
      if (!catalog.contains(id) && !cachedShow.get(id))
        throw new TrackerError('This title is missing from the local catalog.', 404);
      feedback[id] = { rating, updatedAt: now().toISOString() };
    }
    try {
      setSetting('recommendationFeedback', cleanRecommendationFeedback(feedback));
    } catch (error) {
      throw new TrackerError(error.message, 400);
    }
  }

  const savedShows = () => {
    const prefs = preferences();
    return rawShows().map((s) => ({
      ...decorate(s, prefs.guide),
      watch: watch.stateFor(s.id),
      seasonOverride: prefs.showOverrides[s.id] || null,
      reminderPreference: prefs.showReminders[s.id] || { episodes: true, premieres: true },
    }));
  };
  const activity = () =>
    db
      .prepare(
        'SELECT id,event_key AS eventKey,show_id AS showId,show_name AS showName,kind,title,body,old_date AS oldDate,new_date AS newDate,source_url AS sourceUrl,created_at AS createdAt FROM activity ORDER BY id DESC LIMIT 200',
      )
      .all();
  function record(show, event) {
    db.prepare(
      'INSERT OR IGNORE INTO activity(event_key,show_id,show_name,kind,title,body,old_date,new_date,source_url,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
    ).run(
      `${show.id}:${event.key}`,
      show.id,
      show.name,
      event.kind,
      event.title,
      event.body,
      event.oldDate || null,
      event.newDate || null,
      show.sourceUrl,
      now().toISOString(),
    );
  }
  function log(library = savedShows(), queue = watch.queue()) {
    const history = getSetting('watchLog', {});
    for (const show of [...library, ...queue]) {
      if (show.watch?.watched.length && !history[show.id]) updateLog(history, show, show.watch, null);
    }
    return history;
  }
  function listBackups() {
    return readdirSync(backupDirectory)
      .filter((name) => /^(daily|before-restore|manual)-[\w.-]+\.json$/.test(name))
      .map((name) => ({
        name,
        createdAt: statSync(join(backupDirectory, name)).mtime.toISOString(),
        bytes: statSync(join(backupDirectory, name)).size,
      }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  function exportBackup() {
    return {
      version: 2,
      history: log(),
      exportedAt: now().toISOString(),
      followedIds: db
        .prepare('SELECT show_id FROM followed_shows ORDER BY added_at,show_id')
        .all()
        .map((row) => row.show_id),
      shows: rawShows(),
      preferences: preferences(),
      recommendationFeedback: recommendationFeedback(),
      activity: activity(),
      watch: watch.backup(),
    };
  }
  function writeBackup(kind = 'daily') {
    const stamp = now().toISOString().replace(/[:.]/g, '-');
    const name = kind === 'daily' ? `daily-${now().toISOString().slice(0, 10)}.json` : `${kind}-${stamp}.json`;
    const path = join(backupDirectory, name);
    if (kind === 'daily' && existsSync(path)) return name;
    writeFileSync(path + '.tmp', JSON.stringify(exportBackup(), null, 2), { mode: 0o600 });
    renameSync(path + '.tmp', path);
    const daily = listBackups().filter((b) => b.name.startsWith('daily-'));
    for (const old of daily.slice(14)) unlinkSync(join(backupDirectory, old.name));
    return name;
  }
  const indiaMatches = (show) => {
    const key = releaseIdentity(show);
    return catalog.indiaReleases().filter((candidate) => releaseIdentity(candidate) === key);
  };
  let generation = 0;
  const pending = new Map();
  async function cacheShow(id) {
    if (pending.has(id)) return pending.get(id);
    const started = generation;
    const promise = (async () => {
      const previousRow = cachedShow.get(id);
      const previous = previousRow ? JSON.parse(previousRow.data) : null;
      const checkedAt = now().toISOString();
      let data;
      if (isMovieId(id)) {
        const listing = catalog.movies().find((movie) => movie.id === id);
        const film = listing
          ? { ...previous, ...listing }
          : previous?.premiereDate
            ? previous
            : (searchCache.get(id) ?? previous);
        if (!film) throw new TrackerError('Find this movie again before adding it.', 404);
        data = trackedMovie(film, checkedAt);
      } else if (isIndiaDiscoveryId(id)) {
        data = indiaShow(
          catalog.indiaReleases().filter((show) => show.id === id),
          previous,
          checkedAt,
        );
        if (!data) throw new TrackerError('This announcement is no longer in the local catalog.', 404);
      } else {
        const [show, episodes, seasons] = await Promise.all([
          tv('/shows/' + id + (tv === requestJSON ? '?embed[]=cast&embed[]=crew' : '')),
          tv('/shows/' + id + '/episodes'),
          tv('/shows/' + id + '/seasons'),
        ]);
        if (!releaseRegion(show))
          throw new TrackerError('This show has no US, India, or global release calendar.', 400);
        data = normalize({ ...show, _embedded: { ...show._embedded, episodes, seasons } }, checkedAt);
        if (data.region === 'IN') data = withIndiaReleases(data, indiaMatches(data), checkedAt, previous);
      }
      if (started !== generation) throw new TrackerError('Refresh cancelled after backup restore.');
      if (previous && watch.isFollowed(id))
        for (const event of changesBetween(previous, data, now())) record(data, event);
      putCache.run(id, JSON.stringify(data), data.checkedAt);
      return data;
    })();
    pending.set(id, promise);
    try {
      return await promise;
    } finally {
      pending.delete(id);
    }
  }
  function response(refreshFailures = 0) {
    const events = activity(),
      readId = getSetting('activityReadId', 0);
    const prefs = preferences(),
      shows = savedShows(),
      queue = watch.queue();
    return {
      history: log(shows, queue),
      shows,
      watchLater: queue.map((show) => decorate(show, prefs.guide)),
      refreshFailures,
      loadedAt: now().toISOString(),
      preferences: prefs,
      activity: events,
      unreadActivity: events.filter((e) => e.id > readId).length,
      backups: listBackups(),
    };
  }
  async function getShows(force = false) {
    if (preferences().guide.people.length) catalog.refreshSchedule();
    const all = refreshableShows.all();
    const rows = all.filter((row) => !isMovieId(row.show_id));
    let refreshFailures = 0;
    let offers;
    if (all.some((row) => row.region === 'IN')) {
      const error = await catalog.refreshIndia(force);
      if (error) refreshFailures++;
      syncMovieDates();
      offers = refreshOffers(force);
    } else if (preferences().guide.people.length) {
      await catalog.refreshIndia(force);
    }
    for (let i = 0; i < rows.length; i += 3) {
      let didRefresh = false;
      await Promise.all(
        rows.slice(i, i + 3).map(async (row) => {
          if (row.checked_at && now().getTime() - Date.parse(row.checked_at) < (force ? 60000 : SIX_HOURS)) return;
          didRefresh = true;
          try {
            await cacheShow(row.show_id);
          } catch {
            refreshFailures++;
          }
        }),
      );
      if (didRefresh && i + 3 < rows.length && rows.length > 5)
        await new Promise((resolve) => setTimeout(resolve, 5000));
    }
    await offers;
    writeBackup('daily');
    return response(refreshFailures);
  }
  // Search hits are ephemeral until explicitly added or saved. Only tracked titles persist.
  const searchCache = new Map();
  async function searchMovies(query) {
    const cached = [...rawShows(), ...watch.queue()].filter((show) => isMovieId(show.id));
    const response = await catalog.searchMovies(query, cached);
    const matches = [];
    for (const item of response.results) {
      const row = cached.find((s) => s.id === item.id || sameFilm(s, item)) || item;
      if (!matches.some((s) => s.id === row.id || sameFilm(s, row))) matches.push(row);
    }
    response.results = matches;
    for (const row of response.results) {
      if (searchCache.size >= 200) searchCache.delete(searchCache.keys().next().value);
      searchCache.set(row.id, row);
    }
    return response;
  }

  async function refreshOffers(force) {
    if (!indiaFetch && tv !== requestJSON) return;
    for (const { show_id: id } of refreshableShows.all()) {
      if (!isMovieId(id)) continue;
      const row = cachedShow.get(id);
      if (!row) continue;
      const previous = JSON.parse(row.data);
      if (now() - Date.parse(previous.offersCheckedAt) < (force ? 60_000 : 86400000)) continue;
      const offers = await catalog.offers(previous).catch(() => undefined);
      if (cachedShow.get(id)?.data !== row.data) continue;
      const next = { ...previous, offersCheckedAt: now().toISOString() };
      if (offers) {
        next.offerUrl = offers.offerUrl;
        next.streaming = offers.streaming;
        if (offers.dates?.leaving) next.dates = { ...next.dates, leaving: offers.dates.leaving };
        for (const key of ['cast', 'directors', 'runtimeMinutes', 'genres', 'summary'])
          if (!previous[key] || (Array.isArray(previous[key]) && !previous[key].length)) next[key] = offers[key];
        if (!previous.premiereDate) next.platform = offers.platform;
        next.availability = [
          ...new Map(
            [...(previous.availability || []), ...offers.availability].map((a) => [a.platform, a]),
          ).values(),
        ];
        if (offers.streaming.length && !previous.streaming?.length && watch.isFollowed(id))
          record(next, {
            key: 'streaming:' + offers.streaming.join(),
            kind: 'subscription',
            title: next.name + ' · Subscription available',
            body: 'Now streaming on ' + offers.streaming.join(', ') + ' in India.',
          });
      }
      putCache.run(id, JSON.stringify(next), next.checkedAt);
    }
  }
  function syncMovieDates() {
    const releases = new Map(catalog.movies().map((row) => [row.id, row]));
    for (const { show_id: id } of refreshableShows.all()) {
      if (!isMovieId(id) || !cachedShow.get(id)) continue;
      const previous = JSON.parse(cachedShow.get(id).data);
      const listing = releases.get(id) || [...releases.values()].find((s) => sameFilm(s, previous));
      if (!listing) continue;
      const next = trackedMovie({ ...previous, access: undefined, ...listing, id }, now().toISOString());
      if (previous.access === 'rental' && previous.premiereDate < listing.premiereDate && !listing.access) {
        next.dates = { ...previous.dates, rental: previous.premiereDate };
      }
      if (JSON.stringify({ ...next, checkedAt: previous.checkedAt }) === JSON.stringify(previous)) continue;
      if (watch.isFollowed(id)) for (const event of changesBetween(previous, next, now())) record(next, event);
      putCache.run(id, JSON.stringify(next), next.checkedAt);
    }
  }

  const cachedShow = db.prepare('SELECT data FROM show_cache WHERE show_id=?');
  function followCachedShow(id) {
    if (watch.isFollowed(id)) return;
    if (db.prepare('SELECT COUNT(*) AS n FROM followed_shows').get().n >= 100) {
      throw new TrackerError('Your list can hold up to 100 titles.', 400);
    }
    db.prepare('INSERT INTO followed_shows(show_id,added_at) VALUES(?,?)').run(id, now().toISOString());
  }

  async function addShow(id) {
    if (watch.isFollowed(id)) return;
    const cached = cachedShow.get(id);
    if (!cached || isIndiaDiscoveryId(id) || isMovieId(id)) {
      await cacheShow(id);
    } else {
      const show = JSON.parse(cached.data);
      if (show.region === 'IN') {
        const releases = indiaMatches(show);
        if (releases.length) {
          const merged = withIndiaReleases(show, releases, show.checkedAt, show);
          putCache.run(id, JSON.stringify(merged), merged.checkedAt);
        }
      }
    }
    followCachedShow(id);
    if (isMovieId(id) && watch.stateFor(id)?.mode === 'later') {
      watch.apply(JSON.parse(cachedShow.get(id).data), { action: 'start' });
    }
  }

  async function updateWatch(input) {
    let row = cachedShow.get(input.id);
    if ((!row || isMovieId(input.id)) && input.action === 'save-later') {
      await cacheShow(input.id);
      row = cachedShow.get(input.id);
    }
    if (!row) throw new TrackerError('This title is unavailable.', 404);
    const show = JSON.parse(row.data);
    db.exec('BEGIN IMMEDIATE');
    try {
      const history = log();
      const state = watch.apply(show, input, releaseToday(now(), show.region));
      updateLog(
        history,
        show,
        state,
        new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(now()),
      );
      setSetting('watchLog', history);
      if (!['remove-later'].includes(input.action)) {
        const prefs = preferences();
        const choice = prefs.guide.titles[show.id];
        if (choice) {
          choice.status = 'auto';
          setSetting('preferences', prefs);
        }
      }
      if (input.action !== 'save-later' && input.action !== 'remove-later') followCachedShow(input.id);
      db.exec('COMMIT');
      return { state, show: { ...show, watch: state } };
    } catch (error) {
      db.exec('ROLLBACK');
      if (error instanceof WatchError) throw new TrackerError(error.message, error.status);
      throw error;
    }
  }
  function removeShow(id) {
    db.prepare('DELETE FROM followed_shows WHERE show_id=?').run(id);
  }
  async function searchShows(query) {
    const results = await tv(`/search/shows?q=${encodeURIComponent(query)}`);
    return results
      .map((r) => r.show)
      .filter((s) => releaseRegion(s))
      .slice(0, 12)
      .map((s) => ({
        id: s.id,
        name: s.name,
        platform: (s.webChannel || s.network)?.name || 'Network TBA',
        year: s.premiered?.slice(0, 4) || 'TBA',
        poster: s.image?.medium || null,
        genres: s.genres || [],
      }));
  }
  function updatePreferences(input) {
    let next;
    try {
      next = cleanPreferences(input);
    } catch (error) {
      throw new TrackerError(error.message, 400);
    }
    const before = preferences();
    for (const [id, status] of Object.entries(next.showOverrides)) {
      const prev = before.showOverrides[id];
      if (status.status !== 'unknown' && prev?.status !== status.status) {
        const show = savedShows().find((s) => s.id === Number(id));
        if (show)
          record(
            { ...show, sourceUrl: status.sourceUrl },
            {
              key: `confirmed:${status.status}:${now().toISOString()}`,
              kind: 'status_changed',
              title: `${show.name}: ${status.status} confirmed`,
              body: `Status saved with your source link.`,
              oldDate: null,
              newDate: null,
            },
          );
      }
    }
    if (!before.reminders.enabled && next.reminders.enabled) setSetting('alertAfter', activity()[0]?.id || 0);
    setSetting('preferences', next);
    return next;
  }
  function restoreBackup(input) {
    let valid;
    try {
      valid = validateBackup(input);
    } catch (error) {
      throw new TrackerError(error.message, 400);
    }
    const snapshot = writeBackup('before-restore');
    generation++;
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec('DELETE FROM followed_shows; DELETE FROM activity;');
      for (const s of [...valid.watch.saved, ...valid.shows]) putCache.run(s.id, JSON.stringify(s), s.checkedAt);
      for (const id of valid.followedIds)
        db.prepare('INSERT INTO followed_shows(show_id,added_at) VALUES(?,?)').run(id, now().toISOString());
      setSetting('preferences', valid.preferences);
      setSetting('watchLog', valid.history);
      setSetting('recommendationFeedback', valid.recommendationFeedback);
      setSetting('activityReadId', 0);
      watch.restore(valid.watch.progress);
      for (const event of valid.activity) {
        const s = valid.shows.find((s) => s.id === event.showId);
        if (s && typeof event.title === 'string' && typeof event.body === 'string')
          record(s, {
            key: `restored:${event.id}:${event.createdAt}`,
            kind: String(event.kind || 'status_changed'),
            title: event.title.slice(0, 1000),
            body: event.body.slice(0, 10000),
            oldDate: event.oldDate || null,
            newDate: event.newDate || null,
          });
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return { ok: true, safetyBackup: snapshot, showCount: valid.followedIds.length };
  }
  function restoreSaved(name) {
    if (!/^(daily|before-restore|manual)-[\w.-]+\.json$/.test(name) || !listBackups().some((b) => b.name === name))
      throw new TrackerError('Backup not found.', 404);
    return restoreBackup(JSON.parse(readFileSync(join(backupDirectory, name), 'utf8')));
  }
  function markActivityRead() {
    setSetting('activityReadId', activity()[0]?.id || 0);
  }
  writeBackup('daily');
  function calendarToken() {
    let token = getSetting('calendarToken', null);
    if (!token) {
      token = randomBytes(32).toString('hex');
      setSetting('calendarToken', token);
    }
    return token;
  }
  const refreshableShows = db.prepare(`
  SELECT f.show_id, c.checked_at, json_extract(c.data,'$.region') AS region FROM followed_shows f LEFT JOIN show_cache c ON c.show_id=f.show_id
  UNION
  SELECT w.show_id, c.checked_at, json_extract(c.data,'$.region') AS region FROM watch_progress w LEFT JOIN show_cache c ON c.show_id=w.show_id WHERE w.mode='later'
 `);
  const needsRefresh = () =>
    refreshableShows
      .all()
      .some((row) =>
        isMovieId(row.show_id)
          ? catalog.movieRefreshDue()
          : !row.checked_at || now().getTime() - Date.parse(row.checked_at) >= SIX_HOURS,
      );
  function desktopState() {
    const prefs = preferences(),
      guide = prefs.guide,
      shows = savedShows(),
      clock = now();
    const dayFor = (s) => releaseToday(clock, s.region);
    const week = agenda(shows, dayFor);
    if (guide.people.length) {
      catalog.refreshSchedule();
      for (const show of catalog.knownPremieres().values()) {
        if (!show.premiereDate || show.premiereDate < dayFor(show)) continue;
        const person = followedPerson(show, guide.people);
        if (person)
          record(show, {
            key: 'person:' + person + ':' + show.premiereDate,
            kind: 'people',
            title: show.name + ' · ' + person,
            body: show.platform + ' · ' + show.premiereDate,
            newDate: show.premiereDate,
          });
      }
    }
    const reminders = reminderPlan(shows, prefs, clock);
    if (prefs.reminders.enabled && guide.alerts.digest) {
      const fire = new Date(clock);
      fire.setHours(prefs.reminders.hour, 0, 0, 0);
      fire.setDate(fire.getDate() + ((8 - fire.getDay()) % 7));
      if (fire <= clock) fire.setDate(fire.getDate() + 7);
      const start = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(
        fire,
      );
      const next = agenda(shows, () => start);
      if (next.length)
        reminders.unshift({
          id: 'digest-' + start,
          showId: 0,
          title: 'Next Up · ' + next.length + ' releases this week',
          body: [...new Set(next.map((e) => e.name))].slice(0, 5).join(' · '),
          fireAt: fire.toISOString(),
        });
    }
    const events = activity(),
      alertAfter = getSetting('alertAfter', 0),
      readId = getSetting('activityReadId', 0);
    const enabled = events.filter((e) => {
      const show = shows.find((s) => s.id === e.showId);
      if (
        !prefs.reminders.enabled ||
        e.id <= alertAfter ||
        clock - Date.parse(e.createdAt) > 86400000 ||
        paused(show || {})
      )
        return false;
      if (e.kind === 'people') return guide.alerts.people && guide.people.length;
      if (!show || e.kind === 'episode_added' || !show.reminderPreference.premieres) return false;
      if (e.kind === 'subscription')
        return guide.alerts.subscription && (!show.premiereDate || (show.choice.notify || 'first') !== 'first');
      if (e.kind === 'status_changed' || e.eventKey?.endsWith(':renewal:confirmed')) return guide.alerts.status;
      return guide.alerts.dates && show.choice.notify !== 'subscription' && !show.choice.binge;
    });
    return {
      week,
      reminders: reminders.slice(0, 60),
      alerts: enabled.slice(0, 5),
      latest: events[0]?.id || 0,
      widget: guide.widget,
      updates: guide.updates,
      spotlight: guide.spotlight ? shows.map(({ id, name, platform }) => ({ id, name, platform })) : [],
      unreadActivity: events.filter((e) => e.id > readId).length,
      remindersEnabled: prefs.reminders.enabled,
    };
  }
  return {
    getShows,
    movieSyncing: catalog.movieSyncing,
    needsRefresh,
    savedShows,
    response,
    addShow,
    removeShow,
    updateWatch,
    searchShows,
    searchMovies,
    exportBackup,
    writeBackup,
    listBackups,
    restoreBackup,
    restoreSaved,
    updatePreferences,
    markActivityRead,
    desktopState,
    calendarToken,
    getRecommendations,
    saveRecommendationFeedback,
    calendar: (onlyShow, pastDays = 0) => calendarExport(savedShows(), { now: now(), onlyShow, pastDays }),
    close: () => {
      catalog.close();
      db.close();
    },
  };
}
