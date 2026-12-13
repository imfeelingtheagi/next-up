import {parseFriday,mergeFilms,offersFor} from './film-sources.mjs'
import { createHash } from 'node:crypto';
import { movieListings, parseMovieSearch, searchMovieCatalog } from './movies.mjs';
import { releaseToday } from './features.mjs';

const DAY = 86_400_000;
export const DISCOVERY_DAYS = 60;
const OTT = 'https://ottweek.com';
const JIO = 'https://www.jiostar.com/news-category/entertainment/feed/';
const PRIME = 'https://www.aboutamazon.in/news/entertainment/new-upcoming-shows-movies-prime-video-india';
const NETFLIX = 'https://about.netflix.com/en/news/imtiaz-alis-o-saathi-re-starring-aditi-rao-hydari-avinash-tiwary-and-arjun-rampal-premieres-december-4-on-netflix';
const platforms = {
  netflix: 'Netflix', prime: 'Prime Video', hotstar: 'JioHotstar', sony: 'SonyLIV',
  sonyliv: 'SonyLIV', zee5: 'ZEE5', mx: 'Amazon MX Player', 'mx-player': 'Amazon MX Player',
  aha: 'aha', 'sun-nxt': 'Sun NXT', hoichoi: 'Hoichoi', apple: 'Apple TV',
  'apple-tv': 'Apple TV', lionsgate: 'Lionsgate Play', discovery: 'Discovery+',
};
const languages = {
  as: 'Assamese', bho: 'Bhojpuri', hi: 'Hindi', ta: 'Tamil', te: 'Telugu', ml: 'Malayalam', kn: 'Kannada', bn: 'Bengali',
  mr: 'Marathi', pa: 'Punjabi', gu: 'Gujarati', or: 'Odia', en: 'English', ko: 'Korean',
  ja: 'Japanese', es: 'Spanish', fr: 'French', zh: 'Chinese', tr: 'Turkish', de: 'German',
  pt: 'Portuguese', it: 'Italian', th: 'Thai', id: 'Indonesian', tl: 'Filipino', ur: 'Urdu',
};
const months = 'January February March April May June July August September October November December'.split(' ');
const htmlEntities = { amp: '&', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘' };

const normalized = value => String(value ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
export function platformLabel(platform) {
  const key = normalized(platform);
  if (['amazonprimevideo', 'amazonprime', 'primevideo', 'amazoninstantvideo'].includes(key)) return 'Prime Video';
  if (['hotstar','jiohotstar','disneyhotstar','jiocinema'].includes(key)) return 'JioHotstar';
  if (['apple','appletv','appletvplus'].includes(key)) return 'Apple TV';
  return platform;
}
export const seriesTitleKey = show => normalized(show.name);
export const releaseIdentity = show => normalized(platformLabel(show.platform)) + ':' + seriesTitleKey(show);
export const isIndiaDiscoveryId = id => Number.isInteger(id) && id >= 8_000_000 && id < 10_000_000;
// Official and calendar announcements share an ID even when their dates change.
function indiaId(show) {
  return 8_000_000 + createHash('sha256').update(releaseIdentity(show)).digest().readUInt32BE() % 2_000_000;
}

function decode(value) {
  return value.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, key) => {
    if (key[0] !== '#') return htmlEntities[key.toLowerCase()] ?? entity;
    const point = /^#x/i.test(key) ? Number.parseInt(key.slice(2), 16) : Number(key.slice(1));
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : entity;
  });
}
function plain(value = '') {
  return decode(String(value).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}
function iso(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const value = Date.parse(date + 'T00:00:00Z');
  return Number.isFinite(value) && new Date(value).toISOString().startsWith(date);
}
const offsetDate = (date, days) => new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);
function timestampDate(value) {
  const stamp = Date.parse(value);
  return Number.isFinite(stamp) ? releaseToday(new Date(stamp), 'IN') : '';
}

