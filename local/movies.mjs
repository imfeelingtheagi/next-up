import { isMovieId, movieId } from './media.mjs';

const ott = 'https://ottweek.com';
const poster = path => 'https://image.tmdb.org/t/p/w500/' + path;
const artwork = value => /^https:\/\/image\.tmdb\.org\/t\/p\/w\d+\/[\w.-]+$/.test(value) ? value : null;
const strings = list => Array.isArray(list) ? list.filter(item => typeof item === 'string' && item.length <= 120).slice(0, 12) : [];
const key = value => value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
const movie = (id, name, year, sourceUrl) => ({
  id: movieId(id), name, year: String(year || 'TBA'), mediaType: 'movie', region: 'IN',
  platform: 'Platform TBA', source: 'OTTweek', sourceUrl, genres: [], summary: '', poster: null, backdrop: null,
});

// The multi-market calendar can differ from a local announcement or omit the rental window.
const announcements = [
  {
    ...movie(1654566, 'Vibe', 2026, 'https://www.keralatv.in/ott-release-guide/vibe/'),
    source: 'Kerala TV', officialUrl: 'https://www.primevideo.com/detail/0JR1HW3DKS4N7GZ6LHDJA6THZA',
    premiereDate: '2026-11-13', platform: 'Prime Video', language: 'Hindi', genres: ['Action', 'Comedy', 'Drama'],
    cast: ['Kunal Kemmu', 'Preity Zinta', 'Sparsh Shrivastava'], directors: ['Kunal Kemmu'],
    summary: 'Two friends get tangled up in a spy adventure in this Hindi action comedy.',
    poster: poster('1K2cYaK42vcQkg1iITxF6xcbJrs.jpg'),
  }, {
    ...movie(656908, 'Ramayana: Part One', 2026, 'https://www.jiostar.com/news/jiohotstar-and-prime-focus-studios-come-together-to-bring-indias-generational-cinematic-phenomenon-namit-malhotras-ramayana-to-every-indian-home-on-17th-december/'),
    source: 'JioStar', dates:{theater:'2026-11-05', rental:'2026-12-17'}, premiereDate: '2026-12-17', platform: 'JioHotstar', access: 'rental',
    language: 'Hindi', genres: ['Action', 'Adventure', 'Fantasy', 'Drama'],
    cast: ['Ranbir Kapoor', 'Yash', 'Sai Pallavi'], directors: ['Nitesh Tiwari'],
    summary: 'The first chapter of Nitesh Tiwari’s adaptation follows Rama and Sita into exile.',
    poster: poster('vBQ7wks68OhJKlb3RnXSl2yXBXK.jpg'),
  },
];

export function movieListings(records, providers, week, lastDay, languages, plain) {
  const rows = [];
  for (const item of records.values()) {
    if (item.type !== 'movie' || item.releaseDate < week || item.releaseDate > lastDay
      || !isMovieId(movieId(item.id)) || !Array.isArray(item.availableRegions) || !item.availableRegions.includes('IN')
      || !Array.isArray(item.sourceIds) || !item.title.trim()) continue;
    const name = plain(item.title);
    if (!name || name.length > 500) continue;
    const platforms = [...new Set(item.sourceIds.map(id => providers.get(id)).filter(Boolean))].sort();
    if (!platforms.length) continue;
    const slug = item.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const sourceUrl = ott + '/title/movie/' + item.id + (slug ? '-' + slug : '');
    const row = {
      ...movie(item.id, name, item.year, sourceUrl),
      platform: platforms.join(', '), availability: platforms.map(platform => ({ region: 'IN', platform })),
      premiereDate: item.releaseDate, poster: artwork(item.posterUrl), backdrop: artwork(item.backdropUrl),
      language: languages[item.originalLanguage], genres: strings(item.genres).map(g => g === 'Science Fiction' ? 'Science-Fiction' : g),
      summary: plain(item.overview || '').slice(0, 1200), rating: item.imdbRating || undefined,
      runtimeMinutes:item.runtimeMinutes||undefined,rtScore:item.rtScore||undefined,cast: strings(item.topCast), directors: strings(item.directors),
    };
    const local = announcements.find(a => a.id === row.id);
    // Correct a one-day timezone discrepancy only. Later schedules can still supersede this window.
    if (local && platforms.includes(local.platform) && Math.abs(Date.parse(row.premiereDate) - Date.parse(local.premiereDate)) <= 86_400_000) {
      rows.push({ ...row, ...local, backdrop: row.backdrop, availability: [{ region: 'IN', platform: local.platform }],
        releaseSources: [{ name: local.source, url: local.sourceUrl }, { name: row.source, url: row.sourceUrl }] });
    } else rows.push(row);
  }
  return rows;
}

export function parseMovieSearch(html, plain) {
  const rows = new Map();
  for (const [, path, rawId, body] of html.matchAll(/<a\b[^>]*href="(\/title\/movie\/(\d+)(?:-[\w%-]+)?)"[^>]*>([\s\S]*?)<\/a>/g)) {
    const id = Number(rawId);
    const title = plain(body.match(/<div[^>]*line-clamp-2[^>]*>([\s\S]*?)<\/div>/)?.[1] || '');
    if (!isMovieId(movieId(id)) || !title || title.length > 500) continue;
    const year = plain(body).match(/\b(?:19|20)\d{2}$/)?.[0];
    const image = body.match(/\/img\/tmdb\/w\d+\/([\w.-]+\.jpg)/)?.[1];
    // A title's year can be theatrical. Only the streaming calendar supplies a release day.
    rows.set(id, { ...movie(id, title, year, ott + path), poster: image ? poster(image) : null });
  }
  return [...rows.values()];
}

export function searchMovieCatalog(query, online, releases, cached) {
  const term = key(query);
  if (!term) return [];
  const remoteIds = new Set(online.map(row => row.id));
  const rows = new Map();
  for (const row of [...online, ...announcements, ...cached, ...releases]) {
    const names = [row.name, ...(row.cast || []), ...(row.directors || [])];
    if (remoteIds.has(row.id) || names.some(name => key(name).includes(term))) rows.set(row.id, row);
  }
  const score = row => (key(row.name) === term ? 4 : key(row.name).startsWith(term) ? 2 : 0) + (row.premiereDate ? 3 : 0);
  return [...rows.values()].sort((a, b) => score(b) - score(a)).slice(0, 16);
}

export function trackedMovie(row, checkedAt) {
  const { watch, ...metadata } = row;
  return { ...metadata, checkedAt, status: row.premiereDate ? 'Dated' : 'Waiting', episodes: [], officialUrl: row.officialUrl ?? null };
}
