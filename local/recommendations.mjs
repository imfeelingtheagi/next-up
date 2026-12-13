import { validId } from './media.mjs';
const stopWords = new Set(
  ('about across after again against also among another around because before being between both comes could ' +
   'during does each even every find follows from going have having here herself himself into just life lives living ' +
   'make many more most much must never once only other over own people really same series season show some such ' +
   'take takes than that their them then there these they this those through time together toward under until very ' +
   'what when where which while whom will with within without would young years first world family story stars ' +
   'children based sets set tries discover follows forced finds follows turns becomes begins returns learns struggles').split(' '),
);

const themes = [
  ['Dystopian sci-fi', /\b(dystopi\w*|post.apocaly\w*|totalitarian|underground (?:bunker|city|silo)|silo (?:deep )?underground|last survivors)\b/i],
  ['Hidden secrets and conspiracies', /\b(conspirac\w*|cover.up|dark secrets?|hidden truth|secretive organization)\b/i],
  ['Small-town crime', /\b(small.town|quiet town|coastal town|rural community)\b/i],
  ['Criminal investigations', /\b(detectives?|investigat\w*|cold case|homicide|forensic)\b/i],
  ['Serial killer stories', /\b(serial (?:killer|murderer|murder)s?|vigilante killers?)\b/i],
  ['Undercover crime', /\b(undercover|organized crime|cartel|crime syndicate|mobster|assassin)\w*\b/i],
  ['Heists and cons', /\b(heists?|con artists?|robber(?:y|ies)|bank vault|master thief)\b/i],
  ['Dark comedy', /\b(dark comedy|black comedy|darkly comic|satir\w*|dark humor|dark humour)\b/i],
  ['Sports and competition', /\b(golf\w*|sport\w*|coach\w*|athlet\w*|tournament|professional players?)\b/i],
  ['Mentors and protégés', /\b(mentor\w*|proteg[eé]\w*|prodig\w*|young talent)\b/i],
  ['Second chances', /\b(second chance|comeback|redemption|washed.up|starting over)\b/i],
  ['Space exploration', /\b(spaceships?|spacecraft|galax\w*|astronaut\w*|other planets)\b/i],
  ['Supernatural mysteries', /\b(supernatural|paranormal|occult|ghosts?|demons?|haunted)\b/i],
  ['Espionage', /\b(espionage|intelligence agen\w*|double agents?|spies|spy|covert operation)\b/i],
  ['Time travel', /\b(time travel|time loop|alternate timeline|temporal anomaly)\b/i],
  ['Workplace comedy', /\b(workplace comedy|office politics|co.workers?|workplace sitcom)\b/i],
];

import {matchesMood, followedPerson, onServices} from './guide.mjs'
export function cleanSummary(summary = '') {
  return String(summary ?? '').replace(/<[^>]*>/g, ' ')
    .replace(/&(?:amp|quot|apos|nbsp|#39|#160);/g, entity => ({
      '&amp;': '&', '&quot;': '"', '&apos;': "'", '&#39;': "'", '&nbsp;': ' ', '&#160;': ' ',
    })[entity])
    .replace(/\s+/g, ' ').trim();
}

function describe(show) {
  const summary = cleanSummary(show.summary).slice(0, 4000);
  const words = new Map();
  for (const word of summary.toLowerCase().match(/\p{L}{4,}/gu) || []) {
    if (stopWords.has(word)) continue;
    const term = word.length > 5 ? word.replace(/(?:ies|ing|ed|s)$/, suffix => suffix === 'ies' ? 'y' : '') : word;
    words.set(term, Math.min(3, (words.get(term) || 0) + 1));
  }

  const genres = new Set(show.genres);
  const topics = new Set(themes.filter(([, pattern]) => pattern.test(summary)).map(([label]) => label));
  if (genres.has('Crime') && genres.has('Comedy')) topics.add('Crime comedy');
  return { ...show, summary, words, genres, topics };
}