function listedDate(text, published) {
  if (!iso(published)) return null;
  const monthWords = months.map(month => month + '|' + month.slice(0, 3)).join('|');
  const day = '\\d{1,2}(?:st|nd|rd|th)?';
  const byMonth = new RegExp('\\b(' + monthWords + ')\\.?\\s+(' + day + ')(?:,?\\s+(20\\d{2}))?\\b', 'i');
  const byDay = new RegExp('\\b(' + day + ')\\s+(' + monthWords + ')\\.?(?:,?\\s+(20\\d{2}))?\\b', 'i');
  const match = text.match(byMonth);
  const reverse = match ? null : text.match(byDay);
  if (!match && !reverse) return null;
  const [, month, dayWord, year] = match || [reverse[0], reverse[2], reverse[1], reverse[3]];
  const monthNumber = months.findIndex(value => value.slice(0, 3).toLowerCase() === month.slice(0, 3).toLowerCase()) + 1;
  let date = (year || published.slice(0, 4)) + '-' + String(monthNumber).padStart(2, '0') + '-' + String(Number.parseInt(dayWord, 10)).padStart(2, '0');
  // Announcements around New Year often omit the year.
  if (!year && date < offsetDate(published, -180)) date = String(Number(published.slice(0, 4)) + 1) + date.slice(4);
  return iso(date) ? date : null;
}

function release({ name, platform, premiereDate, releaseSeason, returning, source, sourceUrl, summary = '', genres = [], poster = null, language, rating }) {
  if (!name || !platform || !iso(premiereDate)) return null;
  const show = {
    name, platform, premiereDate, releaseSeason, returning: Boolean(returning), region: 'IN', year: premiereDate.slice(0, 4),
    source, sourceUrl, summary, genres, poster, language, rating,
  };
  return { ...show, id: indiaId(show) };
}

function ottDetails(html) {
  let serialized = '';
  for (const [, chunk] of html.matchAll(/<script>self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)<\/script>/g)) {
    serialized += JSON.parse(chunk);
  }
  const records = new Map();
  const providers = new Map();
  function visit(value) {
    if (value === null || typeof value !== 'object') return;
    if (Number.isInteger(value.id) && Array.isArray(value.regions) && value.regions.includes('IN')
      && typeof value.name === 'string' && typeof value.slug === 'string') {
      providers.set(value.id, platforms[value.slug] ?? platformLabel(value.name));
    }
    if (['tv', 'movie'].includes(value.type) && Number.isSafeInteger(value.id) && iso(value.releaseDate) && typeof value.title === 'string') {
      const key = value.type + ':' + value.id + ':' + value.releaseDate;
      const existing = records.get(key);
      if (value.type === 'movie' && Array.isArray(existing?.sourceIds) && Array.isArray(value.sourceIds)
        && existing.availableRegions?.includes('IN') && value.availableRegions?.includes('IN')) {
        value.sourceIds = [...existing.sourceIds, ...value.sourceIds];
      }
      if (!existing?.availableRegions?.includes('IN') || value.availableRegions?.includes('IN')) records.set(key, value);
      return;
    }
    for (const child of Object.values(value)) visit(child);
  }
  // Next can concatenate a length-prefixed text chunk with the props that
  // follow it. Extract the provider block even when its line isn't pure JSON.
  for (const start of serialized.matchAll(/"platforms":\s*(?=\[)/g)) {
    const offset=start.index+start[0].length
    let depth=0, quoted=false
    for(let i=offset;i<Math.min(serialized.length,offset+200000);i++){
      const c=serialized[i]
      if(quoted&&c==='\\'){i++;continue}
      if(c==='"')quoted=!quoted
      if(quoted)continue
      if(c==='[')depth++
      if(c===']'&&--depth===0){
        try{visit(JSON.parse(serialized.slice(offset,i+1)))}catch{}
        break
      }
    }
  }
  for (const line of serialized.split('\n')) {
    const separator = line.indexOf(':');
    if (separator < 0 || !'[{'.includes(line[separator + 1] ?? ' ') || (!line.includes('"releaseDate"') && !line.includes('"platforms"'))) continue;
    let node;
    try { node = JSON.parse(line.slice(separator + 1)); } catch { continue; }
    visit(node);
  }
  return { records, providers };
}

export function parseMovieWeek(html, week, details = ottDetails(html)) {
  return movieListings(details.records, details.providers, week, offsetDate(week, 6), languages, plain);
}

