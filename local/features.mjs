import { cleanGuide, cleanLog, paused, finishedSeasons } from './guide.mjs';
import { validId, isMovieId, releaseEntries, movieLabel } from './media.mjs';
import { cleanWatchState } from './watch-progress.mjs';
import { cleanRecommendationFeedback } from './recommendations.mjs';
export const defaultPreferences = {
  reminders: { enabled: false, premiereDays: 7, episodeDays: 0, hour: 9 },
  showReminders: {},
  showOverrides: {},
};
export const releaseToday = (now = new Date(), region = 'US') =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: region === 'IN' ? 'Asia/Kolkata' : 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
const validDate = (value) =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value + 'T12:00:00Z')) &&
  new Date(value + 'T12:00:00Z').toISOString().slice(0, 10) === value;
export function cleanPreferences(input = {}) {
  const value = {
    ...defaultPreferences,
    ...input,
    reminders: { ...defaultPreferences.reminders, ...input.reminders },
  };
  if (
    typeof value.reminders.enabled !== 'boolean' ||
    !Number.isInteger(value.reminders.premiereDays) ||
    value.reminders.premiereDays < 0 ||
    value.reminders.premiereDays > 30 ||
    !Number.isInteger(value.reminders.episodeDays) ||
    value.reminders.episodeDays < 0 ||
    value.reminders.episodeDays > 7 ||
    !Number.isInteger(value.reminders.hour) ||
    value.reminders.hour < 0 ||
    value.reminders.hour > 23
  )
    throw new Error('Invalid reminder settings.');
  const showReminders = {},
    showOverrides = {};
  for (const [id, item] of Object.entries(value.showReminders || {})) {
    if (!/^\d+$/.test(id) || !item || typeof item.episodes !== 'boolean' || typeof item.premieres !== 'boolean')
      throw new Error('Invalid show reminder settings.');
    showReminders[id] = { episodes: item.episodes, premieres: item.premieres };
  }
  for (const [id, item] of Object.entries(value.showOverrides || {})) {
    if (!/^\d+$/.test(id) || !item || !['renewed', 'cancelled', 'unknown'].includes(item.status))
      throw new Error('Invalid season status.');
    let sourceUrl = '';
    if (item.status !== 'unknown') {
      try {
        const url = new URL(item.sourceUrl);
        if (url.protocol !== 'https:') throw 0;
        sourceUrl = url.href;
      } catch {
        throw new Error('Add an HTTPS source link for a confirmed renewal or cancellation.');
      }
    }
    showOverrides[id] = { status: item.status, sourceUrl };
  }
  return { reminders: value.reminders, showReminders, showOverrides, guide: cleanGuide(value.guide) };
}
export function changesBetween(previous, next, now = new Date()) {
  const today = releaseToday(now, next.region),
    changes = [];
  if (next.mediaType === 'movie') {
    const oldDate = previous.premiereDate || null;
    const newDate = next.premiereDate;
    if (!newDate || (oldDate === newDate && previous.platform === next.platform && previous.access === next.access))
      return [];
    const changed = oldDate && oldDate !== newDate;
    return [
      {
        key: 'movie:' + [oldDate, newDate, next.platform, next.access].join(':'),
        kind: changed ? 'date_changed' : 'movie_announced',
        title:
          next.name +
          (changed ? ' • OTT date changed' : oldDate ? ' • Streaming details updated' : ' • OTT date announced'),
        body: movieLabel(next) + ' in India on ' + next.platform + ' · ' + newDate + '.',
        oldDate,
        newDate,
      },
    ];
  }
  const key = (e) => `${e.season}:${e.number ?? e.id}`;
  const before = new Map(previous.episodes.map((e) => [key(e), e]));
  for (const episode of next.episodes) {
    const old = before.get(key(episode));
    if (episode.date < today) continue;
    if (old && old.date !== episode.date) {
      changes.push({
        key: `date:${key(episode)}:${old.date}:${episode.date}`,
        kind: 'date_changed',
        title: `${next.name}: release date changed`,
        body: `${episode.season === 0 ? 'New season' : 'Season ' + episode.season}, episode ${episode.number ?? 'special'} moved from ${old.date} to ${episode.date}.`,
        oldDate: old.date,
        newDate: episode.date,
      });
    } else if (!old) {
      changes.push({
        key: `announced:${key(episode)}:${episode.date}`,
        kind: episode.number === 1 ? 'season_announced' : 'episode_added',
        title:
          episode.number === 1
            ? `${next.name}: ${episode.season === 0 ? 'new season' : 'season ' + episode.season} announced`
            : `${next.name}: new episode date`,
        body: `${episode.number === 1 ? 'Season premiere' : `${episode.season === 0 ? 'New season' : 'Season ' + episode.season}, episode ${episode.number ?? 'special'}`} announced for ${episode.date}.`,
        oldDate: null,
        newDate: episode.date,
      });
    }
  }
  if (previous.status !== next.status)
    changes.push({
      key: `status:${previous.status}:${next.status}`,
      kind: 'status_changed',
      title: `${next.name}: provider status updated`,
      body: `TVmaze now lists this series as ${next.status}.`,
      oldDate: null,
      newDate: null,
    });
  if (previous.renewalConfirmed === false && next.renewalConfirmed)
    changes.push({
      key: 'renewal:confirmed',
      kind: 'season_announced',
      title: `${next.name}: another season listed`,
      body: 'TVmaze lists a further season. A premiere date may still be unannounced.',
      oldDate: null,
      newDate: null,
    });
  return changes;
}
export function reminderPlan(shows, preferences, now = new Date()) {
  if (!preferences.reminders.enabled) return [];
  const result = [];
  for (const show of shows) {
    const today = releaseToday(now, show.region);
    if (paused(show)) continue;
    const custom = preferences.showReminders[show.id] || { episodes: true, premieres: true };
    const entries = releaseEntries(show);
    const first = entries.find((e) => e.kind !== 'theater');
    const choice = show.choice || {};
    const alert = (kind, date, title, body, lead = 0) => {
      if (!date || date < today) return;
      const fire = new Date(date + 'T' + String(preferences.reminders.hour).padStart(2, '0') + ':00:00');
      fire.setDate(fire.getDate() - lead);
      if (fire <= now && lead) fire.setDate(fire.getDate() + lead);
      if (fire > now)
        result.push({
          id: kind + '-' + show.id + '-' + date,
          showId: show.id,
          title,
          body,
          fireAt: fire.toISOString(),
        });
    };
    if (preferences.guide?.alerts.leaving && custom.premieres && show.dates?.leaving)
      alert(
        'leaving',
        show.dates.leaving,
        show.name + ' is leaving ' + show.platform,
        'Last chance · ' + show.dates.leaving,
        7,
      );
    if (choice.binge && custom.premieres && preferences.guide?.alerts.binge) {
      for (const number of finishedSeasons(show, '9999-12-31')) {
        const date = [
          show.seasons.find((s) => s.number === number).end,
          ...entries.filter((e) => e.season === number).map((e) => e.date),
        ]
          .filter(Boolean)
          .sort()
          .at(-1);
        alert(
          'binge-' + number,
          date,
          show.name + ' · Season ' + number + ' ready to binge',
          show.platform + ' · ' + date,
        );
      }
    }
    for (const e of entries) {
      if (choice.binge && !e.movie) continue;
      if (
        e.movie &&
        (e.kind === 'theater' ||
          (choice.notify === 'subscription' && e.kind !== 'subscription') ||
          (choice.notify !== 'both' && choice.notify !== 'subscription' && e !== first))
      )
        continue;
      const premiere = e.movie || e.number === 1;
      if (e.date < today || (premiere ? !custom.premieres : !custom.episodes)) continue;
      let lead = premiere ? preferences.reminders.premiereDays : preferences.reminders.episodeDays;
      const fire = new Date(`${e.date}T${String(preferences.reminders.hour).padStart(2, '0')}:00:00`);
      fire.setDate(fire.getDate() - lead);
      if (e.movie && fire <= now && lead) {
        // Announcements inside the configured lead time can still get a release-day reminder.
        fire.setDate(fire.getDate() + lead);
        lead = 0;
      }
      if (fire <= now) continue;
      result.push({
        id: `${show.id}-${e.season}-${e.number ?? e.id}-${e.kind || ''}-${e.date}-${lead}-${preferences.reminders.hour}`,
        showId: show.id,
        title: e.movie
          ? show.name + ' · ' + e.name + (lead === 0 ? ' today' : ' in ' + lead + (lead === 1 ? ' day' : ' days'))
          : e.number === 1
            ? `${show.name} returns ${lead === 0 ? 'today' : `in ${lead} days`}`
            : `${show.name}: episode ${e.number ?? ''} ${lead === 0 ? 'release day' : `in ${lead} days`}`,
        body: `${e.date} · ${show.region === 'IN' ? 'India' : 'US'} release date · ${show.platform}. Date-only reminder; release time may vary.`,
        fireAt: fire.toISOString(),
      });
    }
  }
  return result.sort((a, b) => a.fireAt.localeCompare(b.fireAt)).slice(0, 60);
}
const escapeICS = (value) =>
  String(value).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
