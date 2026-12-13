import { releaseEntries, validId } from './media.mjs';
import { watchKey } from './watch-progress.mjs';

export const defaultGuide = {
  theme: 'system',
  density: 'comfortable',
  scale: 100,
  contrast: false,
  motion: true,
  collapsed: false,
  services: [],
  onlyMine: false,
  people: [],
  titles: {},
  spotlight: false,
  widget: false,
  updates: false,
  alerts: {
    dates: true,
    subscription: true,
    binge: true,
    status: true,
    leaving: true,
    people: true,
    digest: false,
  },
};
function strings(value) {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(value.filter((x) => typeof x === 'string' && x.trim() && x.length <= 120).map((x) => x.trim())),
  ].slice(0, 150);
}
const oneOf = (v, choices) => (choices.includes(v) ? v : choices[0]);
export function goodDay(day) {
  return (
    typeof day === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    Number.isFinite(Date.parse(day)) &&
    new Date(day).toISOString().slice(0, 10) === day
  );
}
export function cleanGuide(value) {
  const input = value || {};
  const out = {
    ...defaultGuide,
    services: strings(input.services),
    people: strings(input.people),
    alerts: { ...defaultGuide.alerts },
    titles: {},
  };
  for (const k in defaultGuide)
    if (typeof defaultGuide[k] === 'boolean' && typeof input[k] === 'boolean') out[k] = input[k];
  for (const k in out.alerts) if (typeof input.alerts?.[k] === 'boolean') out.alerts[k] = input.alerts[k];
  out.theme = oneOf(input.theme, ['system', 'light', 'dark']);
  out.density = oneOf(input.density, ['comfortable', 'compact']);
  out.scale = oneOf(input.scale, [100, 115, 130, 150]);
  if (!out.services.length) out.onlyMine = false;
  for (const [id, item] of Object.entries(input.titles || {})) {
    if (!validId(Number(id)) || !item) continue;
    const entry = {
      status: oneOf(item.status, ['auto', 'hold', 'dropped', 'want', 'watching', 'waiting']),
      rating: oneOf(item.rating, ['', 'loved', 'liked', 'disliked']),
      binge: item.binge === true,
      notify: oneOf(item.notify, ['first', 'subscription', 'both']),
      dates: {},
    };
    for (const kind of ['theater', 'rental', 'subscription', 'leaving']) {
      const day = item.dates?.[kind];
      if (day && !goodDay(day)) throw Error('Choose a valid calendar date.');
      if (day) entry.dates[kind] = day;
    }
    if (item.link) {
      let url;
      try {
        url = new URL(item.link);
      } catch {}
      if (url?.protocol !== 'https:' || url.href.length > 2048) throw Error('Use an HTTPS link.');
      entry.link = url.href;
    }
    out.titles[id] = entry;
  }
  return out;
}
export const serviceKey = (name) =>
  name
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/^amazonprimevideo$/, 'primevideo')
    .replace(/^appletv\+$/, 'appletv')
    .replace(/^(disney\+)?hotstar$/, 'jiohotstar')
    .replace(/^max$/, 'hbomax');