export function buildRecommendationIndex(shows) {
  const documents = shows.map(describe);
  const counts = new Map();
  for (const document of documents) {
    for (const term of document.words.keys()) counts.set(term, (counts.get(term) || 0) + 1);
  }
  const weights = new Map([...counts].map(([term, count]) => [
    term, Math.min(4.5, 1 + Math.log((documents.length + 1) / (count + 1))),
  ]));
  const vectorFor = document => {
    const vector = new Map([...document.words].map(([term, count]) => [
      term, Math.sqrt(count) * (weights.get(term) ?? 4.5),
    ]));
    const length = Math.hypot(...vector.values()) || 1;
    for (const [term, value] of vector) vector.set(term, value / length);
    return vector;
  };
  for (const document of documents) document.vector = vectorFor(document);
  return { documents, byId: new Map(documents.map(document => [document.id, document])), vectorFor };
}

const broadGenres = new Set(['Drama', 'Action', 'Thriller', 'Comedy', 'Adventure']);
const genreWeight = genre => broadGenres.has(genre) ? 0.35 : 1;
const broadTopics = new Set(['Hidden secrets and conspiracies', 'Criminal investigations', 'Second chances']);

function match(anchor, candidate) {
  const genres = [...anchor.genres].filter(genre => candidate.genres.has(genre));
  const topics = [...anchor.topics].filter(topic => candidate.topics.has(topic));
  let textScore = 0;
  for (const [word, weight] of anchor.vector) textScore += weight * (candidate.vector.get(word) || 0);
  const genreTotal = [...new Set([...anchor.genres, ...candidate.genres])]
    .reduce((sum, genre) => sum + genreWeight(genre), 0);
  const genreScore = genres.reduce((sum, genre) => sum + genreWeight(genre), 0) / (genreTotal || 1);

  const director = anchor.directors?.find(person => candidate.directors?.includes(person));
  const actor = anchor.cast?.find(person => candidate.cast?.includes(person));
  const credit = director || actor;
  const sameLanguage = (anchor.mediaType === 'movie' || candidate.mediaType === 'movie')
    && anchor.language && anchor.language === candidate.language;
  const localGenre = sameLanguage && anchor.language !== 'English' && genres.length > 0;
  // Generic genre overlap alone rarely makes a useful recommendation.
  const distinctiveGenre = genres.some(genre => !broadGenres.has(genre));
  const specificTopics = topics.filter(topic => !broadTopics.has(topic));
  if (!credit && !localGenre && !specificTopics.length && !distinctiveGenre && textScore < 0.13 && genres.length < 2) return null;
  if (!credit && !topics.length && !genres.length && textScore < 0.13) return null;

  const topicScore = Math.min(1, (specificTopics.length ? 0.58 : 0) + specificTopics.length * 0.14
    + (topics.length - specificTopics.length) * 0.16);
  const similarity = 0.47 * textScore + 0.28 * genreScore + 0.25 * topicScore + (sameLanguage ? 0.055 : 0) + (director ? 0.24 : actor ? 0.14 : 0);
  if (similarity < 0.085) return null;

  const rating = Number.isFinite(candidate.rating) ? Math.min(10, Math.max(0, candidate.rating)) : 6;
  const formatBonus = anchor.type && candidate.type === anchor.type ? 0.025 : 0;
  const reason = (director ? 'Directed by ' + director : actor ? 'With ' + actor : '') || specificTopics[0] || (localGenre && genres.length === 1 ? anchor.language + ' · ' + genres[0] : '') || genres.sort((a, b) => genreWeight(b) - genreWeight(a)).slice(0, 2).join(' · ')
    || topics[0] || 'Similar premise';
  return { score: similarity + rating * 0.003 + formatBonus, reason };
}