const fold = (line) => {
  let result = '',
    part = '';
  for (const character of line) {
    if (Buffer.byteLength(part + character) > 75) {
      result += part + '\r\n';
      part = ' ';
    }
    part += character;
  }
  return result + part;
};
export function calendarExport(shows, { now = new Date(), onlyShow = null, pastDays = 0 } = {}) {
  const stamp = now
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Next Up//Local TV Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Next Up — TV & movie releases',
    'X-PUBLISHED-TTL:PT1H',
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
  ];
  for (const show of shows) {
    if (onlyShow && show.id !== onlyShow) continue;
    const cutoff = new Date(releaseToday(now, show.region) + 'T12:00:00Z');
    cutoff.setUTCDate(cutoff.getUTCDate() - pastDays);
    const earliest = cutoff.toISOString().slice(0, 10);
    for (const e of releaseEntries(show)) {
      if (e.date < earliest) continue;
      const end = new Date(e.date + 'T12:00:00Z');
      end.setUTCDate(end.getUTCDate() + 1);
      const source = e.announcementUrl || show.sourceUrl;
      const uid = e.movie
        ? 'movie-' + show.id + (e.kind === 'theater' || e.kind === 'subscription' ? '-' + e.kind : '')
        : show.id + '-s' + e.season + '-e' + (e.number ?? e.id);
      lines.push(
        'BEGIN:VEVENT',
        `UID:${uid}@nextup.local`,
        `DTSTAMP:${stamp}`,
        `LAST-MODIFIED:${new Date(show.checkedAt)
          .toISOString()
          .replace(/[-:]/g, '')
          .replace(/\.\d{3}/, '')}`,
        `SEQUENCE:${Math.floor(Date.parse(show.checkedAt) / 1000)}`,
        `DTSTART;VALUE=DATE:${e.date.replaceAll('-', '')}`,
        `DTEND;VALUE=DATE:${end.toISOString().slice(0, 10).replaceAll('-', '')}`,
        `SUMMARY:${escapeICS(show.name + (e.movie ? ' — ' + e.name + ' · ' + (e.kind === 'theater' ? 'India' : show.platform) : e.number === 1 ? ` — ${e.season === 0 ? 'New season' : 'Season ' + e.season} premiere` : ` — S${e.season} E${e.number ?? 'Special'}`))}`,
        `DESCRIPTION:${escapeICS(`${e.name}\n${show.platform}\n${show.region === 'IN' ? 'India' : 'US'} release date. Dates can change. Re-export for updates.\n${source}`)}`,
        `URL:${escapeICS(source)}`,
        'END:VEVENT',
      );
    }
  }
  return lines.concat('END:VCALENDAR').map(fold).join('\r\n') + '\r\n';
}
function validateBackupShows(shows) {
  for (const s of shows) {
    if ((s.mediaType === 'movie') !== isMovieId(s.id)) throw new Error('Invalid media type in this backup.');
    if (
      isMovieId(s.id) &&
      (s.region !== 'IN' ||
        s.episodes?.length !== 0 ||
        !s.sourceUrl ||
        (s.premiereDate !== undefined && !validDate(s.premiereDate)) ||
        (s.access && s.access !== 'rental') ||
        [s.cast, s.directors].some(
          (list) => list !== undefined && (!Array.isArray(list) || list.some((name) => typeof name !== 'string')),
        ) ||
        (s.availability !== undefined &&
          (!Array.isArray(s.availability) || s.availability.some((a) => typeof a?.platform !== 'string'))))
    ) {
      throw new Error('Invalid movie data in this backup.');
    }
    if (
      typeof s.name !== 'string' ||
      !s.name ||
      s.name.length > 500 ||
      typeof s.platform !== 'string' ||
      typeof s.status !== 'string' ||
      typeof s.summary !== 'string' ||
      s.summary.length > 50000 ||
      !Array.isArray(s.genres) ||
      s.genres.some((g) => typeof g !== 'string') ||
      !Array.isArray(s.episodes) ||
      s.episodes.length > 20000 ||
      !Number.isFinite(Date.parse(s.checkedAt))
    )
      throw new Error('Backup contains invalid show data.');
    for (const field of ['poster', 'backdrop'])
      if (
        s[field] !== null &&
        s[field] !== undefined &&
        !/^\/posters\/[\w.-]+$/.test(s[field]) &&
        !/^https:\/\/static\.tvmaze\.com\//.test(s[field]) &&
        !/^https:\/\/image\.tmdb\.org\/t\/p\/w\d+\/[\w.-]+$/.test(s[field])
      )
        throw new Error('Backup contains an unsupported artwork URL.');
    if (s.dates && Object.values(s.dates).some((day) => !validDate(day)))
      throw Error('Invalid release date in backup.');
    if (
      s.seasons !== undefined &&
      (!Array.isArray(s.seasons) ||
        s.seasons.some(
          (info) =>
            !Number.isInteger(info?.number) ||
            (info.end && !validDate(info.end)) ||
            (info.order && !Number.isInteger(info.order)),
        ))
    )
      throw Error('Invalid season in backup.');
    if (
      [s.cast, s.directors, s.creators, s.streaming].some(
        (list) => list !== undefined && (!Array.isArray(list) || list.some((item) => typeof item !== 'string')),
      )
    )
      throw Error('Invalid credits or services in backup.');
    if (s.runtimeMinutes != null && (!Number.isFinite(s.runtimeMinutes) || s.runtimeMinutes < 0))
      throw Error('Invalid runtime in backup.');
    for (const field of ['sourceUrl', 'officialUrl', 'offerUrl'])
      if (s[field]) {
        let url;
        try {
          url = new URL(s[field]);
        } catch {
          throw new Error('Invalid source link.');
        }
        if (url.protocol !== 'https:') throw new Error('Source links must use HTTPS.');
      }
    for (const e of s.episodes) {
      if (e.announcementUrl) {
        let url;
        try {
          url = new URL(e.announcementUrl);
        } catch {
          throw new Error('Invalid announcement link.');
        }
        if (url.protocol !== 'https:') throw new Error('Announcement links must use HTTPS.');
      }
      if (e.runtimeMinutes != null && (!Number.isFinite(e.runtimeMinutes) || e.runtimeMinutes < 0))
        throw Error('Invalid episode runtime in backup.');
      if (
        !Number.isSafeInteger(e.id) ||
        !Number.isInteger(e.season) ||
        e.season < 0 ||
        (e.number !== null && !Number.isInteger(e.number)) ||
        !validDate(e.date) ||
        typeof e.name !== 'string'
      )
        throw new Error('Backup contains an invalid episode.');
    }
  }
}

