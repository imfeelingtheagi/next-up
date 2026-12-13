import { createHash } from 'node:crypto';
import { movieId } from './media.mjs';
import { goodDay } from './guide.mjs';

const normalized = (s) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]/gu, '');
const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
const alternateId = (path) =>
  movieId(1000000000 + (createHash('sha256').update(path).digest().readUInt32BE() % 1000000000));
const parties = (list, field) =>
  Array.isArray(list)
    ? list
        .map((person) => (person[field] || person).name)
        .filter((name) => typeof name === 'string')
        .slice(0, 12)
    : [];
export function parseFriday(html, today, plain) {
  const movies = [];
  for (const [article, language, platform] of html.matchAll(
    /<article class="card" data-lang="([^"]+)" data-plat="([^"]+)"[^>]*>[\s\S]*?<\/article>/g,
  )) {
    if (!article.includes('class="kind">Film<')) continue;
    const path = article.match(/href="(\/title\/[\w-]+\/)"/)?.[1];
    const name = plain(article.match(/<h3>(.*?)<\/h3>/)?.[1] || '');
    const label = article.match(/class="pdate">[^<]*?([A-Z][a-z]{2} \d{1,2})</)?.[1];
    if (!path || !name || !label) continue;
    const year = Number(today.slice(0, 4));
    const dates = [year - 1, year, year + 1]
      .map((y) => Date.parse(label + ' ' + y + ' UTC'))
      .filter((t) => Math.abs(t - Date.parse(today)) < 90 * 86400000);
    if (!dates.length) continue;
    const premiereDate = new Date(dates[0]).toISOString().slice(0, 10);
    const genres = (article.match(/class="tag">([^<]+)<\/span><\/div>/)?.[1] || '')
      .split(' ')
      .filter(Boolean)
      .map((g) => g[0].toUpperCase() + g.slice(1));
    movies.push({
      id: alternateId(path),
      name,
      platform,
      region: 'IN',
      language,
      genres,
      poster: null,
      backdrop: null,
      mediaType: 'movie',
      year: premiereDate.slice(0, 4),
      source: 'OTT Friday',
      sourceUrl: 'https://ottfriday.com' + path,
      cast: plain(article.match(/class="cast">([^<]+)/)?.[1] || '')
        .split(', ')
        .filter(Boolean),
      premiereDate,
      summary: plain(article.match(/class="premise">([^<]+)/)?.[1] || ''),
      availability: [{ region: 'IN', platform }],
    });
  }
  return movies;
}
export function sameFilm(a, b) {
  return (
    normalized(a.name) === normalized(b.name) &&
    (!a.language || !b.language || a.language === b.language) &&
    ((a.year && a.year === b.year && a.year !== 'TBA') ||
      Math.abs(Date.parse(a.premiereDate) - Date.parse(b.premiereDate)) < 4 * 86400000)
  );
}
export function mergeFilms(rows) {
  const result = rows.filter((r) => r.source !== 'OTT Friday');
  for (const row of rows.filter((r) => r.source === 'OTT Friday')) {
    const hit = result.find((s) => sameFilm(s, row));
    if (!hit) {
      result.push(row);
      continue;
    }
    const services = [...new Set([...(hit.availability || []), ...row.availability].map((a) => a.platform))];
    result[result.indexOf(hit)] = {
      ...hit,
      platform: services.join(', '),
      availability: services.map((platform) => ({ region: 'IN', platform })),
      releaseSources: [
        ...(hit.releaseSources || [{ name: hit.source, url: hit.sourceUrl }]),
        { name: row.source, url: row.sourceUrl },
      ],
    };
  }
  return result;
}

// Keep a current streaming offer separate from a dated release. Neither the theatrical
// date nor the day we first saw an offer establishes when a subscription began.
export function parseOffers(html, title, year, platformLabel) {
  for (const [, raw] of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      continue;
    }
    const movie = (data['@graph'] || [data]).find((r) => r['@type'] === 'Movie');
    if (
      !movie?.name ||
      normalized(movie.name) !== normalized(title) ||
      !goodDay(movie.dateCreated) ||
      (year && year !== 'TBA' && movie.dateCreated.slice(0, 4) !== String(year))
    )
      continue;
    const url = movie['@id'];
    if (!/^https:\/\/www\.justwatch\.com\/in\/movie\/[\w-]+$/.test(url)) continue;
    const phrase = html.match(/Currently you are able to watch [^<]*? streaming on ([^.<]+)\./i)?.[1] || '';
    const streaming = [
      ...new Set(
        phrase
          .split(', ')
          .filter(Boolean)
          .map((v) => platformLabel(v.replace(/ with Ads$/i, ''))),
      ),
    ];
    const end = movie.offers?.availabilityEnds?.slice?.(0, 10);
    const duration = movie.duration?.match(/PT(?:(\d+)H)?(?:(\d+)M)?/);
    return {
      id: alternateId(url),
      dates: goodDay(end) ? { leaving: end } : undefined,
      source: 'JustWatch India',
      sourceUrl: url,
      offerUrl: url,
      streaming,
      name: movie.name,
      year: movie.dateCreated.slice(0, 4),
      mediaType: 'movie',
      region: 'IN',
      poster: null,
      backdrop: null,
      platform: streaming.join(', ') || 'Platform TBA',
      availability: streaming.map((platform) => ({ region: 'IN', platform })),
      summary: movie.description || '',
      genres: Array.isArray(movie.genre) ? movie.genre : [],
      cast: parties(movie.actor, 'actor'),
      directors: parties(movie.director, 'director'),
      runtimeMinutes: duration ? (+duration[1] || 0) * 60 + (+duration[2] || 0) : undefined,
    };
  }
}
export async function offersFor(name, year, fetchPage, signal, platformLabel) {
  const path = name === 'Vibe' && String(year) === '2026' ? 'vibe-2026-1' : slug(name);
  if (!path || !fetchPage) return;
  const html = await fetchPage('https://www.justwatch.com/in/movie/' + path, signal);
  return parseOffers(html, name, year, platformLabel);
}