export function onServices(show, services) {
  const chosen = services.map(serviceKey);
  return (
    !chosen.length ||
    [...(show.availability || []).map((a) => a.platform), ...show.platform.split(',')].some((name) =>
      chosen.includes(serviceKey(name)),
    )
  );
}
export function followedPerson(show, people = []) {
  const names = [...(show.cast || []), ...(show.directors || []), ...(show.creators || [])];
  return people.find((f) => names.some((name) => name.toLowerCase() === f.toLowerCase()));
}
export function matchesMood(s, mood) {
  const genres = new Set(s.genres);
  switch (mood) {
    case 'funny':
      return genres.has('Comedy');
    case 'thriller':
      return genres.has('Thriller') || genres.has('Mystery');
    case 'sci-fi':
      return genres.has('Science-Fiction') || genres.has('Science Fiction');
    case 'bollywood':
      return s.language === 'Hindi' && (genres.has('Comedy') || genres.has('Romance')) && !genres.has('Horror');
    case 'short':
      return s.mediaType === 'movie' && s.runtimeMinutes > 0 && s.runtimeMinutes < 120;
    case 'binge':
      return s.mediaType !== 'movie' && s.status === 'Ended';
    case 'acclaimed':
      return Number(s.rating) >= 8 || Number(s.rtScore) >= 85;
    default:
      return true;
  }
}
export function decorate(s, guide) {
  const choice = guide.titles[s.id] || {};
  const dates = { ...s.dates, ...choice.dates };
  if (s.access === 'rental' && s.premiereDate) dates.rental ??= s.premiereDate;
  const film = s.mediaType === 'movie';
  const digital = film
    ? [dates.rental, dates.subscription, s.access === 'rental' ? null : s.premiereDate].filter(Boolean).sort()[0]
    : null;
  return {
    ...s,
    choice,
    dates,
    ...(digital
      ? {
          premiereDate: digital,
          access: dates.rental === digital && dates.subscription !== digital ? 'rental' : undefined,
        }
      : {}),
  };
}
export function finishedSeasons(s, today) {
  return (s.seasons || [])
    .filter((info) => {
      const episodes = s.episodes.filter((e) => e.season === info.number && !e.premiereOnly && e.number > 0);
      const numbers = new Set(episodes.map((e) => e.number));
      const count = info.order || Math.max(0, ...numbers);
      return (
        count > 0 &&
        numbers.size === count &&
        Math.max(...numbers) === count &&
        episodes.every((e) => e.date <= today) &&
        (info.end ? info.end <= today : !!info.order)
      );
    })
    .map((info) => info.number);
}
export const paused = (s) => ['hold', 'dropped'].includes(s.choice?.status);
export const subscribed = (s, today) =>
  s.dates?.subscription ? s.dates.subscription <= today : !!s.streaming?.length;

// Each mark keeps its own date so undoing one episode does not rewrite a whole season.
export function updateLog(log, show, state, stamp) {
  const prior = log[show.id]?.marks || {};
  const marks = Object.fromEntries((state?.watched || []).map((key) => [key, key in prior ? prior[key] : stamp]));
  if (!Object.keys(marks).length) {
    delete log[show.id];
    return;
  }
  const { id, name, genres, language, platform, runtimeMinutes, mediaType } = show;
  const lengths = Object.fromEntries(
    show.episodes
      .filter((e) => e.runtimeMinutes && watchKey(e) in marks)
      .map((e) => [watchKey(e), e.runtimeMinutes]),
  );
  log[id] = { id, name, genres, language, platform, runtimeMinutes, mediaType, marks, lengths };
}
export function cleanLog(raw = {}) {
  const output = {};
  for (const [key, row] of Object.entries(raw)) {
    if (
      !validId(Number(key)) ||
      row?.id !== Number(key) ||
      typeof row.name !== 'string' ||
      typeof row.platform !== 'string' ||
      !row.marks
    )
      throw Error('Invalid viewing history.');
    const marks = {},
      lengths = {};
    for (const [mark, date] of Object.entries(row.marks)) {
      if (!/^(movie|[1-9]\d*:[1-9]\d*)$/.test(mark) || (date !== null && !goodDay(date)))
        throw Error('Invalid watch date.');
      marks[mark] = date;
      if (Number.isInteger(row.lengths?.[mark]) && row.lengths[mark] > 0) lengths[mark] = row.lengths[mark];
    }
    output[key] = {
      id: row.id,
      name: row.name,
      platform: row.platform,
      language: typeof row.language === 'string' ? row.language : null,
      genres: strings(row.genres),
      mediaType: row.mediaType === 'movie' ? 'movie' : 'tv',
      runtimeMinutes: Number(row.runtimeMinutes) || null,
      marks,
      lengths,
    };
  }
  return output;
}

export function agenda(shows, dayFor) {
  return shows
    .filter((s) => !paused(s))
    .flatMap((s) => {
      const today = dayFor(s);
      return releaseEntries(s)
        .filter((e) => e.date >= today && Date.parse(e.date) - Date.parse(today) < 7 * 86400000)
        .map((e) => ({
          id: s.id,
          name: s.name,
          date: e.date,
          today: e.date === today,
          platform: e.kind === 'theater' ? 'India' : s.platform,
          detail: e.movie ? e.name : e.season ? 'S' + e.season + ' · E' + (e.number || 'Special') : 'Premiere',
        }));
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}