export function parseOttWeek(html, week, { records: details } = ottDetails(html)) {
  const rows = [];
  let recognized = false;
  for (const [article] of html.matchAll(/<article\b[^>]*>[\s\S]*?<\/article>/g)) {
    const link = article.match(/\bhref="(\/title\/tv\/(\d+)-[\w%-]+)"/);
    const date = article.match(/<time\b[^>]*\bdatetime="([^"]+)"/i)?.[1];
    const kind = article.match(/<span[^>]*class="card-badge right[^"]*"[^>]*>(New series|New season)<\/span>/)?.[1];
    if (!link || !kind || !iso(date) || date < week || date > offsetDate(week, 6)) continue;
    recognized = true;
    const [, path, id] = link;
    const item = details.get('tv:' + id + ':' + date);
    if (Array.isArray(item?.availableRegions) && item.availableRegions.length && !item.availableRegions.includes('IN')) continue;
    const name = plain(article.match(/<h3\b[^>]*>([\s\S]*?)<\/h3>/)?.[1]);
    const poster = /^https:\/\/image\.tmdb\.org\/t\/p\/w\d+\/[\w.-]+$/.test(item?.posterUrl ?? '') ? item.posterUrl : null;
    const sourceUrl = OTT + path;
    const returning = kind === 'New season';
    const platformLinks = new Set([...article.matchAll(/\bhref="\/platform\/([\w-]+)"/g)].map(match => match[1]));
    for (const key of platformLinks) {
      const show = release({
        name, platform: platforms[key], premiereDate: date, releaseSeason: returning ? 0 : 1, returning,
        source: 'OTTweek', sourceUrl, poster, summary: typeof item?.overview === 'string' ? plain(item.overview).slice(0, 1200) : '',
        language: languages[item?.originalLanguage], rating: item?.imdbRating || undefined,
        genres: (Array.isArray(item?.genres) ? item.genres : []).filter(genre => typeof genre === 'string').map(genre =>
          genre === 'Sci-Fi & Fantasy' ? 'Science-Fiction' : genre === 'Action & Adventure' ? 'Action' : genre),
      });
      if (show) rows.push({...show,cast:item?.topCast?.filter(x=>typeof x==='string'),directors:item?.directors?.filter(x=>typeof x==='string'),runtimeMinutes:item?.runtimeMinutes});
    }
  }
  if (!recognized && !details.size && !/\b0 new releases\b/.test(html) && !html.includes('No new releases')) {
    if (!html.includes('CollectionPage') || /card-badge right[^"]*"[^>]*>New (?:season|series)<\/span>/.test(html)) {
      throw new Error('Unexpected OTTweek release page.');
    }
  }
  return rows;
}

function rssValue(item, tag) {
  const match = item.match(new RegExp('<' + tag + '(?:\\s[^>]*|)>([\\s\\S]*?)<\\/' + tag + '>'));
  return match?.[1].replace(/^<!\[CDATA\[|\]\]>$/g, '') ?? '';
}

export function parseJioStar(html) {
  if (!/<rss\b/.test(html)) throw new Error('Unexpected JioStar press feed.');
  const rows = [];
  for (const [item] of html.matchAll(/<item\b[^>]*>[\s\S]*?<\/item>/g)) {
    const title = plain(rssValue(item, 'title'));
    const body = plain(rssValue(item, 'content:encoded'));
    const url = plain(rssValue(item, 'link'));
    if (!/^https:\/\/www\.jiostar\.com\/news\/[\w/-]+$/.test(url) || !/\bJioHotstar\b/i.test(title + ' ' + body)) continue;
    const announce = title.match(/(?:,\s*|\s+[–—-]\s+|\s+)(?:is |to |now )?(?:premier(?:e[sd]?|ing)|stream(?:s|ing)|launch(?:es|ing))\b/i);
    if (!announce || !/\b(?:series|television|episodes|show|season)\b/i.test(body.slice(0, 2300))) continue;
    if (/\b(?:film|movie|theatrical)\b/i.test(body.slice(0, 850)) && !/\b(?:series|episodes)\b/i.test(body.slice(0, 850))) continue;
    const nameWithSeason = title.slice(0, announce.index).replace(/^Hotstar Specials?\s+/i, '').replace(/^['‘“]|['’”]$/g, '').trim();
    const returning = nameWithSeason.match(/\s+Season\s+(\d+)$/i);
    const premiereDate = listedDate(title.slice(announce.index), timestampDate(rssValue(item, 'pubDate')));
    const show = release({
      name: returning ? nameWithSeason.slice(0, returning.index) : nameWithSeason, platform: 'JioHotstar',
      premiereDate, releaseSeason: returning ? Number(returning[1]) : 1, returning,
      source: 'JioStar', sourceUrl: url,
      language: Object.values(languages).find(language => new RegExp('\\b' + language + '\\b', 'i').test(body.slice(0, 1250))),
    });
    if (show) rows.push(show);
  }
  return rows;
}