function validateWatchBackup(watch, followedIds) {
  if (watch === undefined) return { saved: [], progress: {} };
  if (
    !watch ||
    !Array.isArray(watch.saved) ||
    watch.saved.length > 100 ||
    !watch.progress ||
    typeof watch.progress !== 'object' ||
    Array.isArray(watch.progress)
  ) {
    throw new Error('Invalid Watch Next data in this backup.');
  }
  const savedIds = new Set(watch.saved.map((show) => show?.id));
  if (savedIds.size !== watch.saved.length || [...savedIds].some((id) => !validId(id))) {
    throw new Error('Invalid saved show in this backup.');
  }
  validateBackupShows(watch.saved);
  const allowedIds = new Set([...followedIds, ...savedIds]);
  const progress = {};
  const entries = Object.entries(watch.progress);
  if (entries.length > 200) throw new Error('Too many Watch Next entries in this backup.');
  for (const [id, state] of entries) {
    if (!allowedIds.has(Number(id)) || String(Number(id)) !== id)
      throw new Error('Invalid watch progress show ID.');
    const validated = cleanWatchState(state, isMovieId(Number(id)));
    if ((validated.mode === 'later') !== savedIds.has(Number(id)))
      throw new Error('Inconsistent Saved for Later data.');
    progress[id] = validated;
  }
  if ([...savedIds].some((id) => !progress[id])) throw new Error('Missing progress for a saved show.');
  return { saved: watch.saved, progress };
}

export function validateBackup(input) {
  if (
    !input ||
    ![1, 2].includes(input.version) ||
    !Array.isArray(input.followedIds) ||
    input.followedIds.length > 100 ||
    !Array.isArray(input.shows)
  )
    throw new Error('Choose a valid Next Up backup JSON file.');
  const ids = [...new Set(input.followedIds)];
  if (ids.some((id) => !validId(id))) throw new Error('Backup contains an invalid show ID.');
  const shows = input.shows.filter((s) => ids.includes(s?.id));
  validateBackupShows(shows);
  if (ids.some((id) => !shows.some((s) => s.id === id)))
    throw new Error('This backup is missing the schedules for one or more followed shows.');
  return {
    version: 2,
    followedIds: ids,
    shows,
    preferences: cleanPreferences(input.preferences),
    history: cleanLog(input.history),
    recommendationFeedback: cleanRecommendationFeedback(input.recommendationFeedback),
    activity: Array.isArray(input.activity) ? input.activity.slice(0, 500) : [],
    watch: validateWatchBackup(input.watch, ids),
  };
}