export function rankRecommendations(index, followed, feedback, { focusId = null, limit = 12, savedIds = [], candidateIds = null, matchLanguage = true, media = 'all', filters={} } = {}) {
  const ratingFor = id => feedback[id]?.rating;
  const followedIds = new Set(followed.map(show => show.id));
  const excludedIds = new Set([...followedIds, ...savedIds]);
  const anchors = followed
    .filter(show => focusId?show.id===focusId:show.choice?.rating!=='disliked'&&show.choice?.status!=='dropped')
    .map(show => ({
      ...describe({ ...index.byId.get(show.id), ...show }),
      kind: 'followed',
      preferred: !focusId && ratingFor(show.id) === 'more',
    }));

  if (!focusId) {
    // Favor explicit feedback while reserving room for the followed list.
    const preferred = Object.entries(feedback)
      .filter(([id, value]) => value.rating === 'more' && !followedIds.has(Number(id)))
      .sort(([, a], [, b]) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 12);
    for (const [id] of preferred) {
      const document = index.byId.get(Number(id));
      if (document) anchors.push({ ...document, kind: 'liked', preferred: true });
    }
  }

  const candidatesInScope = index.documents.filter(document =>
    matchesMood(document,filters.mood) && (!filters.services?.length || onServices(document,filters.services)) && (!candidateIds || candidateIds.has(document.id)) && (media === 'all' || (document.mediaType ?? 'tv') === media));
  const lanes = [];
  for (const anchor of anchors) {
    anchor.vector = index.vectorFor(anchor);
    const movies = [];
    const shows = [];
    for (const candidate of candidatesInScope) {
      if (excludedIds.has(candidate.id) || candidate.id === anchor.id || ratingFor(candidate.id) === 'hide') continue;
      const movieMatch = anchor.mediaType === 'movie' || candidate.mediaType === 'movie';
      if (!movieMatch && matchLanguage && anchor.language && candidate.language && anchor.language !== candidate.language) continue;
      if (!movieMatch && anchor.type === 'Scripted' && candidate.type && candidate.type !== 'Scripted') continue;
      const person=followedPerson(candidate,filters.people);
      const result = match(anchor, candidate);
      if(result&&person){result.score+=0.35;result.reason='Featuring '+person+' · '+result.reason}
      if (result) {
        const lane = candidate.mediaType === 'movie' ? movies : shows;
        lane.push({ candidate, ...result });
      }
    }
    for (const candidates of [movies, shows]) {
      candidates.sort((a, b) => b.score - a.score || a.candidate.id - b.candidate.id);
      if (candidates.length) lanes.push({ anchor, candidates: candidates.slice(0, limit), movie: candidates === movies, cursor: 0, picked: 0 });
    }
  }

  const results = [];
  const seen = new Set();
  let pickedMovies = 0;
  while (results.length < limit) {
    const available = lanes.filter(lane => {
      while (lane.cursor < lane.candidates.length && seen.has(lane.candidates[lane.cursor].candidate.id)) lane.cursor++;
      return lane.cursor < lane.candidates.length;
    });
    if (!available.length) break;
    const priority = lane => lane.candidates[lane.cursor].score * (lane.anchor.choice?.rating==='loved'?2:lane.anchor.choice?.rating==='liked'?1.4:lane.anchor.preferred ? 1.6 : 1)
      / (1 + lane.picked * 0.8);
    available.sort((a, b) => priority(b) - priority(a));
    // Keep a large TV catalog from crowding qualifying movies out of the mixed list.
    const prioritizeMovie = pickedMovies < Math.floor((results.length + 1) / 4);
    const lane = (prioritizeMovie && available.find(item => item.movie)) || available[0];
    if (lane.movie) pickedMovies++;
    const { candidate, reason } = lane.candidates[lane.cursor++];
    lane.picked++;
    seen.add(candidate.id);
    const { id, name, platform, year, poster, genres, summary, sourceUrl, region, language,
      premiereDate, source, returning, releaseSeason, availability, releaseSources } = candidate;
    results.push({
      id, name, platform, year, poster, genres: [...genres], summary, sourceUrl, region, language,
      premiereDate, source, returning, releaseSeason, availability, releaseSources,
      mediaType: candidate.mediaType, access: candidate.access,
      runtimeMinutes:candidate.runtimeMinutes,rating:candidate.rating,rtScore:candidate.rtScore,status:candidate.status,cast:candidate.cast,directors:candidate.directors,creators:candidate.creators,
      reason, anchorName: lane.anchor.name, anchorKind: lane.anchor.kind,
      preferred: ratingFor(id) === 'more',
    });
  }
  return results;
}

export function cleanRecommendationFeedback(value = {}) {
  if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error('Invalid recommendation feedback.');
  const entries = Object.entries(value);
  if (entries.length > 5000 || entries.some(([id, entry]) =>
    String(Number(id)) !== id || !validId(Number(id)) || !['more', 'hide'].includes(entry?.rating)
    || !Number.isFinite(Date.parse(entry.updatedAt))
  )) throw new Error('Invalid recommendation feedback.');
  return Object.fromEntries(entries.map(([id, { rating, updatedAt }]) => [id, { rating, updatedAt }]));
}