export function parsePrimeRoundup(html) {
  const published = timestampDate(html.match(/"dateModified"\s*:\s*"([^"]+)"/)?.[1]);
  if (!published || !html.includes('ArticlePage-articleBody')) throw new Error('Unexpected Prime Video roundup.');
  const content = html.slice(html.indexOf('ArticlePage-articleBody'));
  const rows = [];
  for (const [, heading, body] of content.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>([\s\S]*?)(?=<h2\b|$)/g)) {
    const title = plain(heading);
    const text = plain(body).slice(0, 1600);
    const returning = title.match(/\s+Season\s+(\d+)\b/i);
    if (title.length > 72 || (!returning && !/\b(?:series|episodes|reality show)\b/i.test(text))
      || /MX Player/i.test(text) || /\b(?:film|movie|cinema)\b/i.test(text.slice(0, 120))) continue;
    const sentences = text.match(/[^.!?]+[.!?]?/g) ?? [];
    const schedule = sentences.find(sentence =>
      /Prime Video/i.test(sentence) && /\b(?:premier\w*|stream\w*|releas\w*|watch)\b/i.test(sentence) && listedDate(sentence, published));
    const show = release({
      name: returning ? title.slice(0, returning.index) : title, platform: 'Prime Video',
      premiereDate: schedule && listedDate(schedule, published), releaseSeason: returning ? Number(returning[1]) : 1,
      returning, source: 'About Amazon India', sourceUrl: PRIME,
    });
    if (show) rows.push(show);
  }
  return rows;
}

export function parseNetflixAnnouncement(html) {
  const json = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  const article = json && JSON.parse(json).props?.pageProps?.article;
  if (!article) throw new Error('Unexpected Netflix announcement.');
  const description = plain(article.pageMetaDescription);
  const title = 'O Saathi Re';
  if (!description.includes(title) || !/\bseries premier/i.test(description)) return [];
  const date = listedDate(description.slice(description.indexOf(title)), timestampDate(article.rawPublishedDate));
  const show = release({
    name: title, platform: 'Netflix', premiereDate: date, releaseSeason: 1,
    language: 'Hindi', genres: ['Drama', 'Romance'], source: 'Netflix Newsroom', sourceUrl: NETFLIX,
  });
  return show ? [show] : [];
}

async function publicPage(url, signal) {
  const response = await fetch(url, {
    redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(11_000)]),
    headers: { Accept: 'text/html, application/rss+xml', 'User-Agent': 'Next Up local TV tracker' },
  });
  if (!response.ok) throw new Error('Public release source returned ' + response.status);
  return response.text();
}

function mergeAnnouncements(rows) {
  const united = new Map();
  for (const row of rows) {
    const key = releaseIdentity(row) + ':' + row.returning;
    const previous = united.get(key);
    if (!previous) { united.set(key, row); continue; }
    const official = row.source !== 'OTTweek';
    const previousOfficial = previous.source !== 'OTTweek';
    const winner = official === previousOfficial ? (row.premiereDate > previous.premiereDate ? row : previous) :
      official ? row : previous;
    const other = winner === row ? previous : row;
    united.set(key, {
      ...winner, cast:winner.cast??other.cast,directors:winner.directors??other.directors,poster: winner.poster || other.poster, summary: winner.summary || other.summary,
      genres: winner.genres.length ? winner.genres : other.genres, language: winner.language || other.language,
    });
  }
  return [...united.values()];
}

export function createIndiaPremieres({ now, getSetting, setSetting, signal, loadPage = publicPage, onMoviesUpdated }) {
  const setting = 'indiaPremieres';
  let movieCache;
  const searches = new Map();
  let snapshot = getSetting(setting, {});
  let task;
  let lastAttempt = -Infinity;
  let error = null;

  function sources(today) {
    const monday = offsetDate(today, -((new Date(today).getUTCDay() + 6) % 7));
    // The weekly page embeds all formats in one dataset, including movies when TV cards are selected.
    const weeks = Array.from({ length: 14 }, (_, index) => offsetDate(monday, (index - 9) * 7)).map(week => ({
      key: week, url: OTT + '/week/' + week + '?type=tv&kind=new-series%2Cnew-season',
      read: html => {
        const details = ottDetails(html);
        return { rows: parseOttWeek(html, week, details), movies: parseMovieWeek(html, week, details) };
      }, maxAge: week <= offsetDate(monday, -7) ? 7 * DAY : DAY,
    }));
    return [...weeks,{key:'friday',url:'https://ottfriday.com/',read:html=>({rows:[],movies:parseFriday(html,today,plain)}),maxAge:DAY}, { key: 'jio', url: JIO, read: parseJioStar, maxAge: DAY },
      { key: 'prime', url: PRIME, read: parsePrimeRoundup, maxAge: DAY },
      { key: 'netflix', url: NETFLIX, read: parseNetflixAnnouncement, maxAge: 7 * DAY }];
  }

  function get(retry = false) {
    const clock = now();
    const time = clock.getTime();
    const today = releaseToday(clock, 'IN');
    const active = sources(today);
    const stale = active.filter(source => retry || (iso(source.key) && !snapshot[source.key]?.movies) || time - (snapshot[source.key]?.checkedAt ?? -Infinity) >= source.maxAge);
    if (loadPage && !task && stale.length && !signal.aborted && (!error || retry || time - lastAttempt >= 15 * 60_000)) {
      error = null;
      lastAttempt = time;
      task = (async () => {
        const next = Object.fromEntries(active.flatMap(source => snapshot[source.key] ? [[source.key, snapshot[source.key]]] : []));
        let failures = 0;
        // Fetch public pages in small batches, refreshing the nearest weeks first.
        const ordered = [...stale].sort((a, b) => (iso(a.key) ? Math.abs(Date.parse(a.key) - time) : 0) - (iso(b.key) ? Math.abs(Date.parse(b.key) - time) : 0));
        for (let start = 0; start < ordered.length; start += 3) {
          const part = ordered.slice(start, start + 3);
          const outcomes = await Promise.allSettled(part.map(async source => source.read(await loadPage(source.url, signal))));
          if (signal.aborted) return;
          for (const [index, outcome] of outcomes.entries()) {
            if (outcome.status === 'fulfilled') {
              const payload = Array.isArray(outcome.value) ? { rows: outcome.value } : outcome.value;
              next[part[index].key] = { checkedAt: time, ...payload };
            } else failures++;
          }
          setSetting(setting, next);
          snapshot = { ...next };
          movieCache = undefined;
        }
        onMoviesUpdated?.();
        if (failures) error = 'Some India release sources couldn’t refresh. Saved dates are shown where available.';
      })().catch(() => {
        if (!signal.aborted) error = 'Couldn’t refresh the India release sources.';
      }).finally(() => { task = null; });
    }
    return { rows: rows(), syncing: Boolean(task), error };
  }

  function rows() {
    return mergeAnnouncements(Object.values(snapshot).flatMap(source => source.rows));
  }

  async function refresh(retry) {
    get(retry);
    await task;
    return error;
  }

  function movies() {
    if (movieCache) return movieCache;
    const byId = new Map();
    // Prefer the most recently checked listing when a film moves between weeks.
    for (const week of Object.values(snapshot).sort((a, b) => a.checkedAt - b.checkedAt)) {
      for (const movie of week.movies ?? []) {
        const old = byId.get(movie.id);
        if (old?.premiereDate === movie.premiereDate) {
          const platforms = [...new Set([...old.availability, ...movie.availability].map(item => item.platform))].sort();
          byId.set(movie.id, { ...movie, platform: platforms.join(', '), availability: platforms.map(platform => ({ region: 'IN', platform })) });
        } else byId.set(movie.id, movie);
      }
    }
    movieCache = mergeFilms([...byId.values()]);
    return movieCache;
  }

  async function searchMovies(query, cached) {
    get();
    let online = [];
    let offline = false;
    const prior = searches.get(query);
    if (prior && now().getTime() - prior.time < 5 * 60_000) online = prior.rows;
    else if (loadPage) {
      try {
        online = parseMovieSearch(await loadPage(OTT + '/search?q=' + encodeURIComponent(query), signal), plain);
        if (searches.size >= 30) searches.delete(searches.keys().next().value);
        searches.set(query, {time:now().getTime(), rows:online});
      } catch { offline = true; }
    }
    if(!online.length&&loadPage===publicPage&&!prior){
      const match=await offersFor(query,null,loadPage,signal,platformLabel).catch(()=>null)
      if(match){online=[match];searches.set(query,{time:now().getTime(),rows:online})}
    }
    const results = searchMovieCatalog(query, online, movies(), cached);
    return { results, offline, syncing: Boolean(task) };
  }

  function movieRefreshDue() {
    const clock = now();
    return !task && clock.getTime() - lastAttempt >= 15 * 60_000 &&
      sources(releaseToday(clock, 'IN')).some(({ key, maxAge }) => iso(key) &&
        (!snapshot[key]?.movies || clock.getTime() - snapshot[key].checkedAt >= maxAge));
  }

  return { offers:film=>offersFor(film.name,film.year,loadPage,signal,platformLabel),get, rows, movies, searchMovies, refresh, movieRefreshDue, syncing: () => Boolean(task) };
}
